/* ПОСОЛОСОП × AMWAPOSOL — загрузка: состояние с сервера (или seed-снимок), затем интерфейс. */
(function () {
  'use strict';
  (async () => {
    try { await window.RR.getSite(); }
    catch (e) { /* seed-фолбэк уже подставлен в core.js */ }
    if (window.DualInit) window.DualInit();
    // прямой переход по ссылке вида #/music — открыть нужные окна
    const h = (location.hash || '').replace(/^#\/?/, '');
    if (h && window.RR.Modal.reconcile) { try { window.RR.Modal.reconcile(); } catch (e) { /* ignore */ } }
  })();
})();
