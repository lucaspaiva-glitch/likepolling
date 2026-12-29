(function () {
  'use strict';
  window.lpWhenNear = (target, run, anchors = [target]) => {
    if (!target) return;
    let io, started = false;
    const start = () => {
      if (started) return;
      started = true;
      io?.disconnect();
      removeEventListener('hashchange', checkHash);
      run();
    };
    const checkHash = () => {
      if (target.id && location.hash === '#' + target.id) start();
    };
    if (!('IntersectionObserver' in window) || (target.id && location.hash === '#' + target.id)) return start();
    io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) start();
    }, { rootMargin: '400px 0px' });
    anchors.filter(Boolean).forEach((anchor) => io.observe(anchor));
    addEventListener('hashchange', checkHash);
  };

  for (const tag of document.querySelectorAll('script[data-lp-widget]')) {
    const [id, ...anchors] = tag.dataset.lpWidget.split(' ');
    const target = document.getElementById(id);
    window.lpWhenNear(target, () => {
      const script = document.createElement('script');
      script.src = tag.dataset.src;
      script.onerror = () => target.classList.add('lp-widget-unavailable');
      document.head.appendChild(script);
    }, anchors.length ? anchors.map((anchor) => document.getElementById(anchor)) : [target]);
  }
})();
