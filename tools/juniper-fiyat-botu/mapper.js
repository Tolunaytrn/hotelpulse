// Excel fiyat tablosunu okuma, oda eşleştirme ve kutu değerlerini hesaplama.
//
// Bot her dönem için Excel'deki TOPLAM oda fiyatlarını okur (dönemin ilk sütunu) ve
// Juniper'e yazılacak değerleri bunlardan hesaplar (ilk Excel'deki formüllerin mantığı):
//   adu   = Double ÷ 2            (SINGLE odada: Single)
//   3adu  = Triple − Double       (4adu = 4 Adult − Triple ...)
//   chX1  = (taban + 1 çocuk X) − taban
//   chX2  = (taban + 2 çocuk X) − (taban + 1 çocuk X)
//   unit  = oda bazlı odada tabanın toplam fiyatı
// X = çocuğun yaş aralığı (A, B, ...), Juniper'in kontrat yaş aralıklarına göre bulunur.
(function () {
  const JQR = (window.JQR = window.JQR || {});
  JQR.PARSER_VERSION = 3;

  // ---------- Excel tablosu ----------
  const isDateSerial = (v) => typeof v === 'number' && v > 30000 && v < 80000;

  function serialToParts(n) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
    return { d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
  }

  const RANGE_RE = /(\d{1,2}(?:[.,]\d+)?)\s*-\s*(\d{1,2}(?:[.,]\d+)?)/g;
  function parseRanges(text) {
    const out = [];
    String(text || '').replace(RANGE_RE, (_, a, b) => {
      out.push({ lo: parseFloat(a.replace(',', '.')), hi: parseFloat(b.replace(',', '.')) });
      return _;
    });
    return out;
  }

  // "DOUBLE +1 chd", "2 Adult + 1 CHD (2-11,99)", "SINGLE", "3 AD" → {a, k, ranges}
  JQR.parseOcc = function (label) {
    const raw = String(label);
    const l = raw.toLowerCase();
    if (/^\s*(pp|max\b|day|release|min|calc|basis)/.test(l)) return null;
    const noPar = l.replace(/\([^)]*\)/g, ' ');
    let a = null;
    if (/\b(single|sgl)\b/.test(noPar)) a = 1;
    else if (/\b(double|dbl)\b/.test(noPar)) a = 2;
    else if (/\b(triple|tpl|trpl)\b/.test(noPar)) a = 3;
    else if (/\bquad\b/.test(noPar)) a = 4;
    const ma = noPar.match(/(\d)\s*(adults?|adl|ad|pax|yeti[şs]kin)\b/);
    if (ma) a = parseInt(ma[1], 10);
    if (a === null) return null;
    let k = 0;
    const mk = noPar.match(/(\d)\s*(chd|child|children|ch|[çc]ocuk)\b/);
    if (mk) k = parseInt(mk[1], 10);
    else if (/\b(chd|child|[çc]ocuk)\b/.test(noPar)) k = 1;
    return { a, k, ranges: parseRanges(raw) };
  };

  // rows: [[...]] (0 tabanlı)
  // Dönüş: { version, mealPlan, periods:[{col,start,end}], blocks:[{name, hasSingle, rows:[{label,a,k,ranges,v:[]}]}] }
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
    const firstCol = Math.min(...dateCols);
    let mealPlan = String((rows[hdr] || [])[0] || '').trim();

    const blocks = [];
    const restr = { release: null, minStay: null, maxStay: null };
    let cur = null;
    for (let r = hdr + 2; r < rows.length; r++) {
      const row = rows[r] || [];
      const label = String(row[0] == null ? '' : row[0]).replace(/\s+/g, ' ').trim();
      if (!label) continue;
      if (/a[cç][iı]klama|^remarks?\b|^notes?\b/i.test(label)) break;
      const num = (c) => (typeof row[c] === 'number' ? Math.round(row[c] * 100) / 100 : null);
      const vals = periods.map((p) => num(p.col));
      const hasNums = vals.some((v) => v !== null);
      const rk = restrKind(label);
      if (rk) {
        if (hasNums && !restr[rk]) restr[rk] = vals.map((v) => (v === null ? null : Math.round(v)));
        continue;
      }
      const occ = JQR.parseOcc(label);
      if (occ && hasNums) {
        if (!cur) continue;
        // Yaş aralığı etiketin içinde değilse, etiket ile fiyatlar arasındaki hücrelere bak (ör. "0-06,99").
        if (!occ.ranges.length) {
          for (let c = 1; c < firstCol; c++) {
            if (typeof row[c] === 'string') occ.ranges.push(...parseRanges(row[c]));
          }
        }
        cur.rows.push({ label: label + (occ.ranges.length ? ' [' + occ.ranges.map((x) => x.lo + '-' + x.hi).join(' / ') + ']' : ''), ...occ, v: vals });
        continue;
      }
      if (occ || /^\s*(pp|max\b|day|release|min|calc|basis|currency)/i.test(label)) continue;
      if (/inclusive|board|pansiyon/i.test(label) && !hasNums && !blocks.length) { mealPlan = mealPlan || label; continue; }
      cur = { name: label, rows: [] };
      blocks.push(cur);
    }
    const good = blocks.filter((b) => b.rows.length);
    good.forEach((b) => { b.hasSingle = b.rows.some((x) => x.a === 1 && x.k === 0); });
    return { version: JQR.PARSER_VERSION, mealPlan, periods, blocks: good, restr };
  };

  // "Release", "Release days" → release; "Minimum Stay", "Min. Stay" → minStay; "Max. Stay" → maxStay.
  // "max: 3 Adult" gibi doluluk notları eşleşmez.
  function restrKind(label) {
    const l = label.toLowerCase();
    if (/^release\b/.test(l)) return 'release';
    if (/^min(imum)?\.?\s*(stay|night|konaklama|gece)/.test(l)) return 'minStay';
    if (/^max(imum)?\.?\s*(stay|night|konaklama|gece)/.test(l)) return 'maxStay';
    return null;
  }
  JQR.restrKind = restrKind;

  // Aynı değerli, tarihleri bitişik ardışık dönemleri tek aralıkta birleştirir.
  // Dönüş: [{ start, end, value, periods:[i,...] }]
  JQR.restrGroups = function (sheet, key) {
    const vals = sheet.restr && sheet.restr[key];
    if (!vals) return [];
    const toDate = (p) => Date.UTC(p.y, p.m - 1, p.d);
    const out = [];
    sheet.periods.forEach((p, i) => {
      const v = vals[i];
      if (v === null || v === undefined) return;
      const last = out[out.length - 1];
      const contiguous = last && toDate(p.start) - toDate(last.end) <= 86400000 && last.periods[last.periods.length - 1] === i - 1;
      if (last && last.value === v && contiguous) {
        last.end = p.end;
        last.periods.push(i);
      } else {
        out.push({ start: p.start, end: p.end, value: v, periods: [i] });
      }
    });
    return out;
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
        if (single && !blk.hasSingle) return;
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
        if (single && !blk.hasSingle) return;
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

  // ---------- Çocuk yaş aralıkları ----------
  // Juniper'in kontrat bilgisinden: [{band:'A', from, to}, {band:'B', ...}]
  JQR.bandsFromJuniper = function (json) {
    const bands = [];
    try {
      const j = JSON.parse(json);
      const aFrom = j.childrenAgeAFromSpecified !== false && j.childrenAgeAFrom != null ? j.childrenAgeAFrom : 2;
      if (j.childrenAgeATo != null && j.childrenAgeAToSpecified !== false) bands.push({ band: 'A', from: aFrom, to: j.childrenAgeATo });
      if (j.childrenAgeBTo != null && j.childrenAgeBToSpecified) bands.push({ band: 'B', from: bands[0].to + 1, to: j.childrenAgeBTo });
      if (j.childrenAgeCTo != null && j.childrenAgeCToSpecified) bands.push({ band: 'C', from: bands[1].to + 1, to: j.childrenAgeCTo });
    } catch (e) { /* aşağıdaki varsayılan */ }
    return bands.length ? bands : [{ band: 'A', from: 2, to: 11 }];
  };

  // Excel'deki yaş aralığı hangi Juniper aralığına düşüyor: 'A' | 'B' | ... | '*' (birden fazla) | null (bebek / dışarıda)
  function bandOf(range, bands) {
    const hit = bands.filter((b) => range.hi >= b.from && range.lo < b.to + 1);
    if (!hit.length) return null;
    return hit.length === 1 ? hit[0].band : '*';
  }
  function rowKids(row, bands) {
    if (!row.k) return [];
    const r = row.ranges.length ? row.ranges : [null];
    const out = [];
    for (let i = 0; i < row.k; i++) {
      const rg = r[Math.min(i, r.length - 1)];
      out.push(rg ? bandOf(rg, bands) : '*');
    }
    return out;
  }

  // a yetişkin + kids (ör. ['A','A']) için satırı bul. '*' her aralığa uyar; tam eşleşme tercih edilir.
  function findRow(block, a, kids, bands) {
    let best = null;
    let bestExact = -1;
    block.rows.forEach((row) => {
      if (row.a !== a || row.k !== kids.length) return;
      const rk = rowKids(row, bands);
      let exact = 0;
      for (let i = 0; i < kids.length; i++) {
        if (rk[i] === kids[i]) exact++;
        else if (rk[i] !== '*') return;
      }
      if (exact > bestExact) { best = row; bestExact = exact; }
    });
    return best;
  }

  JQR.fieldLabel = function (prefix) {
    if (prefix === '') return 'adu';
    if (prefix === 'Habi') return 'unit';
    let m = prefix.match(/^Adi(\d)$/);
    if (m) return (parseInt(m[1], 10) + 2) + 'adu';
    m = prefix.match(/^N([A-Z])(\d)$/);
    if (m) return 'ch' + m[1] + m[2];
    return prefix;
  };

  const r2 = (x) => Math.round(x * 100) / 100;
  const occName = (a, kids) =>
    a + ' yetişkin' + (kids.length ? ' + ' + kids.length + ' çocuk (' + kids.join(',') + ')' : '');

  // Dönüş: { [prefix]: {value:number|null, src:string} }
  JQR.valuesFor = function (room, block, pIdx, prefixes, bands) {
    const perRoom = prefixes.includes('Habi');
    const single = JQR.isSingleRoom(room.name);
    const none = (why) => ({ value: null, src: why });

    const total = (a, kids) => {
      const row = findRow(block, a, kids, bands);
      if (!row) return { row: null, why: 'Excel\'de "' + occName(a, kids) + '" satırı yok' };
      const v = row.v[pIdx];
      if (v === null) return { row, why: '"' + row.label + '" bu dönemde boş' };
      return { row, v };
    };
    const diff = (a1, k1, a0, k0) => {
      const t1 = total(a1, k1);
      if (t1.v == null) return none(t1.why);
      const t0 = total(a0, k0);
      if (t0.v == null) return none(t0.why);
      if (t1.row === t0.row) return none('"' + t1.row.label + '" oda fiyatına dahil');
      return { value: r2(t1.v - t0.v), src: t1.row.label + ' (' + t1.v + ') − ' + t0.row.label + ' (' + t0.v + ')' };
    };

    // Taban: SINGLE odada 1, diğerlerinde 2 yetişkin. Oda bazlıda 2 yetişkinlik satır yoksa ilk satır.
    let baseA = single ? 1 : 2;
    let baseKids = [];
    if (perRoom && !findRow(block, 2, [], bands) && block.rows.length) {
      baseA = block.rows[0].a;
      baseKids = rowKids(block.rows[0], bands);
    }

    const out = {};
    prefixes.forEach((p) => {
      let m;
      if (p === 'Habi') {
        const t = total(baseA, baseKids);
        out[p] = t.v == null ? none(t.why) : { value: t.v, src: t.row.label + ' (toplam)' };
      } else if (p === '') {
        if (perRoom) out[p] = none('Oda bazlı fiyatta adu için Excel karşılığı belirsiz');
        else if (single) {
          const t = total(1, []);
          out[p] = t.v == null ? none(t.why) : { value: t.v, src: t.row.label };
        } else {
          const t = total(2, []);
          out[p] = t.v == null ? none(t.why) : { value: r2(t.v / 2), src: t.row.label + ' (' + t.v + ') ÷ 2' };
        }
      } else if ((m = p.match(/^Adi(\d)$/))) {
        const n = parseInt(m[1], 10);
        out[p] = single ? none('Single odada ek yetişkin yok') : diff(2 + n, [], 1 + n, []);
      } else if ((m = p.match(/^N([A-Z])(\d)$/))) {
        const band = m[1];
        const n = parseInt(m[2], 10);
        // n. çocuk: (n çocuklu toplam) − (n−1 çocuklu toplam). Taban satırında zaten
        // n çocuk varsa o çocuk oda fiyatına dahildir.
        if (n <= baseKids.length) out[p] = none('Çocuk ' + n + ' oda fiyatına dahil (' + occName(baseA, baseKids) + ')');
        else out[p] = diff(baseA, Array(n).fill(band), baseA, Array(n - 1).fill(band));
      } else {
        out[p] = none('Bu kutu türü bot tarafından tanınmıyor');
      }
    });
    return out;
  };

  JQR.formatPrice = function (v, dec) {
    return v.toFixed(2).replace('.', dec || ',');
  };
})();
