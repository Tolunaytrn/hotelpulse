// Arka plan servis çalışanı: lisans sorgularını Supabase edge function'a iletir.
// (İçerik betikleri CORS yüzünden doğrudan çağıramayabilir; buradan güvenle çağrılır.)
const JQR_EP = 'https://zyzdbnaekyovbtsoqtcy.supabase.co/functions/v1/ext-license';
const JQR_KEY = 'sb_publishable_RrBkqzxYrjOvehfn8mdk-w_GYIzraUC';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.__jqrlic) return;
  fetch(JQR_EP, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apikey': JQR_KEY, 'Authorization': 'Bearer ' + JQR_KEY },
    body: JSON.stringify({ action: msg.action, machineId: msg.machine, label: msg.label }),
  })
    .then((r) => r.json())
    .then((j) => sendResponse(j))
    .catch((e) => sendResponse({ ok: false, net: true, error: String(e && e.message ? e.message : e) }));
  return true; // yanıt eşzamansız
});
