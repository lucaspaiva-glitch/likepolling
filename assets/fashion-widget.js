// Fashion, Surf, Food and Marketing indexes rank recent uploads from tracked YouTube channels.
// Each section reads its own Supabase table with the publishable key and hides itself if it has no data.
(function () {
  'use strict';
  const INDEXES = [
    {
      id: 'fashion', table: 'fashion_videos', h: 'Fashion', title: 'Fashion Index', sym: 'FIX',
      aria: 'Fashion: fashion videos in each country',
      foot: 'Fastest-growing uploads of the last 30 days from the fashion magazines, brands and fashion weeks we track in this country, at most 2 per channel. Speed = views per hour since upload. Refreshed twice a day.',
      follow: { cc: 'PT', text: 'Portugal follows fashion from Italy, Spain, France and the UK, so these are the top videos from their channels.' }
    },
    {
      id: 'surfing', table: 'surfing_videos', h: 'Surf', title: 'Surf Index', sym: 'SFX',
      aria: 'Surf: surfing videos by country',
      foot: 'Fastest-growing uploads of the last 30 days from the surfing channels we track in this country, at most 2 per channel. Speed = views per hour since upload. Refreshed twice a day.'
    },
    {
      id: 'food', table: 'food_videos', h: 'Food', title: 'Food Index', sym: 'FDX',
      aria: 'Food: trending food videos in each country',
      foot: 'Fastest-growing uploads of the last 30 days from the cooking and recipe channels we track in this country, at most 2 per channel. Speed = views per hour since upload. Refreshed twice a day.'
    },
    {
      id: 'marketing', table: 'marketing_videos', title: 'Marketing Index', sym: 'MKX',
      foot: 'Recent commercials from selected brands by market. Ranked by global views per hour since upload, not by local views. Looks back up to 60 days, with up to 2 videos per channel.'
    }
  ];
  for (const cfg of INDEXES) {
    const mount = document.getElementById(cfg.id);
    if (!mount) continue;
    if (window.lpWhenNear) window.lpWhenNear(mount, () => index(cfg, mount));
    else index(cfg, mount);
  }

  function index(cfg, mount) {
    const base = (mount.dataset.supabaseUrl || '').replace(/\/$/, '');
    const key = mount.dataset.supabaseKey || '';
    if (!base || !key) return;
    if (!document.querySelector('link[href="/assets/fashion-widget.css"]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = '/assets/fashion-widget.css';
      document.head.appendChild(css);
    }

    const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    const fmt = (n) => (n == null || isNaN(n) ? '—' : compact.format(Number(n)));
    const pad = (n) => String(n).padStart(2, '0');
    // Opens the whole list as a YouTube quick playlist (no login), starting at the clicked video.
    const watch = (id, ids) => { const i = Math.max(0, ids.indexOf(id)); return `https://www.youtube.com/watch_videos?video_ids=${ids.slice(i).concat(ids.slice(0, i)).slice(0, 50).map(encodeURIComponent).join(',')}`; };
    const thumb = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
    const regionName = (cc) => { try { return new Intl.DisplayNames([siteLang()], { type: 'region' }).of(cc); } catch { return cc; } };
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const headers = { apikey: key, Authorization: `Bearer ${key}` };
    const siteLang = () => (window.LP_I18N && window.LP_I18N.lang) || 'en';
    const dataLang = (l) => (l === 'en-GB' ? 'en' : l);
    async function get(path) {
      const res = await fetch(`${base}/rest/v1/${path}`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }

    mount.classList.add('fsh');
    if (cfg.aria) mount.setAttribute('aria-label', cfg.aria);
    mount.innerHTML = `
      <section class="ytt fsh-card fsh-vcard" hidden>
        <div class="ytt-head"><h2${cfg.aria ? '' : ` id="${cfg.id}-title"`} class="ytt-title">${cfg.title}</h2><span class="ytt-sym">${cfg.sym}</span><span class="ytt-spacer"></span><select class="ytt-select fsh-select" aria-label="Country"></select><span class="ytt-asof fsh-vasof"></span></div>
        <div class="fsh-vbody"></div>
        ${cfg.follow ? `<p class="ytt-foot fsh-follow" hidden>${cfg.follow.text}</p>` : ''}
        <p class="ytt-foot">${cfg.foot}</p>
        ${cfg.h ? '<p class="ytt-foot">Countries with fewer than 5 videos look back 60 days, with up to 3 per channel.</p>' : ''}
      </section>`;
    const select = mount.querySelector('.fsh-select');
    const vcard = mount.querySelector('.fsh-vcard');
    const vbody = mount.querySelector('.fsh-vbody');
    const vasof = mount.querySelector('.fsh-vasof');
    const follow = mount.querySelector('.fsh-follow');
    const home = window.lpHomeFeed?.enabled(mount);
    const refresh = (reset = true) => window.lpHomeFeed?.refresh(mount, {
      deck: vbody.querySelector('.ytt-cards'), header: mount.querySelector('.ytt-head'), select, title: cfg.title, reset,
    });
    const SHOWN = 10;
    // No empty aisles: a country only gets a tab once it has at least MIN_VIDEOS ranked videos.
    const MIN_VIDEOS = 5;
    const vcache = {};
    let videoCodes = [];
    let token = 0;
    const tr = (s) => (window.LP_I18N ? window.LP_I18N.t(s) : s);

    function videos(rows) {
      const ids = rows.map((r) => r.video_id);
      const top = Math.max(1, ...rows.map((r) => Number(r.views_per_hour) || 0));
      const from = (r) => (r.channel_country && r.channel_country !== r.country_code ? ` · ${esc(regionName(r.channel_country))}` : '');
      return `<div class="ytt-cards">${rows.map((r, i) => `<a class="ytt-card${!home && i > 4 ? ' lp-more' : ''}"${home ? '' : ` style="--i:${i}"` } href="${watch(r.video_id, ids)}" target="_blank" rel="noopener">
          <span class="ytt-cth"><img ${lpThumb(r.video_id)} alt="" loading="lazy"><b class="ytt-crk">${pad(r.rank)}</b><i class="ytt-cvw">${fmt(r.view_count)}</i><i class="lp-vph">${vph(r.views_per_hour)}/h</i></span>
          <span class="ytt-ctt" title="${esc(r.title)}" data-no-i18n>${esc(r.title)}</span><span class="ytt-cch" data-no-i18n>${esc(r.channel_title)}${from(r)}</span></a>`).join('')}</div>
        ${!home && rows.length > 5 ? `<table class="ytt-table"><colgroup><col class="ytt-rank-col"><col><col class="ytt-vol-col"><col class="ytt-likes-col"></colgroup>
          <thead><tr><th>#</th><th>Video</th><th class="n">Speed</th><th class="n ytt-likes">Views</th></tr></thead>
          <tbody>${rows.slice(5).map((r) => `<tr><td><span class="ytt-rank">${pad(r.rank)}</span></td>
            <td><a class="ytt-video" href="${watch(r.video_id, ids)}" target="_blank" rel="noopener"><span class="lp-rth" style="--i:${r.rank - 6}"><img src="${thumb(r.video_id)}" alt="" loading="lazy" decoding="async"><b>${pad(r.rank)}</b></span>
              <span class="ytt-text"><span class="ytt-vt" title="${esc(r.title)}" data-no-i18n>${esc(r.title)}</span><span class="ytt-ch" data-no-i18n>${esc(r.channel_title)}${from(r)}</span></span></a></td>
            <td class="n ytt-vol"><span class="ytt-num">${vph(r.views_per_hour)}/h</span><div class="ytt-bar" style="width:${Math.max(4, Math.round((Number(r.views_per_hour) || 0) / top * 100))}%"></div></td>
            <td class="n ytt-likes"><span class="ytt-num">${fmt(r.view_count)}</span></td></tr>`).join('')}</tbody></table>` : ''}`;
    }

    // Loads (once) a country's rows; preload() fetches the countries either side of the one shown,
    // so a swipe or a step in the picker draws at once instead of showing an empty box.
    const pending = {};
    const once = (key, url, store, cc) => store[cc] ? Promise.resolve(store[cc])
      : (pending[key] ||= get(url).then((r) => (store[cc] = r), (e) => { delete pending[key]; throw e; }));
    const vph = (v) => ((Number(v) || 0) < 1 ? '<1' : fmt(v));
    const videosFor = (cc) => once(`v${cc}`, `${cfg.table}?select=rank,video_id,title,channel_title,channel_country,country_code,view_count,views_per_hour,fetched_at&country_code=eq.${encodeURIComponent(cc)}&order=rank&limit=${SHOWN}`, vcache, cc);
    function preload(cc) {
      const list = [...select.options].map((o) => o.value), k = list.indexOf(cc);
      if (k < 0 || list.length < 2) return;
      for (const n of new Set([list[(k + 1) % list.length], list[(k - 1 + list.length) % list.length]])) {
        if (videoCodes.includes(n)) videosFor(n).catch(() => {});
      }
    }

    async function showVideos(cc) {
      const mine = token;
      if (!videoCodes.includes(cc)) { vcard.hidden = true; return; }
      vcard.hidden = false;
      if (follow) follow.hidden = cc !== cfg.follow.cc;
      if (!vcache[cc]) {
        vbody.innerHTML = '';
        if (!cfg.h) vasof.textContent = '';
        if (home) refresh();
      }
      try {
        vcache[cc] = await videosFor(cc);
        if (mine !== token) return;
        const rows = vcache[cc];
        if (home) window.lpStopPreviewIn?.(mount);
        if (!rows.length) {
          vcard.hidden = Boolean(cfg.h);
          if (home) {
            vbody.innerHTML = '<div class="ytt-empty">No videos for this country yet.</div>';
            vasof.textContent = '';
            refresh();
          }
          return;
        }
        vbody.innerHTML = videos(rows);
        if (home) refresh();
        vasof.textContent = `As of ${new Date(rows[0].fetched_at).toISOString().slice(11, 16)} UTC`;
      } catch (err) {
        if (mine !== token) return;
        console.error(`${cfg.title} widget:`, err);
        vcard.hidden = Boolean(cfg.h);
        if (home) {
          vbody.innerHTML = '<div class="ytt-empty">Videos are unavailable right now.</div>';
          vasof.textContent = '';
          refresh();
        }
      }
    }

    function show(cc, interacted = false) {
      ++token;
      const ready = showVideos(cc);
      if (interacted) preload(cc);
      return ready;
    }

    function defaultCountry(codes) {
      if (window.LP_CC) return window.LP_CC(codes);
      const fromLang = { en: 'US', 'en-GB': 'GB', pt: 'BR', 'pt-PT': 'PT', es: 'ES', de: 'DE', uk: 'UA', ko: 'KR', ja: 'JP', fr: 'FR', zh: 'CN', hi: 'IN' }[siteLang()];
      if (fromLang && codes.includes(fromLang)) return fromLang;
      for (const l of navigator.languages || [navigator.language || '']) {
        const region = (l.split('-')[1] || '').toUpperCase();
        if (codes.includes(region)) return region;
      }
      return codes.includes('US') ? 'US' : codes[0];
    }

    (async () => {
      try {
        const vfirsts = await get(`${cfg.table}?select=country_code&rank=eq.${MIN_VIDEOS}`).catch(() => []);
        videoCodes = vfirsts.map((r) => r.country_code);
        const codes = [...new Set(videoCodes)];
        if (!codes.length) throw new Error('no data');
        const names = await get(`youtube_active_users?select=country_code,country_name&country_code=in.(${codes.join(',')})`).catch(() => []);
        const name = Object.fromEntries(names.map((n) => [n.country_code, n.country_name]));
        const list = codes.map((c) => [c, name[c] || regionName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
        select.innerHTML = list.map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join('');
        select.value = defaultCountry(codes);
        if (home) refresh();
        select.addEventListener('change', () => show(select.value, true));
        document.addEventListener('lp:lang', () => {
          if (vcache[select.value]?.length) {
            const left = home ? vbody.querySelector('.ytt-cards')?.scrollLeft : null;
            if (home) window.lpStopPreviewIn?.(mount);
            vbody.innerHTML = videos(vcache[select.value]);
            if (home) {
              refresh(false);
              vbody.querySelector('.ytt-cards').scrollLeft = left || 0;
            }
          }
        });
        await show(select.value);
        const deepLink = mount.hidden && window.location?.hash === '#' + cfg.id;
        mount.hidden = false;
        if (deepLink) mount.scrollIntoView();
      } catch (err) {
        if (err.message !== 'no data') console.error(`${cfg.title} widget:`, err);
        mount.hidden = true;
      } finally {
        mount.removeAttribute?.('data-lp-pending');
      }
    })();
  }
})();
