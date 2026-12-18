// Takvim sayfasının kendi dünyasında çalışır: açık olan "Release/cut-off dates" penceresini
// ExtJS bileşenleri üzerinden doldurur (Add'e kullanıcı basar).
(function () {
  if (window.__jqrRestrPage) return;
  window.__jqrRestrPage = true;

  function parseDmy(s) {
    const m = String(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
  }
  function visible(el) {
    return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  }
  function fire(el) {
    ['input', 'change', 'blur'].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true })));
  }
  function cmp(id) {
    return window.Ext && window.Ext.getCmp ? window.Ext.getCmp(id) : null;
  }
  function setText(id, value, asDate) {
    const c = cmp(id);
    const el = document.getElementById(id);
    if (c && typeof c.setValue === 'function') {
      c.setValue(asDate ? parseDmy(value) : value);
      if (c.fireEvent) c.fireEvent('change', c, c.getValue());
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

  function fillRelease({ ini, fin, value }) {
    const rel = document.getElementById('campoRelease');
    if (!rel || !visible(rel)) {
      throw new Error('Release penceresi açık değil. Takvimde kontratın ilk günündeki "Release/cut-off" hücresine tıklayın, pencere açılınca tekrar deneyin.');
    }
    const warn = [];
    if (!setText('0ini1', ini, true)) throw new Error('"Start Date" kutusu bulunamadı.');
    if (!setText('0fin1', fin, true)) throw new Error('"End Date" kutusu bulunamadı.');
    if (document.getElementById('0ini2')) warn.push('Pencerede birden fazla tarih satırı var; sadece ilk satır dolduruldu. Fazla satırları "Delete" ile silin.');

    // Haftanın tüm günleri
    ['0l1', '0m1', '0x1', '0j1', '0v1', '0s1', '0d1'].forEach((id) => setCheck(id, true));

    // Tüm odalar
    setCheck('todas', true);
    const box = document.getElementById('fHabs');
    let rooms = 0;
    if (box) {
      box.querySelectorAll('input[type=checkbox]').forEach((cb) => {
        if (cb.id === 'todas') return;
        rooms++;
        if (!cb.checked) setCheck(cb.id, true);
      });
    }

    setText('campoRelease', String(value), false);

    const read = (id) => (document.getElementById(id) || {}).value;
    return {
      warn,
      rooms,
      readback: { ini: read('0ini1'), fin: read('0fin1'), value: read('campoRelease') },
    };
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__jqr !== 'restr-req') return;
    const { id, kind, args } = ev.data;
    let res;
    try {
      if (kind === 'release') res = { ok: true, ...fillRelease(args) };
      else res = { ok: false, error: 'Bilinmeyen işlem: ' + kind };
    } catch (e) {
      res = { ok: false, error: String(e && e.message ? e.message : e) };
    }
    window.postMessage({ __jqr: 'restr-res', id, ...res }, location.origin);
  });
})();
