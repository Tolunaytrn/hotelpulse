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
  JQR.PARSER_VERSION = 4;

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
    // "P.P.P.D" (kişi başı/gün) satırları bilgilendirme amaçlıdır; gerçek DBL toplamıyla çakışmasın.
    if (/^\s*(p\s*\.?\s*p\s*\.?\s*p|per ?person|pp|max\b|day|release|min|calc|basis)/.test(l)) return null;
    const noPar = l.replace(/\([^)]*\)/g, ' ');
    // Herhangi bir yerde geçen "PP" / "P.P" kişi-başı işaretidir (ör. "IN DBL PP" = DOUBLE/2).
    // Gerçek DBL/SGL toplam satırıyla çakışmasın diye bu satırları bilgilendirme sayıp atlarız.
    if (/\bp\s*\.?\s*p\b/.test(noPar)) return null;
    // "2+1 CHD" / "1+2 CHD" biçimi: yetişkin sayısı + çocuk sayısı.
    const mAK = noPar.match(/(\d)\s*\+\s*(\d)\s*(chd|child|children|[çc]ocuk)\b/);
    if (mAK) return { a: parseInt(mAK[1], 10), k: parseInt(mAK[2], 10), ranges: parseRanges(raw) };
    let a = null;
    if (/\b(single|sgl|sng)\b/.test(noPar)) a = 1;
    else if (/\b(double|dbl)\b/.test(noPar)) a = 2;
    else if (/\b(triple|tpl|trpl|trp)\b/.test(noPar)) a = 3;
    else if (/\b(quad|qdr|qua)\b/.test(noPar)) a = 4;
    const ma = noPar.match(/(\d)\s*(adults?|adl|ad|pax|yeti[şs]kin)\b/);
    if (ma) a = parseInt(ma[1], 10);
    if (a === null) return null;
    let k = 0;
    const mk = noPar.match(/(\d)\s*(chd|child|children|ch|[çc]ocuk)\b/);
    if (mk) k = parseInt(mk[1], 10);
    else if (/\b(chd|child|[çc]ocuk)\b/.test(noPar)) k = 1;
    return { a, k, ranges: parseRanges(raw) };
  };

  // ---------- Tablo biçimi: her satır bir oda × dönem, sütunlarda doluluk tipleri ----------
  // Örnek başlık: From | Till | Room Type | Meal | DBL | SNG | TRP | SNG+1CHD 0-2 | DBL+1CHD 7-12 ...
  function toNumber(v) {
    if (typeof v === 'number') return Math.round(v * 100) / 100;
    if (typeof v !== 'string') return null;
    let t = v.trim().replace(/\s|€|eur/gi, '');
    if (!/^-?[\d.,]+$/.test(t)) return null;
    if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else t = t.replace(',', '.');
    const n = parseFloat(t);
    return isNaN(n) ? null : Math.round(n * 100) / 100;
  }
  function toDateParts(v) {
    if (isDateSerial(v)) return serialToParts(v);
    if (v instanceof Date && !isNaN(v)) return { d: v.getDate(), m: v.getMonth() + 1, y: v.getFullYear() };
    // Saat kısmını at: "01.04.2027 00:00:00", "2027-04-01T00:00:00"
    const t = String(v == null ? '' : v).trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(am|pm|z)?$/i, '');
    const iso = t.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (iso) return { d: parseInt(iso[3], 10), m: parseInt(iso[2], 10), y: parseInt(iso[1], 10) };
    const m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
    if (!m) return null;
    let y = parseInt(m[3], 10);
    if (y < 100) y += 2000;
    return { d: parseInt(m[1], 10), m: parseInt(m[2], 10), y };
  }
  // Kısıt sütunu başlıkları (ERP dışa aktarımlarında farklı yazımlar)
  const RE_ROOM = /^(room ?type|room ?name|room|oda( tipi| adı)?|accommodation)$/;
  const RE_FROM = /^(from|date from|start|start date|stay from|stay date begin|begin|başlangıç|baslangic|ilk tarih)$/;
  const RE_TILL = /^(till|to|until|date to|end|end date|stay to|stay date end|bitiş|bitis|son tarih)$/;
  function restrCol(c) {
    c = c.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^(release|rel\.?|rls|relase|release days?|release period|cut ?off( days?)?|option days?|opsiyon)$/.test(c)) return 'release';
    if (/^(max\.? ?(stay|nights?|night stay|los)|maximum (stay|nights?)|max konaklama|max gece)$/.test(c)) return 'maxStay';
    if (/^(min\.? ?(stay|nights?|night stay|los)|minimum (stay|nights?|length of stay)|minstay|min ?los|mlos|los|nights?|stay|gece|min konaklama|min gece|minimum konaklama)$/.test(c)) return 'minStay';
    return null;
  }
  // "3" → {v:3}; "3-99" / "3/14" → {v:3, max:14}; "Min 3 gece" → {v:3}; "??" → null
  function restrVal(x) {
    if (typeof x === 'number') return x >= 0 ? { v: Math.round(x) } : null;
    if (typeof x !== 'string') return null;
    const t = x.trim();
    let m = t.match(/(\d+)\s*[-–\/]\s*(\d+)/);
    if (m) return { v: parseInt(m[1], 10), max: parseInt(m[2], 10) };
    m = t.match(/\d+/);
    return m ? { v: parseInt(m[0], 10) } : null;
  }
  // Başlıktaki tarih sütunları: önce tam eşleşme, sonra içinde from/begin/start (ya da to/end/till) geçen;
  // satış / check-in / geçerlilik tarihleri en son tercih edilir.
  const AVOID = /(sale|sell|satış|satis|booking|book|check ?in|checkin|created|insert|update|discount)/;
  function findDateCol(cells, exactRe, fuzzyRe) {
    let i = cells.findIndex((c) => exactRe.test(c));
    if (i >= 0) return i;
    const cand = cells.map((c, j) => ({ c, j })).filter((x) => x.c && x.c.length < 40 && fuzzyRe.test(x.c));
    const pick = cand.find((x) => !AVOID.test(x.c) && !/valid/.test(x.c)) || cand.find((x) => !AVOID.test(x.c));
    return pick ? pick.j : -1;
  }
  // Başlık adından bulunamazsa: alttaki satırın içeriğine bakarak tarih ve oda sütunlarını bulur.
  function inferCols(cells, row, next) {
    if (!next) return null;
    if (row.some((c) => toDateParts(c) || dateRange(c))) return null; // bu satır veri satırı
    const occN = row.filter((c) => c != null && JQR.parseOcc(String(c))).length;
    if (occN < 2) return null;
    const rangeIdx = next.findIndex((c) => dateRange(c));
    const dates = next.map((c, i) => (toDateParts(c) ? i : -1)).filter((i) => i >= 0);
    let from = -1;
    let till = -1;
    if (dates.length >= 2) {
      const good = dates.filter((i) => !AVOID.test(cells[i] || '') && !/valid/.test(cells[i] || ''));
      const use = good.length >= 2 ? good : dates;
      from = use[use.length - 2];
      till = use[use.length - 1];
    } else if (rangeIdx >= 0) {
      from = till = rangeIdx;
    } else return null;
    const isText = (v) => typeof v === 'string' && /[a-zA-ZğüşöçıİĞÜŞÖÇ]{3}/.test(v) && !toDateParts(v);
    const texts = next.map((c, i) => (isText(c) && !JQR.parseOcc(String(row[i] || '')) ? i : -1)).filter((i) => i >= 0);
    let room = texts.find((i) => /(room|oda|type|tip|name|ad[ıi]|accom)/.test(cells[i] || '') && !/(hotel|otel|board|meal|pansiyon)/.test(cells[i] || ''));
    if (room == null) room = texts.find((i) => !/(hotel|otel|board|meal|pansiyon|currency|döviz|market|pazar)/.test(cells[i] || '') && /room|suite|oda|family|standard|deluxe|villa|apart|superior/i.test(String(next[i])));
    if (room == null) return null;
    return { from, till, room };
  }
  function dateRange(v) {
    if (typeof v !== 'string') return null;
    const m = v.match(/(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\s*(?:-|–|—|\/|to|till|ile|\s)\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i);
    if (!m) return null;
    const a = toDateParts(m[1]);
    const b = toDateParts(m[2]);
    return a && b ? { a, b } : null;
  }
  function headerCols(cellsIn, row, next) {
    const cells = cellsIn.map((c) => c.replace(/[:*]+$/, '').replace(/_/g, ' ').trim());
    const exact = (re2) => cells.findIndex((c) => re2.test(c));
    let from = cells.indexOf('from');
    if (from < 0) from = findDateCol(cells, RE_FROM, /(\bfrom\b|begin|start|başla|basla|\bilk\b)/);
    let till = cells.findIndex((c) => c === 'till' || c === 'to');
    if (till < 0) till = findDateCol(cells, RE_TILL, /(\btill\b|\bto\b|\bend\b|until|bitiş|bitis|\bson\b)/);
    let room = exact(RE_ROOM);
    if (room < 0) room = cells.findIndex((c) => /(room|oda)/.test(c) && !/(id|code|kod|count|qty|adet|number|no)$/.test(c) && c.length < 30);
    // Tek sütunda dönem: "Period" / "Dönem" / "Tarih" → "01.04.27 - 30.04.27"
    if ((from < 0 || till < 0) && next) {
      const pc = cells.findIndex((c, i) => /(period|dönem|donem|tarih|date|season|sezon)/.test(c) && dateRange(next[i]));
      if (pc >= 0) { from = till = pc; }
    }
    if (from < 0 || till < 0) {
      const inf = inferCols(cells, row, next);
      if (!inf) return null;
      from = inf.from; till = inf.till;
      if (room < 0) room = inf.room;
    }
    const cols = { room, from, till, meal: -1, occ: [], restr: {} };
    cells.forEach((c, i) => {
      if (i === cols.room || i === from || i === till || !c) return;
      if (/^(meal|board|pansiyon|meal plan)$/.test(c)) { cols.meal = i; return; }
      const rk = restrCol(c);
      if (rk) { if (cols.restr[rk] == null) cols.restr[rk] = i; return; }
      if (cols.room >= 0 && i > cols.room) {
        const occ = JQR.parseOcc(String(row[i]));
        if (occ) cols.occ.push({ i, label: String(row[i]).trim(), ...occ });
      }
    });
    if (cols.room < 0 && !Object.keys(cols.restr).length) return null;
    return cols;
  }
  JQR.parseTableSheet = function (rows) {
    const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase();
    const blocks = {};
    const order = [];
    const periodMap = {};
    const entries = [];
    const restrOnly = []; // fiyatsız kısıt satırları (ayrı Min Stay / Release tablosu)
    let mealPlan = '';
    let cols = null;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const cells = row.map(norm);
      const h = headerCols(cells, row, rows[r + 1]);
      if (h) { cols = h; continue; }
      if (!cols) continue;
      let a = toDateParts(row[cols.from]);
      let b = toDateParts(row[cols.till]);
      if (cols.from === cols.till) { const dr = dateRange(row[cols.from]); a = dr && dr.a; b = dr && dr.b; }
      if (!a || !b) {
        // Başka bir tablonun başlığı (ör. indirim listesi): bu tablo bitti.
        if (cells.filter((c) => c && /[a-zğüşöçı]/.test(c)).length >= 3) cols = null;
        continue;
      }
      const rv = {};
      Object.entries(cols.restr).forEach(([k, i]) => {
        const x = restrVal(row[i]);
        if (!x) return;
        if (rv[k] == null) rv[k] = x.v;
        // "3-14" min stay sütununda: 14 = max stay (99 vb. sınırsız sayılır)
        if (k === 'minStay' && x.max != null && x.max < 60 && cols.restr.maxStay == null && rv.maxStay == null) rv.maxStay = x.max;
      });
      const room = cols.room >= 0 ? String(row[cols.room] == null ? '' : row[cols.room]).replace(/\s+/g, ' ').trim() : '';
      const vals = cols.occ.map((o) => ({ o, v: toNumber(row[o.i]) }));
      const hasPrice = vals.some((x) => x.v !== null);
      if (!hasPrice) {
        if (Object.keys(rv).length) restrOnly.push({ start: a, end: b, rv });
        continue;
      }
      if (!/[a-zA-ZğüşöçıİĞÜŞÖÇ]/.test(room) || toDateParts(room)) continue;
      const meal = cols.meal >= 0 ? String(row[cols.meal] || '').trim() : '';
      if (meal && !mealPlan) mealPlan = meal;
      const pk = a.y + '-' + a.m + '-' + a.d + '|' + b.y + '-' + b.m + '-' + b.d;
      periodMap[pk] = { start: a, end: b };
      entries.push({ room, meal, pk, rv, vals });
    }
    if (!entries.length) return null;
    const key = (p) => p.y * 10000 + p.m * 100 + p.d;
    const pkeys = Object.keys(periodMap).sort((x, y) => key(periodMap[x].start) - key(periodMap[y].start));
    const periods = pkeys.map((k) => ({ col: null, start: periodMap[k].start, end: periodMap[k].end }));
    const meals = new Set(entries.map((e) => e.meal).filter(Boolean));
    entries.forEach((e) => {
      const name = meals.size > 1 && e.meal ? e.room + ' – ' + e.meal : e.room;
      if (!blocks[name]) { blocks[name] = { name, rows: [] }; order.push(name); }
      const pi = pkeys.indexOf(e.pk);
      e.vals.forEach(({ o, v }) => {
        let row = blocks[name].rows.find((x) => x.key === o.label);
        if (!row) {
          row = { label: o.label + (o.ranges.length ? ' [' + o.ranges.map((x) => x.lo + '-' + x.hi).join(' / ') + ']' : ''), a: o.a, k: o.k, ranges: o.ranges, v: periods.map(() => null) };
          row.key = o.label;
          blocks[name].rows.push(row);
        }
        row.v[pi] = v;
      });
    });
    // Tüm dönemlerde boş olan satırları at (ör. her oda tipinin ortak başlık altında
    // kullanmadığı doluluk sütunları): yoksa oda başı fiyatta taban boş satırdan seçilebilir.
    order.forEach((n) => { blocks[n].rows = blocks[n].rows.filter((x) => x.v.some((v) => v != null)); });
    const good = order.map((n) => blocks[n]).filter((b) => b.rows.length);
    good.forEach((b) => {
      b.rows.forEach((x) => { delete x.key; });
      b.hasSingle = b.rows.some((x) => x.a === 1 && x.k === 0);
    });
    // Fiyat satırlarındaki kısıtlar: dönem başına (odalar farklıysa en büyüğü)
    const restr = { release: null, minStay: null, maxStay: null };
    const restrRanges = {};
    ['release', 'minStay', 'maxStay'].forEach((k) => {
      const vals = periods.map(() => null);
      entries.forEach((e) => {
        if (e.rv[k] == null) return;
        const pi = pkeys.indexOf(e.pk);
        vals[pi] = vals[pi] == null ? e.rv[k] : Math.max(vals[pi], e.rv[k]);
      });
      if (vals.some((v) => v != null)) restr[k] = vals;
      // Ayrı kısıt tablosu: kendi tarihleriyle
      const list = [];
      restrOnly.forEach((x) => {
        if (x.rv[k] == null) return;
        const same = list.find((y) => key(y.start) === key(x.start) && key(y.end) === key(x.end));
        if (same) same.value = Math.max(same.value, x.rv[k]);
        else list.push({ start: x.start, end: x.end, value: x.rv[k] });
      });
      if (list.length && !restr[k]) restrRanges[k] = list.sort((p, q) => key(p.start) - key(q.start));
    });
    return { version: JQR.PARSER_VERSION, mealPlan, periods, blocks: good, restr, restrRanges, format: 'table' };
  };

  // Sayfa biçimini otomatik tanır: tablo biçimi ya da sütunlarda dönem olan kontrat biçimi.
  JQR.parseSheet = function (rows) {
    let res = null;
    const t = JQR.parseTableSheet(rows);
    if (t && t.blocks.length) res = t;
    // Izgara biçimi (atlamalı sütun + çoklu tarih aralığı). Yalnızca kendi düzenini
    // güvenle tanırsa blok döner; aksi halde null → rate biçimi denenir.
    if (!res) { const g = JQR.parseGridSheet(rows); if (g && g.blocks.length) res = g; }
    if (!res) {
      try { res = JQR.parseRateSheet(rows); }
      catch (e) { throw new Error(e.message + '\n' + tableDiag(rows)); }
    }
    // Erken Rezervasyon indirimleri (varsa) her biçimde ayrıca okunur.
    try { res.offers = JQR.parseOffers(rows); } catch (e) { res.offers = []; }
    return res;
  };
  // Okunamayan sayfa için ipucu: ilk satırlar ve tanınan başlık sütunları
  function tableDiag(rows) {
    const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase();
    for (let r = 0; r < Math.min(rows.length, 40); r++) {
      const cells = (rows[r] || []).map(norm);
      const h = headerCols(cells, rows[r] || [], rows[r + 1]);
      if (h) {
        const nm = (i) => (i >= 0 ? '"' + String(rows[r][i]).trim() + '"' : 'YOK');
        const sample = (rows[r + 1] || []);
        return 'Tablo başlığı satır ' + (r + 1) + ': oda=' + nm(h.room) + ', başlangıç=' + nm(h.from) + ', bitiş=' + nm(h.till) +
          ', fiyat sütunu=' + h.occ.length + '. Alttaki satırda tarih: "' + (sample[h.from] == null ? '' : sample[h.from]) + '"';
      }
    }
    const first = rows.slice(0, 12).map((r) => (r || []).filter((c) => c != null && String(c).trim()).slice(0, 8).map((c) => String(c).slice(0, 18)).join(' | ')).filter(Boolean).slice(0, 4);
    return 'Tablo başlığı (Oda / Başlangıç / Bitiş) bulunamadı. İlk satırlar:\n' + first.join('\n');
  }

  // rows: [[...]] (0 tabanlı)
  // Dönüş: { version, mealPlan, periods:[{col,start,end}], blocks:[{name, hasSingle, rows:[{label,a,k,ranges,v:[]}]}] }
  JQR.parseRateSheet = function (rows) {
    // Aday dönem-başlığı satırları iki biçimde olabilir; ikisini de topla, en çok
    // oda bloğu üreteni seç. Böylece alttaki EARLY BOOKING / Minimum Stay gibi
    // seri-tarihli idari bölümler gerçek fiyat tablosunun yerini almaz.
    const cands = [];
    // 1) Başlangıç bir satırda, bitiş hemen alttaki satırda (iki satır, seri tarih).
    for (let r = 0; r < rows.length - 1; r++) {
      const cols = [];
      (rows[r] || []).forEach((v, c) => {
        if (c > 0 && isDateSerial(v) && isDateSerial((rows[r + 1] || [])[c])) cols.push(c);
      });
      if (cols.length >= 2) cands.push({ hdr: r, dateCols: cols, singleCell: false });
    }
    // 2) Tek hücrede "başlangıç (alt satır) bitiş" aralığı (ör. "07.06.2027\n15.06.2027").
    for (let r = 0; r < rows.length; r++) {
      const cols = [];
      (rows[r] || []).forEach((v, c) => {
        if (c > 0 && typeof v === 'string' && dateRange(v)) cols.push(c);
      });
      if (cols.length >= 2) cands.push({ hdr: r, dateCols: cols, singleCell: true });
    }
    if (!cands.length) throw new Error('Excel\'de dönem tarihlerinin olduğu satır bulunamadı (başlangıç ve bitiş tarihleri alt alta ya da tek hücrede aralık olmalı).');

    const build = (cand) => {
      const hdr = cand.hdr, dateCols = cand.dateCols, singleCell = cand.singleCell;
      // Tek hücre aralık biçiminde (metin tarih) bazı dönemlerin 2. tarih aralığı hemen
      // alttaki satırda olabilir (aynı fiyat, kopuk tarih — ör. nisan dönemi ekimde de
      // geçerli). Varsa o dönemi AYRI dönem olarak açarız; fiyat aynı sütundan tekrar okunur.
      const row2 = rows[hdr + 1] || [];
      const has2 = singleCell && dateCols.some((c) => dateRange(String(row2[c] == null ? '' : row2[c])));
      const periods = [];
      dateCols.forEach((c) => {
        if (singleCell) {
          const dr = dateRange(String(rows[hdr][c]));
          periods.push({ col: c, start: dr.a, end: dr.b });
          if (has2) { const dr2 = dateRange(String(row2[c] == null ? '' : row2[c])); if (dr2) periods.push({ col: c, start: dr2.a, end: dr2.b }); }
        } else {
          periods.push({ col: c, start: serialToParts(rows[hdr][c]), end: serialToParts(rows[hdr + 1][c]) });
        }
      });
      const firstCol = Math.min(...dateCols);
      const dataStart = singleCell ? (has2 ? hdr + 2 : hdr + 1) : hdr + 2;
      // Etiket sütunu: NORMALDE 0. sütun (1.9.4 davranışı). Yalnızca 0. sütun veri
      // bölgesinde tamamen boşsa (DRAGUT gibi) metin içeren İLK sonraki sütuna geç.
      // Böylece "en çok metinli sütun" seçimi pansiyon/not sütununu etiket sanıp
      // odaları aynılaştırmaz.
      // Etiket sütunu: NORMALDE 0. sütun. Ama 0. sütun veri bölgesinde en çok metni
      // taşımıyorsa (ör. NORM: 0=oda sayısı/rakam + tek "ODA SAYISI" başlığı, 1=oda adı +
      // doluluk) EN ÇOK metin içeren sütuna geçeriz. Tek bir başlık hücresi 0. sütunu
      // yanlışça seçtirmesin; eşitlikte en soldaki (0'a en yakın) sütun kalır.
      let labelCol = 0, bestN = -1;
      for (let c = 0; c < Math.max(firstCol, 1); c++) {
        let n = 0;
        for (let r = dataStart; r < rows.length; r++) {
          const v = (rows[r] || [])[c];
          if (typeof v === 'string' && v.trim() && !dateRange(v)) n++;
        }
        if (n > bestN) { bestN = n; labelCol = c; }
      }
      let mealPlan = String((rows[hdr] || [])[labelCol] || '').trim();

      const blocks = [];
      const restr = { release: null, minStay: null, maxStay: null };
      let cur = null;
      for (let r = dataStart; r < rows.length; r++) {
        const row = rows[r] || [];
        const label = String(row[labelCol] == null ? '' : row[labelCol]).replace(/\s+/g, ' ').trim();
        if (!label) continue;
        // Allotment / kontenjan satırı oda bloğunun İÇİNDE olabilir (her odada kapasite
        // satırı). Tabloyu bitirmez; sadece atlanır. Diğerleri (açıklama, early booking…)
        // fiyat tablosunun sonunu işaretler → döngüyü bitirir.
        if (/^allot?ment\b|kontenjan/i.test(label)) continue;
        if (/a[cç][iı]klama|^remarks?\b|^notes?\b|^general ?notes?|^early ?booking|erken ?rezerv|promosyon|promotion/i.test(label)) break;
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
              if (c !== labelCol && typeof row[c] === 'string') occ.ranges.push(...parseRanges(row[c]));
            }
          }
          cur.rows.push({ label: label + (occ.ranges.length ? ' [' + occ.ranges.map((x) => x.lo + '-' + x.hi).join(' / ') + ']' : ''), ...occ, v: vals });
          continue;
        }
        // "IN DBL PP" / "IN DOUBLE" / "P.P.P.D" gibi kişi-başı-double satırları oda adı
        // DEĞİL (DOUBLE toplamı zaten ayrı satırda). Oda adını ezmesin diye atlanır.
        if (occ || /^\s*(p\s*\.?\s*p\s*\.?\s*p|per ?person|pp\b|in ?(dbl|double)\b|max\b|day|release|min|calc|basis|currency)/i.test(label)) continue;
        if (/inclusive|board|pansiyon/i.test(label) && !hasNums && !blocks.length) { mealPlan = mealPlan || label; continue; }
        cur = { name: label, rows: [] };
        blocks.push(cur);
      }
      // Ayrı "Minimum Stay" alt-tablosu (Gün | Başlangıç | Bitiş). Ana tabloda değer
      // yoksa, bu tabloyu okuyup her satırı başlangıç tarihine göre bir dönemle eşle.
      // Ör. DRAGUT: 3 | 07.06.2027 | 15.06.2027  →  1. dönem min stay = 3.
      if (!restr.minStay) {
        let hRow = -1;
        for (let r = 0; r < rows.length; r++) {
          const joined = (rows[r] || []).map((c) => String(c == null ? '' : c)).join(' ').toLowerCase();
          if (/min(imum)?\.?\s*(stay|night|konaklama|gece|los)/.test(joined)) { hRow = r; break; }
        }
        if (hRow >= 0) {
          const key = (p) => p.y * 10000 + p.m * 100 + p.d;
          const minArr = periods.map(() => null);
          let found = false;
          for (let r = hRow + 1; r < rows.length; r++) {
            const row = rows[r] || [];
            let days = null, beg = null;
            for (const c of row) {
              if (days === null && typeof c === 'number' && Number.isInteger(c) && c >= 1 && c <= 90) days = c;
              else if (!beg && isDateSerial(c)) beg = serialToParts(c);
            }
            if (days === null || !beg) {
              if (found && row.some((c) => typeof c === 'string' && c.trim())) break; // sonraki bölüm
              continue;
            }
            const bk = key(beg);
            const pi = periods.findIndex((p) => bk >= key(p.start) && bk <= key(p.end));
            if (pi >= 0) { minArr[pi] = days; found = true; }
          }
          if (found) restr.minStay = minArr;
        }
      }

      const good = blocks.filter((b) => b.rows.length);
      good.forEach((b) => { b.hasSingle = b.rows.some((x) => x.a === 1 && x.k === 0); });
      return { version: JQR.PARSER_VERSION, mealPlan, periods, blocks: good, restr };
    };

    // En çok oda bloğu veren adayı seç; eşitlikte en üstteki satır (adaylar sıralı denenir).
    cands.sort((a, b) => a.hdr - b.hdr);
    let best = null;
    for (const cand of cands) {
      const res = build(cand);
      if (!best || res.blocks.length > best.blocks.length) best = res;
    }
    return best;
  };

  // ---------- Izgara (grid) biçimi: atlamalı sütun + çoklu tarih aralığı ----------
  // Ör. Incekum West: dönem başlığı satırında tarihler ÇİFTLER hâlinde (sütun c = başlangıç,
  // c+1 = bitiş), çiftler 2 sütun arayla ard arda. Fiyatlar yalnız başlangıç sütunlarında.
  // Hemen alttaki satır, bazı dönemler için 2. tarih aralığını taşıyabilir (aynı fiyat, kopuk
  // tarih). Bu format bir dönemi birden çok tarihe yollar: her aralığı AYRI dönem olarak açarız
  // (fiyat tekrar eder), böylece akışın gerisi (dönem seçimi, fiyat, kısıtlar) aynen çalışır.
  JQR.parseGridSheet = function (rows) {
    // 1) En uzun "kesintisiz seri-tarih" koşusunu bul (başlık satırı adayı).
    let hdr = -1, runStart = -1, runLen = 0;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      let c = 0;
      while (c < row.length) {
        if (isDateSerial(row[c])) {
          const s = c;
          while (c < row.length && isDateSerial(row[c])) c++;
          if (c - s > runLen) { runLen = c - s; runStart = s; hdr = r; }
        } else c++;
      }
    }
    if (hdr < 0 || runLen < 6) return null;
    let len = runLen - (runLen % 2); // çift uzunluk (başlangıç/bitiş çiftleri)
    const startCols = [];
    for (let c = runStart; c < runStart + len; c += 2) startCols.push(c);
    if (startCols.length < 3) return null;

    // 2) Çiftlerin gerçekten başlangıç/bitiş olduğunu doğrula: her çiftte start<=end (≤~60 gün)
    //    ve çiftlerin ÇOĞU bitişik (bir dönemin bitişi + 1 = sonraki başlangıç). Böylece
    //    "başlangıçlar tek satırda, bitişler alt satırda" biçimi (parseRateSheet) ile karışmaz.
    const srow = rows[hdr];
    let contiguous = 0;
    for (let i = 0; i < startCols.length; i++) {
      const s = srow[startCols[i]], e = srow[startCols[i] + 1];
      if (!(e >= s && e - s <= 60)) return null;
      if (i > 0 && srow[startCols[i]] - srow[startCols[i - 1] + 1] === 1) contiguous++;
    }
    if (contiguous < Math.floor((startCols.length - 1) / 2)) return null;

    // 3) Alt satır (hdr+1) bazı dönemler için 2. aralık taşıyor mu?
    const row2 = rows[hdr + 1] || [];
    const hasRow2 = startCols.some((c) => isDateSerial(row2[c]) && isDateSerial(row2[c + 1]));
    const dataStart = hasRow2 ? hdr + 2 : hdr + 1;

    // 4) Dönemleri aç: her başlangıç sütunu için 1. aralık (+ varsa 2. aralık), hepsi aynı .col.
    const periods = [];
    startCols.forEach((c) => {
      periods.push({ col: c, start: serialToParts(srow[c]), end: serialToParts(srow[c + 1]) });
      if (hasRow2 && isDateSerial(row2[c]) && isDateSerial(row2[c + 1])) {
        periods.push({ col: c, start: serialToParts(row2[c]), end: serialToParts(row2[c + 1]) });
      }
    });
    const firstCol = startCols[0];

    // 5) Etiket sütunu: normalde 0; 0 boşsa metinli ilk sütun (parseRateSheet ile aynı mantık).
    let labelCol = 0;
    for (let c = 0; c < Math.max(firstCol, 1); c++) {
      let n = 0;
      for (let r = dataStart; r < rows.length; r++) {
        const v = (rows[r] || [])[c];
        if (typeof v === 'string' && v.trim() && !dateRange(v)) n++;
      }
      if (n > 0) { labelCol = c; break; }
    }

    // Genel Min Stay (üstte tek değer, ör. "Minimum Stay | 3"). Tüm dönemlere uygulanır.
    let minGlobal = null;
    for (let r = 0; r < rows.length; r++) {
      const l0 = String((rows[r] || [])[0] == null ? '' : (rows[r] || [])[0]).trim().toLowerCase();
      if (/^min(imum)?\.?\s*stay/.test(l0)) {
        for (const cc of (rows[r] || [])) { if (typeof cc === 'number' && cc >= 1 && cc <= 90) { minGlobal = Math.round(cc); break; } }
        if (minGlobal != null) break;
      }
    }

    const blocks = [];
    const restr = { release: null, minStay: null, maxStay: null };
    let cur = null;
    for (let r = dataStart; r < rows.length; r++) {
      const row = rows[r] || [];
      const label = String(row[labelCol] == null ? '' : row[labelCol]).replace(/\s+/g, ' ').trim();
      if (!label) continue;
      // Alttaki idari/promosyon bölümleri fiyat tablosunu bitirir.
      if (/^\*|promosyon|promotion|^early ?booking|a[cç][iı]klama|^remarks?\b|^notes?\b|^general ?notes?|^contract date/i.test(label)) break;
      const num = (c) => (typeof row[c] === 'number' ? Math.round(row[c] * 100) / 100 : null);
      const vals = periods.map((p) => num(p.col));
      const hasNums = vals.some((v) => v !== null);
      const rk = restrKind(label);
      if (rk) { if (hasNums && !restr[rk]) restr[rk] = vals.map((v) => (v === null ? null : Math.round(v))); continue; }
      if (/^allot?ment|kontenjan/i.test(label)) continue; // kontenjan satırı: atla
      const occ = JQR.parseOcc(label);
      if (occ && hasNums) {
        if (!cur) continue;
        if (!occ.ranges.length) {
          for (let c = 1; c < firstCol; c++) {
            if (c !== labelCol && typeof row[c] === 'string') occ.ranges.push(...parseRanges(row[c]));
          }
        }
        cur.rows.push({ label: label + (occ.ranges.length ? ' [' + occ.ranges.map((x) => x.lo + '-' + x.hi).join(' / ') + ']' : ''), ...occ, v: vals });
        continue;
      }
      if (hasNums) continue; // parse edilemeyen veri satırı (ör. "ROOM", "IN DBL PP") — blok sayma
      cur = { name: label, rows: [] }; // sayısız metin satırı = oda başlığı
      blocks.push(cur);
    }
    if (minGlobal != null && !restr.minStay) restr.minStay = periods.map(() => minGlobal);

    const good = blocks.filter((b) => b.rows.length);
    if (!good.length) return null;
    good.forEach((b) => { b.hasSingle = b.rows.some((x) => x.a === 1 && x.k === 0); });
    return { version: JQR.PARSER_VERSION, mealPlan: '', periods, blocks: good, restr, format: 'grid' };
  };

  // ---------- Early Booking (Erken Rezervasyon) indirim tablosu ----------
  // Fiyat tablosunun altındaki "SPECIAL PROMOTIONS / Early Booking" bölümünü okur.
  // Dönüş: [{ accomStart, accomEnd, bookStart, bookEnd, pct }]  (tarihler {d,m,y}; pct = yüzde).
  // İki düzeni tanır:
  //   - Seri çift:  Booking/Sale(baş,bit) | Accom.(baş,bit) | EBD(0.25)   (Perre / Incekum)
  //   - Metin/tek:  Rezervasyon Dönemi(tek tarih) | Konaklama Tarihi("gg.aa.yy - gg.aa.yy") | İndirim
  JQR.parseOffers = function (rows) {
    // Türkçe "İ"/"ı" küçük harfte birleşik nokta bırakabilir (i̇ndirim); aksanları ayıklarız.
    const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    // 1) Başlık satırı: indirim + konaklama + booking/satış kelimelerinin üçü de geçen satır.
    let hdr = -1;
    for (let r = 0; r < rows.length; r++) {
      const j = (rows[r] || []).map(norm).join(' ');
      if (/(ebd|indirim|discount)/.test(j) && /(accom|konaklama|stay)/.test(j) && /(booking|sale|rezervasyon|sat[iı][sş])/.test(j)) { hdr = r; break; }
    }
    if (hdr < 0) return [];
    const hc = (rows[hdr] || []).map(norm);
    const col = (re) => hc.findIndex((c) => re.test(c));
    const colK = (kind, edge) => hc.findIndex((c) => kind.test(c) && edge.test(c));
    const accomRe = /(accom|konaklama|stay)/;
    const bookRe = /(booking|sale|rezervasyon|sat[iı][sş])/;
    const startRe = /(start|ba[sş]|begin|from)/;
    const endRe = /(end|biti|son|finish)/;
    const ebdCol = col(/(ebd|indirim|discount)/);
    const accomCol = col(accomRe);
    const bookCol = col(bookRe);
    if (ebdCol < 0 || accomCol < 0 || bookCol < 0) return [];
    // Bazı tablolar başlangıç/bitişi AYRI, başlıklı ve bitişik OLMAYAN sütunlarda
    // verir (ör. "STAY START DATE" [5] ... "STAY END DATE" [7], arada boşluk). Varsa
    // bu sütunları doğrudan kullan; yoksa bitişik çift (c, c+1) varsayımına düş.
    const accomStartCol = colK(accomRe, startRe), accomEndCol = colK(accomRe, endRe);
    const bookStartCol = colK(bookRe, startRe), bookEndCol = colK(bookRe, endRe);

    // Bir sütundan tarih aralığı çıkar: seri çift (c, c+1) / tek hücre metin aralığı /
    // tek tarih (yalnız bitiş-deadline → start:null).
    const pair = (row, c) => {
      const v = row[c], v2 = row[c + 1];
      if (isDateSerial(v) && isDateSerial(v2)) return { start: serialToParts(v), end: serialToParts(v2) };
      if (typeof v === 'string') { const dr = dateRange(v); if (dr) return { start: dr.a, end: dr.b }; }
      if (isDateSerial(v)) return { start: null, end: serialToParts(v) };
      const d1 = toDateParts(v); if (d1) return { start: null, end: d1 };
      return null;
    };
    const toPct = (v) => {
      const n = typeof v === 'number' ? v : toNumber(v);
      if (n == null || n <= 0) return null;
      return n < 1 ? Math.round(n * 1000) / 10 : Math.round(n * 100) / 100; // 0.25→25 ; 25→25
    };
    const oneDate = (row, c) => {
      if (c < 0) return null;
      const v = row[c];
      if (isDateSerial(v)) return serialToParts(v);
      if (typeof v === 'string') { const d = toDateParts(v); if (d) return d; }
      return null;
    };
    const rangeFor = (row, startC, endC, fallbackC) =>
      (startC >= 0 && endC >= 0) ? { start: oneDate(row, startC), end: oneDate(row, endC) } : pair(row, fallbackC);

    const out = [];
    for (let r = hdr + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const first = norm(row[0]);
      if (/^(kickback|note|notlar|a[cç][iı]klama|\*\*\*|contract date|bay sat)/.test(first)) break;
      const pct = toPct(row[ebdCol]);
      if (pct == null) continue; // veri satırı değil (başlık/boş/not)
      const acc = rangeFor(row, accomStartCol, accomEndCol, accomCol);
      if (!acc || !acc.end) continue;
      const bk = rangeFor(row, bookStartCol, bookEndCol, bookCol);
      out.push({
        accomStart: acc.start || acc.end, accomEnd: acc.end,
        bookStart: bk ? bk.start : null, bookEnd: bk ? bk.end : null, pct,
      });
    }
    return out;
  };

  // Bedbank "aksiyon" indirim maili: çok otelli, her satır bir erken rezervasyon aksiyonu.
  // Sütunlar: Otel | Bölge | Aksiyon No | Tür | Satış Baş–Bitiş | Konaklama Baş–Bitiş | EB İndirim% | Oda Tipi ...
  // Dönüş: [{ hotel, region, actionNo, accomStart, accomEnd, bookStart, bookEnd, pct, roomType }]
  JQR.parseBedbank = function (rows) {
    const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    // Başlık satırı: otel + konaklama + indirim kelimelerinin hepsi geçen satır.
    let hdr = -1;
    for (let r = 0; r < rows.length; r++) {
      const j = (rows[r] || []).map(norm).join(' | ');
      if (/\botel\b/.test(j) && /konaklama/.test(j) && /indirim/.test(j)) { hdr = r; break; }
    }
    if (hdr < 0) return [];
    const hc = (rows[hdr] || []).map(norm);
    const col = (re) => hc.findIndex((c) => re.test(c));
    const otelCol = col(/\botel\b/);
    const regionCol = col(/b(o|ö)?lge/);
    const actionCol = col(/aksiyon ?no/);
    const bookStartCol = col(/(satis|talep).*bas/);
    const bookEndCol = col(/(satis|talep).*bit/);
    const accomStartCol = col(/konaklama.*bas/);
    const accomEndCol = col(/konaklama.*bit/);
    const pctCol = col(/indirim/);
    let roomCol = col(/oda ?tip/);
    if (roomCol < 0) roomCol = col(/oda ?ad/);
    if (otelCol < 0 || accomStartCol < 0 || accomEndCol < 0 || pctCol < 0) return [];

    const oneDate = (v) => {
      if (isDateSerial(v)) return serialToParts(v);
      if (typeof v === 'string') { const d = toDateParts(v); if (d) return d; }
      return null;
    };
    const toPct = (v) => {
      const n = typeof v === 'number' ? v : toNumber(v);
      if (n == null || n <= 0) return null;
      return n < 1 ? Math.round(n * 1000) / 10 : Math.round(n * 100) / 100;
    };

    const out = [];
    for (let r = hdr + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const hotel = String(row[otelCol] == null ? '' : row[otelCol]).trim();
      if (!hotel) continue;
      // Dipnot/toplam satırı: Otel hücresi sayı (ör. "73") → atla.
      if (typeof row[otelCol] === 'number' || /^\d+(\.\d+)?$/.test(hotel)) continue;
      const pct = toPct(row[pctCol]);
      if (pct == null) continue;
      const accomStart = oneDate(row[accomStartCol]);
      const accomEnd = oneDate(row[accomEndCol]);
      if (!accomStart || !accomEnd) continue;
      out.push({
        hotel,
        region: regionCol >= 0 ? String(row[regionCol] == null ? '' : row[regionCol]).trim() : '',
        actionNo: actionCol >= 0 && row[actionCol] != null ? String(row[actionCol]).replace(/\.0$/, '').trim() : '',
        accomStart, accomEnd,
        bookStart: bookStartCol >= 0 ? oneDate(row[bookStartCol]) : null,
        bookEnd: bookEndCol >= 0 ? oneDate(row[bookEndCol]) : null,
        pct,
        roomType: roomCol >= 0 ? String(row[roomCol] == null ? '' : row[roomCol]).replace(/\s+/g, ' ').trim() : '',
      });
    }
    return out;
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
    const rr = sheet.restrRanges && sheet.restrRanges[key];
    if (rr && rr.length) {
      const toD = (p) => Date.UTC(p.y, p.m - 1, p.d);
      const out = [];
      rr.forEach((g) => {
        const last = out[out.length - 1];
        if (last && last.value === g.value && toD(g.start) - toD(last.end) <= 86400000) last.end = g.end;
        else out.push({ start: g.start, end: g.end, value: g.value, periods: [] });
      });
      return out;
    }
    const vals = sheet.restr && sheet.restr[key];
    if (!vals) return [];
    const toDate = (p) => Date.UTC(p.y, p.m - 1, p.d);
    // Dönemler Excel'de sütun sırasında olabilir (yaz/kış kontratı iç içe), tarih
    // sırasında değil. Önce tarihe göre sırala, sonra aynı değerli ve tarihleri
    // bitişik (0–1 gün) dönemleri birleştir. Aksi halde sıra dışı bir dönem
    // bitişi başlangıcından önce olan bozuk aralık üretip tarih atlatıyordu.
    const order = sheet.periods
      .map((p, i) => i)
      .filter((i) => vals[i] !== null && vals[i] !== undefined)
      .sort((a, b) => toDate(sheet.periods[a].start) - toDate(sheet.periods[b].start));
    const out = [];
    order.forEach((i) => {
      const p = sheet.periods[i];
      const v = vals[i];
      const last = out[out.length - 1];
      const diff = last ? toDate(p.start) - toDate(last.end) : null;
      const contiguous = last && diff >= 0 && diff <= 86400000;
      if (last && last.value === v && contiguous) {
        last.end = p.end;
        last.periods.push(i);
      } else {
        out.push({ start: p.start, end: p.end, value: v, periods: [i] });
      }
    });
    return out;
  };

  JQR.todayParts = function () {
    const d = new Date();
    return { d: d.getDate(), m: d.getMonth() + 1, y: d.getFullYear() };
  };
  // Dönemi bugüne göre düzeltir: tamamen geçmişte kaldıysa null döner; başlangıcı
  // bugünden önceyse başlangıcı bugüne çeker (son tarih aynı kalır). yearOverride
  // verilirse tarihleri o yıla sabitler, sonra bugüne göre kırpar.
  JQR.effRange = function (start, end, yearOverride, today) {
    const y = yearOverride ? parseInt(yearOverride, 10) : 0;
    const s = y ? { d: start.d, m: start.m, y } : start;
    const e = y ? { d: end.d, m: end.m, y } : end;
    const iso = (p) => p.y * 10000 + p.m * 100 + p.d;
    const t = today || JQR.todayParts();
    const ti = iso(t);
    if (iso(e) < ti) return null;
    const clamped = iso(s) < ti;
    return { start: clamped ? { d: t.d, m: t.m, y: t.y } : s, end: e, clamped: clamped };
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
      // Aynı banda birden fazla Excel aralığı düşüyorsa (ör. 0-2 ve 3-6 → A 2-6)
      // bandı en çok kapsayan aralık seçilir.
      let ov = 0;
      for (let i = 0; i < kids.length; i++) {
        const rg = row.ranges.length ? row.ranges[Math.min(i, row.ranges.length - 1)] : null;
        const b = bands.find((x) => x.band === kids[i]);
        if (rg && b) ov += Math.max(0, Math.min(rg.hi, b.to + 1) - Math.max(rg.lo, b.from));
      }
      const score = exact * 1000 + ov;
      if (score > bestExact) { best = row; bestExact = score; }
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
        if (perRoom) {
          // Oda bazlı modda "adu" kutusu = tabandan sonraki İLK ek yetişkin farkı
          // (ör. 2 kişilik tabanda 3. kişi = 3AD − 2AD). 4. kişi vb. 4adu (Adi2)
          // kutusuna gider. Ayrı bir "3adu" (Adi1) kutusu varsa, ek yetişkinleri o
          // işler; o zaman bu kutu boş kalır (çift giriş olmasın).
          if (single) out[p] = none('Single odada ek yetişkin yok');
          else if (prefixes.includes('Adi1')) out[p] = none('Ek yetişkin 3adu/4adu kutusunda');
          else if (findRow(block, baseA + 1, baseKids, bands)) out[p] = diff(baseA + 1, baseKids, baseA, baseKids);
          else out[p] = none('Excel\'de "' + occName(baseA + 1, baseKids) + '" satırı yok');
        } else if (single) {
          const t = total(1, []);
          out[p] = t.v == null ? none(t.why) : { value: t.v, src: t.row.label };
        } else {
          const t = total(2, []);
          out[p] = t.v == null ? none(t.why) : { value: r2(t.v / 2), src: t.row.label + ' (' + t.v + ') ÷ 2' };
        }
      } else if ((m = p.match(/^Adi(\d)$/))) {
        const n = parseInt(m[1], 10);
        // Ek yetişkin kutuları odanın GERÇEK tabanına göre hesaplanır (baseA). Normal
        // odada taban 2 (Adi1=3. kişi). Oda bazlı "3/4A" gibi tabanı 3 olan odada
        // Adi1 = 4. kişi = 4 ADULT − 3 ADULT. Sabit "2 yetişkin" varsayımı, 2 ADULT
        // satırı olmayan bu odalarda kutuyu boş bırakıyordu.
        const aHi = baseA + n;
        const aLo = baseA + n - 1;
        if (single) out[p] = none('Single odada ek yetişkin yok');
        else if (findRow(block, aHi, [], bands)) out[p] = diff(aHi, [], aLo, []);
        else {
          // Ayrı "TRP" satırı yoksa: aynı yetişkin sayılı, en az çocuklu satır (ör. "TRPL + 1 CHD").
          // Bu otellerde 3+0 ile 3+1 aynı fiyattır (çocuk ücretsiz).
          const alt = block.rows.filter((x) => x.a === aHi && x.k > 0).sort((x, y) => x.k - y.k)[0];
          const t0 = total(aLo, []);
          if (!alt) out[p] = none('Excel\'de "' + occName(aHi, []) + '" satırı yok');
          else if (alt.v[pIdx] == null) out[p] = none('"' + alt.label + '" bu dönemde boş');
          else if (t0.v == null) out[p] = none(t0.why);
          else out[p] = { value: r2(alt.v[pIdx] - t0.v), src: alt.label + ' (' + alt.v[pIdx] + ', ' + aHi + '+0 ile aynı) − ' + t0.row.label + ' (' + t0.v + ')' };
        }
      } else if ((m = p.match(/^N([A-Z])(\d)$/))) {
        const band = m[1];
        const n = parseInt(m[2], 10);
        // n. çocuk: (n çocuklu toplam) − (n−1 çocuklu toplam). Taban satırında zaten
        // n çocuk varsa o çocuk oda fiyatına dahildir.
        if (n <= baseKids.length) {
          out[p] = none('Çocuk ' + n + ' oda fiyatına dahil (' + occName(baseA, baseKids) + ')');
        } else {
          let res = diff(baseA, Array(n).fill(band), baseA, Array(n - 1).fill(band));
          // Aynı banttan 2 çocuklu satır yoksa, karışık bantlı satırdan çöz.
          // Ör. "(0-5,99) (6-11,99)" = 1 A + 1 B çocuk. 2. A çocuğu farkı = (A+B toplam) −
          // (yalnız B çocuk); 2. B çocuğu farkı = (A+B toplam) − (yalnız A çocuk).
          if (res.value == null && n === 2) {
            for (const ob of bands.map((x) => x.band).filter((x) => x !== band)) {
              let t2 = total(baseA, [band, ob]);
              if (t2.v == null) t2 = total(baseA, [ob, band]);
              const t1 = total(baseA, [ob]);
              if (t2.v != null && t1.v != null && t2.row !== t1.row) {
                res = { value: r2(t2.v - t1.v), src: t2.row.label + ' (' + t2.v + ') − ' + t1.row.label + ' (' + t1.v + ')' };
                break;
              }
            }
          }
          out[p] = res;
        }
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
