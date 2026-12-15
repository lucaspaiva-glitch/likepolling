(async function () {
  const s = await chrome.storage.local.get('lang');
  const lang = CP.LANGS.includes(s.lang) ? s.lang : CP.detectLang(navigator.languages || navigator.language);
  const t = CP.translator(lang);
  document.documentElement.lang = CP.LOCALE[lang];
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  chrome.storage.local.set({ showPill: true });
})();
