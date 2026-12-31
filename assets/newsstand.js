(function () {
  'use strict';
  const buyUrl = window.LP_POCKET_BOT_URL;
  if (buyUrl) {
    document.querySelectorAll('[data-pb-buy]').forEach((link) => {
      link.href = `${buyUrl}${buyUrl.includes('?') ? '&' : '?'}utm_source=lp_${link.dataset.pbBuy}`;
    });
  }

  const figures = [...document.querySelectorAll('.ns-figures .featured')];
  const picks = document.querySelectorAll('[data-figure-pick]');
  const cta = document.getElementById('ns-cta');
  const variants = {carlos: 'Carlos — Marketing', arnold: 'Arnold — Pocket CFO', alan: 'Alan — Music & Sound'};
  const checkout = cta?.href.split('#')[0];
  const selectVariant = id => {
    if (!checkout || !Object.hasOwn(variants, id)) return;
    const base = checkout.replace(/([?&])variant=[^&]*&?/, (_, separator) => separator).replace(/[?&]$/, '');
    cta.href = base + (base.includes('?') ? '&' : '?') + 'variant=' + encodeURIComponent(variants[id]);
  };
  selectVariant([...picks].find(pick => pick.getAttribute('aria-pressed') === 'true')?.dataset.figurePick);

  picks.forEach((pick) => pick.addEventListener('click', () => {
    const selected = figures.find((figure) => figure.dataset.figure === pick.dataset.figurePick);
    if (!selected) return;
    figures.forEach((figure) => { figure.hidden = figure !== selected; });
    picks.forEach((button) => button.setAttribute('aria-pressed', String(button === pick)));
    selectVariant(pick.dataset.figurePick);
  }));

})();
