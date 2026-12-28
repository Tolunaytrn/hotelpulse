// Eski .xls (OLE2/CFB + BIFF8) dosyalarını okur — bedbank "aksiyon" indirim mailleri gibi.
// Yalnız gereken kayıtlar: SST / LABELSST / RK / MULRK / NUMBER (bu dosyalarda CONTINUE,
// formül ve zengin-metin yok). Tarih hücreleri ham seri sayı olarak döner; yorumlama
// (hangi sütun tarih) üst katmana (parseBedbank) bırakılır.
(function () {
  const JQR = (window.JQR = window.JQR || {});

  function concatU8(arrs) {
    let n = 0;
    for (const a of arrs) n += a.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  }

  // ArrayBuffer | Uint8Array → { sheets:[{name, rows}] }
  JQR.readXls = function (input) {
    const u = input instanceof Uint8Array ? input : new Uint8Array(input);
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    const U16 = (o) => dv.getUint16(o, true);
    const U32 = (o) => dv.getUint32(o, true);
    if (U32(0) !== 0xE011CFD0) throw new Error('Bu .xls dosyası tanınmadı (OLE2 değil).');

    const secSize = 1 << U16(30);
    const miniSize = 1 << U16(32);
    const dirStart = U32(48);
    const miniCut = U32(56);
    const miniFatStart = U32(60);
    const difatStart = U32(68);
    const sec = (n) => u.subarray((n + 1) * secSize, (n + 2) * secSize);

    // DIFAT → FAT sektör listesi
    const fatSecs = [];
    for (let i = 0; i < 109; i++) { const v = U32(76 + i * 4); if (v === 0xFFFFFFFF) break; fatSecs.push(v); }
    let ds = difatStart, g = 0;
    while (ds !== 0xFFFFFFFE && ds !== 0xFFFFFFFF && g++ < 1e5) {
      const s = sec(ds); const sd = new DataView(s.buffer, s.byteOffset, s.byteLength);
      const cnt = (secSize / 4) - 1;
      for (let i = 0; i < cnt; i++) { const v = sd.getUint32(i * 4, true); if (v !== 0xFFFFFFFF) fatSecs.push(v); }
      ds = sd.getUint32(cnt * 4, true);
    }
    // FAT
    const fat = [];
    for (const f of fatSecs) { const s = sec(f); const sd = new DataView(s.buffer, s.byteOffset, s.byteLength); for (let i = 0; i < secSize / 4; i++) fat.push(sd.getUint32(i * 4, true)); }
    const chain = (st) => { const o = []; let c = st, k = 0; while (c !== 0xFFFFFFFE && c !== 0xFFFFFFFF && k++ < 1e6) { o.push(c); c = fat[c]; } return o; };
    const readChain = (st, sz) => { const b = concatU8(chain(st).map(sec)); return sz != null ? b.subarray(0, sz) : b; };

    // Dizin (directory)
    const dirB = readChain(dirStart);
    const ddv = new DataView(dirB.buffer, dirB.byteOffset, dirB.byteLength);
    const ents = [];
    for (let o = 0; o + 128 <= dirB.length; o += 128) {
      const nl = ddv.getUint16(o + 64, true); if (!nl) continue;
      let nm = '';
      for (let i = 0; i < nl - 2; i += 2) { const c = ddv.getUint16(o + i, true); if (c) nm += String.fromCharCode(c); }
      ents.push({ name: nm, type: dirB[o + 66], startSec: ddv.getUint32(o + 116, true), size: ddv.getUint32(o + 120, true) });
    }
    const root = ents.find((e) => e.type === 5);
    const miniStream = root ? readChain(root.startSec, root.size) : new Uint8Array(0);
    const miniFat = [];
    { const mb = miniFatStart !== 0xFFFFFFFE ? readChain(miniFatStart) : new Uint8Array(0); const mdv = new DataView(mb.buffer, mb.byteOffset, mb.byteLength); for (let i = 0; i < mb.length / 4; i++) miniFat.push(mdv.getUint32(i * 4, true)); }
    const miniChain = (st) => { const o = []; let c = st, k = 0; while (c !== 0xFFFFFFFE && c !== 0xFFFFFFFF && k++ < 1e6) { o.push(c); c = miniFat[c]; } return o; };
    const readStream = (e) => e.size >= miniCut
      ? readChain(e.startSec, e.size)
      : concatU8(miniChain(e.startSec).map((n) => miniStream.subarray(n * miniSize, (n + 1) * miniSize))).subarray(0, e.size);

    const wbE = ents.find((e) => e.type === 2 && (e.name === 'Workbook' || e.name === 'Book'));
    if (!wbE) throw new Error('.xls içinde Workbook akışı bulunamadı.');
    const wb = readStream(wbE);
    const w = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
    const wu16 = (o) => w.getUint16(o, true);
    const wu32 = (o) => w.getUint32(o, true);

    const rkNum = (rk) => {
      let v;
      if (rk & 2) v = (rk | 0) >> 2;
      else { const b = new ArrayBuffer(8), d = new DataView(b); d.setUint32(4, rk & 0xFFFFFFFC, true); v = d.getFloat64(0, true); }
      return (rk & 1) ? v / 100 : v;
    };
    const readShortStr = (o) => { // ShortXLUnicodeString: cch (1 bayt), grbit (1 bayt), karakterler
      const cch = wb[o] & 0xff; const high = wb[o + 1] & 1; let s = '', q = o + 2;
      for (let j = 0; j < cch; j++) { if (high) { s += String.fromCharCode(wu16(q)); q += 2; } else { s += String.fromCharCode(wb[q]); q += 1; } }
      return s;
    };
    const readLongStr = (o) => { // XLUnicodeString: cch (2 bayt), grbit (1 bayt), karakterler
      const cch = wu16(o); const high = wb[o + 2] & 1; let s = '', q = o + 3;
      for (let j = 0; j < cch; j++) { if (high) { s += String.fromCharCode(wu16(q)); q += 2; } else { s += String.fromCharCode(wb[q]); q += 1; } }
      return s;
    };

    // Kayıtları tara
    const recs = []; let pos = 0;
    while (pos + 4 <= wb.length) { const t = wu16(pos), l = wu16(pos + 2); recs.push({ t, o: pos + 4, l }); pos += 4 + l; }

    // SST
    const sst = [];
    const sstR = recs.find((r) => r.t === 0x00FC);
    if (sstR) {
      let p = sstR.o + 8; const end = sstR.o + sstR.l; const uniq = wu32(sstR.o + 4);
      for (let i = 0; i < uniq && p < end; i++) {
        const cch = wu16(p); p += 2; const gr = wb[p]; p += 1;
        const high = gr & 1, rich = gr & 8, ext = gr & 4; let cRun = 0, cbExt = 0;
        if (rich) { cRun = wu16(p); p += 2; }
        if (ext) { cbExt = wu32(p); p += 4; }
        let s = '';
        for (let j = 0; j < cch; j++) { if (high) { s += String.fromCharCode(wu16(p)); p += 2; } else { s += String.fromCharCode(wb[p]); p += 1; } }
        p += cRun * 4 + cbExt;
        sst.push(s);
      }
    }

    // İlk sayfanın adı ve konumu (BOUNDSHEET)
    let sheetName = 'Sheet1', sheetPos = null;
    const bs = recs.find((r) => r.t === 0x0085);
    if (bs) { sheetPos = wu32(bs.o); sheetName = readShortStr(bs.o + 6); }

    // Hücreler (sheetPos sonrası)
    const cells = []; let maxR = 0, maxC = 0;
    for (const r of recs) {
      if (sheetPos != null && r.o - 4 < sheetPos) continue;
      const o = r.o;
      if (r.t === 0x00FD) { cells.push([wu16(o), wu16(o + 2), sst[wu32(o + 6)]]); }               // LABELSST
      else if (r.t === 0x027E) { cells.push([wu16(o), wu16(o + 2), rkNum(wu32(o + 6))]); }          // RK
      else if (r.t === 0x0203) { cells.push([wu16(o), wu16(o + 2), w.getFloat64(o + 6, true)]); }   // NUMBER
      else if (r.t === 0x00BD) { const row = wu16(o), c0 = wu16(o + 2); const n = (r.l - 6) / 6; for (let i = 0; i < n; i++) cells.push([row, c0 + i, rkNum(wu32(o + 4 + i * 6 + 2))]); } // MULRK
      else if (r.t === 0x0204) { cells.push([wu16(o), wu16(o + 2), readLongStr(o + 6)]); } // LABEL (seyrek)
    }
    cells.forEach(([r, c]) => { if (r > maxR) maxR = r; if (c > maxC) maxC = c; });
    const rows = [];
    for (let i = 0; i <= maxR; i++) rows.push(new Array(maxC + 1).fill(''));
    cells.forEach(([r, c, v]) => { if (v !== undefined) rows[r][c] = v; });
    return { sheets: [{ name: sheetName, rows }] };
  };
})();
