// Toolbar popup: asks the YouTube content script for the current channel.
(async function () {
  let lang = CP.detectLang(navigator.languages || navigator.language);
  const s = await chrome.storage.local.get(['showPill', 'lang']);
  if (CP.LANGS.includes(s.lang)) lang = s.lang;
  const request = (path, opt = {}) => chrome.runtime.sendMessage({ type: 'api', path, refresh: !!opt.refresh });
  let ref = null, tabId = null, canShowOnPage = false;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    // tab.url is only visible for sites in host_permissions (YouTube), so other sites stay private.
    const page = CP.pageKind(tab?.url);
    if (page.type !== 'other') {
      tabId = tab.id;
      const onPage = await chrome.tabs.sendMessage(tabId, { type: 'getChannel' }).catch(() => null);
      canShowOnPage = !!onPage?.ref;
      ref = onPage?.ref || page.ref || null;
    }
  } catch (e) { /* not a YouTube tab */ }

  const dash = CP.Dashboard(document.getElementById('app'), {
    mode: 'popup', lang, request, showPill: s.showPill !== false, canShowOnPage,
    onAction: (act, value) => {
      if (act === 'lang') chrome.storage.local.set({ lang: value });
      if (act === 'pill') chrome.storage.local.set({ showPill: value });
      if (act === 'show-on-page' && tabId) chrome.tabs.sendMessage(tabId, { type: 'showPanel' }).then((result) => { if (result?.ok) window.close(); }).catch(() => {});
    },
  });
  if (ref) dash.setChannel(ref);
  dash.activate();
})();
