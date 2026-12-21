// Arka plan servis çalışanı: lisans sorgularını Supabase'e (güvenli RPC) iletir.
// İçerik betikleri CORS yüzünden doğrudan çağıramayabilir; buradan güvenle çağrılır.
// ext_license_rpc SECURITY DEFINER'dır: tabloyu açmadan sadece 'check'/'register' yapar.
const JQR_SB = 'https://zyzdbnaekyovbtsoqtcy.supabase.co';
const JQR_KEY = 'sb_publishable_RrBkqzxYrjOvehfn8mdk-w_GYIzraUC';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.__jqrlic) return;
  // Güncelleme kontrolü: en son sürüm + indirme linki (ext_version, anon okur).
  if (msg.action === 'version') {
    fetch(JQR_SB + '/rest/v1/rpc/ext_version', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': JQR_KEY, 'Authorization': 'Bearer ' + JQR_KEY },
      body: '{}',
    })
      .then((r) => r.json())
      .then((j) => sendResponse(Object.assign({ ok: true }, j || {})))
      .catch((e) => sendResponse({ ok: false, net: true, error: String(e && e.message ? e.message : e) }));
    return true;
  }
  fetch(JQR_SB + '/rest/v1/rpc/ext_license_rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apikey': JQR_KEY, 'Authorization': 'Bearer ' + JQR_KEY },
    body: JSON.stringify({ p_action: msg.action, p_machine: msg.machine, p_label: msg.label }),
  })
    .then((r) => r.json())
    .then((j) => sendResponse(j))
    .catch((e) => sendResponse({ ok: false, net: true, error: String(e && e.message ? e.message : e) }));
  return true; // yanıt eşzamansız
});
