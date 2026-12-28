// Takvim sayfasının (Accommodation search) kendi dünyasında çalışır.
// Fiyat panelinden (Quick Rates penceresi) gelen isteğe göre Release veya Restrictions
// penceresini açar ve doldurur. "Add and close" ve "Confirm"a kullanıcı basar.
(function () {
  if (!document.querySelector('script[src*="tabs_release"]')) return; // takvim sayfası değil
  if (window.__jqrRestrPage) return;
  window.__jqrRestrPage = true;

  const MF = '_ctl0_data_holder_comunSuple1_multiFechas1_';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function parseDmy(s) {
    const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? { d: +m[1], m: +m[2], y: +m[3] } : null;
  }
  const toDate = (p) => new Date(p.y, p.m - 1, p.d);
  const short = (p) => p.d + '/' + p.m + '/' + p.y;
  function visible(el) {
    return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  }
  function fire(el) {
    ['input', 'change', 'blur'].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true })));
  }
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(150);
    }
  }

  // Takvimde ilgili satırdaki hücreye tıklayarak pencereyi açar.
  // prefix: 're' (Release/cut-off) ya da 'rs' (Restrictions)
  function clickCell(prefix, dates) {
    for (const p of dates) {
      if (!p) continue;
      const suffix = '_' + p.d + '_' + p.m + '_' + p.y;
      const cells = Array.from(document.querySelectorAll('div[id^="' + prefix + '_"]')).filter((d) => d.id.endsWith(suffix));
      const cell = cells.find(visible) || cells[0];
      if (!cell) continue;
      const td = cell.closest('td') || cell;
      cell.scrollIntoView({ block: 'center' });
      ['mousedown', 'mouseup', 'click'].forEach((t) =>
        td.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
      return short(p);
    }
    return null;
  }
  function notFound(what, dates) {
    return what + ' penceresi açılamadı: takvimde ' + dates.filter(Boolean).map(short).join(' / ') +
      ' günü görünmüyor. Takvimde Search\'ü kontrat başlangıç ayından yapın ya da pencereyi kendiniz açıp tekrar deneyin.';
  }

  // ---------- Release ----------
  function cmp(id) {
    return window.Ext && window.Ext.getCmp ? window.Ext.getCmp(id) : null;
  }
  function setText(id, value, asDate) {
    const c = cmp(id);
    const el = document.getElementById(id);
    if (c && typeof c.setValue === 'function') {
      c.setValue(asDate ? toDate(parseDmy(value)) : value);
    } else if (el) {
      el.value = value;
    } else {
      return false;
    }
    if (el) fire(el);
    return true;
  }
  function setCheck(id, on) {
    const c = cmp(id);
    const el = document.getElementById(id);
    if (c && typeof c.setValue === 'function') c.setValue(on);
    else if (el && el.checked !== on) el.click();
    return !!(c || el);
  }

  async function release({ ini, fin, value, open }) {
    let rel = document.getElementById('campoRelease');
    let opened = null;
    if (!visible(rel)) {
      opened = clickCell('re', [parseDmy(open), parseDmy(ini)]);
      if (!opened) throw new Error(notFound('Release', [parseDmy(open), parseDmy(ini)]));
      rel = await waitFor(() => { const e = document.getElementById('campoRelease'); return visible(e) && e; }, 30000);
      if (!rel) throw new Error('Release penceresi ' + opened + ' hücresine tıklanınca açılmadı. Allotment olan bir güne kendiniz tıklayıp tekrar deneyin.');
      await sleep(300);
    }
    const warn = [];
    if (!setText('0ini1', ini, true)) throw new Error('"Start Date" kutusu bulunamadı.');
    if (!setText('0fin1', fin, true)) throw new Error('"End Date" kutusu bulunamadı.');
    if (document.getElementById('1ini1')) warn.push('Pencerede birden fazla tarih satırı var; sadece ilk satır dolduruldu. Fazla satırları "Delete" ile silin.');
    ['0l1', '0m1', '0x1', '0j1', '0v1', '0s1', '0d1'].forEach((id) => setCheck(id, true));
    setCheck('todas', true);
    let rooms = 0;
    const box = document.getElementById('fHabs');
    if (box) {
      box.querySelectorAll('input[type=checkbox]').forEach((cb) => {
        if (cb.id === 'todas') return;
        rooms++;
        const c = cmp(cb.id);
        if (c ? !c.checked : !cb.checked) setCheck(cb.id, true);
      });
    }
    setText('campoRelease', String(value), false);
    const read = (id) => (document.getElementById(id) || {}).value;
    return { opened, warn, rooms, readback: { ini: read('0ini1'), fin: read('0fin1'), value: read('campoRelease') } };
  }

  // ---------- Restrictions (Min / Max Stay) ----------
  function restrFrame() {
    const frames = Array.from(document.querySelectorAll('iframe')).filter((f) => /restriccion\.aspx/i.test(f.src || '') && visible(f));
    for (const f of frames) {
      try {
        const w = f.contentWindow;
        if (w && w.document && w.document.getElementById('campoEstMin') && w.Ext && w.Ext.getCmp && w.Ext.getCmp('comboRestriccion')) return w;
      } catch (e) { /* farklı kaynak */ }
    }
    return null;
  }

  async function restriction({ kind, ini, fin, value, open }) {
    let w = restrFrame();
    let opened = null;
    if (!w) {
      opened = clickCell('rs', [parseDmy(open), parseDmy(ini)]);
      if (!opened) throw new Error(notFound('Restrictions', [parseDmy(open), parseDmy(ini)]));
      w = await waitFor(restrFrame, 45000);
      if (!w) throw new Error('Restrictions penceresi ' + opened + ' hücresine tıklanınca açılmadı. Allotment olan bir güne kendiniz tıklayıp tekrar deneyin.');
      await sleep(500);
    }
    const doc = w.document;
    const warn = [];

    // Tarih aralığı: önce listeyi temizle, sonra tek aralık ekle.
    const lf = doc.getElementById(MF + 'lFechas');
    if (!lf) throw new Error('Restrictions penceresinde tarih listesi bulunamadı.');
    const a = parseDmy(ini);
    const b = parseDmy(fin);
    if (typeof w[MF + 'borrarFechas'] === 'function') w[MF + 'borrarFechas']();
    else lf.value = '';
    if (typeof w[MF + 'anyadirFechaExplicito'] === 'function') w[MF + 'anyadirFechaExplicito'](short(a), short(b));
    else lf.value += '&' + short(a) + '-' + short(b);
    try { if (typeof w[MF + 'pintarFechas'] === 'function') w[MF + 'pintarFechas'](); } catch (e) { /* sadece görünüm */ }
    try { if (typeof w[MF + 'actualizarVisualizacionFechas'] === 'function') w[MF + 'actualizarVisualizacionFechas'](); } catch (e) { /* sadece görünüm */ }

    // Haftanın tüm günleri
    for (let i = 0; i < 7; i++) {
      const cb = doc.getElementById('diaSem' + i);
      if (cb) cb.checked = true;
    }
    // Tüm odalar
    const all = doc.getElementById('hab_0');
    if (!all) throw new Error('Restrictions penceresinde "All" oda kutusu bulunamadı.');
    if (!all.checked) all.click();
    if (!all.checked) all.checked = true;

    // Kısıtlama türü ve değer
    const combo = w.Ext.getCmp('comboRestriccion');
    const isMax = kind === 'maxStay';
    combo.setValue(isMax ? 'reEstanciaMax' : 'reEstancia');
    try {
      if (isMax && typeof w.accionesReEstanciaMax === 'function') w.accionesReEstanciaMax();
      if (!isMax && typeof w.accionesReEstancia === 'function') w.accionesReEstancia();
    } catch (e) { /* sadece görünüm */ }
    const field = doc.getElementById(isMax ? 'campoEstMax' : 'campoEstMin');
    if (!field) throw new Error('"' + (isMax ? 'Maximum' : 'Minimum') + ' stay" kutusu bulunamadı.');
    const fc = w.Ext.getCmp(field.id);
    if (fc && typeof fc.setValue === 'function') fc.setValue(String(value));
    field.value = String(value);
    fire(field);

    return {
      opened,
      warn,
      readback: { dates: lf.value, type: combo.getRawValue(), value: field.value },
    };
  }

  // ---------- Offers (Early Booking indirimleri) ----------
  // Indirim penceresi, kısıt gibi açılır bir iframe'dir (kapalıyken yoktur). Kendine özgü
  // alanlarından (comboOfertas + campoDescuentoEar + btnCrearCerrar) tanınır.
  function offerFrame() {
    const frames = Array.from(document.querySelectorAll('iframe')).filter(visible);
    for (const f of frames) {
      try {
        const w = f.contentWindow;
        const d = w && w.document;
        if (d && d.getElementById('campoDescuentoEar') && d.getElementById('comboOfertas-inputEl') && d.getElementById('btnCrearCerrar-btnEl')) return w;
      } catch (e) { /* farklı kaynak */ }
    }
    return null;
  }

  async function offer({ accomIni, accomFin, bookIni, bookFin, pct, name, room, allRooms, open }) {
    let w = offerFrame();
    let opened = null;
    if (!w) {
      opened = clickCell('of', [parseDmy(open), parseDmy(accomIni)]);
      if (!opened) throw new Error(notFound('Offers', [parseDmy(open), parseDmy(accomIni)]));
      w = await waitFor(offerFrame, 45000);
      if (!w) throw new Error('Offers penceresi ' + opened + ' hücresine tıklanınca açılmadı. Allotment olan bir güne kendiniz tıklayıp tekrar deneyin.');
      await sleep(500);
    }
    const doc = w.document;
    const warn = [];
    const wcmp = (id) => (w.Ext && w.Ext.getCmp ? w.Ext.getCmp(id) : null);
    const wfire = (el) => ['input', 'change', 'blur'].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true })));
    const wText = (id, val, asDate) => {
      const c = wcmp(id); const el = doc.getElementById(id);
      if (c && typeof c.setValue === 'function') c.setValue(asDate ? toDate(parseDmy(val)) : val);
      else if (el) el.value = val; else return false;
      if (el) wfire(el);
      return true;
    };
    const wCheck = (id, on) => {
      const c = wcmp(id); const el = doc.getElementById(id);
      if (c && typeof c.setValue === 'function') c.setValue(on);
      else if (el && el.checked !== on) el.click();
      return !!(c || el);
    };
    const wRadio = (id) => {
      const el = doc.getElementById(id);
      if (!el) return false;
      if (!el.checked) el.click();
      if (!el.checked) { el.checked = true; ['click', 'change'].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true }))); }
      return true;
    };

    // 0) Oda hedefi: oda bazlı indirimse Juniper odalarını eşleştir. Her Juniper odasını
    //    o otelin TÜM indirim oda-tiplerinden (allRooms) EN YAKININA atarız; bu indirime
    //    atanan tüm odalar işaretlenir. Böylece "Standard Sea View" indirimi, Juniper'da
    //    Standard/Single/Triple Standard Sea View diye bölünmüşse hepsine girer; ama ayrı bir
    //    "Single ..." satırı da varsa Single olan ona gider (çift girilmez). Hiç eşleşme
    //    yoksa HİÇBİR şey girmeden kapat ve atla (yanlış odaya girmek yerine).
    let roomBoxes = [];
    const seen = [];
    if (room && String(room).trim()) {
      const rtok = (s) => String(s).toUpperCase()
        .replace(/\bSTANDART\b/g, 'STANDARD').replace(/\bSGL\b/g, 'SINGLE')
        .replace(/\bDBL\b/g, 'DOUBLE').replace(/\bTRP\b/g, 'TRIPLE').replace(/\bTRPL\b/g, 'TRIPLE')
        .split(/[^A-Z0-9ÇĞİÖŞÜ]+/)
        .filter((t) => t && ['ROOM', 'ROOMS', 'THE', 'AND', 'WITH', 'ODA', 'TIPI', 'TYPE', 'VIEW', 'SIDE'].indexOf(t) < 0);
      const rjac = (a, b) => { const A = new Set(a), B = new Set(b); let i = 0; A.forEach((t) => { if (B.has(t)) i++; }); const u = new Set([...A, ...B]).size; return u ? i / u : 0; };
      const labelOf = (e) => {
        let t = '';
        const c = wcmp(e.id); if (c && c.boxLabel) t = c.boxLabel;
        if (!t) { const lf = doc.querySelector('label[for="' + e.id + '"]'); if (lf) t = lf.textContent; }
        if (!t && e.parentElement) t = e.parentElement.textContent;
        return (t || '').replace(/\s+/g, ' ').trim();
      };
      const opts = ((allRooms && allRooms.length) ? allRooms : [room]).map((r) => ({ name: r, tok: rtok(r) }));
      const boxes = Array.prototype.slice.call(doc.querySelectorAll('input[id^="hab_"]')).filter((e) => e.id !== 'hab_0');
      boxes.forEach((e) => {
        const lab = labelOf(e); seen.push(lab);
        const have = new Set(rtok(lab));
        // Aday = oda-tipinin TÜM kelimeleri bu Juniper odasında var (alt-küme). Birden çok
        // aday varsa en yüksek benzerlik, eşitlikte en çok kelimeli (en özgül) kazanır.
        let bi = -1, bs = -1, blen = -1;
        opts.forEach((o, oi) => {
          if (!o.tok.length) return;
          if (!o.tok.every((t) => have.has(t))) return;
          const s = rjac(o.tok, Array.from(have));
          if (s > bs || (s === bs && o.tok.length > blen)) { bs = s; blen = o.tok.length; bi = oi; }
        });
        if (bi >= 0 && opts[bi].name === room) roomBoxes.push({ e: e, lab: lab });
      });
      if (!roomBoxes.length) {
        const close = doc.getElementById('btnCerrar-btnEl'); if (close) close.click();
        return { opened, roomSkip: true, seen: seen, warn: ['Oda "' + room + '" eşleşmedi; atlandı.'] };
      }
      warn.push('Oda "' + room + '" → ' + roomBoxes.map((m) => m.lab).join(', ') + ' (' + roomBoxes.length + ' oda).');
    }

    // 1) Konaklama tarihi (Ranges) — kısıttaki multiFechas1 ile birebir aynı.
    const a = parseDmy(accomIni), b = parseDmy(accomFin);
    if (!a || !b) throw new Error('İndirimin konaklama tarihi okunamadı (' + accomIni + ' – ' + accomFin + ').');
    if (typeof w[MF + 'borrarFechas'] === 'function') w[MF + 'borrarFechas']();
    if (typeof w[MF + 'anyadirFechaExplicito'] === 'function') w[MF + 'anyadirFechaExplicito'](short(a), short(b));
    else { const lf = doc.getElementById(MF + 'lFechas'); if (lf) lf.value = (lf.value || '') + '&' + short(a) + '-' + short(b); }
    try { if (typeof w[MF + 'pintarFechas'] === 'function') w[MF + 'pintarFechas'](); } catch (e) { /* görünüm */ }
    try { if (typeof w[MF + 'actualizarVisualizacionFechas'] === 'function') w[MF + 'actualizarVisualizacionFechas'](); } catch (e) { /* görünüm */ }

    // 2) Haftanın tüm günleri
    for (let i = 0; i < 7; i++) { const cb = doc.getElementById('diaSem' + i); if (cb && !cb.checked) cb.checked = true; }
    // 3) Odalar: oda bazlıysa eşleşen odalar; değilse tümü (hab_0).
    if (roomBoxes.length) {
      const all = doc.getElementById('hab_0');
      if (all && all.checked) all.click();
      roomBoxes.forEach((m) => { if (!m.e.checked) m.e.click(); if (!m.e.checked) m.e.checked = true; });
    } else {
      const all = doc.getElementById('hab_0');
      if (all && !all.checked) all.click();
      if (all && !all.checked) all.checked = true;
    }

    // 4) Type of offer = Early booking (Ext combo; görünen metne göre seçip 'select' tetikle)
    const combo = wcmp('comboOfertas');
    if (combo && typeof combo.setValue === 'function') {
      let rec = null;
      try {
        const store = combo.getStore && combo.getStore();
        const df = combo.displayField || 'descripcion';
        if (store && store.findBy) { const ix = store.findBy((r) => /early ?booking/i.test(String(r.get(df)))); if (ix >= 0) rec = store.getAt(ix); }
      } catch (e) { /* yok */ }
      if (rec) { combo.setValue(rec.get(combo.valueField || 'id')); try { combo.fireEvent('select', combo, [rec]); } catch (e) { /* yok */ } }
      else { combo.setValue('Early booking'); warn.push('"Early booking" seçeneği listede bulunamadı; kontrol edin.'); }
    } else {
      const el = doc.getElementById('comboOfertas-inputEl'); if (el) { el.value = 'Early booking'; wfire(el); } else warn.push('Type of offer kutusu bulunamadı.');
    }
    await sleep(350); // Early booking alt-paneli görünsün

    // 5) Active, isim
    wCheck('chkActivoOfe', true);
    wText('nombreen', name, false);
    wText('nombrees', name, false);
    // 6) Price per person
    wRadio('earlyPasa');
    // 7) İndirim = Percentage + oran
    wRadio('ofeConEarDescPorc');
    wText('campoDescuentoEar', String(pct), false);
    // 8) Booking date (satış dönemi) — varsa
    if (bookIni) wText('iniDate', bookIni, true);
    if (bookFin) wText('resDate', bookFin, true);

    const read = (id) => { const e = doc.getElementById(id); return e ? e.value : undefined; };
    return {
      opened, warn, seen: seen, matched: roomBoxes.map((m) => m.lab),
      readback: {
        name: read('nombreen'), type: read('comboOfertas-inputEl'),
        disc: read('campoDescuentoEar'),
        book: (read('iniDate-inputEl') || '') + '–' + (read('resDate-inputEl') || ''),
        dates: (doc.getElementById(MF + 'lFechas') || {}).value,
      },
    };
  }

  // ---------- Otomatik mod yardımcıları ----------
  function pendingCount() {
    return Array.isArray(window.registrosHistorial) ? window.registrosHistorial.length : -1;
  }
  // Görünen Ext mesaj kutusu (Ext 2 ya da iframe içindeki Ext 4)
  function msgInfo(w) {
    w = w || window;
    const E = w.Ext;
    try {
      if (!E || !E.Msg || !E.Msg.isVisible || !E.Msg.isVisible()) return null;
      const dlg = E.Msg.getDialog();
      const el = dlg && (dlg.el || dlg.getEl());
      const dom = el && (el.dom || el);
      const text = dom ? (dom.querySelector('.x-window-body, .x-window-body-default, .ext-mb-content, .x-panel-body') || dom).textContent.replace(/\s+/g, ' ').trim() : '';
      const btns = dom ? Array.from(dom.querySelectorAll('button')).filter(visible).map((b) => b.textContent.trim()).filter(Boolean) : [];
      const isErr = !!(dom && dom.querySelector('.ext-mb-error, .x-message-box-error'));
      return { text, buttons: btns, error: isErr };
    } catch (e) {
      return null;
    }
  }
  function msgPress(w, names) {
    w = w || window;
    const E = w.Ext;
    const dlg = E && E.Msg && E.Msg.getDialog && E.Msg.getDialog();
    const el = dlg && (dlg.el || dlg.getEl());
    const dom = el && (el.dom || el);
    if (!dom) return false;
    const want = names.map((n) => n.toLowerCase());
    const b = Array.from(dom.querySelectorAll('button')).filter(visible).find((x) => want.includes(x.textContent.trim().toLowerCase()));
    if (!b) return false;
    b.click();
    return true;
  }
  function clickBtn(doc, sel) {
    const b = doc.querySelector(sel);
    if (!b || !visible(b)) return false;
    ['mousedown', 'mouseup', 'click'].forEach((t) => b.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: doc.defaultView })));
    return true;
  }

  async function commit({ kind }) {
    const before = pendingCount();
    if (kind === 'release') {
      if (!clickBtn(document, '#btnCrearCerrar button')) throw new Error('Release penceresinde "Add and close" düğmesi bulunamadı.');
      const closed = await waitFor(() => !visible(document.getElementById('campoRelease')), 30000);
      if (!closed) {
        const m = msgInfo();
        throw new Error('Release eklenemedi' + (m ? ': ' + m.text : ' (pencere kapanmadı).'));
      }
    } else if (kind === 'offer') {
      const w = offerFrame();
      if (!w) throw new Error('Offers penceresi açık değil.');
      if (!clickBtn(w.document, '#btnCrearCerrar-btnEl') && !clickBtn(w.document, '#btnCrearCerrar button')) {
        throw new Error('Offers penceresinde "Add and close" düğmesi bulunamadı.');
      }
      const closed = await waitFor(() => !offerFrame(), 30000);
      if (!closed) {
        const m = msgInfo(w);
        throw new Error('İndirim eklenemedi' + (m ? ': ' + m.text : ' (pencere kapanmadı).'));
      }
    } else {
      const w = restrFrame();
      if (!w) throw new Error('Restrictions penceresi açık değil.');
      if (!clickBtn(w.document, '#btnCrearCerrar-btnEl') && !clickBtn(w.document, '#btnCrearCerrar button')) {
        throw new Error('Restrictions penceresinde "Add and close" düğmesi bulunamadı.');
      }
      const closed = await waitFor(() => !restrFrame(), 30000);
      if (!closed) {
        const m = msgInfo(w);
        throw new Error('Min/Max Stay eklenemedi' + (m ? ': ' + m.text : ' (pencere kapanmadı).'));
      }
    }
    await sleep(400);
    return { before, after: pendingCount() };
  }

  async function confirmAll() {
    const before = pendingCount();
    if (before === 0) return { before, after: 0, skipped: true };
    if (!clickBtn(document, '#btnConfirmar button')) throw new Error('"Confirm" düğmesi bulunamadı (bekleyen işlem listesi görünmüyor).');
    const texts = [];
    const end = Date.now() + 240000;
    while (Date.now() < end) {
      await sleep(400);
      const m = msgInfo();
      if (m && m.buttons.length) {
        texts.push(m.text);
        if (m.error) {
          msgPress(window, ['OK', 'Aceptar']);
          throw new Error('Confirm hata verdi: ' + m.text);
        }
        if (!msgPress(window, ['OK', 'Yes', 'Aceptar', 'Sí', 'Si'])) throw new Error('Onay mesajı kapatılamadı: ' + m.text);
        continue;
      }
      if (!m && pendingCount() === 0) {
        await sleep(1500);
        if (!msgInfo()) return { before, after: 0, texts };
      }
    }
    throw new Error('Confirm 4 dakikada tamamlanmadı. Sayfayı kontrol edin.');
  }

  // ---------- Mesajlar ----------
  window.addEventListener('message', async (ev) => {
    if (!ev.data || ev.data.__jqr !== 'restr-req' || ev.origin !== location.origin) return;
    const { id, kind, args } = ev.data;
    let res;
    try {
      if (kind === 'release') res = { ok: true, ...(await release(args)) };
      else if (kind === 'offer') res = { ok: true, ...(await offer(args)) };
      else if (kind === 'minStay' || kind === 'maxStay') res = { ok: true, ...(await restriction({ kind, ...args })) };
      else if (kind === 'commit') res = { ok: true, ...(await commit(args)) };
      else if (kind === 'confirm') res = { ok: true, ...(await confirmAll()) };
      else if (kind === 'state') res = { ok: true, pending: pendingCount(), msg: msgInfo() };
      else if (kind === 'reload') {
        // Donan sayfayı yenile ("sayfadan ayrıl?" sorusu çıkmasın)
        try { window.onbeforeunload = null; if (window.jQuery) window.jQuery(window).off('beforeunload'); } catch (e) { /* yok */ }
        setTimeout(() => location.reload(), 300);
        res = { ok: true };
      }
      else if (kind === 'msgOk') res = { ok: true, msg: msgInfo(), pressed: msgPress(window, ['OK', 'Aceptar']) };
      else res = { ok: false, error: 'Bilinmeyen işlem: ' + kind };
    } catch (e) {
      res = { ok: false, error: String(e && e.message ? e.message : e) };
    }
    const target = ev.source || window;
    target.postMessage({ __jqr: 'restr-res', id, ...res }, location.origin);
  });
})();
