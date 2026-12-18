// Sayfanın kendi dünyasında çalışır: Juniper'in tarih ekleme fonksiyonlarını çağırır.
(function () {
  const P = '_ctl0_data_holder_multiFechas1_';
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__jqr !== 'req') return;
    const { id, ranges } = ev.data;
    const reply = (ok, error) => {
      const lf = document.getElementById(P + 'lFechas');
      window.postMessage({ __jqr: 'res', id, ok, error, lFechas: lf ? lf.value : null }, location.origin);
    };
    try {
      const lf = document.getElementById(P + 'lFechas');
      if (!lf) return reply(false, 'Tarih alanı bulunamadı.');
      if (typeof window[P + 'borrarFechas'] === 'function') window[P + 'borrarFechas']();
      else lf.value = '';
      for (const [ini, fin] of ranges) {
        if (typeof window[P + 'anyadirFechaExplicito'] === 'function') window[P + 'anyadirFechaExplicito'](ini, fin);
        else lf.value += '&' + ini + '-' + fin;
      }
      try {
        if (typeof window[P + 'actualizarVisualizacionFechas'] === 'function') window[P + 'actualizarVisualizacionFechas']();
      } catch (e) {
        /* tarih listesi kayda girdi, sadece ekrandaki gösterim yenilenemedi */
      }
      // Haftanın tüm günleri işaretli olsun (biri kapalıysa o günler atlanır).
      ['l1', 'm1', 'x1', 'j1', 'v1', 's1', 'd1'].forEach((id) => {
        const c = window.Ext && window.Ext.getCmp ? window.Ext.getCmp(id) : null;
        const el = document.getElementById(id);
        if (c && typeof c.setValue === 'function') { if (!c.checked) c.setValue(true); }
        else if (el && !el.checked) el.checked = true;
      });
      reply(true);
    } catch (e) {
      reply(false, String(e && e.message ? e.message : e));
    }
  });
})();
