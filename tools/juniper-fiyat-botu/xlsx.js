// Basit .xlsx okuyucu (dış kütüphane yok).
// .xlsx = zip içinde XML dosyaları. Zip'i açıp ilk sayfayı satır/sütun tablosuna çevirir.
(function () {
  const JQR = (window.JQR = window.JQR || {});

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  async function inflateRaw(data) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([data]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buf) {
    const b = new Uint8Array(buf);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Dosya .xlsx değil (zip yapısı bulunamadı).');
    const count = u16(b, eocd + 10);
    let p = u32(b, eocd + 16);
    const files = {};
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (u32(b, p) !== 0x02014b50) throw new Error('Zip dizini bozuk.');
      const method = u16(b, p + 10);
      const csize = u32(b, p + 20);
      const nameLen = u16(b, p + 28);
      const extraLen = u16(b, p + 30);
      const commentLen = u16(b, p + 32);
      const local = u32(b, p + 42);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
      const lNameLen = u16(b, local + 26);
      const lExtraLen = u16(b, local + 28);
      const start = local + 30 + lNameLen + lExtraLen;
      const raw = b.subarray(start, start + csize);
      files[name] = { method, raw };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return {
      names: Object.keys(files),
      async text(name) {
        const f = files[name];
        if (!f) return null;
        const data = f.method === 0 ? f.raw : await inflateRaw(f.raw);
        return dec.decode(data);
      },
    };
  }

  function xml(text) {
    return new DOMParser().parseFromString(text, 'application/xml');
  }
  function byTag(node, tag) {
    return Array.from(node.getElementsByTagNameNS('*', tag));
  }
  function colIndex(ref) {
    const letters = ref.match(/^[A-Z]+/)[0];
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  // Dönüş: { sheets: [{name, rows: [[...]]}] }  hücre değerleri: sayı, metin ya da null
  JQR.readXlsx = async function (arrayBuffer) {
    // Eski .xls (OLE2/CFB) dosyası mı? İmza: D0 CF 11 E0 → xls.js'e yönlendir.
    const head = new Uint8Array(arrayBuffer instanceof Uint8Array ? arrayBuffer.buffer : arrayBuffer, 0, 4);
    if (head[0] === 0xD0 && head[1] === 0xCF && head[2] === 0x11 && head[3] === 0xE0) {
      if (!JQR.readXls) throw new Error('.xls okuyucu yüklenmedi.');
      return JQR.readXls(arrayBuffer);
    }
    const zip = await unzip(arrayBuffer);

    const shared = [];
    const ssText = await zip.text('xl/sharedStrings.xml');
    if (ssText) {
      for (const si of byTag(xml(ssText), 'si')) {
        shared.push(byTag(si, 't').map((t) => t.textContent).join(''));
      }
    }

    const wb = xml(await zip.text('xl/workbook.xml'));
    const relsText = await zip.text('xl/_rels/workbook.xml.rels');
    const rels = {};
    if (relsText) {
      for (const r of byTag(xml(relsText), 'Relationship')) {
        rels[r.getAttribute('Id')] = r.getAttribute('Target');
      }
    }

    const sheets = [];
    for (const s of byTag(wb, 'sheet')) {
      const rid =
        s.getAttribute('r:id') ||
        s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let target = rels[rid];
      if (!target) continue;
      target = target.replace(/^\//, '');
      const path = target.startsWith('xl/') ? target : 'xl/' + target;
      const sheetText = await zip.text(path);
      if (!sheetText) continue;
      const rows = [];
      for (const c of byTag(xml(sheetText), 'c')) {
        const ref = c.getAttribute('r');
        if (!ref) continue;
        const ri = parseInt(ref.replace(/^[A-Z]+/, ''), 10) - 1;
        const ci = colIndex(ref);
        const t = c.getAttribute('t');
        const vNode = byTag(c, 'v')[0];
        let val = null;
        if (t === 's') {
          val = vNode ? shared[parseInt(vNode.textContent, 10)] : null;
        } else if (t === 'inlineStr') {
          val = byTag(c, 't').map((x) => x.textContent).join('');
        } else if (t === 'str' || t === 'e') {
          val = vNode ? vNode.textContent : null;
        } else if (t === 'b') {
          val = vNode ? vNode.textContent === '1' : null;
        } else if (vNode && vNode.textContent !== '') {
          val = Number(vNode.textContent);
        }
        if (val === null || val === '') continue;
        (rows[ri] = rows[ri] || [])[ci] = val;
      }
      for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
      sheets.push({ name: s.getAttribute('name'), rows });
    }
    if (!sheets.length) throw new Error('Excel dosyasında sayfa bulunamadı.');
    return { sheets };
  };
})();
