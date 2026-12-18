// Takvim sayfasına (Accommodation search) Release / Min Stay paneli ekler.
// Excel'deki "Release" ve "Min Stay" satırlarını aynı değerli dönemleri birleştirerek listeler;
// seçilen satırı açık olan Juniper penceresine yazar. "Add and close" / "Confirm"a kullanıcı basar.
(function () {
  const JQR = window.JQR;
  if (!document.querySelector('script[src*="tabs_release"]')) return; // takvim sayfası değil
  if (window.__jqrRestrLoaded) return;
  window.__jqrRestrLoaded = true;

  const store = chrome.storage.local;
  let state = { plan: null, settings: { year: '', dec: ',' }, restrDone: {}, rui: { open: true } };
  let message = null;

  function save(keys) {
    const o = {};
    keys.forEach((k) => { o['jqr_' + k] = state[k]; });
    return store.set(o);
  }
  function sheet() {
    const p = state.plan;
    return p ? p.sheets[p.sheetIdx || 0].parsed : null;
  }
  function planKey() {
    const p = state.plan;
    return p ? p.fileName + '#' + (p.sheetIdx || 0) : '';
  }
  function doneList() {
    return state.restrDone[planKey()] || [];
  }

  // ---------- Panel ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  document.body.appendChild(host);

  const css = `
    :host{all:initial}
    .box{font:12px/1.45 Segoe UI,Tahoma,Arial,sans-serif;color:#1d2433;background:#fff;border:1px solid #b9c3d3;
      border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.18);width:360px;max-height:80vh;overflow:auto}
    .hd{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#15428B;color:#fff;border-radius:8px 8px 0 0;
      cursor:pointer;user-select:none;position:sticky;top:0}
    .hd b{flex:1;font-size:13px}
    .hd .by{display:block;font-weight:400;font-size:10px;opacity:.85}
    .bd{padding:10px 12px;display:grid;gap:10px}
    .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    label{font-weight:600}
    input[type=text]{font:inherit;padding:3px 5px;border:1px solid #b9c3d3;border-radius:4px}
    .muted{color:#5b6475}
    h4{margin:0;font-size:12px;color:#15428B}
    table{border-collapse:collapse;width:100%}
    td{border-top:1px solid #e3e7ee;padding:4px 2px;vertical-align:middle}
    td.v{font-weight:700;text-align:center;width:42px}
    td.b{text-align:right;width:70px}
    .btn{font:inherit;font-weight:600;padding:4px 10px;border-radius:5px;border:1px solid #15428B;background:#15428B;color:#fff;cursor:pointer}
    .btn.sec{background:#fff;color:#15428B}
    .done{color:#2e7d32;font-weight:700}
    .msg{padding:8px;border-radius:5px;white-space:pre-wrap}
    .ok{background:#e8f5e9;border:1px solid #81c784}
    .warn{background:#fff3e0;border:1px solid #ffb74d}
    .err{background:#ffebee;border:1px solid #e57373}
    .credit{text-align:right;font-size:10px;color:#5b6475;border-top:1px solid #e3e7ee;padding-top:6px}
  `;

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === 'on') Object.entries(v).forEach(([ev, fn]) => e.addEventListener(ev, fn));
      else if (k === 'style') e.style.cssText = v;
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach((k) => k != null && e.append(k));
    return e;
  }

  const KINDS = [
    { key: 'release', title: 'Release (gece)', can: true },
    { key: 'minStay', title: 'Min Stay (gece)', can: false },
    { key: 'maxStay', title: 'Max Stay (gece)', can: false },
  ];

  function render() {
    root.innerHTML = '';
    root.append(el('style', null, css));
    const box = el('div', { class: 'box' });
    root.append(box);
    box.append(el('div', { class: 'hd', on: { click: () => { state.rui.open = !state.rui.open; save(['rui']); render(); } } },
      el('b', null, 'Release / Min Stay', el('span', { class: 'by' }, 'Juniper Fiyat Botu · Made by Tolunay Turan')),
      el('span', null, state.rui.open ? '▾' : '▸')));
    if (!state.rui.open) return;
    const bd = el('div', { class: 'bd' });
    box.append(bd);

    bd.append(el('div', { class: 'row' },
      el('label', null, 'Excel:'),
      el('input', { type: 'file', accept: '.xlsx', on: { change: (e) => loadExcel(e.target.files[0]) } })));
    const sh = sheet();
    if (!sh) {
      bd.append(el('div', { class: 'muted' }, 'Excel dosyasını seçin (fiyat panelinde seçtiyseniz burada da görünür).'));
    } else {
      bd.append(el('div', { class: 'muted' }, state.plan.fileName + ' · ' + state.plan.sheets[state.plan.sheetIdx || 0].name));
      bd.append(el('div', { class: 'row' },
        el('label', null, 'Yıl:'),
        el('input', { type: 'text', size: 6, placeholder: 'Excel\'deki', value: state.settings.year,
          on: { change: (e) => { state.settings.year = e.target.value.replace(/\D/g, '').slice(0, 4); save(['settings']); render(); } } }),
        el('span', { class: 'muted' }, 'Boş = Excel\'deki yıl')));

      renderMessage(bd);

      const y = state.settings.year;
      const done = doneList();
      let any = false;
      KINDS.forEach((k) => {
        const groups = JQR.restrGroups(sh, k.key);
        if (!groups.length) return;
        any = true;
        bd.append(el('h4', null, k.title));
        const tb = el('table');
        groups.forEach((g, i) => {
          const tag = k.key + ':' + i;
          const ini = JQR.formatDate(g.start, y);
          const fin = JQR.formatDate(g.end, y);
          tb.append(el('tr', null,
            el('td', null, (done.includes(tag) ? el('span', { class: 'done' }, '✓ ') : null), ini + ' – ' + fin),
            el('td', { class: 'v' }, String(g.value)),
            el('td', { class: 'b' }, k.can
              ? el('button', { class: 'btn', on: { click: () => fillRelease(tag, ini, fin, g.value) } }, 'Doldur')
              : el('span', { class: 'muted' }, 'elle'))));
        });
        bd.append(tb);
        if (!k.can) bd.append(el('div', { class: 'muted' }, 'Bu pencere için otomatik doldurma henüz yok; değerleri buradan bakarak girin.'));
      });
      if (!any) bd.append(el('div', { class: 'muted' }, 'Excel\'de "Release" / "Min Stay" satırı bulunamadı.'));
      else {
        bd.append(el('div', { class: 'muted' },
          'Release: Takvimde kontratın ilk günündeki (allotment olan) "Release/cut-off" hücresine tıklayın. ' +
          'Pencere açılınca satırdaki "Doldur"a basın, kontrol edip "Add and close"a basın. Sonraki satır için tekrarlayın, en sonda Confirm.'));
        bd.append(el('div', { class: 'row' },
          el('button', { class: 'btn sec', on: { click: () => { delete state.restrDone[planKey()]; save(['restrDone']); message = null; render(); } } }, 'İşaretleri kaldır')));
      }
    }
    bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan'));
  }

  function renderMessage(bd) {
    if (message) bd.append(el('div', { class: 'msg ' + message.type }, message.text));
  }

  // ---------- İşlemler ----------
  async function loadExcel(f) {
    if (!f) return;
    message = null;
    try {
      const wb = await JQR.readXlsx(await f.arrayBuffer());
      const sheets = [];
      const errors = [];
      wb.sheets.forEach((s) => {
        try {
          const parsed = JQR.parseRateSheet(s.rows);
          if (parsed.blocks.length) sheets.push({ name: s.name, parsed });
          else errors.push(s.name + ': oda bloğu bulunamadı');
        } catch (e) {
          errors.push(s.name + ': ' + e.message);
        }
      });
      if (!sheets.length) throw new Error('Fiyat tablosu okunamadı.\n' + errors.join('\n'));
      state.plan = { fileName: f.name, sheets, sheetIdx: 0 };
      await save(['plan']);
      message = { type: 'ok', text: 'Excel okundu.' };
    } catch (e) {
      message = { type: 'err', text: 'Excel okunamadı: ' + e.message };
    }
    render();
  }

  function callPage(kind, args) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const onMsg = (ev) => {
        if (ev.source !== window || !ev.data || ev.data.__jqr !== 'restr-res' || ev.data.id !== id) return;
        window.removeEventListener('message', onMsg);
        clearTimeout(t);
        resolve(ev.data);
      };
      const t = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, error: 'Sayfa yanıt vermedi. Sayfayı yenileyip tekrar deneyin.' });
      }, 3000);
      window.addEventListener('message', onMsg);
      window.postMessage({ __jqr: 'restr-req', id, kind, args }, location.origin);
    });
  }

  async function fillRelease(tag, ini, fin, value) {
    const r = await callPage('release', { ini, fin, value });
    if (!r.ok) {
      message = { type: 'err', text: r.error };
    } else {
      const rb = r.readback || {};
      const mismatch = rb.ini !== ini || rb.fin !== fin || String(rb.value) !== String(value);
      let text = 'Release ' + value + ' gece, ' + ini + ' – ' + fin + ', tüm odalar (' + r.rooms + ') yazıldı.\n' +
        'Kontrol edip "Add and close"a basın.';
      if (mismatch) text += '\n\nPencerede görünen: ' + rb.ini + ' – ' + rb.fin + ', ' + rb.value + '. Farklıysa elle düzeltin.';
      if (r.warn && r.warn.length) text += '\n\n' + r.warn.join('\n');
      message = { type: mismatch || (r.warn && r.warn.length) ? 'warn' : 'ok', text };
      const list = doneList().filter((x) => x !== tag);
      list.push(tag);
      state.restrDone[planKey()] = list;
      await save(['restrDone']);
    }
    render();
  }

  // ---------- Başlat ----------
  function load(s) {
    if (s.jqr_plan && s.jqr_plan.sheets.every((x) => x.parsed && x.parsed.version === JQR.PARSER_VERSION)) state.plan = s.jqr_plan;
    else if (s.jqr_plan) { state.plan = null; message = { type: 'warn', text: 'Bot güncellendi. Excel dosyasını bir kez daha seçin.' }; }
    if (s.jqr_settings) state.settings = Object.assign(state.settings, s.jqr_settings);
    if (s.jqr_restrDone) state.restrDone = s.jqr_restrDone;
    if (s.jqr_rui) state.rui = Object.assign(state.rui, s.jqr_rui);
  }
  store.get(['jqr_plan', 'jqr_settings', 'jqr_restrDone', 'jqr_rui']).then((s) => { load(s); render(); });
  // Fiyat panelinde Excel/yıl değişirse burada da güncellensin.
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !(ch.jqr_plan || ch.jqr_settings)) return;
    const s = {};
    if (ch.jqr_plan) s.jqr_plan = ch.jqr_plan.newValue;
    if (ch.jqr_settings) s.jqr_settings = ch.jqr_settings.newValue;
    load(s);
    render();
  });
})();
