(async function () {
  'use strict';

  const select = document.getElementById('gaming-country');
  const status = document.getElementById('gaming-status');
  const list = document.getElementById('gaming-videos');
  const names = new Intl.DisplayNames('en', { type: 'region' });
  const counts = new Intl.NumberFormat('en');
  const MIN_VIDEOS = 5;
  const snapshot = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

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
    const channel = item.view_count == null ? item.channel_title : `${item.channel_title} · ${counts.format(item.view_count)} views`;
    details.append(
      element('span', 'gaming-rank', `#${item.rank} on YouTube’s chart`),
      title,
      element('span', 'gaming-meta', channel),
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
    const codes = Object.keys(countries).filter((code) => countries[code].length >= MIN_VIDEOS).sort((a, b) => names.of(a).localeCompare(names.of(b), 'en'));
    if (!codes.length) throw new Error('Gaming Index snapshot empty');
    for (const code of codes) select.add(new Option(names.of(code), code));
    select.value = codes.includes('US') ? 'US' : codes[0];
    function show() {
      const rows = countries[select.value];
      list.replaceChildren(...rows.map(video));
      list.scrollLeft = 0;
      status.textContent = rows.length
        ? `YouTube Data API · ${snapshot.format(new Date(rows[0].fetched_at))} UTC`
        : `No videos in the latest Gaming Index snapshot for ${names.of(select.value)}.`;
      const mount = document.getElementById('gaming');
      if (globalThis.lpHomeFeed?.enabled(mount)) globalThis.lpHomeFeed.refresh(mount, {
        deck: list, header: mount.querySelector('.ytt-head'), select, title: 'Gaming Index',
      });
    }
    show();
    select.addEventListener('change', show);
    select.hidden = false;
  } catch {
    status.textContent = 'The Gaming Index is unavailable right now.';
    const section = document.getElementById('gaming');
    if (section && typeof section.setAttribute === 'function') section.setAttribute('hidden', '');
  } finally {
    document.getElementById('gaming')?.removeAttribute?.('data-lp-pending');
  }
})();
