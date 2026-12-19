const site = 'https://www.likepolling.com';
const gumroad = 'https://lucaspoll.gumroad.com/l/';
export const oneHour = 60 * 60 * 1000;
const date = '15 Dec 2026';

const sections = [
  ['World News', 'news-front', 'https://news.google.com/'],
  ['YouTube Trending', 'yt-trending', 'https://www.youtube.com/feed/charts', 'trending'],
  ['YouTube Music', 'yt-music', 'https://charts.youtube.com/', 'music'],
  ['Fashion Index', 'fashion', 'https://www.youtube.com/results?search_query=fashion'],
  ['Surf Index', 'surfing', 'https://www.youtube.com/results?search_query=surfing'],
  ['Food Index', 'food', 'https://www.youtube.com/results?search_query=food'],
  ['Gaming', 'gaming', 'https://www.youtube.com/gaming', 'gaming'],
  ['Creator News', 'news-wire', 'https://news.google.com/search?q=creator%20economy'],
  ['Education', 'edu', 'https://www.youtube.com/learning'],
  ['Trending in most countries', '', 'https://www.youtube.com/feed/charts', 'worldwide'],
  ['Channel search', '', 'https://www.youtube.com/', 'channel'],
  ['AI Builders', 'ai-builders', 'https://github.com/trending', [
    ['51bodila/all-uncensored-ai · 6,677 GitHub stars', 'https://github.com/51bodila/all-uncensored-ai'],
    ['erkamyaman/sleepytoken · 1,582 GitHub stars', 'https://github.com/erkamyaman/sleepytoken'],
    ['warpdotdev/open-factory-spec · 1,341 GitHub stars', 'https://github.com/warpdotdev/open-factory-spec'],
  ]],
  ['Trending Politicians', '', site, [
    ['Andy Burnham · Prime Minister of the United Kingdom · 25 UK headlines', 'https://www.gov.uk/government/people/andy-burnham'],
    ['Vladimir Putin · President of Russia · 10 UK headlines', 'http://en.kremlin.ru/structure/president'],
    ['Volodymyr Zelenskyy · President of Ukraine · 6 UK headlines', 'https://www.president.gov.ua/en'],
  ]],
  ['News Projections', '', `${site}/services#projections`, [
    ['Dior was named in 0.0529% of online news in Nov 2026. Like Polling’s Dec 2026 projection was 0.0246%. This is a seasonal projection, not a confidence interval.', 'https://www.gdeltproject.org/'],
  ]],
  ['GDELT, World Bank, SEC & holidays', '', `${site}/api/services-data?format=csv`, [
    ['GDELT · Dior appeared in 0.0529% of online news in Nov 2026.', 'https://www.gdeltproject.org/'],
    ['World Bank (CC BY 4.0) · Real GDP grew 2.29% in Brazil and 1.86% in Portugal in 2025.', 'https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG'],
    ['SEC · Apple reported $359.241 billion in assets on 27 Sep 2025.', 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.htm'],
    ['Brazil · Christmas Day: 25 Dec 2026; New Year’s Day: 1 Jan 2027.', 'https://www.gov.br/'],
  ]],
  ['Free sample PDF', '', `${site}/services#inside`, 'sample'],
  ['€4 reports', '', `${gumroad}udjsyu?wanted=true`, [
    ['Country report', `${gumroad}udjsyu?wanted=true`], ['Artist report', `${gumroad}ijixxs?wanted=true`], ['Company report', `${gumroad}linzh?wanted=true`],
  ]],
  ['CSV packs', '', `${gumroad}like-polling-dataset-pack?wanted=true`],
  ['Ad spot', '', `${gumroad}laijtn`],
  ['Chrome extension', '', `${site}/extension.html`],
];

const countries = ['BR', 'PT', 'US', 'ES', 'FR', 'DE', 'GB', 'JP', 'KR', 'RU', 'UA', 'MX', 'IN', 'CN'];
const youtubeSections = new Set(['yt-trending', 'yt-music', 'fashion', 'surfing', 'food', 'gaming', 'edu', 'worldwide', 'channel']);

export function rawVideos(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => row && typeof row.title === 'string' && /^[\w-]{11}$/.test(row.video_id ?? row.id ?? '')).map((row) => ({
    id: row.video_id ?? row.id,
    title: row.title,
    channel: row.channel_title,
    rank: row.rank,
    views: row.views ?? row.view_count,
    likes: row.likes,
    comments: row.comments,
    published_at: row.published_at,
  }));
}

export function eligibleCountries(groups) {
  return Object.fromEntries(Object.entries(groups ?? {}).map(([code, rows]) => [code, rawVideos(rows)])
    .filter(([code, rows]) => countries.includes(code) && rows.length >= 5));
}

export function liveRequests(load, now = Date.now, storage = null) {
  const last = new Map();
  return (section, query = '') => {
    const key = `pocket-refresh:${section}`;
    const previous = last.get(key) ?? Number(storage?.getItem(key) ?? -Infinity);
    const time = now();
    if (time - previous < oneHour) {
      throw new Error('This view refreshes once an hour. Open the source for now.');
    }
    last.set(key, time);
    storage?.setItem(key, String(time));
    return load(section, query);
  };
}

export function mountSections(select, pane, invoke, native = true) {
  const request = liveRequests((section, query) => invoke('live_section', { section, query }), Date.now, localStorage);
  const lastResults = new Map();
  const $ = (tag, text) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  };
  const link = (url, text) => {
    const node = $('a', text);
    node.href = url;
    node.rel = 'noreferrer noopener';
    node.target = '_blank';
    if (native) node.onclick = (event) => {
      event.preventDefault();
      invoke('open_link', { url }).catch(() => { node.title = 'Couldn’t open this link.'; });
    };
    return node;
  };
  const official = (label, action, status) => {
    const button = $('button', label);
    button.onclick = async () => {
      try {
        await action();
      } catch {
        status.textContent = 'I couldn’t open that view. Try the source link below.';
      }
    };
    return button;
  };
  sections.forEach(([name], index) => {
    const item = $('option', name);
    item.value = String(index);
    select.append(item);
  });
  select.onchange = () => {
    pane.replaceChildren();
    if (!select.value) return;
    const [name, anchor, fallback, kind] = sections[Number(select.value)];
    const selected = select.value;
    const status = $('p');
    status.role = 'status';
    const countryControl = $('div');
    const results = $('div');
    pane.append($('h3', name));
    if (anchor) pane.append(official('Open live section', () => native
      ? invoke('open_section', { anchor })
      : window.open(`${site}/#${anchor}`, '_blank', 'noopener'), status));
    if (Array.isArray(kind)) {
      if (kind.length && !name.includes('reports')) pane.append($('p', `Offline snapshot · ${date}`));
      for (const [text, url] of kind) {
        const row = $('p');
        if (url.startsWith('https:')) row.append(link(url, text));
        else row.textContent = text;
        pane.append(row);
      }
    }
    if (kind === 'sample') {
      pane.append(official('Open offline PDF', () => invoke('open_sample'), status));
    }
    const draw = (rows) => {
      results.replaceChildren(...rows.slice(0, 12).map((video) => {
        const row = $('p');
        row.append(link(`https://www.youtube.com/watch?v=${video.id}`, video.title));
        const fields = [video.channel, Number.isFinite(video.rank) && `#${video.rank}`,
          Number.isFinite(video.views) && `${video.views.toLocaleString()} views`,
          Number.isFinite(video.likes) && `${video.likes.toLocaleString()} likes`,
          Number.isFinite(video.comments) && `${video.comments.toLocaleString()} comments`,
          video.published_at?.slice(0, 10)].filter(Boolean);
        if (fields.length) row.append($('small', fields.join(' · ')));
        return row;
      }));
    };
    if (['trending', 'music', 'gaming', 'worldwide', 'channel'].includes(kind)) {
      const form = $('form');
      const input = $('input');
      input.placeholder = kind === 'channel' ? '@channel' : 'Country code, e.g. US';
      input.setAttribute('aria-label', kind === 'channel' ? 'Channel handle' : 'Country code');
      if (kind === 'trending' || kind === 'music') input.value = 'US';
      if (['trending', 'music', 'channel'].includes(kind)) form.append(input);
      const submit = $('button', 'Look up');
      form.append(submit);
      const drawLookup = ({ query, rows, groups, country }) => {
        input.value = query;
        if (!groups) {
          draw(rows);
          return;
        }
        const picker = $('select');
        picker.setAttribute('aria-label', 'Gaming country');
        for (const code of Object.keys(groups)) {
          const option = $('option', code);
          option.value = code;
          picker.append(option);
        }
        picker.value = country;
        picker.onchange = () => {
          lastResults.get(kind).country = picker.value;
          draw(groups[picker.value]);
        };
        countryControl.replaceChildren(picker);
        picker.onchange();
      };
      if (lastResults.has(kind)) drawLookup(lastResults.get(kind));
      form.onsubmit = async (event) => {
        event.preventDefault();
        submit.disabled = true;
        status.textContent = 'Checking saved results…';
        const query = kind === 'channel' ? input.value.trim().replace(/^@/, '').toLowerCase() : input.value.trim().toUpperCase();
        try {
          if (kind === 'channel' && !/^[\w.-]{1,30}$/.test(query)) throw new Error('Enter a channel handle like @name.');
          if (['trending', 'music'].includes(kind) && !countries.includes(query)) throw new Error('Enter a supported two-letter country code.');
          const data = await request(kind, query);
          if (kind === 'gaming') {
            const groups = eligibleCountries(data.countries);
            const [country] = Object.keys(groups);
            if (!country) throw new Error('No country has five results right now.');
            lastResults.set(kind, { query, groups, country });
          } else {
            const rows = rawVideos(data.items ?? data.videos);
            if (!rows.length || (['trending', 'music'].includes(kind) && rows.length < 5)) {
              throw new Error('There aren’t enough results for this view right now.');
            }
            lastResults.set(kind, { query, rows });
          }
          if (select.value === selected && !results.isConnected) select.onchange();
          else drawLookup(lastResults.get(kind));
          status.textContent = '';
        } catch (error) {
          status.textContent = typeof error === 'string' ? error : error.message;
          if (kind === 'channel' && query) source.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
        } finally {
          submit.disabled = false;
        }
      };
      pane.append(form);
    }
    const source = link(fallback, 'Open source in browser');
    if (kind === 'channel' && native) source.onclick = (event) => {
      event.preventDefault();
      void invoke('open_link', { url: source.href }).catch(() => {});
    };
    pane.append(status, countryControl, results, source);
    if (youtubeSections.has(anchor || kind)) {
      const terms = $('p', 'Data from YouTube · ');
      terms.append(link('https://www.youtube.com/t/terms', 'YouTube Terms'), ' · ',
        link('https://policies.google.com/privacy', 'Google Privacy Policy'));
      pane.append(terms);
    } else if (['news-front', 'news-wire'].includes(anchor)) {
      pane.append($('p', 'Headlines via Google News · Open the original publisher to read.'));
    }
  };
}
