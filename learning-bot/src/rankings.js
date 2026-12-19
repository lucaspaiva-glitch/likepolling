export const DECISIONS = [
  ['trending', 'Trending now'],
  ['market', 'Market share'],
  ['economy', 'Economy'],
  ['compare', 'Compare 2 countries'],
];

const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const codes = ['BR', 'PT', 'US', 'ES', 'FR', 'DE', 'GB', 'JP', 'KR', 'RU', 'UA', 'MX', 'IN', 'CN'];
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

export function rankingCards(mode, data) {
  const rows = (Array.isArray(data?.items) ? data.items : [])
    .filter((row) => row && codes.includes(row.country) && Number.isFinite(row.value) && Number.isFinite(row.score))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const max = Math.max(0.01, ...rows.map((row) => Math.abs(row.score)));
  const growth = mode === 'economy' || mode === 'compare';
  const items = rows.map(({ country, value, change, score }, i) => ({
    rank: i + 1,
    name: countries.of(country),
    width: Math.max(0, Math.min(100, (Math.abs(score) / max) * 100)),
    takeaway: growth
      ? `Real GDP ${value < 0 ? 'fell' : 'grew'} ${number.format(Math.abs(value))}%${Number.isInteger(data.year) && data.year >= 1900 && data.year <= 2100 ? ` in ${data.year}` : ''}.`
      : mode === 'trending' && Number.isFinite(change)
        ? `Global news share ${change < 0 ? 'fell' : 'rose'} ${number.format(Math.abs(change))} percentage points.`
        : `${number.format(value)}% of global news coverage in the latest comparable month.`,
    badge: !growth && Number.isFinite(change) && change !== 0
      ? (change > 0 ? 'Rising' : 'Cooling off')
      : growth ? 'Best for growth comparisons' : 'Best for tracking attention',
  }));
  const summary = mode === 'compare' && items.length === 2
    ? rows[0].score === rows[1].score
      ? `${items[0].name} and ${items[1].name} are tied on real GDP growth.`
      : `${items[0].name} leads ${items[1].name} in real GDP growth by ${number.format(rows[0].score - rows[1].score)} percentage points.`
    : '';
  return { items, summary };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function mountRankings({ actions, more, form, inputs, first, second, content, invoke, onResize, onNotice }) {
  let mode = DECISIONS[0][0];
  let loaded = false;
  let requestId = 0;
  for (const picker of [first, second]) {
    for (const code of codes) {
      const option = element('option', '', countries.of(code));
      option.value = code;
      picker.append(option);
    }
  }
  first.value = 'BR';
  second.value = 'PT';
  async function load() {
    const id = ++requestId;
    const selected = mode;
    loaded = true;
    content.textContent = 'Loading rankings…';
    onResize();
    try {
      const data = await invoke('decision_rankings', { mode: selected, first: first.value, second: second.value });
      if (id !== requestId) return;
      const { items, summary } = rankingCards(selected, data);
      content.textContent = '';
      if (summary) content.append(element('p', 'ranking-winner', summary));
      if (!items.length) content.textContent = 'Not enough comparable results yet.';
      const cards = element('div', selected === 'compare' ? 'rankings compare' : 'rankings');
      for (const item of items) {
        const card = element('article', 'rank-card');
        const bar = element('progress', 'rank-progress');
        bar.max = 100;
        bar.value = item.width;
        bar.setAttribute('aria-label', 'Relative to the largest result');
        card.append(element('strong', '', `#${item.rank} · ${item.name}`), element('p', '', item.takeaway), bar, element('span', 'rank-badge', item.badge));
        cards.append(card);
      }
      content.append(cards);
      if (items.length) content.append(element('p', 'method-note',
        ['economy', 'compare'].includes(selected) ? 'World Bank GDP data via Like Polling' : 'Global news coverage from GDELT via Like Polling'));
      onNotice(items.length ? 'Rankings are up to date.' : 'No rankings available.');
    } catch (err) {
      if (id !== requestId) return;
      content.textContent = String(err);
      onNotice('Couldn’t load rankings.');
    }
    onResize();
  }
  for (const [id, label] of DECISIONS) {
    const button = element('button', 'chip', label);
    button.type = 'button';
    button.dataset.mode = id;
    button.setAttribute('aria-pressed', String(id === mode));
    button.addEventListener('click', () => {
      mode = id;
      for (const other of [...actions.children, ...more.children]) other.setAttribute('aria-pressed', String(other === button));
      inputs.hidden = mode !== 'compare';
      load();
    });
    (id === 'trending' || id === 'compare' ? actions : more).append(button);
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); load(); });
  return { ensureLoaded: () => { if (!loaded) load(); } };
}
