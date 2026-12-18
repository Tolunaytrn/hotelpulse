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
