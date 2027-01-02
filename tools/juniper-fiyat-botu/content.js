// Quick Rates Upload penceresine (tarifaLibre.aspx) bir panel ekler:
// Excel seç → dönem seç → "Doldur" → kontrol edip Save changes.
(function () {
  const JQR = window.JQR;
  if (!document.getElementById('_ctl0_data_holder_multiFechas1_lFechas')) return; // fiyat formu değil
  if (window.__jqrLoaded) return;
  window.__jqrLoaded = true;

  const NONE = '__none__';
  const params = new URLSearchParams(location.search);
  const contractKey = (params.get('alojamiento') || '') + ':' + (params.get('idCCo') || params.get('idcco') || '');

  // ---------- Sayfadaki form ----------
  function readRooms() {
    return Array.from(document.querySelectorAll('input[id^="_ctl0_data_holder_chksHabitaciones_"]'))
      .map((cb) => {
        const m = (cb.getAttribute('onclick') || '').match(/MostrarHabitacion\((\d+)/);
        const lab = document.querySelector('label[for="' + cb.id + '"]');
        return m && { id: m[1], name: (lab ? lab.textContent : '').replace(/\s+/g, ' ').trim(), checkbox: cb };
      })
      .filter(Boolean);
  }
  function readRegimes() {
    return Array.from(document.querySelectorAll('input[id^="_ctl0_data_holder_chksRegimenes_"]'))
      .map((cb) => {
        const m = (cb.getAttribute('onclick') || '').match(/MostrarRegimen\((\d+)/);
        const lab = document.querySelector('label[for="' + cb.id + '"]');
        return m && { id: m[1], name: (lab ? lab.textContent : '').replace(/\s+/g, ' ').trim() || 'Pansiyon ' + m[1] };
      })
      .filter(Boolean);
  }
  // fields[roomId][regimeId][prefix] = input
  function readFields() {
    const fields = {};
    document.querySelectorAll('input[id^="_ctl0_data_holder_mantPrecios1_"]').forEach((el) => {
      const m = el.id.match(/^_ctl0_data_holder_mantPrecios1_([A-Za-z]*\d*)_Coste_(\d+)_(\d+)$/);
      if (!m) return;
      const [, prefix, reg, room] = m;
      ((fields[room] = fields[room] || {})[reg] = fields[room][reg] || {})[prefix] = el;
    });
    return fields;
  }

  const rooms = readRooms();
  const regimes = readRegimes();
  const fields = readFields();
  const bands = JQR.bandsFromJuniper(
    (document.getElementById('_ctl0_data_holder_mantPrecios1_hdEdadesNinos') || {}).value || ''
  );
  const bandText = bands.map((b) => b.band + ': ' + b.from + '-' + b.to).join(', ');

  // ---------- Kayıtlı durum ----------
  let state = { plan: null, settings: { year: '', dec: ',' }, filled: {}, overrides: {}, restrDone: {}, ui: { open: true } };
  const store = chrome.storage.local;
  function save(keys) {
    const o = {};
    keys.forEach((k) => { o['jqr_' + k] = state[k]; });
    return store.set(o);
  }

  // ---------- Panel ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  document.body.appendChild(host);

  const css = `
    :host{all:initial}
    .box{font:12px/1.45 Segoe UI,Tahoma,Arial,sans-serif;color:#1d2433;background:#fff;border:1px solid #b9c3d3;
      border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.18);width:400px;max-height:88vh;overflow:auto}
    .hd{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#15428B;color:#fff;border-radius:8px 8px 0 0;
      cursor:pointer;user-select:none;position:sticky;top:0}
    .hd b{flex:1;font-size:13px}
    .bd{padding:10px 12px;display:grid;gap:10px}
    .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    label{font-weight:600}
    select,input[type=text]{font:inherit;padding:3px 5px;border:1px solid #b9c3d3;border-radius:4px}
    select{max-width:100%}
    .muted{color:#5b6475}
    .btn{font:inherit;font-weight:600;padding:6px 12px;border-radius:5px;border:1px solid #15428B;background:#15428B;color:#fff;cursor:pointer}
    .btn.sec{background:#fff;color:#15428B}
    .btn:disabled{opacity:.5;cursor:default}
    .msg{padding:8px;border-radius:5px;white-space:pre-wrap}
    .ok{background:#e8f5e9;border:1px solid #81c784}
    .warn{background:#fff3e0;border:1px solid #ffb74d}
    .err{background:#ffebee;border:1px solid #e57373}
    details summary{cursor:pointer;font-weight:600}
    table{border-collapse:collapse;width:100%;margin-top:6px}
    td{border-top:1px solid #e3e7ee;padding:4px 2px;vertical-align:top}
    td:first-child{width:52%}
    td select{width:100%}
    .tag{font-size:10px;color:#5b6475}
    .hd .by{display:block;font-weight:400;font-size:10px;opacity:.85}
    .credit{text-align:right;font-size:10px;color:#5b6475;border-top:1px solid #e3e7ee;padding-top:6px}
    .legend span{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 4px -1px 8px}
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

  let message = null; // {type, text}
  let lic = null;
  let licBusy = false;
  let machineCode = '';
  let upd = null; // güncelleme bildirimi

  async function refreshLic(force) {
    try { lic = await JQRLic.check(force); } catch (e) { lic = { status: 'offline' }; }
    render();
    return lic;
  }
  async function doRegister(label) {
    if (licBusy) return;
    licBusy = true; render();
    try { await JQRLic.register(label); } catch (e) { /* yoksay */ }
    await refreshLic(true);
    licBusy = false; render();
  }
  function renderLicense(bd) {
    if (licBusy) { bd.append(el('div', { class: 'msg ok' }, 'Lütfen bekleyin…')); return; }
    const st = lic && lic.status;
    const recheck = el('button', { class: 'btn', on: { click: () => refreshLic(true) } }, 'Yeniden kontrol et');
    if (!lic) bd.append(el('div', { class: 'msg ok' }, 'Lisans kontrol ediliyor…'));
    else if (st === 'none') {
      let name = '';
      bd.append(
        el('div', { class: 'msg warn' }, 'Bu cihaz için izin yok. Adınızı yazıp izin isteyin.'),
        el('div', { class: 'row' }, el('input', { type: 'text', placeholder: 'Adınız (ör. Tolunay)', style: 'flex:1', on: { input: (e) => { name = e.target.value; } } })),
        el('div', { class: 'row' }, el('button', { class: 'btn green', on: { click: () => doRegister((name || '').trim()) } }, 'İzin iste')));
    } else if (st === 'pending') bd.append(el('div', { class: 'msg warn' }, 'İzniniz yönetici onayı bekliyor.'), el('div', { class: 'row' }, recheck));
    else if (st === 'banned') bd.append(el('div', { class: 'msg err' }, 'Bu cihazın erişimi kapatılmış.'), el('div', { class: 'row' }, recheck));
    else if (st === 'expired') bd.append(el('div', { class: 'msg err' }, 'Lisans süreniz dolmuş.'), el('div', { class: 'row' }, recheck));
    else bd.append(el('div', { class: 'msg err' }, 'Lisans sunucusuna ulaşılamadı.'), el('div', { class: 'row' }, recheck));
    bd.append(el('div', { class: 'muted' }, 'Cihaz kodu: ' + (machineCode ? machineCode.slice(-6) : '…')));
  }

  function currentSheet() {
    const p = state.plan;
    return p ? p.sheets[p.sheetIdx || 0] : null;
  }
  function planKey() {
    const p = state.plan;
    return p ? p.fileName + '@' + (p.loadedAt || 0) + '#' + (p.sheetIdx || 0) : '';
  }
  function filledList() {
    return state.filled[planKey()] || [];
  }

  function chosenRegime() {
    if (regimes.length <= 1) return regimes[0] ? regimes[0].id : Object.keys(Object.values(fields)[0] || {})[0];
    const s = state.ui.regime;
    if (s && regimes.some((r) => r.id === s)) return s;
    const meal = JQR.tokens((currentSheet() || {}).parsed ? currentSheet().parsed.mealPlan : '');
    let best = regimes[0].id;
    let bestScore = -1;
    regimes.forEach((r) => {
      const t = JQR.tokens(r.name);
      const score = t.filter((x) => meal.includes(x)).length;
      if (score > bestScore) { best = r.id; bestScore = score; }
    });
    return best;
  }

  // roomId → blok index ya da null
  function mapping() {
    const sheet = currentSheet();
    if (!sheet) return {};
    const blocks = sheet.parsed.blocks;
    const auto = JQR.autoMatch(rooms, blocks);
    const ov = state.overrides[contractKey] || {};
    const out = {};
    rooms.forEach((r) => {
      const o = ov[r.id];
      if (o === NONE) out[r.id] = { block: null, manual: true };
      else if (o != null) {
        const bi = blocks.findIndex((b) => b.name === o);
        out[r.id] = bi >= 0 ? { block: bi, manual: true } : { block: auto[r.id].block, manual: false, shared: !!auto[r.id].shared };
      } else out[r.id] = { block: auto[r.id].block, manual: false, shared: !!auto[r.id].shared };
    });
    return out;
  }

  function render() {
    root.innerHTML = '';
    root.append(el('style', {}, css));
    const box = el('div', { class: 'box' });
    root.append(box);
    box.append(
      el('div', { class: 'hd', on: { click: () => { state.ui.open = !state.ui.open; save(['ui']); render(); } } },
        el('b', {}, 'Juniper Fiyat Botu', el('span', { class: 'by' }, 'Made by Tolunay Turan')),
        el('span', {}, state.ui.open ? '–' : '+'))
    );
    if (!state.ui.open) return;
    const bd = el('div', { class: 'bd' });
    box.append(bd);

    // Zorunlu güncelleme: eski sürüm devre dışı — her şeyi kilitle.
    if (upd && upd.blocked) {
      const b = el('div', { class: 'msg err' },
        el('b', {}, '⛔ Güncelleme gerekli'),
        ' — bu sürüm (' + (upd.installed || '?') + ') artık kullanılamıyor. Gerekli en düşük sürüm: ' + upd.min + '.');
      if (upd.url) b.append(el('div', { class: 'row' }, el('a', { href: upd.url, target: '_blank', rel: 'noopener', style: 'color:#15428B;font-weight:700' }, 'Yeni sürümü indir')));
      else b.append(el('div', { class: 'muted', style: 'margin-top:3px' }, 'Yöneticiden yeni dosyayı iste.'));
      bd.append(b);
      bd.append(el('div', { class: 'muted' }, 'Cihaz kodu: ' + (machineCode ? machineCode.slice(-6) : '…')));
      return;
    }

    if (upd && upd.update) {
      const b = el('div', { class: 'msg warn' },
        el('b', {}, '🔔 Yeni sürüm ' + upd.latest + ' çıktı'), ' (sende ' + (upd.installed || '?') + '). ');
      if (upd.url) b.append(el('a', { href: upd.url, target: '_blank', rel: 'noopener', style: 'color:#15428B;font-weight:700' }, 'İndir'));
      else b.append(el('span', {}, 'Yöneticiden yeni dosyayı iste.'));
      if (upd.notes) b.append(el('div', { class: 'muted', style: 'margin-top:3px' }, upd.notes));
      bd.append(b);
    }

    if (!lic || lic.status !== 'active') { renderLicense(bd); return; }

    // Excel
    const file = el('input', { type: 'file', accept: '.xlsx', on: { change: (e) => { const f = e.target.files[0]; e.target.value = ''; loadExcel(f); } } });
    const sheet = currentSheet();
    bd.append(
      el('div', {},
        el('label', {}, '1. Excel dosyası'),
        el('div', { class: 'row' }, file),
        sheet
          ? el('div', { class: 'muted' },
              state.plan.fileName + ' — ' + sheet.parsed.periods.length + ' dönem, ' +
              sheet.parsed.blocks.length + ' oda bloğu' +
              (sheet.parsed.mealPlan ? ' — ' + sheet.parsed.mealPlan : '') +
              '. Çocuk yaş aralıkları (Juniper): ' + bandText)
          : el('div', { class: 'muted' }, 'Fiyatların olduğu .xlsx dosyasını seçin.')
      )
    );
    if (state.plan && state.plan.sheets.length > 1) {
      bd.append(
        el('div', { class: 'row' }, el('label', {}, 'Sayfa:'),
          el('select', { on: { change: (e) => { state.plan.sheetIdx = +e.target.value; save(['plan']); render(); } } },
            state.plan.sheets.map((s, i) => el('option', { value: i, selected: i === (state.plan.sheetIdx || 0) }, s.name))))
      );
    }

    if (!sheet) { renderMessage(bd); return; }
    const parsed = sheet.parsed;

    // Ayarlar
    bd.append(
      el('div', { class: 'row' },
        el('label', {}, 'Yıl:'),
        el('input', {
          type: 'text', size: 6, placeholder: 'Excel\'deki', value: state.settings.year,
          on: { change: (e) => { state.settings.year = e.target.value.replace(/\D/g, '').slice(0, 4); save(['settings']); render(); } },
        }),
        el('span', { class: 'muted' }, 'Boş = Excel\'deki yıl. Test için 2027 yazın.'))
    );
    bd.append(
      el('div', { class: 'row' },
        el('label', {}, 'Ondalık:'),
        el('select', { on: { change: (e) => { state.settings.dec = e.target.value; save(['settings']); } } },
          el('option', { value: ',', selected: state.settings.dec === ',' }, '127,50'),
          el('option', { value: '.', selected: state.settings.dec === '.' }, '127.50')))
    );
    if (regimes.length > 1) {
      bd.append(
        el('div', { class: 'row' }, el('label', {}, 'Pansiyon:'),
          el('select', { on: { change: (e) => { state.ui.regime = e.target.value; save(['ui']); } } },
            regimes.map((r) => el('option', { value: r.id, selected: r.id === chosenRegime() }, r.name))))
      );
    }

    // Dönem
    const done = filledList();
    const firstOpen = parsed.periods.findIndex((_, i) => !done.includes(i));
    if (state.ui.period == null || state.ui.planKey !== planKey()) {
      state.ui.period = firstOpen < 0 ? 0 : firstOpen;
      state.ui.planKey = planKey();
    }
    const y = state.settings.year;
    bd.append(
      el('div', {},
        el('label', {}, '2. Dönem'),
        el('div', { class: 'row' },
          el('select', { on: { change: (e) => { state.ui.period = +e.target.value; render(); } } },
            parsed.periods.map((p, i) =>
              el('option', { value: i, selected: i === state.ui.period },
                (i + 1) + ') ' + JQR.formatDate(p.start, y) + ' – ' + JQR.formatDate(p.end, y) +
                (done.includes(i) ? '  ✓ dolduruldu' : ''))))),
        el('div', { class: 'muted' }, done.length + ' / ' + parsed.periods.length + ' dönem dolduruldu'))
    );

    // Düğmeler
    bd.append(
      el('div', { class: 'row' },
        el('button', { class: 'btn', on: { click: () => fill() } }, 'Bu dönemi doldur'),
        el('button', { class: 'btn sec', on: { click: () => clearMarks() } }, 'İşaretleri kaldır'))
    );
    renderMessage(bd);
    // Eşleştirme
    const map = mapping();
    const unmatched = rooms.filter((r) => map[r.id].block === null).length;
    const tbl = el('table');
    rooms.forEach((r) => {
      const m = map[r.id];
      const sel = el('select', {
        on: { change: (e) => {
          const ov = (state.overrides[contractKey] = state.overrides[contractKey] || {});
          ov[r.id] = e.target.value === '' ? NONE : parsed.blocks[+e.target.value].name;
          save(['overrides']);
          render();
        } },
      },
      el('option', { value: '', selected: m.block === null }, '— boş bırak —'),
      parsed.blocks.map((b, bi) => el('option', { value: bi, selected: m.block === bi }, b.name)));
      tbl.append(el('tr', {},
        el('td', {}, r.name, el('div', { class: 'tag' }, m.manual ? 'elle seçildi' : m.block === null ? 'karşılık bulunamadı' : m.shared ? 'otomatik — başka odayla aynı Excel bloğu, kontrol edin' : 'otomatik')),
        el('td', {}, sel)));
    });
    bd.append(
      el('details', { open: unmatched > 0 ? true : false },
        el('summary', {}, '3. Oda eşleştirme' + (unmatched ? ' (' + unmatched + ' oda boş)' : ' (tamam)')),
        el('div', { class: 'muted' }, 'Bot oda adlarına bakarak eşleştirir. Yanlışsa sağdaki listeden düzeltin, seçim hatırlanır.'),
        tbl)
    );

    renderRestr(bd, parsed);

    bd.append(
      el('div', { class: 'muted legend' }, 'Kutu renkleri:',
        el('span', { style: 'background:#2e7d32' }), 'Excel\'den yazıldı',
        el('span', { style: 'background:#ef6c00' }), 'Excel\'de karşılığı yok (boş)',
        el('span', { style: 'background:#c62828' }), 'şüpheli değer'),
      el('div', { class: 'muted' },
        'Doldurduktan sonra kutuları kontrol edin, Save changes\'e basın, ardından ana sayfada Confirm\'e basın. ' +
        'Sonraki dönem için Quick Rates Upload\'u tekrar açın; bot sıradaki dönemi seçili getirir.'),
      el('div', { class: 'credit' }, 'Made by Tolunay Turan')
    );
  }

  // ---------- Release / Min Stay ----------
  const RKINDS = [
    { key: 'release', title: 'Release' },
    { key: 'minStay', title: 'Min Stay' },
    { key: 'maxStay', title: 'Max Stay' },
  ];
  let restrMessage = null;
  let restrBusy = false;

  function contractStart() {
    const v = (document.getElementById('_ctl0_data_holder_multiFechas1_minFecha') || {}).value || '';
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? +m[3] + '/' + +m[2] + '/' + m[1] : '';
  }
  function restrDone() {
    return state.restrDone[planKey()] || [];
  }

  function renderRestr(bd, parsed) {
    const y = state.settings.year;
    const done = restrDone();
    const lists = RKINDS.map((k) => ({ k, groups: JQR.restrGroups(parsed, k.key) })).filter((x) => x.groups.length);
    const tbl = el('table');
    lists.forEach(({ k, groups }) => {
      groups.forEach((g, i) => {
        const tag = k.key + ':' + i;
        const eff = JQR.effRange(g.start, g.end, y);
        if (!eff) return; // geçmişte kalan aralığı gösterme
        const ini = JQR.formatDate(eff.start, '');
        const fin = JQR.formatDate(eff.end, '');
        tbl.append(el('tr', {},
          el('td', { style: 'width:auto' }, (done.includes(tag) ? '✓ ' : '') + k.title + ' ',
            el('div', { class: 'tag' }, ini + ' – ' + fin)),
          el('td', { style: 'width:44px;text-align:center;font-weight:700' }, String(g.value)),
          el('td', { style: 'width:70px;text-align:right' },
            el('button', { class: 'btn', disabled: restrBusy, on: { click: () => restrFill(k, tag, ini, fin, g.value) } }, 'Doldur'))));
      });
    });
    const body = lists.length
      ? [
          el('div', { class: 'muted' },
            '"Doldur"a basınca bot takvimde kontratın ilk gününe tıklayıp pencereyi açar ve doldurur. ' +
            'Açılan pencerede kontrol edip "Add and close"a basın; bu pencereye geri dönersiniz. En sonda ana sayfada Confirm.'),
          tbl,
          restrMessage ? el('div', { class: 'msg ' + restrMessage.type }, restrMessage.text) : null,
          done.length ? el('div', { class: 'row' },
            el('button', { class: 'btn sec', on: { click: () => { delete state.restrDone[planKey()]; save(['restrDone']); restrMessage = null; render(); } } }, '✓ işaretlerini kaldır')) : null,
        ]
      : [el('div', { class: 'muted' }, 'Excel\'de "Release" / "Min Stay" satırı bulunamadı.')];
    bd.append(el('details', { open: lists.length ? true : false },
      el('summary', {}, '4. Release / Min Stay' + (lists.length ? ' (' + done.length + ' / ' + lists.reduce((n, x) => n + x.groups.length, 0) + ')' : '')),
      body));
  }

  function callTop(kind, args) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const onMsg = (ev) => {
        if (!ev.data || ev.data.__jqr !== 'restr-res' || ev.data.id !== id) return;
        window.removeEventListener('message', onMsg);
        clearTimeout(timer);
        resolve(ev.data);
      };
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, error: 'Takvim sayfası yanıt vermedi. Sayfayı (F5) yenileyip tekrar deneyin.' });
      }, 25000);
      window.addEventListener('message', onMsg);
      window.parent.postMessage({ __jqr: 'restr-req', id, kind, args }, location.origin);
    });
  }

  async function restrFill(k, tag, ini, fin, value) {
    if (restrBusy) return;
    if (upd && upd.blocked) { restrMessage = { type: 'err', text: 'Güncelleme gerekli — bu sürüm kullanılamıyor.' }; render(); return; }
    const start = contractStart();
    restrBusy = true;
    restrMessage = { type: 'warn', text: k.title + ' penceresi açılıyor…' };
    render();
    const r = await callTop(k.key, { ini, fin, value, open: start });
    restrBusy = false;
    if (!r.ok) {
      restrMessage = { type: 'err', text: r.error };
    } else {
      const rb = r.readback || {};
      let text = k.title + ' ' + value + ' gece, ' + ini + ' – ' + fin + ', tüm odalar yazıldı' +
        (r.opened ? ' (pencere ' + r.opened + ' hücresinden açıldı)' : '') + '.\n' +
        'Açılan pencerede kontrol edip "Add and close"a basın.';
      let bad = false;
      if (k.key === 'release') {
        bad = rb.ini !== ini || rb.fin !== fin || String(rb.value) !== String(value);
        if (bad) text += '\n\nPencerede görünen: ' + rb.ini + ' – ' + rb.fin + ', ' + rb.value + '. Farklıysa elle düzeltin.';
      } else {
        bad = String(rb.value) !== String(value);
        if (bad) text += '\n\nPencerede görünen değer: ' + rb.value + '. Farklıysa elle düzeltin.';
      }
      if (r.warn && r.warn.length) text += '\n\n' + r.warn.join('\n');
      restrMessage = { type: bad || (r.warn && r.warn.length) ? 'warn' : 'ok', text };
      const list = restrDone().filter((x) => x !== tag);
      list.push(tag);
      state.restrDone[planKey()] = list;
      await save(['restrDone']);
    }
    render();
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
          const parsed = JQR.parseSheet(s.rows);
          if (parsed.blocks.length) sheets.push({ name: s.name, parsed });
          else errors.push(s.name + ': oda bloğu bulunamadı');
        } catch (e) {
          errors.push(s.name + ': ' + e.message);
        }
      });
      if (!sheets.length) throw new Error('Fiyat tablosu okunamadı.\n' + errors.join('\n'));
      state.plan = { fileName: f.name, sheets, sheetIdx: 0, loadedAt: Date.now() };
      state.ui.period = null;
      await save(['plan', 'ui']);
      message = { type: 'ok', text: 'Excel okundu: ' + sheets[0].parsed.periods.length + ' dönem, ' + sheets[0].parsed.blocks.length + ' oda bloğu.' };
    } catch (e) {
      message = /context invalidated/i.test(e.message)
        ? { type: 'err', text: 'Eklenti güncellendiği için bu sayfanın bağlantısı koptu. Sayfayı F5 ile yenileyip Excel\'i tekrar seçin.' }
        : { type: 'err', text: 'Excel okunamadı: ' + e.message };
      // Eski Excel'in planı kullanılmaya devam etmesin
      state.plan = null;
      try { await save(['plan']); } catch (_) {}
    }
    render();
  }

  function setDates(ranges) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const onMsg = (ev) => {
        if (ev.source !== window || !ev.data || ev.data.__jqr !== 'res' || ev.data.id !== id) return;
        window.removeEventListener('message', onMsg);
        clearTimeout(timer);
        resolve(ev.data);
      };
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        // Yedek yol: tarih listesini doğrudan yaz.
        const lf = document.getElementById('_ctl0_data_holder_multiFechas1_lFechas');
        lf.value = ranges.map(([a, b]) => '&' + a + '-' + b).join('');
        resolve({ ok: true, fallback: true, lFechas: lf.value });
      }, 2000);
      window.addEventListener('message', onMsg);
      window.postMessage({ __jqr: 'req', id, ranges }, location.origin);
    });
  }

  function setValue(input, text) {
    input.value = text;
    ['input', 'change', 'blur'].forEach((t) => input.dispatchEvent(new Event(t, { bubbles: true })));
  }

  function mark(input, color, title) {
    input.style.outline = '2px solid ' + color;
    input.style.outlineOffset = '0';
    input.title = title;
    input.dataset.jqr = '1';
  }

  function clearMarks() {
    document.querySelectorAll('input[data-jqr]').forEach((i) => {
      i.style.outline = '';
      i.removeAttribute('title');
      delete i.dataset.jqr;
    });
  }

  async function fill(onlyBlocks) {
    if (upd && upd.blocked) return { ok: false, error: 'Güncelleme gerekli — bu sürüm kullanılamıyor.' };
    const sheet = currentSheet();
    if (!sheet) return { ok: false, error: 'Excel yüklenmemiş.' };
    const parsed = sheet.parsed;
    const pIdx = state.ui.period || 0;
    const period = parsed.periods[pIdx];
    const y = state.settings.year;
    // Tarihleri bugüne göre kırp: geçmişte kalan dönem yüklenmez, başlangıç bugünden başlar.
    const eff = JQR.effRange(period.start, period.end, y);
    if (!eff) {
      message = { type: 'warn', text: 'Bu dönem bugünden önce bittiği için atlandı (geçmiş tarih yüklenmez).' };
      render();
      return { ok: false, error: message.text, skipped: 'past' };
    }
    const ini = JQR.formatDate(eff.start, '');
    const fin = JQR.formatDate(eff.end, '');
    const warnings = [];
    if (eff.clamped) warnings.push('Dönem başlangıcı geçmişte olduğu için bugünden (' + ini + ') başlatıldı.');

    // Kontrat tarih sınırı
    const minV = (document.getElementById('_ctl0_data_holder_multiFechas1_minFecha') || {}).value;
    const maxV = (document.getElementById('_ctl0_data_holder_multiFechas1_maxFecha') || {}).value;
    const iso = (s) => s.split('/').reverse().join('-');
    if (minV && maxV && (iso(ini) < minV || iso(fin) > maxV)) {
      message = {
        type: 'err',
        text: 'Dönem ' + ini + ' – ' + fin + ' kontrat tarihlerinin dışında (' +
          minV.split('-').reverse().join('/') + ' – ' + maxV.split('-').reverse().join('/') + ').\n' +
          'Yıl ayarını kontrol edin. Hiçbir şey doldurulmadı.',
      };
      render();
      return { ok: false, error: message.text };
    }
    const fixed = document.getElementById('_ctl0_data_holder_tipoTarifa_0');
    if (fixed && !fixed.checked) warnings.push('"Fixed Rate Pricing" seçili değil, önce onu seçin.');

    const dr = await setDates([[ini, fin]]);
    if (!dr.ok) {
      message = { type: 'err', text: 'Tarih eklenemedi: ' + (dr.error || 'bilinmeyen hata') + '\nHiçbir şey doldurulmadı.' };
      render();
      return { ok: false, error: message.text };
    }

    const reg = chosenRegime();
    const map = mapping();
    const onlySet = Array.isArray(onlyBlocks) ? new Set(onlyBlocks) : null;

    // ÖNEMLİ (Juniper davranışı): üstteki "Rooms" listesinde İŞARETLİ her oda için rate
    // oluşturulur/güncellenir ("for each room you mark, an exclusive rate will be created").
    // İşaretli ama boş bırakılan odanın mevcut fiyatı SİLİNİR. Bu yüzden yalnızca dolduracağımız
    // odaları işaretli bırakır, dolmayacak odaların (Excel karşılığı olmayan VEYA kullanıcının
    // seçmediği odalar) işaretini kaldırırız — böylece o odalar bu kayda hiç girmez, fiyatı korunur.
    rooms.forEach((room) => {
      const bi = map[room.id].block;
      const write = bi !== null && (!onlySet || onlySet.has(bi));
      if (room.checkbox.checked !== write) room.checkbox.click();
    });

    // Oda bazlı fiyat kutularını görünür yap (yalnız işaretli/görünür odalarınki tıklanır)
    document.querySelectorAll('input[id^="_ctl0_data_holder_mantPrecios1_botP_"]').forEach((b) => {
      if (b.style.display !== 'none' && b.offsetParent !== null) b.click();
    });

    clearMarks();
    let written = 0;
    let missing = 0;
    const roomIds = [];
    const roomNames = {};
    const skipped = [];
    const deselected = [];
    const suspicious = [];
    rooms.forEach((room) => {
      const rf = (fields[room.id] || {})[reg];
      if (!rf) return;
      const bi = map[room.id].block;
      if (bi === null) { skipped.push(room.name); return; }
      // Oda seçimi: seçili olmayan bloğa eşleşen odaya hiç dokunma (yukarıda işareti kaldırıldı).
      if (onlySet && !onlySet.has(bi)) { deselected.push(room.name); return; }
      const vals = JQR.valuesFor(room, parsed.blocks[bi], pIdx, Object.keys(rf), bands);
      const adu = vals[''] && vals[''].value;
      Object.entries(vals).forEach(([prefix, v]) => {
        const input = rf[prefix];
        const lbl = JQR.fieldLabel(prefix);
        if (v.value === null) {
          setValue(input, '');
          mark(input, '#ef6c00', lbl + ': boş bırakıldı — ' + v.src);
          missing++;
        } else {
          setValue(input, JQR.formatPrice(v.value, state.settings.dec));
          if (!roomIds.includes(room.id)) { roomIds.push(room.id); roomNames[room.id] = room.name; }
          mark(input, '#2e7d32', lbl + ' = ' + v.value + ' — ' + parsed.blocks[bi].name + ' / ' + v.src);
          written++;
          if (/^N[A-Z]\d$/.test(prefix) && adu != null && v.value > adu) {
            suspicious.push(room.name + ' — ' + lbl + ' = ' + v.value + ' (yetişkin kişi başı ' + adu + ')');
            mark(input, '#c62828', lbl + ' = ' + v.value + ' — ÇOCUK FİYATI YETİŞKİNDEN YÜKSEK, Excel\'i kontrol edin — ' + v.src);
          }
        }
      });
    });

    const list = (state.filled[planKey()] = state.filled[planKey()] || []);
    if (!list.includes(pIdx)) list.push(pIdx);
    await save(['filled']);

    let text = 'Dönem ' + (pIdx + 1) + ': ' + ini + ' – ' + fin + ' eklendi.\n' +
      written + ' kutu dolduruldu (yeşil)' + (missing ? ', ' + missing + ' kutu boş bırakıldı (turuncu)' : '') + '.';
    if (dr.fallback) warnings.push('Tarih listesi ekranda görünmeyebilir ama forma yazıldı. Tarih kısmını kontrol edin.');
    if (suspicious.length) warnings.push('Çocuk fiyatı yetişkin kişi başı fiyattan yüksek çıkan kutular (kırmızı). Excel formülünü kontrol edin:\n• ' + suspicious.join('\n• '));
    if (skipped.length) warnings.push('Excel karşılığı olmadığı için dokunulmayan odalar:\n• ' + skipped.join('\n• '));
    if (warnings.length) text += '\n\n' + warnings.join('\n\n');
    text += '\n\nKutunun üzerine gelince değerin Excel\'de nereden alındığı görünür.';
    message = { type: warnings.length || missing ? 'warn' : 'ok', text };
    render();
    return { ok: true, ini, fin, written, missing, skipped, deselected, suspicious, warnings, roomIds, roomNames, fallback: !!dr.fallback };
  }

  // ---------- Otomatik mod (takvim sayfasındaki yönetici panelden gelen komutlar) ----------
  let ready = false;
  window.addEventListener('message', async (ev) => {
    const d = ev.data;
    if (!d || d.__jqr !== 'auto' || ev.source !== window.parent || ev.origin !== location.origin) return;
    const reply = (o) => window.parent.postMessage({ __jqr: 'auto-res', id: d.id, ...o }, location.origin);
    if (d.cmd === 'ping') return reply({ ok: ready });
    if (d.cmd === 'fill') {
      if (!ready) return reply({ ok: false, error: 'Fiyat paneli henüz hazır değil.' });
      try {
        // Yönetici panel Excel'i yeni yüklemiş olabilir: kayıtlı planı tazele.
        const s = await store.get(['jqr_plan', 'jqr_settings']);
        if (s.jqr_plan) state.plan = s.jqr_plan;
        if (s.jqr_settings) state.settings = Object.assign(state.settings, s.jqr_settings);
        state.ui.period = d.period;
        state.ui.planKey = planKey();
        const r = await fill(d.onlyBlocks);
        reply(r || { ok: false, error: 'Doldurulamadı.' });
      } catch (e) {
        reply({ ok: false, error: String(e && e.message ? e.message : e) });
      }
    }
  });

  // Kontrat tarih sınırlarını yönetici panel için sakla (Release/Min Stay penceresini kontrat başlangıcından açmak için).
  (function () {
    const minV = (document.getElementById('_ctl0_data_holder_multiFechas1_minFecha') || {}).value;
    const maxV = (document.getElementById('_ctl0_data_holder_multiFechas1_maxFecha') || {}).value;
    if (!minV) return;
    store.get('jqr_bounds').then((s) => {
      const b = s.jqr_bounds || {};
      b[contractKey.toLowerCase()] = { min: minV, max: maxV };
      store.set({ jqr_bounds: b });
    });
  })();

  // ---------- Başlat ----------
  store.get(['jqr_plan', 'jqr_settings', 'jqr_filled', 'jqr_overrides', 'jqr_restrDone', 'jqr_ui']).then((s) => {
    if (s.jqr_plan && s.jqr_plan.sheets.every((x) => x.parsed && x.parsed.version === JQR.PARSER_VERSION)) state.plan = s.jqr_plan;
    else if (s.jqr_plan) message = { type: 'warn', text: 'Bot güncellendi. Excel dosyasını bir kez daha seçin.' };
    if (s.jqr_settings) state.settings = Object.assign(state.settings, s.jqr_settings);
    if (s.jqr_filled) state.filled = s.jqr_filled;
    if (s.jqr_overrides) state.overrides = s.jqr_overrides;
    if (s.jqr_restrDone) state.restrDone = s.jqr_restrDone;
    if (s.jqr_ui) state.ui = Object.assign(state.ui, s.jqr_ui, { period: null });
    render();
    ready = true;
    JQRLic.machineId().then((m) => { machineCode = m; }).catch(() => {});
    refreshLic(false);
    JQRLic.updateInfo().then((u) => { upd = u; if (u && (u.update || u.blocked)) render(); }).catch(() => {});
  });
})();
