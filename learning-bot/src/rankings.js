const categories = [
  ['trending', 'Trending', 'Test a small piece of content on this theme before committing to a campaign.'],
  ['music', 'Music', 'Use this as a creative reference, then check whether it fits your audience and rights budget.'],
  ['news', 'News', 'Read the leading story and check whether it changes your plan. Confirm it with another source.'],
  ['fashion', 'Fashion', 'Try a low-cost sample inspired by this trend before buying stock.'],
  ['gaming', 'Gaming', 'Test one post or stream about this topic with your audience.'],
  ['food', 'Food', 'Test this idea with a small menu or content trial before expanding it.'],
  ['politicians', 'Politicians', 'Read the coverage to understand why this person is in the news. Attention is not approval.'],
  ['stock-indexes', 'Stock Indexes', 'Check an official index quote before making any investment decision.'],
  ['worldwide', 'Trending worldwide', 'Try this idea with a small audience in a second market before scaling.'],
  ['surfing', 'Surfing', 'Test interest in this idea with your local audience before investing.'],
  ['marketing', 'Marketing', 'Use this as a creative reference and A/B test it against your current approach.'],
  ['creator-news', 'Creator News', 'Read the story and check if the change affects your channel or plans.'],
  ['news-shorts', 'News Shorts', 'Check the original reporting before acting on a short clip.'],
  ['education', 'Education', 'Try one lesson and check whether learners can apply it before building a course.'],
  ['education-subjects', 'Education Topics', 'Test one lesson on this subject before building a course.'],
  ['ai-builders', 'AI Builders', 'Try the project on one sample task; check the license and results before adopting it.'],
  ['economy', 'Economy', 'Shortlist the leader, then compare audience size, local costs, and risk before deciding.'],
  ['compare', 'Compare 2 countries', 'Shortlist the GDP growth leader, then compare local costs and customer demand before choosing.'],
];
export const DECISIONS = categories.map(([id, title]) => [id, title]);
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const codes = ['BR', 'PT', 'US', 'ES', 'FR', 'DE', 'GB', 'JP', 'KR', 'RU', 'UA', 'MX', 'IN', 'CN'];
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

export function rankingCards(mode, data) {
  const rows = Array.isArray(data?.items) ? data.items : [];
  const gdp = mode === 'economy' || mode === 'compare';
  const country = codes.includes(data?.country) ? names.of(data.country) : '';
  if (!gdp) {
    const items = rows.filter((row) => typeof row?.name === 'string' && row.name.trim()).slice(0, 3).map((row, i) => {
      const where = country ? ` in ${country}` : '';
      const takeaway = Number.isInteger(row.mentions) ? `Named in ${row.mentions} recent headlines${where}.`
        : Number.isInteger(row.stars) ? `Earned ${number.format(row.stars)} GitHub stars.`
        : Number.isInteger(row.countries) ? `Charted in ${row.countries} countries.`
        : `${i === 0 ? 'Leads' : `Placed #${i + 1} on`} this Like Polling chart${where}${row.credit ? ` · ${row.credit}` : ''}.`;
      return { rank: i + 1, name: row.name, width: [100, 67, 33][i], takeaway, badge: ['Start here', 'Also worth a look', 'One to watch'][i] };
    });
    return { items, country, summary: '', note: typeof data?.note === 'string' ? data.note : '' };
  }
  const scored = rows.filter((row) => row && codes.includes(row.country) && Number.isFinite(row.value))
    .sort((a, b) => b.value - a.value).slice(0, 3);
  const max = Math.max(0.01, ...scored.map((row) => Math.abs(row.value)));
  const items = scored.map(({ country, value }, i) => ({
    rank: i + 1, name: names.of(country), width: Math.abs(value) / max * 100,
    takeaway: `Real GDP ${value < 0 ? 'fell' : 'grew'} ${number.format(Math.abs(value))}%${Number.isInteger(data.year) ? ` in ${data.year}` : ''}.`,
    badge: 'GDP growth',
  }));
  const summary = mode === 'compare' && items.length === 2
    ? scored[0].value === scored[1].value
      ? `${items[0].name} and ${items[1].name} are tied on real GDP growth.`
      : `${items[0].name} leads ${items[1].name} in real GDP growth by ${number.format(scored[0].value - scored[1].value)} percentage points.`
    : '';
  return { items, summary, country: '', note: '' };
}

export function rankingSnapshot(mode, { items, summary, country, note }) {
  const category = DECISIONS.find(([id]) => id === mode)?.[1] || 'Rankings';
  const suffix = mode === 'compare' && items.length === 2
    ? `${items[0].name} vs ${items[1].name}`
    : country;
  const title = `Like Polling: ${category}${suffix ? ` — ${suffix}` : ''}`;
  const rows = items.map(({ rank, name, takeaway }) => `#${rank} ${name} — ${takeaway}`);
  return { mode, title, items, summary, text: [title, summary, ...rows, note, 'Source: Like Polling'].filter(Boolean).join('\n') };
}

export function rankingAdvice(snapshot, problem, evidence = '') {
  const lead = snapshot.items[0];
  const next = categories.find(([id]) => id === snapshot.mode)?.[2];
  const focus = snapshot.items.find(({ name }) => name.length >= 3 && problem.toLowerCase().includes(name.toLowerCase()));
  return [
    `For “${problem}”: Start with ${focus?.name ?? lead.name}. ${focus?.takeaway || snapshot.summary || lead.takeaway}`,
    next,
    evidence && `Check this against your files before committing: ${evidence}`,
  ].filter(Boolean).join('\n\n');
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value) node.textContent = value;
  return node;
}

export function mountRankings({ category, compare, form, first, second, content, problemForm, problem, advice,
  askButton, createButton, invoke, onResize, onNotice, onAsk, onCreate, fileEvidence }) {
  let mode = 'trending';
  let loaded = false;
  let requestId = 0;
  let adviceId = 0;
  let snapshot = null;
  for (const [id, label] of DECISIONS.filter(([id]) => id !== 'compare')) {
    const option = element('option', '', label);
    option.value = id;
    category.append(option);
  }
  for (const picker of [first, second]) {
    for (const code of codes) {
      const option = element('option', '', names.of(code));
      option.value = code;
      picker.append(option);
    }
  }
  category.value = mode;
  first.value = 'BR';
  second.value = 'PT';
  async function load() {
    const id = ++requestId;
    const selected = mode;
    loaded = true;
    snapshot = null;
    problemForm.hidden = true;
    advice.hidden = true;
    content.textContent = 'Loading rankings…';
    onResize();
    try {
      const data = await invoke('decision_rankings', { mode: selected, first: first.value, second: second.value });
      if (id !== requestId) return;
      const ranked = rankingCards(selected, data);
      const { items, summary, note } = ranked;
      content.textContent = '';
      if (summary) content.append(element('p', 'ranking-winner', summary));
      if (!items.length) content.textContent = 'No rankings for this country yet. Try another country.';
      const cards = element('div', selected === 'compare' ? 'rankings compare' : 'rankings');
      for (const item of items) {
        const card = element('article', 'rank-card');
        const bar = element('progress', 'rank-progress');
        bar.max = 100;
        bar.value = item.width;
        bar.setAttribute('aria-label', 'Ranking bar');
        card.append(element('strong', '', `#${item.rank} · ${item.name}`), element('p', '', item.takeaway), bar, element('span', 'rank-badge', item.badge));
        cards.append(card);
      }
      content.append(cards);
      if (note) content.append(element('p', 'method-note', note));
      if (items.length) {
        content.append(element('p', 'method-note', ['economy', 'compare'].includes(selected)
          ? 'World Bank GDP data via Like Polling' : 'Live chart from Like Polling'));
        snapshot = rankingSnapshot(selected, ranked);
        problemForm.hidden = false;
      }
      onNotice(items.length ? 'Rankings are up to date.' : 'No rankings available.');
    } catch (err) {
      if (id !== requestId) return;
      content.textContent = String(err);
      onNotice('Couldn’t load rankings.');
    }
    onResize();
  }
  function select(id) {
    mode = id;
    second.hidden = id !== 'compare';
    compare.setAttribute('aria-pressed', String(id === 'compare'));
    if (id === 'compare') second.closest('details').open = true;
    first.setAttribute('aria-label', id === 'compare' ? 'First country' : 'Ranking country');
    load();
  }
  category.addEventListener('change', () => select(category.value));
  compare.addEventListener('click', () => select(mode === 'compare' ? category.value : 'compare'));
  form.addEventListener('submit', (event) => { event.preventDefault(); load(); });
  problemForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const current = snapshot;
    const goal = problem.value.trim();
    if (!current || !goal) return;
    const id = ++adviceId;
    advice.hidden = false;
    advice.textContent = rankingAdvice(current, goal);
    onResize();
    const evidence = await fileEvidence(goal, current).catch(() => '');
    if (id !== adviceId || current !== snapshot) return;
    advice.textContent = rankingAdvice(current, goal, evidence);
    onResize();
  });
  for (const [button, action] of [[askButton, onAsk], [createButton, onCreate]]) {
    button.addEventListener('click', async () => {
      if (!snapshot) return;
      button.disabled = true;
      try {
        await action(snapshot, problem.value.trim());
      } catch (err) {
        onNotice(String(err));
      } finally {
        button.disabled = false;
      }
    });
  }
  return { ensureLoaded: () => { if (!loaded) load(); } };
}
