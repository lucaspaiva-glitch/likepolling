// /services: Pocket Bot checkout wiring. The product is not on Gumroad yet, so the
// constant stays empty and the call to action shows "Launching on Gumroad" with no link.
// When the product is published, paste its Gumroad URL here and the button goes live.
(function () {
  'use strict';
  const POCKET_BOT_GUMROAD_URL = '';
  window.LP_POCKET_BOT_URL = POCKET_BOT_GUMROAD_URL;

  const cta = document.getElementById('pb-cta');
  if (!cta || !POCKET_BOT_GUMROAD_URL) return;
  const T = (s) => (window.LP_I18N && window.LP_I18N.t(s)) || s;
  const link = document.createElement('a');
  link.className = 'btn';
  link.id = 'pb-cta';
  link.href = `${POCKET_BOT_GUMROAD_URL}${POCKET_BOT_GUMROAD_URL.includes('?') ? '&' : '?'}utm_source=lp_services`;
  link.textContent = T('Buy Pocket Bot');
  cta.replaceWith(link);
  document.addEventListener('lp:lang', () => { link.textContent = T('Buy Pocket Bot'); });
})();
