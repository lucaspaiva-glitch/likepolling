(async function () {
  'use strict';

  const select = document.getElementById('gaming-country');
  const status = document.getElementById('gaming-status');
  const asof = document.getElementById('gaming-asof');
  const list = document.getElementById('gaming-videos');
  function locale() {
    try {
      return Intl.getCanonicalLocales(document.documentElement?.lang || 'en')[0];
    } catch {
      return 'en';
    }
  }
  const translate = (text) => globalThis.LP_I18N?.t(text) ?? text;
  const ownedText = (node, text) => {
    node.setAttribute('data-no-i18n', '');
    node.textContent = text;
  };
  const MIN_VIDEOS = 5;

  function element(tag, className, value) {
    const node = document.createElement(tag);
    node.className = className;
    if (value != null) node.textContent = value;
    return node;
  }

  function video(item) {
    const row = document.createElement('li');
    const link = element('a', 'gaming-video');
    const id = encodeURIComponent(item.video_id);
    link.href = `https://www.youtube.com/watch?v=${id}`;
    link.target = '_blank';
    link.rel = 'noopener';
    const thumb = element('span', 'gaming-thumb');
    const img = document.createElement('img');
    img.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    const rank = element('b', 'gaming-badge', String(item.rank).padStart(2, '0'));
    rank.setAttribute('aria-hidden', 'true');
    thumb.append(img, rank);
    const details = element('span', 'gaming-details');
    const title = element('strong', 'gaming-title', item.title);
    title.setAttribute('data-no-i18n', '');
    details.append(
      element('span', 'gaming-rank'),
      title,
      element('span', 'gaming-meta'),
    );
    link.append(thumb, details);
    row.append(link);
    return row;
  }

  try {
    const signal = AbortSignal.timeout?.(15000);
    const response = await fetch('/api/v1/gaming', { signal });
    if (!response.ok) throw new Error('Gaming Index snapshot unavailable');
    const { countries } = await response.json();
    // No empty aisles: list only countries with a full shelf of videos.
    const codes = Object.keys(countries).filter((code) => countries[code].length >= MIN_VIDEOS);
    if (!codes.length) throw new Error('Gaming Index snapshot empty');
    function localizeCountries() {
      const selected = select.value;
      const lang = locale();
      const names = new Intl.DisplayNames(lang, { type: 'region' });
      const options = codes.map((code) => {
        const option = new Option(names.of(code), code);
        option.setAttribute('data-no-i18n', '');
        return option;
      });
      options.sort((a, b) => a.text.localeCompare(b.text, lang));
      select.replaceChildren(...options);
      select.value = codes.includes(selected) ? selected : codes.includes('US') ? 'US' : options[0].value;
    }
    function localizeRows() {
      const rows = countries[select.value];
      const counts = new Intl.NumberFormat(locale());
      rows.forEach((item, i) => {
        const details = list.children[i].firstElementChild.lastElementChild;
        ownedText(details.children[0], translate(`#${counts.format(item.rank)} on YouTube’s chart`));
        const meta = item.view_count == null ? item.channel_title
          : `${item.channel_title} · ${translate(`${counts.format(item.view_count)} views`)}`;
        ownedText(details.children[2], meta);
      });
      ownedText(asof, translate(`As of ${new Date(rows[0].fetched_at).toISOString().slice(11, 16)} UTC`));
    }
    function show() {
      const rows = countries[select.value];
      list.replaceChildren(...rows.map(video));
      list.scrollLeft = 0;
      localizeRows();
      status.hidden = true;
      const mount = document.getElementById('gaming');
      if (globalThis.lpHomeFeed?.enabled(mount)) globalThis.lpHomeFeed.refresh(mount, {
        deck: list, header: mount.querySelector('.ytt-head'), select, title: 'Gaming Index',
      });
    }
    localizeCountries();
    show();
    select.addEventListener('change', show);
    document.addEventListener('lp:lang', () => {
      localizeCountries();
      localizeRows();
    });
    select.hidden = false;
  } catch {
    status.textContent = 'The Gaming Index is unavailable right now.';
    const section = document.getElementById('gaming');
    if (section && typeof section.setAttribute === 'function') section.setAttribute('hidden', '');
  } finally {
    document.getElementById('gaming')?.removeAttribute?.('data-lp-pending');
  }
})();
