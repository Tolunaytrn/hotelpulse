// Lisans / izin denetimi. İzole dünyada (chrome.* erişimi olan) çalışır.
// Tabloya hiç dokunmaz; arka plan servis çalışanı üzerinden edge function'a sorar.
(function () {
  const GRACE = 48 * 3600 * 1000; // sunucuya ulaşılamazsa, son "aktif" sonucu bu süre geçerli
  const FRESH = 60 * 60 * 1000;   // bu süreden yeni bir kontrol varsa tekrar sormaya gerek yok

  async function machineId() {
    const s = await chrome.storage.local.get(['jqr_machine']);
    if (s.jqr_machine) return s.jqr_machine;
    const id = 'm-' + (crypto.randomUUID ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2));
    await chrome.storage.local.set({ jqr_machine: id });
    return id;
  }

  function ask(action, extra) {
    return new Promise((resolve) => {
      let done = false;
      const to = setTimeout(() => { if (!done) { done = true; resolve({ ok: false, net: true }); } }, 15000);
      try {
        chrome.runtime.sendMessage(Object.assign({ __jqrlic: true, action }, extra || {}), (res) => {
          if (done) return;
          done = true; clearTimeout(to);
          if (chrome.runtime.lastError || !res) resolve({ ok: false, net: true });
          else resolve(res);
        });
      } catch (e) { if (!done) { done = true; clearTimeout(to); resolve({ ok: false, net: true }); } }
    });
  }

  async function callServer(action, label) {
    const machine = await machineId();
    return ask(action, { machine, label });
  }

  async function cached() {
    const s = await chrome.storage.local.get(['jqr_lic']);
    return s.jqr_lic || null;
  }

  // Dönüş: { status, label, expires_at, offline }
  // status: 'active' | 'pending' | 'banned' | 'expired' | 'none' | 'offline'
  async function check(force) {
    const now = Date.now();
    const c = await cached();
    if (!force && c && (now - (c.at || 0)) < FRESH) return Object.assign({}, c, { offline: false });

    const r = await callServer('check');
    if (r && r.ok && r.status) {
      const rec = { status: r.status, label: r.label || (c && c.label) || '', expires_at: r.expires_at || null, at: now };
      await chrome.storage.local.set({ jqr_lic: rec });
      return Object.assign({}, rec, { offline: false });
    }
    // Sunucuya ulaşılamadı: son "aktif" sonucu süresi dolmadıysa kabul et.
    if (c && c.status === 'active' && (now - (c.at || 0)) < GRACE) {
      if (c.expires_at && new Date(c.expires_at).getTime() < now) return { status: 'expired', label: c.label, expires_at: c.expires_at, offline: true };
      return { status: 'active', label: c.label, expires_at: c.expires_at, offline: true };
    }
    return { status: 'offline', offline: true };
  }

  async function register(label) {
    const r = await callServer('register', label);
    if (r && r.ok && r.status) {
      await chrome.storage.local.set({ jqr_lic: { status: r.status, label: r.label || label || '', expires_at: r.expires_at || null, at: Date.now() } });
      return r;
    }
    return r || { ok: false, net: true };
  }

  // Sürüm karşılaştırma: "1.9.10" > "1.9.2"
  function cmpVer(a, b) {
    const pa = String(a || '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  // Güncelleme bilgisi: { update, installed, latest, url, notes }
  async function updateInfo() {
    let installed = '';
    try { installed = chrome.runtime.getManifest().version; } catch (e) { /* yok */ }
    const r = await ask('version');
    if (!r || !r.ok || !r.version) return { update: false, installed, blocked: false };
    const min = r.min_version || '';
    // Zorunlu güncelleme: sunucudaki minimum sürüm, kurulu sürümden yeniyse bu sürüm kilitlenir.
    const blocked = !!installed && !!min && cmpVer(min, installed) > 0;
    return { update: cmpVer(r.version, installed) > 0, installed, latest: r.version, url: r.url || '', notes: r.notes || '', min, blocked };
  }

  window.JQRLic = { check, register, machineId, updateInfo };
})();
