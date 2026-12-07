(async function () {
  'use strict';
  const mount = document.getElementById('marketing');
  if (!mount) return;

  const { supabaseUrl, supabaseKey } = mount.dataset;
  const list = mount.querySelector('.mkt-stories');
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const query = new URLSearchParams({
    select: 'title,source,link,published_at',
    published_at: `gte.${cutoff}`,
    order: 'published_at.desc,source,link',
    limit: '8',
  });

  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/marketing_news?${query}`, { headers: { apikey: supabaseKey } });
    if (!res.ok) return;
    const dates = [];
    const links = new Set();
    for (const { title, source, link, published_at } of await res.json()) {
      if (!/^https:\/\//.test(link) || links.has(link) || !Number.isFinite(Date.parse(published_at))) continue;
      links.add(link);
      const item = document.createElement('li');
      const article = document.createElement('a');
      article.href = link;
      article.lang = 'en';
      article.setAttribute('data-no-i18n', '');
      const headline = document.createElement('strong');
      headline.textContent = title;
      const byline = document.createElement('small');
      const time = document.createElement('time');
      time.dateTime = published_at;
      dates.push(time);
      byline.append(source, ' · ', time);
      article.append(headline, byline);
      item.append(article);
      list.append(item);
    }
    if (!dates.length) return;
    function formatDates() {
      const format = new Intl.DateTimeFormat(document.documentElement.lang || 'en', {
        month: 'short', day: 'numeric', timeZone: 'UTC',
      });
      for (const time of dates) time.textContent = format.format(new Date(time.dateTime));
    }
    formatDates();
    document.addEventListener('lp:lang', formatDates);
    mount.hidden = false;
  } catch {
    // Keep the section hidden when its feed is unavailable.
  }
})();
