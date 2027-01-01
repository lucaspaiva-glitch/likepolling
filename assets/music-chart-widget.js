// Music Index widget. Standalone: mount with
//   <section id="yt-music" data-supabase-url="…" data-supabase-key="sb_publishable_…"></section>
//   <script src="/assets/music-chart-widget.js" defer></script>
// Reads public.youtube_music_chart (filled hourly by scripts/music-chart-routine.js)
// with the publishable key. Hides itself if the data can't be loaded.
(function () {
  'use strict';
  const mount = document.getElementById('yt-music');
  if (!mount) return;
  const base = (mount.dataset.supabaseUrl || '').replace(/\/$/, '');
  const key = mount.dataset.supabaseKey || '';
  if (!base || !key) return;

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/assets/music-chart-widget.css';
  // Linked in index.html <head> so the layout is right on first paint; added here only if missing.
  if (!document.querySelector('link[href="/assets/music-chart-widget.css"]')) document.head.appendChild(css);

  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  const fmt = (n) => (n == null || isNaN(n) ? '—' : compact.format(Number(n)));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  async function get(path) {
    const res = await fetch(`${base}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function defaultCountry(codes) {
    if (window.LP_CC) return window.LP_CC(codes);
    const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    for (const l of langs) {
      const region = (l.split('-')[1] || '').toUpperCase();
      if (codes.includes(region)) return region;
    }
    return codes.includes('US') ? 'US' : codes[0];
  }

  mount.className = 'ymu';
  mount.setAttribute('aria-label', 'YouTube Music: most popular music videos in each country');
  mount.innerHTML = `
    <div class="ymu-head">
      <h2 class="ymu-title">Music Index</h2>
      <span class="ymu-sym">YT·MUSIC</span>
      <button type="button" class="ymu-play" aria-label="Play" disabled><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg><span>Play</span></button>
      <span class="ymu-spacer"></span>
      <select class="ymu-select" aria-label="Country"></select>
      <span class="ymu-asof"></span>
    </div>
    <div class="ymu-body"></div>
    <div class="ymu-foot">YouTube's own Trending chart for Music in each country, via the YouTube Data API. Refreshed hourly.</div>`;
  const select = mount.querySelector('.ymu-select');
  const body = mount.querySelector('.ymu-body');
  const asof = mount.querySelector('.ymu-asof');
  const playBtn = mount.querySelector('.ymu-play');
  playBtn.addEventListener('click', () => {
    window.lpPlaySection?.(mount);
  });

  // A click opens the whole chart as a YouTube quick playlist (no login), starting at the clicked video.
  const plist = (id, ids) => { const i = Math.max(0, ids.indexOf(id)); return `https://www.youtube.com/watch_videos?video_ids=${ids.slice(i).concat(ids.slice(0, i)).slice(0, 50).map(encodeURIComponent).join(',')}`; };
  function show(rows) {
    if (home) window.lpStopPreviewIn?.(mount);
    if (!rows?.length) {
      body.innerHTML = '<div class="ymu-empty">No music data for this country yet.</div>';
      asof.textContent = '';
      playBtn.disabled = true;
      if (home) refresh();
      return;
    }
    const top = Math.max(...rows.map((r) => Number(r.view_count) || 0), 1);
    const ids = rows.map((r) => r.video_id);
    body.innerHTML = `
      <div class="ymu-cards">${rows.map((r, i) => `<a class="ymu-card${!home && i > 4 ? ' lp-more' : ''}"${home ? '' : ` style="--i:${i}"` } href="${plist(r.video_id, ids)}" target="_blank" rel="noopener">
            <span class="ymu-cth"><img ${lpThumb(r.video_id)} alt="" loading="lazy" decoding="async"><b class="ymu-crk">${String(r.rank).padStart(2, '0')}</b><i class="ymu-cvw">${fmt(r.view_count)}</i>${window.lpVph && lpVph(r.view_count, r.published_at, r.fetched_at) != null ? `<i class="lp-vph">${fmt(lpVph(r.view_count, r.published_at, r.fetched_at))}/h</i>` : ''}</span>
            <span class="ymu-ctt" title="${esc(r.title)}">${esc(r.title)}</span>
            <span class="ymu-cch">${esc(r.channel_title)}</span>${home && r.like_count != null ? `<span class="lp-feed-likes">${fmt(r.like_count)} likes</span>` : ''}</a>`).join('')}</div>
        ${!home && rows.length > 5 ? `<table class="ymu-table">
        <colgroup><col class="ymu-rank-col"><col><col class="ymu-vol-col"><col class="ymu-likes-col"></colgroup>
        <thead><tr><th>#</th><th>Track</th><th class="n">Views</th><th class="n ymu-likes">Likes</th></tr></thead>
        <tbody>${rows.slice(5).map((r) => `
          <tr>
            <td><span class="ymu-rank">${String(r.rank).padStart(2, '0')}</span></td>
            <td><a class="ymu-video" href="${plist(r.video_id, ids)}" target="_blank" rel="noopener">
              <span class="lp-rth" style="--i:${r.rank - 6}"><img src="https://i.ytimg.com/vi/${encodeURIComponent(r.video_id)}/mqdefault.jpg" alt="" loading="lazy" decoding="async"><b>${String(r.rank).padStart(2, '0')}</b></span>
              <span class="ymu-text"><span class="ymu-vt" title="${esc(r.title)}">${esc(r.title)}</span><span class="ymu-ch">${esc(r.channel_title)}</span></span>
            </a></td>
            <td class="n ymu-vol"><span class="ymu-num">${fmt(r.view_count)}</span>${window.lpVph && lpVph(r.view_count, r.published_at, r.fetched_at) != null ? `<span class="lp-vph-t">${fmt(lpVph(r.view_count, r.published_at, r.fetched_at))}/h</span>` : ''}<div class="ymu-bar" style="width:${Math.max(4, Math.round((Number(r.view_count) || 0) / top * 100))}%"></div></td>
            <td class="n ymu-likes"><span class="ymu-num">${fmt(r.like_count)}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>` : ''}`;
    asof.textContent = `As of ${new Date(rows[0].fetched_at).toISOString().slice(11, 16)} UTC`;
    playBtn.disabled = !rows.length;
    if (home) refresh();
  }
  const home = window.lpHomeFeed?.enabled(mount);
  const refresh = () => window.lpHomeFeed?.refresh(mount, {
    deck: body.querySelector('.ymu-cards'), header: mount.querySelector('.ymu-head'), select, title: 'Music Index',
  });

  (async () => {
    try {
      const [rows, countries] = await Promise.all([
        get('youtube_music_chart?select=country_code,rank,video_id,title,channel_title,view_count,like_count,published_at,fetched_at&rank=lte.10&order=country_code,rank'),
        get('youtube_active_users?select=country_code,country_name&order=country_name'),
      ]);
      const byCountry = {};
      for (const r of rows) (byCountry[r.country_code] ||= []).push(r);
      const listed = countries.filter((c) => byCountry[c.country_code]);
      if (!listed.length) throw new Error('no data');
      const codes = listed.map((c) => c.country_code);
      select.innerHTML = listed.map((c) => `<option value="${esc(c.country_code)}">${esc(c.country_name)}</option>`).join('');
      select.value = defaultCountry(codes);
      select.addEventListener('change', () => show(byCountry[select.value]));
      show(byCountry[select.value]);
    } catch (err) {
      console.error('Music Index widget:', err);
      mount.hidden = true;
    }
  })();
})();
