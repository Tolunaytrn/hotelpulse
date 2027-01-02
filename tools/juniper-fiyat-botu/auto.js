// Takvim sayfasına (Accommodation search) "Otomatik mod" panelini ekler.
// Excel'i analiz eder; sırayla tüm dönemlerin fiyatlarını (Quick Rates Upload → doldur → Save changes),
// sonra Min Stay ve Release'i (pencereyi aç → doldur → Add and close) girer, en sonda Confirm'e basar.
(function () {
  const JQR = window.JQR;
  if (!document.querySelector('script[src*="tabs_release"]')) return; // takvim sayfası değil
  if (window.__jqrAutoLoaded) return;
  window.__jqrAutoLoaded = true;

  const store = chrome.storage.local;
  const params = new URLSearchParams(location.search);
  const contractKey = ((params.get('alojamiento') || '') + ':' + (params.get('idcco') || params.get('idCCo') || '')).toLowerCase();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let state = {
    plan: null,
    settings: { year: '', dec: ',' },
    bounds: {},
    aopt: { prices: true, minStay: true, maxStay: true, release: true, offers: false, check: false, autoConfirm: false, every: 3, v: 2, sel: {}, rsel: {}, osel: {} },
    arun: null, // { planKey, steps, idx, log:[], status }
    aui: { open: true },
  };
  let running = false;
  let stopReq = false;
  let waitingCheck = null; // resolve fonksiyonu
  let message = null;
  let lic = null;        // { status, label, expires_at, offline } — JQRLic.check sonucu
  let licBusy = false;   // izin iste / yeniden kontrol sürerken
  let machineCode = '';  // cihaz kimliği (gösterim için)
  let upd = null;        // { update, installed, latest, url, notes } — güncelleme bildirimi

  async function refreshLic(force) {
    try { lic = await JQRLic.check(force); } catch (e) { lic = { status: 'offline' }; }
    render();
    return lic;
  }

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
    if (!p) return '';
    let k = p.fileName + '@' + (p.loadedAt || 0) + '#' + (p.sheetIdx || 0);
    if (p.kind === 'bedbank') k += '~' + (p.hotel || selectedHotel() || '');
    return k;
  }

  // ---------- Bedbank (çok otelli indirim maili) ----------
  function isBedbank() { const sh = sheet(); return !!(sh && sh.format === 'bedbank'); }
  function bedbankActions() { const sh = sheet(); return (sh && sh.bedbank && sh.bedbank.actions) ? sh.bedbank.actions : []; }
  function bedbankHotels() { const sh = sheet(); return (sh && sh.bedbank && sh.bedbank.hotels) ? sh.bedbank.hotels : []; }
  // Juniper'da açık olan kontratın otel adı (sayfadaki gizli input).
  function openHotelName() {
    for (const id of ['nombreAlo', 'nombreAlo-inputEl']) {
      const e = document.getElementById(id);
      if (e && e.value && String(e.value).trim()) return String(e.value).trim();
    }
    return '';
  }
  function hotelScore(a, b) {
    const ta = new Set(JQR.tokens(a)); const tb = JQR.tokens(b);
    if (!ta.size || !tb.length) return 0;
    let inter = 0; const seen = new Set();
    tb.forEach((t) => { if (ta.has(t) && !seen.has(t)) { inter++; seen.add(t); } });
    const uni = new Set([...ta, ...tb]).size;
    return uni ? inter / uni : 0;
  }
  function matchHotel(open, hotels) {
    if (!open) return null;
    let best = null, bestS = 0;
    hotels.forEach((h) => { const s = hotelScore(open, h); if (s > bestS) { bestS = s; best = h; } });
    return bestS >= 0.3 ? best : null;
  }
  // Kullanıcı seçtiyse o; yoksa açık otele göre eşleş; yoksa dosyada tek otel varsa o.
  function selectedHotel() {
    const hotels = bedbankHotels();
    if (!hotels.length) return null;
    const p = state.plan;
    if (p && p.hotel && hotels.indexOf(p.hotel) >= 0) return p.hotel;
    const m = matchHotel(openHotelName(), hotels);
    if (m) return m;
    return hotels.length === 1 ? hotels[0] : null;
  }
  function contractStart() {
    const b = state.bounds[contractKey];
    const m = b && String(b.min).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? +m[3] + '/' + +m[2] + '/' + m[1] : '';
  }

  // ---------- Adımlar ----------
  const KIND_TITLE = { release: 'Release', minStay: 'Min Stay', maxStay: 'Max Stay' };
  // Excel'deki değerler; Excel'de yoksa paneldeki "Excel'de yoksa" değeri tüm dönemlere uygulanır.
  function manualVal(k) {
    const d = state.plan && state.plan.def;
    const n = d ? parseInt(d[k], 10) : NaN;
    return isNaN(n) || n < 0 ? null : n;
  }
  function restrGroupsEff(sh, k) {
    const g = JQR.restrGroups(sh, k);
    if (g.length) return g;
    const v = manualVal(k);
    if (v === null) return [];
    return JQR.restrGroups({ periods: sh.periods, restr: { [k]: sh.periods.map(() => v) } }, k);
  }
  function excelHas(sh, k) { return JQR.restrGroups(sh, k).length > 0; }

  // ---------- Dönem seçimi: sadece işaretli dönemler işlenir ----------
  // Kayıt: state.aopt.sel[planKey] = seçili dönem indeksleri. Kayıt yoksa → hepsi seçili.
  function selIdxArr() {
    const sh = sheet();
    if (!sh) return [];
    const stored = state.aopt.sel && state.aopt.sel[planKey()];
    if (!stored) return sh.periods.map((_, i) => i);
    return stored.filter((i) => i >= 0 && i < sh.periods.length);
  }
  function selSet() { return new Set(selIdxArr()); }
  function setSel(arr) {
    const pk = planKey();
    if (!pk) return;
    state.aopt.sel = state.aopt.sel || {};
    state.aopt.sel[pk] = Array.from(new Set(arr)).sort((a, b) => a - b);
    state.arun = null; // seçim değişti → kayıtlı adımlar geçersiz
    save(['aopt', 'arun']);
    render();
  }
  function togglePeriod(i, on) {
    const s = selSet();
    if (on) s.add(i); else s.delete(i);
    setSel(Array.from(s));
  }

  // Oda seçimi: state.aopt.rsel[planKey] = seçili Excel blok indeksleri. Kayıt yoksa → hepsi.
  // Seçim Juniper odası ekranda gösterilir ama arkada Excel bloğuna göre tutulur; bot yalnızca
  // seçili bloğa eşleşen Juniper odalarını doldurur, diğerlerine dokunmaz.
  function rselIdxArr() {
    const sh = sheet();
    if (!sh) return [];
    const stored = state.aopt.rsel && state.aopt.rsel[planKey()];
    if (!stored) return sh.blocks.map((_, i) => i);
    return stored.filter((i) => i >= 0 && i < sh.blocks.length);
  }
  function rselSet() { return new Set(rselIdxArr()); }
  function setRsel(arr) {
    const pk = planKey();
    if (!pk) return;
    state.aopt.rsel = state.aopt.rsel || {};
    state.aopt.rsel[pk] = Array.from(new Set(arr)).sort((a, b) => a - b);
    state.arun = null; // seçim değişti → kayıtlı adımlar geçersiz
    save(['aopt', 'arun']);
    render();
  }
  function toggleRoom(i, on) {
    const s = rselSet();
    if (on) s.add(i); else s.delete(i);
    setRsel(Array.from(s));
  }

  // İndirim seçimi: state.aopt.osel[planKey] = seçili Early Booking indeksleri. Kayıt yoksa → hepsi.
  function offerList() {
    const sh = sheet();
    if (!sh) return [];
    if (sh.format === 'bedbank') {
      const hotel = selectedHotel();
      if (!hotel) return [];
      return bedbankActions().filter((a) => a.hotel === hotel);
    }
    return sh.offers || [];
  }
  function oselIdxArr() {
    const ofs = offerList();
    const stored = state.aopt.osel && state.aopt.osel[planKey()];
    if (!stored) return ofs.map((_, i) => i);
    return stored.filter((i) => i >= 0 && i < ofs.length);
  }
  function oselSet() { return new Set(oselIdxArr()); }
  function setOsel(arr) {
    const pk = planKey(); if (!pk) return;
    state.aopt.osel = state.aopt.osel || {};
    state.aopt.osel[pk] = Array.from(new Set(arr)).sort((a, b) => a - b);
    state.arun = null;
    save(['aopt', 'arun']); render();
  }
  function toggleOffer(i, on) { const s = oselSet(); if (on) s.add(i); else s.delete(i); setOsel(Array.from(s)); }
  // Seçili olmayan dönemleri çıkarılmış sheet kopyası (kısıt gruplaması için).
  function filteredSheet(sh, sel) {
    if (!sh || sel.size >= sh.periods.length) return sh;
    const toD = (p) => Date.UTC(p.y, p.m - 1, p.d);
    const idx = sh.periods.map((_, i) => i).filter((i) => sel.has(i));
    const fsh = { periods: idx.map((i) => sh.periods[i]), restr: {}, restrRanges: {} };
    if (sh.restr) ['minStay', 'maxStay', 'release'].forEach((k) => { if (sh.restr[k]) fsh.restr[k] = idx.map((i) => sh.restr[k][i]); });
    if (sh.restrRanges) {
      const spans = fsh.periods;
      const ov = (g) => spans.some((p) => toD(g.end) >= toD(p.start) && toD(g.start) <= toD(p.end));
      ['minStay', 'maxStay', 'release'].forEach((k) => { const rr = sh.restrRanges[k]; if (rr) { const f = rr.filter(ov); if (f.length) fsh.restrRanges[k] = f; } });
    }
    return fsh;
  }

  function buildSteps() {
    const sh = sheet();
    const y = state.settings.year;
    const o = state.aopt;
    const sel = selSet();
    const fsh = filteredSheet(sh, sel);
    // Oda seçimi: hepsi seçiliyse onlyBlocks=null (tüm odalar); değilse seçili blok indeksleri.
    const rsel = rselSet();
    const onlyBlocks = rsel.size >= sh.blocks.length ? null : Array.from(rsel).sort((a, b) => a - b);
    const steps = [];
    // onlyBlocks boş dizi ise hiç oda seçili değil → fiyat adımı üretme (kullanıcı hiç oda seçmemiş).
    if (o.prices && !(onlyBlocks && onlyBlocks.length === 0)) {
      sh.periods.forEach((p, i) => {
        if (!sel.has(i)) return; // seçilmeyen dönemi atla
        const eff = JQR.effRange(p.start, p.end, y);
        if (!eff) return; // tamamen geçmişte kalan dönemi atla
        steps.push({
          type: 'price', period: i, onlyBlocks: onlyBlocks,
          label: 'Fiyat ' + (i + 1) + '/' + sh.periods.length + ': ' + JQR.formatDate(eff.start, '') + ' – ' + JQR.formatDate(eff.end, '') + (eff.clamped ? ' (bugünden)' : ''),
        });
      });
    }
    ['minStay', 'maxStay', 'release'].forEach((k) => {
      if (!o[k]) return;
      restrGroupsEff(fsh, k).forEach((g) => {
        const eff = JQR.effRange(g.start, g.end, y);
        if (!eff) return;
        const ini = JQR.formatDate(eff.start, '');
        const fin = JQR.formatDate(eff.end, '');
        steps.push({ type: 'restr', kind: k, ini, fin, value: g.value, label: KIND_TITLE[k] + ' ' + g.value + ' gece: ' + ini + ' – ' + fin });
      });
    });
    // Early Booking indirimleri (fiyat ve kısıtlardan sonra, Confirm'den önce).
    // Bedbank modunda indirimler işin kendisidir → o.offers kapalı olsa da üretilir.
    if ((o.offers || isBedbank()) && offerList().length) {
      const osel = oselSet();
      const t = JQR.todayParts();
      const iso = (p) => p.y * 10000 + p.m * 100 + p.d;
      const ti = iso(t);
      const yOv = (p) => (y ? { d: p.d, m: p.m, y: parseInt(y, 10) } : p);
      // O otelin tüm indirim oda-tipleri: bir Juniper odası bunların EN YAKININA atanır.
      // Böylece "Standard Sea View" indirimi, Juniper'da Standard/Single/Triple Standard Sea
      // View diye bölünmüşse hepsine girer; ama ayrı bir "Single ..." satırı varsa ona gider.
      const roomTypes = Array.from(new Set(offerList().map((o2) => o2.roomType).filter(Boolean)));
      offerList().forEach((ofr, i) => {
        if (!osel.has(i)) return;
        const accS = yOv(ofr.accomStart), accE = yOv(ofr.accomEnd);
        if (iso(accE) < ti) return; // konaklama tamamen geçmişte → anlamsız
        const accomIni = JQR.formatDate(accS, '');
        const accomFin = JQR.formatDate(accE, '');
        const bookIni = ofr.bookStart ? JQR.formatDate(ofr.bookStart, '') : '';
        const bookFin = ofr.bookEnd ? JQR.formatDate(ofr.bookEnd, '') : '';
        const name = '%' + ofr.pct;
        const room = ofr.roomType || '';
        steps.push({
          type: 'offer', pct: ofr.pct, name, accomIni, accomFin, bookIni, bookFin, room,
          allRooms: room ? roomTypes : [],
          label: 'İndirim ' + name + (room ? ' [' + room + ']' : '') + ': konaklama ' + accomIni.slice(0, 5) + '–' + accomFin.slice(0, 5) +
            ', satış ' + (bookIni ? bookIni.slice(0, 5) : '?') + '–' + (bookFin ? bookFin.slice(0, 5) : '?'),
        });
      });
    }
    // Confirm yalnız "Bot Confirm'e bassın" açıkken eklenir. Kapalıyken bot
    // hiç Confirm'e basmaz → ana sayfa yenilenmez → iş tek seferde biter, kullanıcı
    // en sonda elle Confirm'e basar.
    if (steps.length && state.aopt.autoConfirm) steps.push({ type: 'confirm', label: 'Confirm' });
    return steps;
  }

  // ---------- Sayfa ile haberleşme ----------
  function callMain(kind, args, timeout) {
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
        resolve({ ok: false, error: 'Sayfa yanıt vermedi.' });
      }, timeout || 30000);
      window.addEventListener('message', onMsg);
      window.postMessage({ __jqr: 'restr-req', id, kind, args: args || {} }, location.origin);
    });
  }
  function qrFrame() {
    return Array.from(document.querySelectorAll('iframe')).find((f) => /tarifaLibre\.aspx/i.test(f.src || '') && (f.offsetWidth || f.offsetHeight)) || null;
  }
  function callQr(frame, cmd, extra, timeout) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const onMsg = (ev) => {
        if (ev.source !== frame.contentWindow || !ev.data || ev.data.__jqr !== 'auto-res' || ev.data.id !== id) return;
        window.removeEventListener('message', onMsg);
        clearTimeout(t);
        resolve(ev.data);
      };
      const t = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, error: 'timeout' });
      }, timeout || 3000);
      window.addEventListener('message', onMsg);
      frame.contentWindow.postMessage({ __jqr: 'auto', id, cmd, ...(extra || {}) }, location.origin);
    });
  }
  function click(el) {
    ['mousedown', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
  }
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    for (;;) {
      if (stopReq) throw new Error('Durduruldu.');
      let v = null;
      try { v = await fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(300);
    }
  }
  function fail(text) {
    throw new Error(text);
  }
  async function pending() {
    const r = await callMain('state');
    return r.ok ? r.pending : -1;
  }
  // Açık mesaj kutusu varsa: hata ise dur, değilse OK'a bas.
  async function closeMsg(context) {
    const r = await callMain('state');
    const m = r.ok && r.msg;
    if (!m || !m.buttons.length) return null;
    if (m.error) {
      await callMain('msgOk');
      fail(context + ': ' + m.text);
    }
    await callMain('msgOk');
    return m.text;
  }

  // ---------- Adım çalıştırıcılar ----------
  async function openQr() {
    let frame = qrFrame();
    if (!frame) {
      const btn = document.querySelector('#tarifasRapidas button');
      if (!btn) fail('"Quick Rates Upload" düğmesi bulunamadı. Takvimde Search yapılmış olmalı.');
      click(btn);
    }
    let blockMsg = null;
    const ready = await waitFor(async () => {
      const f = qrFrame();
      if (!f) {
        // Pencere yerine bir uyarı çıktıysa (ör. çok fazla bekleyen değişiklik) bekleme.
        const st = await callMain('state');
        if (st.ok && st.msg && st.msg.buttons.length) { blockMsg = st.msg; return true; }
        return null;
      }
      const p = await callQr(f, 'ping', null, 1000);
      return p.ok ? f : null;
    }, 90000);
    if (blockMsg) return { blockMsg };
    if (!ready) fail('Quick Rates Upload penceresi açılmadı.');
    return { frame: ready };
  }

  async function stepPrice(step, isFirst) {
    await closeMsg('Önceki mesaj');
    let o = await openQr();
    if (o.blockMsg) {
      // Juniper bekleyen değişiklik sınırına ulaşıldığını söylüyorsa: önce Confirm, sonra tekrar dene.
      log('  Juniper uyarısı: ' + o.blockMsg.text);
      await callMain('msgOk');
      if ((await pending()) > 0) {
        log('  Önce bekleyen işlemler onaylanıyor…');
        await stepConfirm();
        o = await openQr();
      }
      if (o.blockMsg) { await callMain('msgOk'); fail('Quick Rates açılamadı: ' + o.blockMsg.text); }
    }
    let frame = o.frame;

    const r = await callQr(frame, 'fill', { period: step.period, onlyBlocks: step.onlyBlocks }, 60000);
    if (!r.ok) fail(r.error === 'timeout' ? 'Fiyatlar doldurulamadı (yanıt yok).' : r.error);
    let info = r.written + ' kutu yazıldı';
    if (r.missing) info += ', ' + r.missing + ' boş';
    if (r.deselected && r.deselected.length) info += ', ' + r.deselected.length + ' oda atlandı';
    if (r.skipped && r.skipped.length) info += ', eşleşmeyen oda: ' + r.skipped.length;
    if (r.suspicious && r.suspicious.length) info += ', şüpheli: ' + r.suspicious.length;
    if (r.fallback) info += ' (yedek yol)';
    step.note = info; // "✓" satırında gösterilir (ayrı satır kalabalığı olmasın)
    if (r.written === 0) fail('Hiç fiyat yazılmadı. Oda eşleştirmesini Quick Rates panelinden kontrol edin.');
    step.rooms = r.roomIds || [];
    state.roomNames = Object.assign(state.roomNames || {}, r.roomNames || {});

    if (isFirst && state.aopt.check) {
      log('  Kontrol için durdu. Quick Rates penceresindeki kutuları kontrol edin, sonra "Devam et"e basın.');
      await new Promise((resolve) => { waitingCheck = resolve; render(); });
      waitingCheck = null;
      if (stopReq) fail('Durduruldu.');
      frame = qrFrame();
      if (!frame) fail('Quick Rates penceresi kapatılmış. "Kaldığı yerden devam" ile bu dönemi tekrar doldurun.');
    }

    const before = await pending();
    const saveBtn = frame.contentDocument.getElementById('_ctl0_data_holder_guardar');
    if (!saveBtn) fail('"Save changes" düğmesi bulunamadı.');
    saveBtn.click();
    const closed = await waitFor(() => !qrFrame(), 120000);
    if (!closed) fail('Save changes sonrası Quick Rates penceresi kapanmadı. Penceredeki uyarıyı kontrol edin.');
    await waitFor(async () => { const s = await callMain('state'); return s.ok && s.msg && s.msg.buttons.length; }, 15000);
    const txt = await closeMsg('Kayıt');
    // Juniper'ın genel "Action performed successfully" mesajını loglamayız (✓ zaten başarıyı
    // gösteriyor). Sadece olağan dışı bir metin varsa göster.
    if (txt && !/success|correct|performed|işlem.*gerçekle|başar/i.test(txt)) log('  ' + txt);
    const after = await waitFor(async () => { const n = await pending(); return n > before ? n : null; }, 15000);
    if (!after) fail('Kayıt bekleyen işlemlere eklenmedi (önce ' + before + ', sonra ' + (await pending()) + ').');
  }

  async function stepRestr(step) {
    await closeMsg('Önceki mesaj');
    const before = await pending();
    const r = await callMain(step.kind, { ini: step.ini, fin: step.fin, value: step.value, open: contractStart() }, 90000);
    if (!r.ok) fail(r.error);
    const rb = r.readback || {};
    if (String(rb.value) !== String(step.value)) fail('Pencerede görünen değer ' + rb.value + ', beklenen ' + step.value + '.');
    if (r.warn && r.warn.length) log('  ' + r.warn.join(' '));
    const c = await callMain('commit', { kind: step.kind === 'release' ? 'release' : 'restr' }, 45000);
    if (!c.ok) fail(c.error);
    await closeMsg(KIND_TITLE[step.kind]);
    const after = await waitFor(async () => { const n = await pending(); return n > before ? n : null; }, 15000);
    if (!after) fail(KIND_TITLE[step.kind] + ' bekleyen işlemlere eklenmedi.');
  }

  async function stepOffer(step) {
    await closeMsg('Önceki mesaj');
    const before = await pending();
    const r = await callMain('offer', {
      accomIni: step.accomIni, accomFin: step.accomFin,
      bookIni: step.bookIni, bookFin: step.bookFin,
      pct: step.pct, name: step.name, room: step.room || '', allRooms: step.allRooms || [], open: contractStart(),
    }, 90000);
    if (!r.ok) fail(r.error);
    // Oda bazlı indirimde Juniper odası eşleşmediyse: yanlış odaya/tüm odalara girmektense atla.
    if (r.roomSkip) {
      step.note = '⚠ ' + step.name + ' [' + (step.room || '') + '] atlandı — eşleşen Juniper odası yok, elle girin';
      log('  ' + step.note);
      if (r.seen && r.seen.length) log('    (Juniper odaları: ' + r.seen.join(' | ') + ')');
      return;
    }
    if (r.matched && r.matched.length) log('  Odalar: ' + r.matched.join(', '));
    const rb = r.readback || {};
    if (rb.disc != null && String(rb.disc).replace(/\s/g, '') !== String(step.pct)) {
      fail('Pencerede görünen indirim oranı ' + rb.disc + ', beklenen ' + step.pct + '.');
    }
    if (r.warn && r.warn.length) log('  ' + r.warn.join(' '));
    const c = await callMain('commit', { kind: 'offer' }, 45000);
    if (!c.ok) fail(c.error);
    await closeMsg('İndirim');
    const after = await waitFor(async () => { const n = await pending(); return n > before ? n : null; }, 15000);
    if (!after) fail('İndirim bekleyen işlemlere eklenmedi.');
    step.note = step.name + (step.bookIni ? ' (satış ' + step.bookIni.slice(0, 5) + '–' + step.bookFin.slice(0, 5) + ')' : '') + ' eklendi';
  }

  async function stepConfirm() {
    await closeMsg('Önceki mesaj');
    const r = await callMain('confirm', null, 250000);
    if (!r.ok) fail(r.error);
    if (r.skipped) log('  Bekleyen işlem yok.');
    else log('  ' + r.before + ' işlem onaylandı.' + (r.texts && r.texts.length ? ' ' + r.texts[r.texts.length - 1] : ''));
    await sleep(1500);
  }

  // Donma sonrası sayfa yenilendi: takvim yüklenince bekleyenleri onayla ve devam et.
  async function autoResume() {
    const run0 = state.arun;
    log('↻ Sayfa yenilendi, takvimin yüklenmesi bekleniyor…');
    render();
    const ok = await waitFor(async () => {
      const st = await callMain('state', null, 5000);
      return st.ok && document.querySelector('div[id^="ta_"]') && document.querySelector('#tarifasRapidas button');
    }, 180000);
    if (!ok) { run0.status = 'stopped'; log('✖ Takvim yüklenmedi. Sayfayı yenileyip "Kaldığı yerden devam"a basın.'); await save(['arun']); render(); return; }
    await sleep(2000);
    const st = await callMain('state', null, 5000);
    if (st.ok && st.pending > 0) {
      log('• Yenilemeden önce bekleyen ' + st.pending + ' işlem onaylanıyor');
      try { await stepConfirm(); log('  ✓ tamam'); } catch (e) { log('  ✖ ' + (e && e.message ? e.message : e)); }
    }
    run(true);
  }

  // ---------- Takvimden fiyat kontrolü ----------
  function daysOf(p0, p1) {
    const out = [];
    const d = new Date(Date.UTC(p0.y, p0.m - 1, p0.d));
    const end = Date.UTC(p1.y, p1.m - 1, p1.d);
    while (d.getTime() <= end && out.length < 800) {
      out.push({ d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear() });
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
  }
  function withYear(p) {
    const y = parseInt(state.settings.year, 10);
    return y ? { d: p.d, m: p.m, y } : p;
  }
  async function verifyPrices(run0) {
    // Confirm sonrası takvim yeniden yükleniyor: hücreler gelene kadar bekle.
    await sleep(2000);
    await waitFor(async () => {
      const st = await callMain('state');
      return st.ok && !st.msg && document.querySelector('div[id^="ta_"]');
    }, 90000);
    await sleep(1500);
    const sh = sheet();
    const rooms = new Set();
    run0.steps.forEach((x) => { if (x.type === 'price' && x.rooms) x.rooms.forEach((r) => rooms.add(String(r))); });
    // Takvimde hiç değeri görünmeyen oda yanlış alarm vermesin.
    const shown = [...rooms].filter((r) => Array.from(document.querySelectorAll('div[id^="ta_' + r + '_"]')).some((c) => c.textContent.trim()));
    const cell = (r, p) => document.getElementById('ta_' + r + '_' + p.d + '_' + p.m + '_' + p.y);
    const missing = [];
    let unchecked = 0;
    const covered = new Set();
    sh.periods.forEach((per, i) => {
      const effv = JQR.effRange(per.start, per.end, state.settings.year);
      if (!effv) return; // bugünden önce biten dönem kontrol edilmez
      const days = [];
      const byRoom = {};
      let checked = 0;
      daysOf(effv.start, effv.end).forEach((p) => {
        covered.add(p.d + '/' + p.m + '/' + p.y);
        let seen = 0;
        let filled = 0;
        const emptyRooms = [];
        shown.forEach((r) => {
          const c = cell(r, p);
          if (!c) return;
          // Allotment'ı olmayan günde Juniper fiyat göstermeyebilir: o oda-günü sayma.
          const cd = document.getElementById('cd_' + r + '_' + p.d + '_' + p.m + '_' + p.y);
          if (cd && !cd.textContent.trim()) return;
          seen++;
          if (c.textContent.trim()) filled++;
          else emptyRooms.push(r);
        });
        if (!seen) { unchecked++; return; }
        checked++;
        if (filled === 0) days.push(p.d + '/' + p.m);
        else emptyRooms.forEach((r) => { (byRoom[r] = byRoom[r] || []).push(p.d + '/' + p.m); });
      });
      if (days.length || Object.keys(byRoom).length) {
        const y = state.settings.year;
        const names = state.roomNames || {};
        const roomList = Object.entries(byRoom).map(([r, ds]) => (names[r] || 'Oda ' + r) + ' (' + ds.length + ' gün: ' + ds.slice(0, 3).join(', ') + (ds.length > 3 ? '…' : '') + ')');
        const parts = [];
        if (days.length) parts.push('tüm odalar boş: ' + days.length + ' gün (' + days.slice(0, 3).join(', ') + (days.length > 3 ? '…' : '') + ')');
        parts.push(...roomList);
        missing.push({ period: i, days, whole: days.length === checked, detail: parts.join('; '),
          label: 'Dönem ' + (i + 1) + ' (' + JQR.formatDate(effv.start, '') + ' – ' + JQR.formatDate(effv.end, '') + ')' });
      }
    });
    // Kontrat içinde Excel'de karşılığı olmayan günler (sadece bilgi)
    const gaps = [];
    const b = state.bounds[contractKey];
    const m0 = b && String(b.min).match(/^(\d{4})-(\d{2})-(\d{2})/);
    const m1 = b && String(b.max).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m0 && m1) {
      daysOf({ y: +m0[1], m: +m0[2], d: +m0[3] }, { y: +m1[1], m: +m1[2], d: +m1[3] }).forEach((p) => {
        if (!covered.has(p.d + '/' + p.m + '/' + p.y)) gaps.push(p.d + '/' + p.m);
      });
    }
    return { missing, unchecked, gaps: gaps.length > 20 ? gaps.slice(0, 20).concat(['… (' + gaps.length + ' gün)']) : gaps };
  }

  // ---------- Çalıştırma ----------
  // arun kaydını sık sık değil, en çok ~1.2 sn'de bir yaz (log satırı başına storage yazmak
  // büyük işlerde pahalı). Durdur/bitiş yollarında ayrıca doğrudan kaydedilir.
  let arunSaveT = null;
  function saveArunSoon() {
    if (arunSaveT) return;
    arunSaveT = setTimeout(() => { arunSaveT = null; save(['arun']); }, 1200);
  }
  function log(text) {
    if (!state.arun) return;
    state.arun.log.push(text);
    if (state.arun.log.length > 300) state.arun.log.splice(0, state.arun.log.length - 300);
    saveArunSoon();
    // ÖNEMLİ: her log satırında tüm paneli yeniden kurma (büyük Excel'de donmaya yol açıyordu).
    // Sadece log metnini ve ilerleme satırını yerinde güncelle; panel yoksa bir kez tam çiz.
    const lg = root.querySelector('.log');
    if (!lg) { render(); return; }
    lg.textContent = state.arun.log.join('\n');
    lg.scrollTop = lg.scrollHeight;
    const pr = root.querySelector('.prog');
    if (pr) pr.textContent = 'İlerleme: ' + Math.min(state.arun.idx, state.arun.steps.length) + ' / ' + state.arun.steps.length + ' adım';
  }

  async function run(resume) {
    if (running) return;
    const sh = sheet();
    if (!sh) return;
    // Zorunlu güncelleme: eski sürümle iş başlatılamaz.
    if (upd && upd.blocked) { message = { type: 'err', text: 'Güncelleme gerekli — bu sürüm kullanılamıyor.' }; cancelAutoStart(); render(); return; }
    // İş başlamadan önce lisansı tazele: onay kalkmış/banlanmışsa çalışmasın.
    lic = await refreshLic(true);
    if (!lic || lic.status !== 'active') {
      message = { type: 'err', text: 'Lisans aktif değil, işlem başlatılamaz.' };
      cancelAutoStart(); render(); return;
    }
    if (!resume || !state.arun || state.arun.planKey !== planKey()) {
      const steps = buildSteps();
      if (!steps.length) { message = { type: 'warn', text: 'Yapılacak adım yok.' }; render(); return; }
      state.arun = { planKey: planKey(), steps, idx: 0, log: [], status: 'running' };
    }
    running = true;
    stopReq = false;
    message = null;
    state.arun.status = 'running';
    render(); // çalışma düzenine geç (seçim kutuları gizlensin, Durdur/log görünsün)
    log('▶ Başladı (' + new Date().toLocaleTimeString() + ')');
    const run0 = state.arun;
    let firstPrice = !resume;
    try {
      while (run0.idx < run0.steps.length) {
        if (stopReq) fail('Durduruldu.');
        const step = run0.steps[run0.idx];
        log('• ' + step.label);
        if (step.type === 'price') { await stepPrice(step, firstPrice); firstPrice = false; }
        else if (step.type === 'restr') await stepRestr(step);
        else if (step.type === 'offer') await stepOffer(step);
        else if (step.type === 'confirm') await stepConfirm();
        log('  ✓ ' + (step.note || 'tamam'));
        run0.idx++;
        if (step.type === 'confirm') run0.safeIdx = run0.idx;
        run0.fails = 0;
        // Her N işlemde bir Confirm: bekleyen liste büyüyünce Juniper çok yavaşlıyor.
        if (step.type === 'confirm') run0.since = 0;
        else run0.since = (run0.since || 0) + 1;
        const every = parseInt(state.aopt.every, 10) || 0;
        const next = run0.steps[run0.idx];
        if (state.aopt.autoConfirm && every > 0 && run0.since >= every && next && next.type !== 'confirm') {
          log('• Ara Confirm (' + run0.since + ' işlem)');
          await stepConfirm();
          log('  ✓ tamam');
          run0.since = 0;
          run0.safeIdx = run0.idx;
        }
        await save(['arun']);
        await sleep(800); // Juniper'e nefes aldır
      }
      // Takvim kontrolü yalnız otomatik Confirm açıkken yapılır: onaylanmadan fiyat
      // takvimde görünmediği için, Confirm'i kullanıcı verecekse kontrol anlamsız olur.
      let report = null;
      if (state.aopt.autoConfirm) {
        for (;;) {
          if (!run0.steps.some((x) => x.type === 'price' && x.rooms && x.rooms.length)) break;
          log('• Takvimde fiyat kontrolü');
          report = await verifyPrices(run0);
          if (!report.missing.length) { log('  ✓ tüm günlerde fiyat var' + (report.unchecked ? ' (' + report.unchecked + ' gün takvimde görünmediği için kontrol edilemedi)' : '')); break; }
          report.missing.forEach((m) => log('  ✖ ' + m.label + ': ' + m.detail));
          const redo = report.missing;
          if ((run0.retry || 0) >= 1) break;
          run0.retry = 1;
          log('  Eksik ' + redo.length + ' dönem bir kez tekrar giriliyor (bir daha denenmez)…');
          redo.forEach((m) => run0.steps.push({ type: 'price', period: m.period, label: 'Tekrar ' + m.label }));
          run0.steps.push({ type: 'confirm', label: 'Confirm' });
          await save(['arun']);
          while (run0.idx < run0.steps.length) {
            if (stopReq) fail('Durduruldu.');
            const step = run0.steps[run0.idx];
            log('• ' + step.label);
            if (step.type === 'price') await stepPrice(step, false);
            else await stepConfirm();
            log('  ✓ tamam');
            run0.idx++;
            if (step.type === 'confirm') run0.safeIdx = run0.idx;
            await save(['arun']);
          }
        }
      }
      run0.status = 'done';
      const nPrice = run0.steps.filter((x) => x.type === 'price').length;
      if (!state.aopt.autoConfirm) {
        log('■ Bitti. ' + nPrice + ' dönem girildi — henüz ONAYLANMADI.');
        message = { type: 'ok', text: '✅ Bitti: ' + nPrice + ' dönemin fiyatları' +
          ((state.aopt.minStay || state.aopt.release || state.aopt.maxStay) ? ' (+ kısıtlar)' : '') + ' girildi.\n\n' +
          'Hiçbiri HENÜZ ONAYLANMADI — hepsi "Actions pending to confirm" listesinde bekliyor. ' +
          'Kontrol edip Juniper\'daki "Confirm" düğmesine basarak onaylayın.\n\n' +
          '(Bot bilerek Confirm\'e basmadı: böylece sayfa yenilenmedi ve iş tek seferde bitti.)' };
      } else if (report && report.missing.length) {
        log('■ Bitti, ama bazı günler hâlâ boş.');
        message = { type: 'err', text: 'Her şey girildi ve onaylandı, ancak takvimde şu yerler hâlâ fiyatsız (bir kez tekrar denendi):\n' +
          report.missing.map((m) => '• ' + m.label + ': ' + m.detail).join('\n') +
          '\n\nBu dönemleri Quick Rates penceresinden elle kontrol edin.' };
      } else {
        log('■ Hepsi bitti, onaylandı ve takvimden kontrol edildi.');
        message = { type: 'ok', text: 'Tüm adımlar tamamlandı, Confirm edildi ve takvimde her günün fiyatı kontrol edildi.' };
      }
      if (report && report.gaps.length) {
        message.text += '\n\nExcel\'de hiçbir döneme girmeyen kontrat günleri: ' + report.gaps.join(', ') + '. Bu günler için Excel\'de fiyat yok.';
      }
    } catch (e) {
      run0.status = 'stopped';
      let t = String(e && e.message ? e.message : e);
      // Otomatik sayfa yenileme kaldırıldı: hata alınca sayfa artık YENİLENMEZ, sadece
      // hata gösterilir (aksi halde yanlış sayfada iş hemen hata verip sayfayı sürekli
      // yeniliyordu). Gerçek donma olursa: F5 + "Kaldığı yerden devam".
      if (/context invalidated/i.test(t)) t = 'Eklenti güncellendiği için bu sayfanın bağlantısı koptu. Sayfayı F5 ile yenileyin, sonra "Kaldığı yerden devam"a basın.';
      log('✖ ' + t);
      message = { type: t === 'Durduruldu.' ? 'warn' : 'err', text: t + '\n\nSorunu giderip "Kaldığı yerden devam"a basabilirsiniz. Onaylanmamış işlemler "Actions pending to confirm" listesinde durur.' };
    }
    running = false;
    await save(['arun']);
    render();
  }

  // ---------- Panel ----------
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  document.body.appendChild(host);
  const css = `
    :host{all:initial}
    .box{font:12px/1.45 Segoe UI,Tahoma,Arial,sans-serif;color:#1d2433;background:#fff;border:1px solid #b9c3d3;
      border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.18);width:360px;max-height:90vh;overflow:auto}
    .hd{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#15428B;color:#fff;border-radius:8px 8px 0 0;
      cursor:pointer;user-select:none;position:sticky;top:0;z-index:1}
    .hd b{flex:1;font-size:13px}
    .hd .by{display:block;font-weight:400;font-size:10px;opacity:.85}
    .bd{padding:10px 12px;display:grid;gap:9px}
    .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    label{font-weight:600}
    input[type=text]{font:inherit;padding:3px 5px;border:1px solid #b9c3d3;border-radius:4px}
    .muted{color:#5b6475}
    .btn{font:inherit;font-weight:600;padding:6px 12px;border-radius:5px;border:1px solid #15428B;background:#15428B;color:#fff;cursor:pointer}
    .btn.sec{background:#fff;color:#15428B}
    .btn.red{background:#c62828;border-color:#c62828}
    .btn.green{background:#2e7d32;border-color:#2e7d32}
    .btn:disabled{opacity:.5;cursor:default}
    .msg{padding:8px;border-radius:5px;white-space:pre-wrap}
    .ok{background:#e8f5e9;border:1px solid #81c784}
    .warn{background:#fff3e0;border:1px solid #ffb74d}
    .err{background:#ffebee;border:1px solid #e57373}
    .sum{background:#f4f6fa;border-radius:5px;padding:6px 8px}
    .sum div{margin:1px 0}
    .log{font:11px/1.4 Consolas,monospace;background:#0f1729;color:#d6e2ff;border-radius:5px;padding:6px 8px;max-height:220px;overflow:auto;white-space:pre-wrap}
    .chk{display:flex;gap:6px;align-items:center;font-weight:400}
    .persel{background:#f4f6fa;border-radius:5px;padding:6px 8px}
    .perlist{display:grid;gap:2px;max-height:150px;overflow:auto;margin-top:4px}
    .perrow{display:flex;gap:6px;align-items:center;font-weight:400;cursor:pointer}
    .perrow.past{opacity:.5;cursor:default}
    .det{margin-top:3px}
    .det>summary{cursor:pointer;color:#15428B;font-weight:600;list-style:revert}
    .det[open]>summary{margin-bottom:2px}
    .btn.sm{padding:2px 8px;font-size:11px}
    .credit{text-align:right;font-size:10px;color:#5b6475;border-top:1px solid #e3e7ee;padding-top:6px}
    .sec{background:#f4f6fa;border-radius:5px}
    .sec-h{cursor:pointer;user-select:none;font-weight:600;color:#15428B;padding:6px 8px}
    .sec-b{padding:0 8px 8px}
    .sec-n{color:#5b6475;font-weight:400;font-size:11px}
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
  function opt(key, text) {
    return el('label', { class: 'chk' },
      el('input', { type: 'checkbox', checked: state.aopt[key], disabled: running,
        on: { change: (e) => { state.aopt[key] = e.target.checked; save(['aopt']); render(); } } }),
      text);
  }
  // Katlanır bölüm: başlığa tıklanınca açılır/kapanır (durum state.aui.sec'te saklanır).
  // Varsayılan KAPALI → panel sade kalır. note: başlık yanında küçük gri bilgi (ör. "5/8").
  function section(key, title, note, buildBody) {
    const open = !!(state.aui.sec && state.aui.sec[key]);
    const wrap = el('div', { class: 'sec' });
    wrap.append(el('div', { class: 'sec-h', on: { click: () => {
      state.aui.sec = state.aui.sec || {};
      state.aui.sec[key] = !open;
      save(['aui']); render();
    } } }, (open ? '▾ ' : '▸ ') + title, note ? el('span', { class: 'sec-n' }, '  ' + note) : null));
    if (open) {
      const b = el('div', { class: 'sec-b' });
      const body = buildBody();
      (Array.isArray(body) ? body : [body]).forEach((x) => { if (x) b.append(x); });
      wrap.append(b);
    }
    return wrap;
  }

  async function doRegister(label) {
    if (licBusy) return;
    licBusy = true; render();
    try { await JQRLic.register(label); } catch (e) { /* yoksay */ }
    await refreshLic(true);
    licBusy = false; render();
  }

  function renderLicense(bd) {
    if (licBusy) { bd.append(el('div', { class: 'msg ok' }, 'Lütfen bekleyin…')); bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan')); return; }
    const st = lic && lic.status;
    const recheck = el('button', { class: 'btn', on: { click: () => refreshLic(true) } }, 'Yeniden kontrol et');

    if (!lic) {
      bd.append(el('div', { class: 'msg ok' }, 'Lisans kontrol ediliyor…'));
    } else if (st === 'none') {
      let name = '';
      bd.append(
        el('div', { class: 'msg warn' }, 'Bu cihaz için henüz izin yok. Adınızı yazıp izin isteyin; yönetici onayından sonra çalışır.'),
        el('div', { class: 'row' },
          el('input', { type: 'text', placeholder: 'Adınız (ör. Tolunay)', style: 'flex:1', on: { input: (e) => { name = e.target.value; } } })),
        el('div', { class: 'row' },
          el('button', { class: 'btn green', on: { click: () => doRegister((name || '').trim()) } }, 'İzin iste')));
    } else if (st === 'pending') {
      bd.append(
        el('div', { class: 'msg warn' }, 'İzniniz yönetici onayı bekliyor' + (lic.label ? ' (' + lic.label + ')' : '') + '. Onaylanınca bu ekran kaybolur.'),
        el('div', { class: 'row' }, recheck));
    } else if (st === 'banned') {
      bd.append(el('div', { class: 'msg err' }, 'Bu cihazın erişimi kapatılmış. Lütfen yönetici ile görüşün.'), el('div', { class: 'row' }, recheck));
    } else if (st === 'expired') {
      bd.append(el('div', { class: 'msg err' }, 'Lisans süreniz dolmuş. Lütfen yönetici ile görüşün.'), el('div', { class: 'row' }, recheck));
    } else { // offline
      bd.append(el('div', { class: 'msg err' }, 'Lisans sunucusuna ulaşılamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.'), el('div', { class: 'row' }, recheck));
    }
    bd.append(el('div', { class: 'credit', style: 'opacity:.7' }, 'Cihaz kodu: ' + licCode()));
    bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan'));
  }

  function licCode() {
    return machineCode ? machineCode.slice(-6) : '…';
  }

  function render() {
    const logEl = root.querySelector('.log');
    const keepScroll = logEl && logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 4;
    // Panelin kaydırma konumunu koru: aksi halde bir kutucuğa tıklayınca (render yeniden
    // kurar) panel ve iç listeler en üste zıplıyordu. .box + data-sk'li iç listeler saklanır.
    const oldBox = root.querySelector('.box');
    const boxScroll = oldBox ? oldBox.scrollTop : 0;
    const subScroll = {};
    root.querySelectorAll('[data-sk]').forEach((e) => { subScroll[e.getAttribute('data-sk')] = e.scrollTop; });
    root.innerHTML = '';
    root.append(el('style', null, css));
    const box = el('div', { class: 'box' });
    root.append(box);
    setTimeout(() => {
      if (boxScroll) box.scrollTop = boxScroll;
      Object.keys(subScroll).forEach((k) => { const e = root.querySelector('[data-sk="' + k + '"]'); if (e) e.scrollTop = subScroll[k]; });
    }, 0);
    box.append(el('div', { class: 'hd', on: { click: () => { state.aui.open = !state.aui.open; save(['aui']); render(); } } },
      el('b', null, 'Juniper Otomatik Mod', el('span', { class: 'by' }, 'Made by Tolunay Turan')),
      el('span', null, running ? '⏳' : '', state.aui.open ? ' –' : ' +')));
    if (!state.aui.open) return;
    const bd = el('div', { class: 'bd' });
    box.append(bd);

    // Zorunlu güncelleme: eski sürüm devre dışı — otomasyonu tümden kilitle.
    if (upd && upd.blocked) {
      const b = el('div', { class: 'msg err' },
        el('b', null, '⛔ Güncelleme gerekli'),
        ' — bu sürüm (' + (upd.installed || '?') + ') artık kullanılamıyor. Gerekli en düşük sürüm: ' + upd.min + '.');
      if (upd.url) b.append(el('div', { class: 'row' }, el('a', { href: upd.url, target: '_blank', rel: 'noopener', style: 'color:#15428B;font-weight:700' }, 'Yeni sürümü indir')));
      else b.append(el('div', { class: 'muted', style: 'margin-top:3px' }, 'Yöneticiden yeni dosyayı iste.'));
      bd.append(b);
      bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan'));
      return;
    }

    // Güncelleme bildirimi: yeni sürüm varsa en üstte şerit (lisanstan bağımsız).
    if (upd && upd.update) {
      const b = el('div', { class: 'msg warn' },
        el('b', null, '🔔 Yeni sürüm ' + upd.latest + ' çıktı'), ' (sende ' + (upd.installed || '?') + '). ');
      if (upd.url) b.append(el('a', { href: upd.url, target: '_blank', rel: 'noopener', style: 'color:#15428B;font-weight:700' }, 'İndir'));
      else b.append(el('span', null, 'Yöneticiden yeni dosyayı iste.'));
      if (upd.notes) b.append(el('div', { class: 'muted', style: 'margin-top:3px' }, upd.notes));
      bd.append(b);
    }

    // Lisans kapısı: aktif değilse otomasyon arayüzü gösterilmez.
    if (!lic || lic.status !== 'active') { renderLicense(bd); return; }

    bd.append(el('div', { class: 'row' },
      el('label', null, 'Excel:'),
      el('input', { type: 'file', accept: '.xlsx,.xls', disabled: running, on: { change: (e) => { const f = e.target.files[0]; e.target.value = ''; loadExcel(f); } } })));
    const sh = sheet();
    if (!sh) {
      bd.append(el('div', { class: 'muted' }, 'Kontratın Excel dosyasını seçin.'));
      if (message) bd.append(el('div', { class: 'msg ' + message.type }, message.text));
      bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan'));
      return;
    }
    if (isBedbank()) { renderBedbank(bd); return; }
    const y = state.settings.year;
    bd.append(el('div', { class: 'row' },
      el('label', null, 'Yıl:'),
      el('input', { type: 'text', size: 6, placeholder: 'Excel\'deki', value: y, disabled: running,
        on: { change: (e) => { state.settings.year = e.target.value.replace(/\D/g, '').slice(0, 4); save(['settings']); if (autoTimer) scheduleAutoStart(); render(); } } }),
      el('span', { class: 'muted' }, 'Boş = Excel\'deki yıl')));

    // Analiz özeti
    const p0 = sh.periods[0];
    const pN = sh.periods[sh.periods.length - 1];
    const grp = (k) => restrGroupsEff(sh, k);
    const fmtG = (k) => grp(k).map((g) => g.value + ' (' + JQR.formatDate(g.start, y).slice(0, 5) + '–' + JQR.formatDate(g.end, y).slice(0, 5) + ')').join(', ');
    const cs = contractStart();
    // Üstte kısa özet; Min Stay / Release / kontrat başlangıcı detayları "Detay" altında katlanır.
    bd.append(el('div', { class: 'sum' },
      el('div', null, el('b', null, state.plan.fileName)),
      el('div', null, 'Fiyat: ' + sh.periods.length + ' dönem, ' + JQR.formatDate(p0.start, y) + ' – ' + JQR.formatDate(pN.end, y) + ', ' + sh.blocks.length + ' oda bloğu'),
      offerList().length ? el('div', null, 'İndirim: ' + offerList().length + ' Early Booking kademesi') : null,
      el('details', { class: 'det' },
        el('summary', null, 'Detay (Min Stay / Release / kontrat)'),
        grp('minStay').length ? el('div', null, 'Min Stay: ' + fmtG('minStay') + (excelHas(sh, 'minStay') ? '' : ' (elle)')) : el('div', { class: 'muted' }, 'Min Stay: Excel\'de yok'),
        grp('maxStay').length ? el('div', null, 'Max Stay: ' + fmtG('maxStay') + (excelHas(sh, 'maxStay') ? '' : ' (elle)')) : null,
        grp('release').length ? el('div', null, 'Release: ' + fmtG('release') + (excelHas(sh, 'release') ? '' : ' (elle)')) : el('div', { class: 'muted' }, 'Release: Excel\'de yok'),
        el('div', { class: 'muted' }, 'Kontrat başlangıcı: ' + (cs || 'bilinmiyor (Quick Rates bir kez açılınca öğrenilir)')))));

    // Seçim kutuları (dönem/oda/indirim) yalnız bot DURURKEN gösterilir. Çalışırken
    // gizlenir ki panel kısalsın; "Durdur" ve ilerleme/log her zaman görünür kalsın.
    if (!running) {
    // Dönem seçimi (katlanır). Varsayılan hepsi seçili; sadece işaretliler girilir.
    const selS = selSet();
    bd.append(section('per', 'Dönemler', selS.size + '/' + sh.periods.length, () => {
      const head = el('div', { class: 'row' },
        el('button', { class: 'btn sec sm', on: { click: () => setSel(sh.periods.map((_, i) => i)) } }, 'Tümü'),
        el('button', { class: 'btn sec sm', on: { click: () => setSel([]) } }, 'Hiçbiri'));
      const perList = el('div', { class: 'perlist', 'data-sk': 'per' });
      sh.periods.forEach((p, i) => {
        const eff = JQR.effRange(p.start, p.end, y);
        const past = !eff;
        const lab = 'D' + (i + 1) + ': ' + JQR.formatDate(p.start, y).slice(0, 5) + '–' + JQR.formatDate(p.end, y).slice(0, 5) +
          (past ? ' (geçmiş)' : (eff.clamped ? ' (bugünden)' : ''));
        perList.append(el('label', { class: 'perrow' + (past ? ' past' : '') },
          el('input', { type: 'checkbox', checked: selS.has(i), disabled: past,
            on: { change: (e) => togglePeriod(i, e.target.checked) } }),
          el('span', null, lab)));
      });
      return [head, perList];
    }));

    // Oda seçimi (katlanır). İşaretsiz odalara dokunulmaz.
    const rselS = rselSet();
    bd.append(section('room', 'Odalar', rselS.size + '/' + sh.blocks.length, () => {
      const head = el('div', { class: 'row' },
        el('button', { class: 'btn sec sm', on: { click: () => setRsel(sh.blocks.map((_, i) => i)) } }, 'Tümü'),
        el('button', { class: 'btn sec sm', on: { click: () => setRsel([]) } }, 'Hiçbiri'));
      const roomList = el('div', { class: 'perlist', 'data-sk': 'room' });
      sh.blocks.forEach((b, i) => {
        roomList.append(el('label', { class: 'perrow' },
          el('input', { type: 'checkbox', checked: rselS.has(i),
            on: { change: (e) => toggleRoom(i, e.target.checked) } }),
          el('span', null, b.name || ('Oda ' + (i + 1)))));
      });
      return [head, roomList, el('div', { class: 'muted' }, 'Excel oda adları; bot Juniper ile eşleştirir.')];
    }));

    // İndirim seçimi (katlanır) — Excel'de Early Booking tablosu varsa.
    if (offerList().length) {
      const oS = oselSet();
      bd.append(section('off', 'İndirimler', oS.size + '/' + offerList().length, () => {
        const head = el('div', { class: 'row' },
          el('button', { class: 'btn sec sm', on: { click: () => setOsel(offerList().map((_, i) => i)) } }, 'Tümü'),
          el('button', { class: 'btn sec sm', on: { click: () => setOsel([]) } }, 'Hiçbiri'));
        const offL = el('div', { class: 'perlist', 'data-sk': 'off' });
        offerList().forEach((ofr, i) => {
          const sd = (p) => (p ? JQR.formatDate(p, y).slice(0, 5) : '?');
          const lab = '%' + ofr.pct + '  kon. ' + sd(ofr.accomStart) + '–' + sd(ofr.accomEnd) + ' · satış ' + sd(ofr.bookStart) + '–' + sd(ofr.bookEnd);
          offL.append(el('label', { class: 'perrow' },
            el('input', { type: 'checkbox', checked: oS.has(i), on: { change: (e) => toggleOffer(i, e.target.checked) } }),
            el('span', null, lab)));
        });
        return [head, offL, el('div', { class: 'muted' }, 'Girmek için "Yapılacaklar"da İndirimler\'i açın.')];
      }));
    }
    } // if (!running) — seçim kutuları

    // Excel'de olmayan kısıtlar için elle değer (tüm Excel dönemlerine uygulanır)
    const missing = ['minStay', 'maxStay', 'release'].filter((k) => !excelHas(sh, k));
    if (missing.length) {
      const names = { minStay: 'Min Stay', maxStay: 'Max Stay', release: 'Release' };
      const defRow = el('div', { class: 'row' }, el('label', null, 'Excel\'de yok →'));
      missing.forEach((k) => {
        defRow.append(el('span', null, names[k] + ':'),
          el('input', { type: 'text', size: 2, value: (state.plan.def && state.plan.def[k]) || '', disabled: running,
            on: {
              focus: () => { if (autoTimer) { cancelAutoStart(); render(); root.querySelector('input[data-k="' + k + '"]')?.focus(); } },
              change: async (e) => {
                state.plan.def = state.plan.def || {};
                state.plan.def[k] = e.target.value.replace(/\D/g, '').slice(0, 3);
                state.arun = null;
                await save(['plan', 'arun']);
                render();
              },
            }, 'data-k': k }));
      });
      bd.append(defRow, el('div', { class: 'muted' }, 'Gece/gün sayısını yazın; tüm Excel dönemlerine (' + JQR.formatDate(p0.start, y).slice(0, 5) + '–' + JQR.formatDate(pN.end, y).slice(0, 5) + ') girilir. Boş = girilmez.'));
    }

    if (!running) {
      const on = [];
      if (state.aopt.prices) on.push('Fiyat');
      if (state.aopt.minStay) on.push('Min');
      if (grp('maxStay').length && state.aopt.maxStay) on.push('Max');
      if (state.aopt.release) on.push('Release');
      if (offerList().length && state.aopt.offers) on.push('İndirim');
      if (state.aopt.autoConfirm) on.push('Confirm');
      bd.append(section('todo', 'Yapılacaklar', on.join(', ') || 'seç', () => [
        opt('prices', '1) Fiyatlar'),
        opt('minStay', '2) Min Stay'),
        grp('maxStay').length ? opt('maxStay', '   Max Stay') : null,
        opt('release', '3) Release'),
        offerList().length ? opt('offers', '4) İndirimler (Early Booking)') : null,
        opt('autoConfirm', '5) Confirm\'e BOT bassın (kapalı önerilir)'),
        state.aopt.autoConfirm ? el('div', { class: 'row' },
          el('span', null, '   Her'),
          el('input', { type: 'text', size: 2, value: String(state.aopt.every),
            on: { change: (e) => { const n = parseInt(e.target.value, 10); state.aopt.every = n > 0 ? n : 0; save(['aopt']); render(); } } }),
          el('span', null, 'işlemde bir Confirm (0 = sonda)')) : el('div', { class: 'muted' }, '   Confirm kapalı: sonunda sen basarsın.'),
        opt('check', 'İlk dönemde durup kontrol ettir'),
      ]));
    }

    renderRunControls(bd, keepScroll);
  }

  // Başlat/Durdur/Devam düğmeleri + ilerleme + log (fiyat ve bedbank modları ortak).
  function renderRunControls(bd, keepScroll) {
    const ar = state.arun && state.arun.planKey === planKey() ? state.arun : null;
    const canResume = ar && ar.status !== 'done' && ar.idx < ar.steps.length && !running;
    const btns = el('div', { class: 'row' });
    if (running) {
      if (waitingCheck) btns.append(el('button', { class: 'btn green', on: { click: () => waitingCheck && waitingCheck() } }, 'Devam et (kaydet ve hepsini yap)'));
      btns.append(el('button', { class: 'btn red', on: { click: () => { stopReq = true; if (waitingCheck) waitingCheck(); render(); } } }, stopReq ? 'Durduruluyor…' : 'Durdur'));
    } else if (canResume) {
      // Yarıda kalmış iş varsa önce "devam" (kazara baştan başlatmayı önler).
      btns.append(el('button', { class: 'btn', on: { click: () => run(true) } }, 'Kaldığı yerden devam (' + (ar.idx + 1) + '/' + ar.steps.length + ')'));
      btns.append(el('button', { class: 'btn sec', on: { click: () => { cancelAutoStart(); run(false); } } }, 'Baştan başlat'));
    } else {
      btns.append(el('button', { class: 'btn', on: { click: () => { cancelAutoStart(); run(false); } } }, 'Başlat'));
    }
    bd.append(btns);
    if (autoTimer) {
      bd.append(el('div', { class: 'msg ok' }, 'Bot ' + autoLeft + ' saniye içinde kendiliğinden başlıyor: fiyatlar, Min Stay, Release ve Confirm. ',
        el('button', { class: 'btn sec', on: { click: () => { cancelAutoStart(); message = { type: 'warn', text: 'Otomatik başlatma iptal edildi. "Başlat" ile elle başlatabilirsiniz.' }; render(); } } }, 'İptal')));
    }
    if (running && waitingCheck) {
      bd.append(el('div', { class: 'msg warn' }, 'İlk dönem dolduruldu, henüz kaydedilmedi. Quick Rates penceresindeki kutuları ve oda eşleştirmesini kontrol edin. Düzeltme yaparsanız "Devam et"e basın; bot kaydedip kalan her şeyi yapar.'));
    }
    if (message) bd.append(el('div', { class: 'msg ' + message.type }, message.text));
    if (ar) {
      bd.append(el('div', { class: 'muted prog' }, 'İlerleme: ' + Math.min(ar.idx, ar.steps.length) + ' / ' + ar.steps.length + ' adım'));
      const lg = el('div', { class: 'log' }, ar.log.join('\n'));
      bd.append(lg);
      if (keepScroll !== false) setTimeout(() => { lg.scrollTop = lg.scrollHeight; }, 0);
    }
    bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan'));
  }

  // Bedbank modu arayüzü: otel seç → o otelin indirimleri → Başlat (fiyat akışından ayrı).
  function renderBedbank(bd) {
    const logEl = root.querySelector('.log');
    const keepScroll = logEl && logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 4;
    const hotels = bedbankHotels();
    const acts = bedbankActions();
    const open = openHotelName();
    const hotel = selectedHotel();

    bd.append(el('div', { class: 'sum' },
      el('div', null, el('b', null, state.plan.fileName)),
      el('div', null, '📋 Bedbank indirim listesi: ' + acts.length + ' aksiyon, ' + hotels.length + ' otel'),
      el('div', { class: 'muted' }, 'Juniper\'da açık otel: ' + (open || 'okunamadı') + (hotel ? ' → eşleşen: ' + hotel : ''))));

    // Otel seçici: sayıları ile birlikte. Varsayılan: açık otele eşleşen.
    const count = {};
    acts.forEach((a) => { count[a.hotel] = (count[a.hotel] || 0) + 1; });
    const sel = el('select', { disabled: running, style: 'max-width:260px',
      on: { change: (e) => { state.plan.hotel = e.target.value || null; state.arun = null; save(['plan', 'arun']); render(); } } });
    sel.append(el('option', { value: '' }, '— Otel seçin —'));
    hotels.forEach((h) => {
      const o = el('option', { value: h }, h + ' (' + count[h] + ')');
      if (h === hotel) o.selected = true;
      sel.append(o);
    });
    bd.append(el('div', { class: 'row' }, el('label', null, 'Otel:'), sel));

    if (!hotel) {
      bd.append(el('div', { class: 'msg warn' }, 'Önce bu listeden, Juniper\'da açık olan oteli seçin. Botun gireceği indirimler o otele aittir.'));
      if (message) bd.append(el('div', { class: 'msg ' + message.type }, message.text));
      bd.append(el('div', { class: 'credit' }, 'Made by Tolunay Turan'));
      return;
    }

    // İndirim listesi (seçili otel). Oda bazlı olanlar [oda] etiketiyle gösterilir.
    const list = offerList();
    const nRoom = list.filter((a) => a.roomType).length;
    if (!running) {
      const oS = oselSet();
      bd.append(section('off', 'İndirimler', oS.size + '/' + list.length + (nRoom ? ' · ' + nRoom + ' oda bazlı' : ''), () => {
        const head = el('div', { class: 'row' },
          el('button', { class: 'btn sec sm', on: { click: () => setOsel(list.map((_, i) => i)) } }, 'Tümü'),
          el('button', { class: 'btn sec sm', on: { click: () => setOsel([]) } }, 'Hiçbiri'));
        const offL = el('div', { class: 'perlist', 'data-sk': 'off' });
        list.forEach((ofr, i) => {
          const sd = (p) => (p ? JQR.formatDate(p, '').slice(0, 5) : '?');
          const lab = '%' + ofr.pct + (ofr.roomType ? ' [' + ofr.roomType + ']' : '') +
            '  kon. ' + sd(ofr.accomStart) + '–' + sd(ofr.accomEnd) + ' · satış ' + sd(ofr.bookStart) + '–' + sd(ofr.bookEnd);
          offL.append(el('label', { class: 'perrow' },
            el('input', { type: 'checkbox', checked: oS.has(i), on: { change: (e) => toggleOffer(i, e.target.checked) } }),
            el('span', null, lab)));
        });
        const note = nRoom
          ? 'Oda bazlı olanlarda bot odayı eşleştirir; eşleşmezse atlar (elle girin).'
          : 'Oda = All, kişi başı; isim/% = oran.';
        return [head, offL, el('div', { class: 'muted' }, note)];
      }));

      bd.append(section('todo', 'Yapılacaklar', state.aopt.autoConfirm ? 'İndirim, Confirm' : 'İndirim', () => [
        el('div', { class: 'muted' }, 'İndirimler (Early Booking) girilir.'),
        opt('autoConfirm', 'Confirm\'e BOT bassın (kapalı önerilir)'),
      ]));
    }

    renderRunControls(bd, keepScroll);
  }

  // Excel seçilince birkaç saniye sonra kendiliğinden başlar (iptal edilebilir).
  let autoTimer = null;
  let autoLeft = 0;
  function cancelAutoStart() {
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = null;
    autoLeft = 0;
  }
  function scheduleAutoStart() {
    cancelAutoStart();
    if (running || !buildSteps().length) return;
    const sh0 = sheet();
    // Excel'de Release/Min Stay yoksa elle yazmak için daha uzun süre tanı
    autoLeft = sh0 && (!excelHas(sh0, 'minStay') || !excelHas(sh0, 'release')) ? 15 : 5;
    autoTimer = setInterval(() => {
      autoLeft--;
      if (autoLeft <= 0) { cancelAutoStart(); run(false); return; }
      render();
    }, 1000);
  }

  async function loadExcel(f) {
    if (!f) return;
    message = null;
    try {
      const wb = await JQR.readXlsx(await f.arrayBuffer());

      // Bedbank "aksiyon" indirim maili mi? (çok otelli, her satır bir erken rez. indirimi)
      let bbActions = [];
      wb.sheets.forEach((s) => { try { bbActions = bbActions.concat(JQR.parseBedbank(s.rows) || []); } catch (e) { /* değil */ } });
      if (bbActions.length) {
        const hotels = [];
        bbActions.forEach((a) => { if (hotels.indexOf(a.hotel) < 0) hotels.push(a.hotel); });
        const parsed = {
          version: JQR.PARSER_VERSION, format: 'bedbank',
          periods: [], blocks: [], restr: {},
          bedbank: { actions: bbActions, hotels },
        };
        state.plan = { fileName: f.name, kind: 'bedbank', sheets: [{ name: wb.sheets[0].name || 'Bedbank', parsed }], sheetIdx: 0, loadedAt: Date.now() };
        state.arun = null;
        await save(['plan', 'arun']);
        const open = openHotelName();
        const m = matchHotel(open, hotels);
        message = {
          type: 'ok',
          text: 'Bedbank indirim listesi yüklendi: ' + f.name + ' — ' + bbActions.length + ' aksiyon, ' + hotels.length + ' otel.' +
            (m ? ' Açık otel: ' + m + '.' : (open ? ' Açık otel (' + open + ') listede eşleşmedi — oteli seçin.' : ' Oteli seçin.')),
        };
        render();
        return;
      }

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
      state.arun = null; // yeni Excel = yeni iş; eski ilerleme kullanılmaz
      await save(['plan', 'arun']);
      const p0 = sheets[0].parsed;
      message = { type: 'ok', text: 'Yeni Excel yüklendi: ' + f.name + ' — ' + p0.periods.length + ' dönem, ' + p0.blocks.length + ' oda' + (p0.format === 'table' ? ' (tablo formatı)' : '') + '. Dönemleri seçip "Başlat"a basın.' };
    } catch (e) {
      message = /context invalidated/i.test(e.message)
        ? { type: 'err', text: 'Eklenti güncellendiği için bu sayfanın bağlantısı koptu. Sayfayı F5 ile yenileyip Excel\'i tekrar seçin.' }
        : { type: 'err', text: 'Excel okunamadı: ' + e.message };
      // Eski Excel'in planı kullanılmaya devam etmesin
      state.plan = null;
      state.arun = null;
      cancelAutoStart();
      try { await save(['plan', 'arun']); } catch (_) {}
    }
    render();
  }

  // ---------- Başlat ----------
  function load(s) {
    if (s.jqr_plan !== undefined) {
      if (s.jqr_plan && s.jqr_plan.sheets.every((x) => x.parsed && x.parsed.version === JQR.PARSER_VERSION)) state.plan = s.jqr_plan;
      else if (s.jqr_plan) { state.plan = null; message = { type: 'warn', text: 'Bot güncellendi. Excel dosyasını bir kez daha seçin.' }; }
    }
    if (s.jqr_settings) state.settings = Object.assign(state.settings, s.jqr_settings);
    if (s.jqr_bounds) state.bounds = s.jqr_bounds;
    if (s.jqr_aopt) {
      const v2 = s.jqr_aopt.v === 2;
      state.aopt = Object.assign(state.aopt, s.jqr_aopt);
      if (!v2) { state.aopt.check = false; state.aopt.v = 2; save(['aopt']); }
    }
    if (s.jqr_arun && !running) state.arun = s.jqr_arun;
    if (s.jqr_aui) state.aui = Object.assign(state.aui, s.jqr_aui);
  }
  store.get(['jqr_plan', 'jqr_settings', 'jqr_bounds', 'jqr_aopt', 'jqr_arun', 'jqr_aui']).then(async (s) => {
    load(s);
    if (state.arun && state.arun.status === 'running') state.arun.status = 'stopped'; // sayfa yenilendi
    // Temiz başla: sürdürülecek bir iş yoksa (hiç yok ya da bitmiş) önceki Excel panelde kalmasın.
    if (!state.arun || state.arun.status === 'done') { state.plan = null; state.arun = null; try { save(['plan', 'arun']); } catch (_) {} }
    render();
    try { machineCode = await JQRLic.machineId(); } catch (e) { /* yoksay */ }
    await refreshLic(false);
    // Güncelleme bildirimi: en son sürümü sor, yenisi varsa şerit göster.
    try { upd = await JQRLic.updateInfo(); if (upd && (upd.update || upd.blocked)) render(); } catch (e) { /* yoksay */ }
    // Sayfa açılışında otomatik devam/yenileme YOK: takılı kalan "reload" durumu
    // durdurulur. Kullanıcı hazır olunca "Kaldığı yerden devam"a basar.
    if (state.arun && state.arun.status === 'reload') {
      state.arun.status = 'stopped';
      save(['arun']);
    }
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    const s = {};
    (running ? ['jqr_bounds'] : ['jqr_plan', 'jqr_settings', 'jqr_bounds']).forEach((k) => { if (ch[k]) s[k] = ch[k].newValue; });
    if (!Object.keys(s).length) return;
    load(s);
    render();
  });
})();
