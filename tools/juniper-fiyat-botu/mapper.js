// Excel fiyat tablosunu okuma, oda eşleştirme ve kutu değerlerini hesaplama.
(function () {
  const JQR = (window.JQR = window.JQR || {});

  // ---------- Excel tablosu ----------
  const isDateSerial = (v) => typeof v === 'number' && v > 30000 && v < 80000;

  function serialToParts(n) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
    return { d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
  }

  // Satır etiketini (Single, Double, 2 Adult + 1 CHD ...) kısa bir anahtara çevirir.
  JQR.occKey = function (label) {
    const t = String(label)
      .toLowerCase()
      .replace(/\([^)]*\)/g, '')
      .replace(/[^a-z0-9+]/g, '');
    const map = {
      single: 'S', sgl: 'S', '1adult': 'S',
      'single+1chd': 'S1C', 'sgl+1chd': 'S1C', '1adult+1chd': 'S1C',
      'single+2chd': 'S2C', 'sgl+2chd': 'S2C', '1adult+2chd': 'S2C',
      double: 'D', dbl: 'D', '2adult': 'D',
      '2adult+1chd': 'D1C',
      '2adult+2chd': 'D2C',
      triple: 'T', tpl: 'T', '3adult': 'T',
    };
    return map[t] || null;
  };

  JQR.OCC_LABEL = {
    S: 'Single', S1C: 'Single + 1 CHD', S2C: 'Single + 2 CHD',
    D: 'Double', D1C: '2 Adult + 1 CHD', D2C: '2 Adult + 2 CHD', T: 'Triple / 3 Adult',
  };

  // rows: [[...]] (0 tabanlı). Dönüş: { mealPlan, periods:[{start,end}], blocks:[{name, rows:{key:{label,b:[],c:[]}}, order:[]}] }
  JQR.parseRateSheet = function (rows) {
    let hdr = -1;
    let dateCols = [];
    for (let r = 0; r < rows.length - 1 && hdr < 0; r++) {
      const cols = [];
      (rows[r] || []).forEach((v, c) => {
        if (c > 0 && isDateSerial(v) && isDateSerial((rows[r + 1] || [])[c])) cols.push(c);
      });
      if (cols.length >= 2) { hdr = r; dateCols = cols; }
    }
    if (hdr < 0) throw new Error('Excel\'de dönem tarihlerinin olduğu satır bulunamadı (başlangıç ve bitiş tarihleri alt alta olmalı).');

    const periods = dateCols.map((c) => ({
      col: c,
      start: serialToParts(rows[hdr][c]),
      end: serialToParts(rows[hdr + 1][c]),
    }));
    const mealPlan = String((rows[hdr] || [])[0] || '').trim();

    const blocks = [];
    let cur = null;
    for (let r = hdr + 2; r < rows.length; r++) {
      const row = rows[r] || [];
      const label = String(row[0] == null ? '' : row[0]).trim();
      const nums = (c) => (typeof row[c] === 'number' ? Math.round(row[c] * 100) / 100 : null);
      const hasNums = periods.some((p) => nums(p.col) !== null || nums(p.col + 1) !== null);
      if (!label) continue;
      if (!hasNums) {
        if (/^max\b/i.test(label)) continue;
        if (/a[cç][iı]klama|^not(e|lar)|remark/i.test(label)) break;
        cur = { name: label.replace(/\s+/g, ' '), rows: {}, order: [] };
        blocks.push(cur);
        continue;
      }
      if (!cur) continue;
      const key = JQR.occKey(label);
      if (!key) continue;
      const entry = {
        label,
        b: periods.map((p) => nums(p.col)),
        c: periods.map((p) => nums(p.col + 1)),
      };
      const prev = cur.rows[key];
      const filled = (e) => e.c.some((v) => v !== null);
      if (!prev) {
        cur.rows[key] = entry;
        cur.order.push(key);
      } else if (!filled(prev) && filled(entry)) {
        cur.rows[key] = entry;
      }
    }
    return { mealPlan, periods, blocks: blocks.filter((b) => b.order.length) };
  };

  JQR.formatDate = function (parts, yearOverride) {
    const y = yearOverride ? parseInt(yearOverride, 10) : parts.y;
    const pad = (n) => String(n).padStart(2, '0');
    return pad(parts.d) + '/' + pad(parts.m) + '/' + y;
  };

  // ---------- Oda adı eşleştirme ----------
  const STOP = new Set(['ROOM', 'ROOMS', 'THE', 'AND', 'WITH']);

  JQR.tokens = function (name) {
    const s = String(name)
      .toUpperCase()
      .replace(/\(\s*\d+\s*\/[^)]*\)/g, ' ') // (2/3Ad+0/1Ch) gibi kapasite bilgisi
      .replace(/MAINBUILDING/g, 'MAIN BUILDING')
      .replace(/\bANNEX\b/g, 'ANEX')
      .replace(/\bECO\b/g, 'ECONOMY')
      .replace(/\bSGL\b/g, 'SINGLE')
      .replace(/\bSTD\b/g, 'STANDARD');
    return s.split(/[^A-Z0-9ÇĞİÖŞÜ]+/).filter((t) => t && !STOP.has(t));
  };

  function jaccard(a, b) {
    const A = new Set(a);
    const B = new Set(b);
    let inter = 0;
    A.forEach((t) => { if (B.has(t)) inter++; });
    const uni = new Set([...A, ...B]).size;
    return uni ? inter / uni : 0;
  }

  // rooms: [{id, name}] (Juniper), blocks: Excel blokları.
  // Dönüş: { [roomId]: {block: index|null, score} }
  JQR.autoMatch = function (rooms, blocks) {
    const bTok = blocks.map((b) => JQR.tokens(b.name));
    // Otel adı gibi Excel'de neredeyse her blokta geçen ama Juniper oda adlarında hiç
    // geçmeyen kelimeleri (ör. LARA RESORT SPA) yok say.
    const jAll = new Set(rooms.flatMap((r) => JQR.tokens(r.name)));
    const freq = {};
    bTok.forEach((ts) => new Set(ts).forEach((t) => { freq[t] = (freq[t] || 0) + 1; }));
    const common = new Set(
      blocks.length >= 3
        ? Object.keys(freq).filter((t) => freq[t] / blocks.length >= 0.6 && !jAll.has(t))
        : []
    );
    const clean = (ts) => ts.filter((t) => !common.has(t));
    const bClean = bTok.map(clean);

    const pairs = [];
    rooms.forEach((room, ri) => {
      const tk = JQR.tokens(room.name);
      const single = tk.includes('SINGLE');
      const rt = clean(tk.filter((t) => t !== 'SINGLE'));
      blocks.forEach((blk, bi) => {
        if (single && !blk.rows.S) return;
        const score = jaccard(rt, bClean[bi]);
        if (score >= 0.45) pairs.push({ ri, bi, single, score });
      });
    });
    pairs.sort((a, b) => b.score - a.score || a.ri - b.ri || a.bi - b.bi);

    const result = {};
    rooms.forEach((r) => { result[r.id] = { block: null, score: 0 }; });
    const usedRoom = new Set();
    const usedSlot = new Set();
    for (const p of pairs) {
      const slot = p.bi + (p.single ? ':S' : ':D');
      if (usedRoom.has(p.ri) || usedSlot.has(slot)) continue;
      usedRoom.add(p.ri);
      usedSlot.add(slot);
      result[rooms[p.ri].id] = { block: p.bi, score: p.score };
    }

    // 2. tur: hâlâ boş kalan Juniper odaları, adındaki kelimelerin çoğunu içeren Excel
    // bloğunu (başka bir odayla paylaşsa da) alır. Ör. "ANEX BUILDING FAMILY ROOM" →
    // "ASKA RIVER SIDE ANEX BUILDING FAMILY ROOM".
    rooms.forEach((room) => {
      if (result[room.id].block !== null) return;
      const tk = JQR.tokens(room.name);
      const single = tk.includes('SINGLE');
      const rt = clean(tk.filter((t) => t !== 'SINGLE'));
      if (!rt.length) return;
      let best = null;
      blocks.forEach((blk, bi) => {
        if (single && !blk.rows.S) return;
        const B = new Set(bClean[bi]);
        const cover = rt.filter((t) => B.has(t)).length / rt.length;
        const score = jaccard(rt, bClean[bi]);
        if (cover >= 0.6 && (!best || cover > best.cover || (cover === best.cover && score > best.score))) {
          best = { bi, cover, score };
        }
      });
      if (best) result[room.id] = { block: best.bi, score: best.score, shared: true };
    });
    return result;
  };

  JQR.isSingleRoom = (name) => JQR.tokens(name).includes('SINGLE');

  // ---------- Kutu değerleri ----------
  // Juniper kutu önekleri: '' = adu, Adi1 = 3adu, NA1 = chA1, NA2 = chA2, Habi = unit (oda fiyatı)
  JQR.FIELD_LABEL = { '': 'adu', Adi1: '3adu', NA1: 'chA1', NA2: 'chA2', Habi: 'unit' };

  // Dönüş: { [prefix]: {value:number|null, src:string} }
  JQR.valuesFor = function (room, block, pIdx, prefixes) {
    const out = {};
    const get = (key, col) => {
      const row = block.rows[key];
      if (!row) return { value: null, src: 'Excel\'de "' + JQR.OCC_LABEL[key] + '" satırı yok' };
      const v = row[col][pIdx];
      return {
        value: v,
        src: row.label + ' → ' + (col === 'b' ? '1.' : '2.') + ' sütun' + (v === null ? ' (boş hücre)' : ''),
      };
    };
    const none = (why) => ({ value: null, src: why });
    const perRoom = prefixes.includes('Habi');
    const single = JQR.isSingleRoom(room.name);

    let rules;
    if (perRoom) {
      const base = block.rows.D ? 'D' : block.order[0];
      const extra = (key) =>
        key === base ? none('"' + JQR.OCC_LABEL[key] + '" oda fiyatına dahil') : get(key, 'c');
      rules = {
        Habi: () => get(base, 'b'),
        '': () => none('Oda bazlı fiyatta adu için Excel karşılığı belirsiz'),
        Adi1: () => extra('T'),
        NA1: () => extra('D1C'),
        NA2: () => extra('D2C'),
      };
    } else if (single) {
      rules = {
        '': () => get('S', 'c'),
        Adi1: () => none('Single odada 3. yetişkin yok'),
        NA1: () => get('S1C', 'c'),
        NA2: () => get('S2C', 'c'),
      };
    } else {
      rules = {
        '': () => get('D', 'c'),
        Adi1: () => get('T', 'c'),
        NA1: () => get('D1C', 'c'),
        NA2: () => get('D2C', 'c'),
      };
    }
    prefixes.forEach((p) => {
      out[p] = rules[p] ? rules[p]() : none('Bu kutu türü bot tarafından tanınmıyor');
    });
    return out;
  };

  JQR.formatPrice = function (v, dec) {
    return v.toFixed(2).replace('.', dec || ',');
  };
})();
