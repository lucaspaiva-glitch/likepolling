// /services and the homepage share this checkout URL: this script replaces the
// inert services CTA and exposes the URL for the Newsstand's two Pocket Bot links.
(function () {
  'use strict';
  const POCKET_BOT_GUMROAD_URL = 'https://lucaspoll.gumroad.com/l/pocket-bot';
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
