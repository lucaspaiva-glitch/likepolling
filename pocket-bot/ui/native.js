function closePocketWindow() {
  return nativeSave.then(() => window.__TAURI__.window.getCurrentWindow().close()).catch(() => {});
}

function startPocketBot(onReady = () => {}) {
  const room = globalThis.startPocketRoom?.();
  if (!pocketBridge.available) {
    globalThis.startPartners?.();
    onReady();
    return resetSim(true);
  }
  return startLicenseGate(copyNumber => {
    if (copyNumber != null) Promise.resolve(room).then(() => {
      window.pocketOffice?.renderEditionStamp(document.documentElement.dataset.edition, copyNumber);
    });
    startNativeWorkspace();
    onReady();
  });
}

function startNativeWorkspace() {
  globalThis.startPartners?.();
  const room = globalThis.startPocketRoom?.();
  const chat = document.getElementById('chatCard');
  pocketDrop.start();
  chat.addEventListener('click', event => {
    const input = event.target.closest('.source-picker')?.querySelector('input[type=file]');
    if (!input) return;
    event.preventDefault();
    nativeFileAction(null, async () => {
      const paths = await pocketBridge.pick_sources();
      if (!paths.length || !input.isConnected) return;
      const [file] = await nativeFiles(paths.slice(0, 1));
      if (!file || !input.isConnected) return;
      if (input.form) await reviewCopyFile(input.form, file);
      else await addTaskSource(input, file);
    });
  });
  chat.inert = true;
  pocketBridge.brand_book_load().then(state => {
    resetSim(true, state);
    nativeWorkspaceLoaded = true;
  }).catch(() => {
    resetSim(true);
    document.getElementById('storageStatus').textContent = 'Could not open the encrypted Brand Book.';
  }).finally(async () => {
    await room;
    if (typeof startChatOnboarding === 'function') startChatOnboarding();
    chat.inert = false;
  });
  pocketBridge.onFiles(paths => nativeFileAction(document.querySelector('[data-born], [data-editor]'), async () => {
    if (chat.inert || chat.hidden || !paths.length) return;
    if (!document.querySelector('[data-editor]')) return pocketDrop.offerPaths(paths);
    const files = await nativeFiles(paths);
    if (!chat.hidden) receiveChatDrop({pocketFiles: files, preventDefault() {}});
  })).catch(() => {});
  pocketBridge.onWatched(async paths => {
    if (!chat.inert && !chat.hidden) await pocketDrop.offerPaths(paths, true);
  }).catch(() => {});
}

async function nativeFileAction(workspace, action) {
  try { await action(); }
  catch {
    const status = workspace?.querySelector('[data-born-status]') || document.getElementById('storageStatus');
    status.textContent = 'Could not read those files. The originals were not changed.';
  }
}

async function nativeFiles(paths) {
  const files = await pocketBridge.ingest_paths({paths});
  return files.map(({path, name, revision, outcome}) => {
    const source = outcome.Extracted;
    let pocketSource = {text: '', fileStatus: 'Reference only · add a note with key details'};
    if (source) {
      let text = source.Text ?? (source.Json != null ? JSON.stringify(source.Json, null, 2) : '');
      if (source.Audio) {
        const {title, artist, album, sample_rate, bit_depth, channels, duration} = source.Audio;
        text = Object.entries({title, artist, album}).filter(([, value]) => value)
          .map(([key, value]) => key + ': ' + value).join('\n');
        pocketSource.audio = {sampleRate: sample_rate, bitDepth: bit_depth, channels, duration};
      }
      if (source.SampleIndex) text = source.SampleIndex.slice(0, 128)
        .map(sample => [sample.file, sample.ucs, sample.bpm == null ? '' : sample.bpm + ' BPM', sample.pack].filter(Boolean).join(' · ')).join('\n');
      Object.assign(pocketSource, {text: text.trim(), fileStatus: text.trim() || pocketSource.audio ? 'Read on this device' : 'No text found'});
    } else if (outcome.Quarantined) {
      pocketSource.fileStatus = 'Could not read this file · original kept';
    }
    return {
      name, type: /\.pdf$/i.test(name) ? 'application/pdf' : '', pocketSource, pocketPath: path, pocketRevision: revision,
      size: new Blob([pocketSource.text]).size, text: async () => pocketSource.text,
      arrayBuffer: () => /\.(wav|mp3|flac)$/i.test(name) ? pocketBridge.read_audio({path}) : pocketBridge.read_pdf({path})
    };
  });
}

function nativeBook(goal) {
  const ctx = readBrandContext(goal);
  const get = key => ctx.text(key);
  const ideal = [get('brand ideal'), get('core creative idea')].filter(Boolean).join(' · ');
  const brief = type => briefDocument(ctx, type, true).rows.map(([, value]) => value);
  const [why, audience, ideal_and_idea, insight, change, proof, execution, timing_budget, decision_maker] = brief('creative');
  const [objectives, priority, platform, contentIdea, contentAudience, contentChange, contentExecution, contentTiming, contentDecider] = brief('creator');
  const shift = when => ({think: get(when + ' think'), feel: get(when + ' feel'), do_next: get(when + ' do')});
  const gates = getBrandDraft(goal).innovation || {};
  const fields = index => key => gates[index]?.[key] || '';
  const concept = fields(0), pack = fields(1), launch = fields(2), market = fields(3);
  const bool = value => /^(yes|pass)$/i.test(value) ? true : /^(no|fail)$/i.test(value) ? false : null;
  const number = value => value.trim() && Number.isFinite(Number(value.replace(/%$/, ''))) ? Number(value.replace(/%$/, '')) : null;
  const benchmark = value => ({high: 'High', low: 'Low'})[value.toLowerCase()] || null;
  return {
    name: ctx.name,
    dna: {roper_values: get('consumer values'), brand_ideal: get('brand ideal'), personality: get('brand personality')},
    positioning: {demand_segment: ctx.text('demand segment', get('audience')), functional_benefit: get('functional benefit'),
      reasons_to_believe: get('reasons to believe'), emotional_benefit: get('emotional benefit')},
    narrative: {creative_idea: get('core creative idea'), consumer_insight: ctx.text('root why', get('consumer insight'))},
    identity: {brand_assets: [...ctx.locks.visual, ...ctx.locks.colors, ...ctx.locks.sonic].join(' · '), banned_claims: ctx.locks.banned.join(' · ')},
    today: shift('today'),
    desired: shift('desired'),
    creative_brief: {why, audience, ideal_and_idea, insight, change, proof, execution, timing_budget, decision_maker},
    branded_content_brief: {objectives, priority, platform, ideal_and_idea: contentIdea || ideal, audience: contentAudience,
      change: contentChange, execution: contentExecution, timing_budget: contentTiming, decision_maker: contentDecider},
    innovation: {
      concept_evidence: {observation: gates[0]?.observation ?? ctx.pulse, first_why: concept('first why'), root_why: gates[0]?.['root why'] ?? get('root why'),
        benefit: gates[0]?.benefit ?? get('functional benefit'), proof: gates[0]?.rtb ?? get('reasons to believe'),
        end_line: gates[0]?.['end line'] ?? get('end line'), purchase_intent: number(concept('itp')), relevance: number(concept('relevance')),
        expensiveness: number(concept('expensiveness')), differentiation: number(concept('differentiation')),
        incremental: bool(concept('incremental')), relevant: bool(concept('relevant')), different: bool(concept('different')),
        acceptors: concept('acceptors'), rejecters: concept('rejecters')},
      pack_and_visual: {shelf_standout: bool(pack('stand-out')), findability: bool(pack('findability')),
        brand_image: bool(pack('weighted brand image')), brand_assets_match: bool(pack('assets match'))},
      launch_evidence: {trial: benchmark(launch('trial')), repeat: benchmark(launch('repeat')), forecast_percent: number(launch('forecast')),
        within_category_percent: number(launch('within-category')), outside_category_percent: number(launch('outside-category')),
        price_change_percent: number(launch('price change')), price_elasticity: number(launch('elasticity')),
        baseline_volume: number(launch('base volume')), cannibalization_percent: number(launch('cannibalization'))},
      market_evidence: {period: market('period'), awareness: market('awareness'), penetration: market('penetration'), frequency: market('frequency'),
        occasions: market('occasions'), source_of_volume: market('source of volume'), barriers: market('barriers')}
    }
  };
}

function nativeBrainCard(title = 'Like Polling · Offline brain', copy) {
  return `<aside class="book-section">
    <h4>${title}</h4>
    <p role="status" data-brain-status></p>
    <form onsubmit="event.preventDefault(); searchNativeBrain(this)">
      <label class="brand-field">${copy?.search ?? 'Search public data'}<input name="query" maxlength="160" required></label>
      <div class="inline-actions">
        <button class="act-btn">${copy?.submit ?? 'Search offline'}</button>
        <button class="act-btn" type="button" onclick="selectNativeBrain(this)">${copy?.bundle ?? 'Choose bundle'}</button>
        <button class="act-btn" type="button" onclick="fetchNativePulse(this)">${copy?.trends ?? 'Check live trends'}</button>
      </div>
    </form>
    <div data-brain-results></div>
  </aside>`;
}

async function refreshNativeBrain(card) {
  const status = card.querySelector('[data-brain-status]');
  const copy = card.pocketMacroQuery && macroLocale();
  try {
    const brain = await pocketBridge.brain_status();
    status.textContent = brain.available ? copy?.offline ?? 'Offline bundle ready.'
      : copy?.choose ?? 'No offline bundle yet. Choose a downloaded Like Polling bundle.';
  } catch { status.textContent = copy?.error ?? 'Could not read this offline bundle.'; }
}

async function selectNativeBrain(button) {
  const card = button.closest('aside');
  try {
    if (await pocketBridge.pick_brain()) {
      card.querySelector('[data-brain-results]').replaceChildren();
      await refreshNativeBrain(card);
    }
  } catch {
    const copy = card.pocketMacroQuery && macroLocale();
    card.querySelector('[data-brain-status]').textContent = copy?.choose ?? 'Choose a valid Like Polling offline bundle.';
  }
}

let pendingPocketThoughts = 0;
async function withPocketThinking(action) {
  const figure = document.getElementById('orbWrap');
  if (++pendingPocketThoughts === 1) {
    figure.toggleAttribute('data-thinking', true);
    globalThis.window?.pocketOffice?.setThinking('native', true);
  }
  try {
    return await action();
  } finally {
    if (--pendingPocketThoughts === 0) {
      figure.toggleAttribute('data-thinking', false);
      globalThis.window?.pocketOffice?.setThinking('native', false);
    }
  }
}

async function searchNativeBrain(form) {
  const query = String(new FormData(form).get('query') || '').trim();
  if (!query) return;
  const parsed = nativeBrainChatQuery(query);
  const original = form.closest('aside').pocketMacroQuery;
  return renderNativeBrainResults(form.closest('aside'), original?.display === query ? original.args
    : parsed?.domain === 'world_bank' ? parsed : parsed?.queries ? {...parsed, query} : {query});
}

const nativeBrainAliases = [
  ['United States', /\b(?:united states(?: of america)?|estados unidos|etats unis|vereinigte staaten|eua|ee\.? ?uu|u\.s\.?a?)\b|米国|アメリカ|(?:ال|لل)ولايات المتحدة/gi],
  ['Brazil', /\b(?:brazil|brasil|bresil|brasilien)\b|ブラジル|البرازيل/gi],
  ['United Kingdom', /\b(?:united kingdom|great britain|reino unido|royaume uni|vereinigtes konigreich|u\.?k\.?)\b|英国|イギリス|المملكة المتحدة/gi],
  ['France', /\b(?:france|franca|francia|frankreich)\b|フランス|فرنسا/gi],
  ['Germany', /\b(?:germany|alemanha|alemania|allemagne|deutschland)\b|ドイツ|المانيا/gi],
  ['Japan', /\b(?:japan|japao|japon)\b|日本|اليابان/gi],
  ['Spain', /\b(?:spain|espanha|espana|espagne|spanien)\b|スペイン|اسبانيا/gi],
  ['Portugal', /\bportugal\b|ポルトガル|البرتغال/gi]
];
let nativeRegionNames;

function foldBrainText(text) {
  return text.replace(/[’']/g, '').normalize('NFD')
    .replace(/([\p{Script=Latin}\p{Script=Arabic}])\p{M}+/gu, '$1').normalize('NFC');
}

function regionAliases() {
  if (nativeRegionNames) return nativeRegionNames;
  const locales = ['en', 'pt', 'pt-PT', 'es', 'fr', 'de', 'ja', 'ar']
    .map(locale => new Intl.DisplayNames([locale], {type: 'region', fallback: 'none'}));
  const names = new Map();
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  for (const code of letters.flatMap(first => letters.map(second => first + second))) {
    if (/^(?:XA|XB|ZZ)$/.test(code)) continue;
    const english = locales[0].of(code);
    if (!english) continue;
    for (const region of locales) {
      const alias = foldBrainText(region.of(code) || '').replace(/-/g, ' ').toLowerCase();
      if (alias && !names.has(alias)) names.set(alias, english);
    }
  }
  return nativeRegionNames = [...names].map(([alias, name]) => {
    const source = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = /\p{Script=Latin}/u.test(alias) ? `(?<![\\p{L}\\p{N}])${source}(?![\\p{L}\\p{N}])`
      : /\p{Script=Arabic}/u.test(alias)
        ? `(?<![\\p{L}])[وفبكل]?${alias.startsWith('ال') ? `(?:ال|لل)${source.slice(2)}` : source}(?![\\p{L}])`
        : source;
    return [name, new RegExp(pattern, 'giu'), alias];
  });
}

function nativeBrainCountries(input, folded) {
  const text = folded.replace(/-/g, ' ');
  const german = /\b(?:bip|bruttoinlandsprodukt)\b/i.test(text);
  const find = ([name, pattern], aliased) => [...text.matchAll(pattern)]
    .map(match => ({name, aliased, start: match.index, end: match.index + match[0].length}));
  const matches = [
    ...nativeBrainAliases.flatMap(entry => find(entry, true)),
    ...regionAliases().filter(([, , alias]) => german || alias !== 'island').flatMap(entry => find(entry)),
    ...(/\bUSA?\b/.test(input) ? find(['United States', /\bUSA?\b/gi], true) : [])
  ].sort((a, b) => b.end - b.start - (a.end - a.start) || Boolean(b.aliased) - Boolean(a.aliased));
  const found = [];
  for (const match of matches) {
    if (found.every(other => match.end <= other.start || match.start >= other.end)) found.push(match);
  }
  found.sort((a, b) => a.start - b.start);
  return {countries: [...new Set(found.map(match => match.name))], aliased: found.some(match => match.aliased)};
}

function nativeBrainChatQuery(text) {
  if (/^https?:\/\//i.test(text)) return;
  const input = text.replace(/[’']/g, '');
  const folded = foldBrainText(input);
  const publicData = /\blike polling\b/i.test(input) &&
    (/\blike polling\s*:/i.test(input) || /\b(?:data|trends?|rankings?|search|look up|news|gdelt)\b/i.test(input));
  const localizedGdp = /\b(?:pib|bip|produto interno bruto|producto interno bruto|produit interieur brut|bruttoinlandsprodukt)\b|الناتج المحلي الاجمالي|国内総生産/i;
  const localizedInflation = /\b(?:inflacao|inflacion)\b|التضخم|インフレ/i;
  const inflation = /\binflation\b/i.test(input) || localizedInflation.test(folded);
  const gdp = /\b(?:gdp|gross domestic product)\b/i.test(input) || localizedGdp.test(folded);
  const rankings = /\byoutube\b/i.test(input) && /\b(?:top|trend(?:ing|s)?|rank(?:s|ed|ings?)?|charts?)\b/i.test(input);
  const macro = /\b(?:macro(?:economic)?|economic|economy) (?:stats?|statistics|data|trends?|numbers)\b/i.test(input);
  const economy = !rankings && (gdp || inflation || macro || /\bworld bank\b/i.test(input));
  const trend = !economy && consumerTrendTopic(folded);
  if (trend && !(trend === 'tech' && /\byoutube\b/i.test(input))) {
    const {countries} = nativeBrainCountries(input, folded);
    const country = countries.length && regionCode(countries[0]);
    const topic = trend === 'consumer' && !country && /\b(?:worldwide|global(?:ly)?)\b/i.test(folded) ? 'worldwide' : trend;
    const [query, domain] = trendSearches[topic];
    return {query, domain, trend: topic, ...(country && {country})};
  }
  if (!publicData && !economy && !rankings) return;

  const searchTerms = query => (query.match(/[\p{L}\p{N}]+/gu) || []).filter(word =>
    !/^(?:what|whats|is|are|the|of|for|in|on|a|an|show|me|tell|about|give|latest|current|please|data|and|from)$/i.test(word));
  if (economy) {
    const {countries, aliased} = nativeBrainCountries(input, folded);
    if (macro && !gdp && !inflation) {
      const asked = [
        /\b(?:unemployment|desemprego|desempleo|chomage|arbeitslosigkeit)\b/i.test(folded) && 'Unemployment',
        /\b(?:population|populacao|poblacion|bevolkerung)\b/i.test(folded) && 'Population'
      ].filter(Boolean);
      const queries = (countries.length ? countries : ['']).flatMap(country =>
        (asked.length ? asked : ['GDP']).map(metric => [country, metric].filter(Boolean).join(' ')));
      return {query: queries[0], domain: 'world_bank', ...(queries.length > 1 && {queries})};
    }
    const metric = gdp
      ? /\b(?:per (?:capita|person)|pro kopf|por habitante|par habitant)\b|一人当たり|للفرد/i.test(folded) ? 'GDP per person'
        : /\b(?:growth|crecimiento|crescimento|croissance|wachstum)\b|成長|نمو/i.test(folded) ? 'GDP growth' : 'GDP'
      : inflation ? 'Inflation' : '';
    if (metric && (aliased || countries.length > 1 || localizedGdp.test(folded) || localizedInflation.test(folded) ||
      /[\p{Script=Arabic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(folded))) {
      const year = input.match(/\b(?:19|20)\d{2}\b/)?.[0];
      const search = names => [...names, metric, year].filter(Boolean).join(' ');
      return {query: search(countries), domain: 'world_bank',
        ...(countries.length > 1 && {queries: countries.map(country => search([country]))})};
    }
    const query = input.replace(/\bgross domestic product\b/gi, 'GDP')
      .replace(/\b(?:U\.?S\.?A?\.?|United States of America)\b/gi, 'United States')
      .replace(/\b(?:U\.?K\.?|Great Britain)\b/gi, 'United Kingdom')
      .replace(/\bper capita\b/gi, 'per person')
      .replace(/\b(?:like polling|world bank)\b/gi, '');
    return {query: searchTerms(query).join(' ') || 'World Bank', domain: 'world_bank'};
  }
  if (rankings) {
    const terms = searchTerms(input.replace(/\blike polling\b/gi, '')).filter(word =>
      !/^(?:youtube|top|trend(?:ing|s)?|rank(?:s|ed|ings?)?|charts?|videos?)$/i.test(word));
    return {query: ['YouTube', ...(terms.length ? terms : ['Rank'])].join(' '), domain: 'rankings'};
  }
  const query = input.replace(/\blike polling\b/gi, '')
    .replace(/^\s*(?:show me|look up|search for)\s+/i, '').replace(/^\W+|\W+$/g, '');
  return {query: query || 'Like Polling'};
}

function showNativeBrainChat(args) {
  const macro = args.domain === 'world_bank';
  const copy = macro ? macroLocale() : undefined;
  const gdp = macro && /\bgdp\b/i.test(args.query);
  const title = copy ? 'Like Polling · ' + copy.live + (gdp ? ' / PIB' : '') : gdp
    ? 'Like Polling · Live Data / GDP' : 'Like Polling · Live Data';
  const message = addMsg('bot', nativeBrainCard(title, copy), false);
  const card = message.querySelector('aside');
  const field = card.querySelector('input[name=query]');
  if (copy) {
    const countries = nativeBrainCountries(args.query, foldBrainText(args.query)).countries.map(country => {
      const code = regionCode(country);
      return code ? new Intl.DisplayNames([copy.locale], {type: 'region'}).of(code) : country;
    });
    const metric = !gdp ? copy.search
      : /\bgdp per person\b/i.test(args.query) ? copy.metrics[2][0]
        : /\bgdp growth\b/i.test(args.query) ? copy.metrics[1][0] : 'PIB';
    const year = gdp && args.query.match(/\b(?:19|20)\d{2}\b/)?.[0];
    const display = [metric, ...countries, year].filter(Boolean).join(' · ');
    field.value = display;
    card.pocketMacroQuery = {display, args};
  } else field.value = [args.query, countryName(args.country)].filter(Boolean).join(' ');
  card.querySelector('[data-brain-status]').textContent = copy?.offline ?? 'Results from the offline brain.';
  card.insertBefore(card.querySelector('[data-brain-results]'), card.querySelector('form'));
  document.getElementById('chatCard').dataset.view = 'chat';
  scrollBrandPanel(message);
  const chat = globalThis.window?.pocketChat;
  if (chat) message.dataset.chatArriving = '';
  const finish = chat?.thinking(message.parentElement, message);
  return renderNativeBrainResults(card, args).finally(finish).then(complete => {
    if (complete && card.isConnected && window.pocketOffice) playOfficeCue('reply', roomSound?.reply);
  });
}

async function queryNativeBrain({queries, trend, ...args}) {
  const results = await Promise.all((queries || [args.query]).map(async query => {
    const result = await pocketBridge.brain_query({...args, query});
    const undated = query.replace(/\b(?:19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
    if (args.domain !== 'world_bank' || !result.available || result.documents.length || !undated || undated === query) return result;
    return pocketBridge.brain_query({...args, query: undated});
  }));
  const available = results.every(result => result.available);
  let documents = results.flatMap(result => result.documents);
  if (trend && trend !== 'tech') documents = documents.filter(doc => isChartEntry(doc, trend));
  // Only the live refresh carries a worldwide chart.
  if (trend === 'worldwide' && available && !documents.length) {
    return queryNativeBrain({...args, query: trendSearches.consumer[0], trend: 'consumer'});
  }
  return {available, documents};
}

function isChartEntry(doc, trend) {
  const chart = {music: 'youtube_music_chart', worldwide: 'youtube_worldwide'}[trend] || 'youtube_trending';
  if (trend === 'consumer' && doc.source_table === 'youtube_worldwide') return true;
  // Refreshed records have no video category, only the chart name "Trending".
  return doc.source_table === chart && (trend !== 'gaming' || ['Gaming', 'Trending'].includes(brainDetails(doc).category));
}

const worldBankMetrics = {
  'NY.GDP.MKTP.CD': ['Economy size (GDP)', 'the economy was worth', 'USD', true],
  'NY.GDP.MKTP.KD.ZG': ['GDP growth', 'the economy’s annual growth rate was', '%'],
  'NY.GDP.PCAP.CD': ['GDP per person', 'economic output per person was', 'USD'],
  'NY.GDP.PCAP.PP.CD': ['GDP per person, adjusted for purchasing power', 'economic output per person adjusted for local prices was', 'PPP'],
  'NY.GDP.MKTP.PP.CD': ['Economy size (GDP), adjusted for purchasing power', 'the economy adjusted for local prices was worth', 'PPP', true],
  'FP.CPI.TOTL.ZG': ['Inflation', 'annual consumer price inflation was', '%'],
  'SL.UEM.TOTL.ZS': ['Unemployment', 'the unemployment rate was', '%'],
  'SP.POP.TOTL': ['Population', 'the population was', 'people']
};

function nativeBrainYear(doc) {
  return String(doc.ref_date || '').match(/^\d{4}/)?.[0] || '';
}

const trendSearches = {
  tech: ['github', 'github_ai'],
  gaming: ['youtube trending Gaming', 'rankings'],
  music: ['youtube music', 'rankings'],
  consumer: ['YouTube Trending', 'rankings'],
  worldwide: ['YouTube Worldwide Trending', 'rankings']
};

function consumerTrendTopic(folded) {
  if (/\b(?:my|our|brand|book|write|draft|make|create)\b/i.test(folded)) return;
  const topics = 'tech|technology|gaming|games?|music|songs?|consumer|creator';
  const signals = 'trends?|trending|demand|charts?';
  const match = folded.match(new RegExp(`\\b(${topics})\\s+(?:${signals})\\b|\\b(?:${signals})\\s+(?:in\\s+)?(${topics})\\b`, 'i'));
  const word = (match?.[1] || match?.[2])?.toLowerCase();
  if (!word) return;
  return /^tech/.test(word) ? 'tech' : /^gam/.test(word) ? 'gaming' : /^(?:music|song)/.test(word) ? 'music' : 'consumer';
}

function plainCount(value) {
  return new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1}).format(value);
}

function shortTitle(text) {
  return text.length > 48 ? text.slice(0, 47).trimEnd() + '…' : text;
}

function countryName(code) {
  return /^[A-Z]{2}$/.test(code || '') ? new Intl.DisplayNames(['en'], {type: 'region'}).of(code) : '';
}

function brainDetails(doc) {
  try { return JSON.parse(doc.metadata_json) || {}; } catch { return {}; }
}

// Exported bodies open with the table name and close with the country and date.
function brainFacts(doc) {
  const label = String(doc.source_table || '').replaceAll('_', ' ');
  return doc.body.split('\n').filter(line => line !== label && line !== doc.ref_date && line !== countryName(doc.country_code));
}

function isBrainVideo(doc) {
  return brainDetails(doc).video_id != null;
}

function plainBrainRow(doc) {
  const table = doc.source_table || '';
  const place = countryName(doc.country_code);
  const join = parts => parts.filter(Boolean).join(' · ');
  const facts = brainFacts(doc);
  if (isBrainVideo(doc)) {
    const {channel_title: channel, rank, views_per_day: daily, like_rate: liked} = brainDetails(doc);
    return [doc.title, join([channel, place, rank && '#' + rank,
      daily != null && 'about ' + plainCount(daily) + ' views a day',
      liked != null && (liked * 100).toFixed(1) + '% of viewers liked it'])];
  }
  if (/^news_(?:world|wire|archive|shorts)$/.test(table)) return [doc.title, join(['News headline', place, doc.ref_date])];
  if (/coverage_monthly$/.test(table)) {
    const share = Number(doc.body.match(/coverage share: ([\d.]+)/)?.[1]);
    return [doc.title, join([Number.isFinite(share) && +share.toFixed(1) + '% share of news coverage', doc.ref_date?.slice(0, 7)])];
  }
  if (table === 'github_new_devs_weekly') {
    const accounts = Number(doc.body.match(/(\d+) new GitHub accounts/)?.[1]);
    return [doc.title, join([Number.isFinite(accounts) && accounts.toLocaleString('en-US') + ' new developer accounts', doc.ref_date])];
  }
  if (table.startsWith('github_')) {
    const about = facts.find(line => line !== 'GitHub AI repositories');
    return [doc.title, join([about?.slice(0, 200), 'GitHub AI project'])];
  }
  if (table.startsWith('gdelt_')) {
    const [, events, articles] = doc.body.match(/(\d+) events and (\d+) articles/) || [];
    return [doc.title.replace('GDELT events', 'News events'),
      join([events && `${plainCount(Number(events))} events in ${plainCount(Number(articles))} news articles`, doc.ref_date])];
  }
  if (table === 'company_financials') {
    const money = name => {
      const value = doc.body.match(new RegExp(name + ': (-?\\d+(?:\\.\\d+)?)'))?.[1];
      return value != null && `${name} ${value < 0 ? '−' : ''}$${plainCount(Math.abs(value))}`;
    };
    return [doc.title, join([money('Revenue'), money('Profit'), 'Source: SEC filings'])];
  }
  if (table === 'politics_trending') return [doc.title, facts.join(' · ')];
  if (table === 'entities') return [doc.title, join([facts[2], 'Tracked by Like Polling'])];
  if (table === 'entity_metrics') {
    const name = doc.title.replace(/ \S+ metrics$/, '');
    return [name + ' · audience', facts.find(line => line !== doc.title)?.slice(0, 200) || 'Audience views and comments'];
  }
  return [doc.title, doc.body.slice(0, 500)];
}

const macroLocales = {
  'pt-PT': {
    live: "Dados em direto",
    offline: "Resultados da base de dados sem ligação.",
    search: "Pesquisar dados públicos",
    submit: "Pesquisar sem ligação",
    bundle: "Escolher base de dados",
    trends: "Consultar tendências em direto",
    searching: "A pesquisar neste dispositivo…",
    empty: "Não foram encontrados registos.",
    choose: "Escolhe primeiro uma base de dados sem ligação.",
    error: "Não foi possível pesquisar nesta base de dados.",
    takeaway: "Em resumo",
    source: "Fonte: Banco Mundial.",
    missing: "Não há um valor disponível nesta versão.",
    indicator: "Indicador económico",
    reported: "o valor registado foi",
    people: " pessoas",
    ppp: " (dólares internacionais)",
    liveHeading: "Dados em direto da Like Polling",
    countryPrompt: "Indica um país para consultar dados do Banco Mundial, por exemplo «PIB dos EUA».",
    unavailable: "A base de dados completa está nas aplicações para Windows, Mac e Android. Liga-te à Internet para consultar os dados em direto da Like Polling, ou adiciona um ficheiro para trabalhar sem ligação.",
    advice: "avalia a dimensão do mercado antes de preparares a proposta",
    metrics: [
      ["Dimensão da economia (PIB)","a economia valia"],
      ["Crescimento do PIB","a taxa anual de crescimento da economia foi"],
      ["PIB por habitante","a produção por habitante foi de"],
      ["PIB por habitante em paridade do poder de compra","a produção por habitante ajustada aos preços locais foi de"],
      ["PIB em paridade do poder de compra","a economia ajustada aos preços locais valia"],
      ["Inflação","a inflação anual dos preços no consumidor foi de"],
      ["Desemprego","a taxa de desemprego foi de"],
      ["População","a população era de"],
    ]
  },
  'pt': {
    live: "Dados ao vivo",
    offline: "Resultados da base de dados sem conexão.",
    search: "Pesquisar dados públicos",
    submit: "Pesquisar sem conexão",
    bundle: "Escolher base de dados",
    trends: "Consultar tendências ao vivo",
    searching: "Buscando neste dispositivo…",
    empty: "Nenhum registro encontrado.",
    choose: "Escolha primeiro uma base de dados sem conexão.",
    error: "Não foi possível buscar nesta base de dados.",
    takeaway: "Em resumo",
    source: "Fonte: Banco Mundial.",
    missing: "Não há valor disponível nesta versão.",
    indicator: "Indicador econômico",
    reported: "o valor registrado foi",
    people: " pessoas",
    ppp: " (dólares internacionais)",
    liveHeading: "Dados ao vivo da Like Polling",
    countryPrompt: "Informe um país para consultar dados do Banco Mundial, por exemplo «PIB dos EUA».",
    unavailable: "A base de dados completa está nos aplicativos para Windows, Mac e Android. Conecte-se à internet para consultar os dados ao vivo da Like Polling ou adicione um arquivo para trabalhar sem conexão.",
    advice: "avalie o tamanho do mercado antes de preparar sua proposta",
    metrics: [
      ["Tamanho da economia (PIB)","a economia valia"],
      ["Crescimento do PIB","a taxa anual de crescimento da economia foi"],
      ["PIB por habitante","a produção por habitante foi de"],
      ["PIB por habitante em paridade do poder de compra","a produção por habitante ajustada aos preços locais foi de"],
      ["PIB em paridade do poder de compra","a economia ajustada aos preços locais valia"],
      ["Inflação","a inflação anual ao consumidor foi de"],
      ["Desemprego","a taxa de desemprego foi de"],
      ["População","a população era de"],
    ]
  },
  'es': {
    live: "Datos en directo",
    offline: "Resultados de la base de datos sin conexión.",
    search: "Buscar datos públicos",
    submit: "Buscar sin conexión",
    bundle: "Elegir base de datos",
    trends: "Consultar tendencias en directo",
    searching: "Buscando en este dispositivo…",
    empty: "No se encontraron registros.",
    choose: "Elige primero una base de datos sin conexión.",
    error: "No se pudo buscar en esta base de datos.",
    takeaway: "En resumen",
    source: "Fuente: Banco Mundial.",
    missing: "No hay un valor disponible en esta versión.",
    indicator: "Indicador económico",
    reported: "el valor registrado fue",
    people: " personas",
    ppp: " (dólares internacionales)",
    liveHeading: "Datos en directo de Like Polling",
    countryPrompt: "Indica un país para consultar datos del Banco Mundial, por ejemplo «PIB de EE. UU.».",
    unavailable: "La base de datos completa está en las aplicaciones para Windows, Mac y Android. Conéctate a internet para consultar los datos en directo de Like Polling o añade un archivo para trabajar sin conexión.",
    advice: "evalúa el tamaño del mercado antes de preparar tu propuesta",
    metrics: [
      ["Tamaño de la economía (PIB)","el valor de la economía fue de"],
      ["Crecimiento del PIB","la tasa anual de crecimiento de la economía fue del"],
      ["PIB por habitante","la producción por habitante fue de"],
      ["PIB por habitante en paridad de poder adquisitivo","la producción por habitante ajustada a los precios locales fue de"],
      ["PIB en paridad de poder adquisitivo","el valor de la economía ajustado a los precios locales fue de"],
      ["Inflación","la inflación anual de los precios de consumo fue del"],
      ["Desempleo","la tasa de desempleo fue del"],
      ["Población","la población era de"],
    ]
  },
};

function macroLocale() {
  const code = typeof curLang === 'string' ? curLang : 'en';
  const locale = {'pt-PT': 'pt-PT', pt: 'pt-BR', 'pt-BR': 'pt-BR', es: 'es-ES', 'es-ES': 'es-ES'}[code];
  const copy = macroLocales[locale === 'pt-BR' ? 'pt' : locale === 'es-ES' ? 'es' : locale];
  return copy && {...copy, locale};
}

const worldBankAdvice = {
  'NY.GDP.MKTP.CD': 'size your slice of this market before pitching it',
  'NY.GDP.MKTP.KD.ZG': 'plan your demand forecast around that pace',
  'NY.GDP.PCAP.CD': 'set your price against local spending power',
  'NY.GDP.PCAP.PP.CD': 'set your price against local spending power',
  'NY.GDP.MKTP.PP.CD': 'size your slice of this market before pitching it',
  'FP.CPI.TOTL.ZG': 'check your price still feels fair to buyers',
  'SL.UEM.TOTL.ZS': 'weigh how cautious buyers may be with money',
  'SP.POP.TOTL': 'size your reachable audience from this'
};

function buyerTakeaway(documents) {
  const videos = documents.filter(isBrainVideo);
  if (videos.length) {
    const top = videos.reduce((best, doc) => (brainDetails(doc).views_per_day ?? -1) > (brainDetails(best).views_per_day ?? -1) ? doc : best);
    const {hook, views_per_day: daily} = brainDetails(top);
    const place = countryName(top.country_code);
    return `Takeaway: “${shortTitle(hook || top.title)}” is pulling attention${place ? ' in ' + place : ''}${
      daily != null ? ', about ' + plainCount(daily) + ' views a day' : ''}. Test your hook against it.`;
  }
  const doc = documents[0];
  if (!doc) return '';
  const id = doc.body.match(/\bWorld Bank indicator\s+([A-Z0-9.]+):/i)?.[1].toUpperCase();
  if (id) {
    const copy = macroLocale();
    const {fact} = worldBankRow(doc, copy);
    return !fact || !worldBankAdvice[id] ? '' : `${copy?.takeaway ?? 'Takeaway'}: ${fact} — ${copy?.advice ?? worldBankAdvice[id]}.`;
  }
  const table = doc.source_table || '';
  const [title, detail] = plainBrainRow(doc);
  if (table === 'github_new_devs_weekly') return `Takeaway: ${title}: ${detail.split(' · ')[0]} — a sign of where tech talent is growing.`;
  if (table.startsWith('github_')) return `Takeaway: Builders are working on “${shortTitle(title)}” — check it before you pitch a tech idea.`;
  if (/^news_(?:world|wire|archive|shorts)$/.test(table)) return `Takeaway: In the news: “${shortTitle(title)}” — check your message against it.`;
  if (table === 'company_financials') return `Takeaway: ${title}: ${detail.replace(' · Source: SEC filings', '')}.`;
  if (table.startsWith('gdelt_') || /coverage_monthly$/.test(table)) return `Takeaway: ${title}: ${detail.split(' · ')[0]}.`;
  return '';
}

function nativeBrainRow(doc) {
  return worldBankRow(doc, macroLocale())?.row ?? plainBrainRow(doc);
}

function worldBankRow(doc, copy) {
  const code = /\b[A-Z]{2,}(?:\.[A-Z0-9]{2,}){2,}\b/g;
  const measurement = doc.body.match(/\bWorld Bank indicator\s+([A-Z0-9.]+):\s*([^\n]*)/i);
  if (!measurement) return;
  const id = measurement[1].toUpperCase();
  const [defaultLabel, defaultMeaning, unit, compact] = worldBankMetrics[id] || ['Economic indicator', 'the reported value was'];
  const [label, meaning] = copy ? copy.metrics[Object.keys(worldBankMetrics).indexOf(id)] ?? [copy.indicator, copy.reported]
    : [defaultLabel, defaultMeaning];
  const raw = measurement[2].trim();
  const value = /^[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(raw) ? Number(raw) : NaN;
  const year = nativeBrainYear(doc);
  const englishPlace = doc.title.includes(':') ? doc.title.split(':')[0].trim() : doc.title
    .replace(/\s+(?:GDP(?: per (?:person|capita)| growth)?|inflation|unemployment|population)$/i, '').replace(code, '').trim();
  const region = copy && (/^[A-Z]{2}$/.test(doc.country_code ?? '') ? doc.country_code : regionCode(englishPlace));
  const place = copy && region ? new Intl.DisplayNames([copy.locale], {type: 'region'}).of(region) : englishPlace;
  const title = [place, label, year].filter(Boolean).join(' · ');
  const source = copy?.source ?? 'Source: World Bank.';
  if (!Number.isFinite(value)) return {row: [title, (copy?.missing ?? 'No value is available in this snapshot.') + ' ' + source]};
  const absolute = Math.abs(value);
  const prefix = (value < 0 ? '−' : '') + (unit === 'USD' || unit === 'PPP' ? '$' : '');
  const magnitude = compact && [[1e12,'T',2], [1e9,'B',1], [1e6,'M',1]].find(([scale]) => absolute >= scale);
  const unitLabel = unit === 'PPP' ? ' (international dollars)' : unit === '%' ? '%' : unit === 'people' ? ' people' : '';
  const formatted = prefix + (magnitude ? (absolute / magnitude[0]).toFixed(magnitude[2]) + magnitude[1]
    : absolute.toLocaleString('en-US', {maximumFractionDigits: unit === 'USD' || unit === 'PPP' || unit === 'people' ? 0 : 2})) + unitLabel;
  const translated = copy && new Intl.NumberFormat(copy.locale, {
    ...(unit === 'USD' ? {style: 'currency', currency: 'USD', currencyDisplay: 'code'} : unit === '%' ? {style: 'percent'} : {}),
    ...(compact ? {notation: 'compact', compactDisplay: 'long'} : {}),
    maximumFractionDigits: compact || unit === '%' || !unit ? 2 : 0
  }).format(unit === '%' ? value / 100 : value) + (unit === 'people' ? copy.people : unit === 'PPP' ? copy.ppp : '');
  const takeaway = place ? (copy ? (copy.locale === 'es-ES' ? 'En ' : 'Em ') : 'For ') + place + ', ' + meaning
    : meaning[0].toUpperCase() + meaning.slice(1);
  const fact = takeaway + ' ' + (translated || formatted) + (year ? (copy ? (copy.locale === 'es-ES' ? ' en ' : ' em ') : ' in ') + year : '');
  return {row: [title, fact + '. ' + source], fact};
}

async function renderNativeBrainResults(card, args) {
  const results = card.querySelector('[data-brain-results]');
  const updateResults = (content, html = false) => {
    const stream = card.closest('#chatCard[data-view=chat] #chatStream');
    const atEnd = stream && stream.scrollHeight - stream.clientHeight - stream.scrollTop <= 24;
    if (html) results.innerHTML = content;
    else results.textContent = content;
    if (atEnd) stream.scrollTo({top: stream.scrollHeight, behavior: 'instant'});
  };
  const copy = args.domain === 'world_bank' ? macroLocale() : undefined;
  results.textContent = copy?.searching ?? 'Searching locally…';
  try {
    const {available, documents: found} = await withPocketThinking(() => queryNativeBrain(args));
    const documents = copy ? found.filter(doc => worldBankRow(doc, copy)) : found;
    if (!available || !documents.length) {
      updateResults(available ? copy?.empty ?? 'No matching records.' : copy?.choose ?? 'Choose an offline bundle first.');
      return;
    }
    const gdp = args.domain === 'world_bank' && /\bgdp\b/i.test(args.query);
    const ordered = gdp ? [...documents].sort((a, b) => nativeBrainYear(b).localeCompare(nativeBrainYear(a))) : documents;
    const takeaway = buyerTakeaway(ordered);
    updateResults(decisionRows(ordered.map(nativeBrainRow), false, takeaway), true);
    return true;
  } catch { updateResults(copy?.error ?? 'Could not search this offline bundle.'); }
}

const webDataUnavailable = 'The full offline public-data bundle lives in the Windows, Mac, and Android apps. Connect to the internet to check live Like Polling data here, or drop your own file for offline help.';
const liveStatCodes = {
  'Economy size (GDP)': 'NY.GDP.MKTP.CD', 'Economic growth': 'NY.GDP.MKTP.KD.ZG', 'GDP per person': 'NY.GDP.PCAP.CD',
  'Inflation (prices)': 'FP.CPI.TOTL.ZG', 'Unemployment': 'SL.UEM.TOTL.ZS', 'Population': 'SP.POP.TOTL'
};

// Phone keyboards often leave "us gdp" in lower case; "tell us" stays a pronoun.
function upperUs(text) {
  return text.replace(/(?<!\b(?:give|tell|show|send|for)\s)\bus(?=\s+(?:gdp|inflation|population|unemployment)\b)/gi, 'US');
}

function webPublicDataQuery(text) {
  const input = upperUs(text);
  const folded = foldBrainText(input);
  if (/^(?:(?:show me|give me|what(?:'s| is)|what are)\s+)?(?:the\s+)?(?:(?:latest|live|today'?s|world|top|like polling)\s+)*(?:news|headlines)(?:\s+(?:today|now|in|for|from|on|about)\b|[?.!]*$)/i.test(folded)) {
    return {domain: 'news'};
  }
  const brain = nativeBrainChatQuery(input);
  if (brain || /^https?:\/\//i.test(text)) return brain;
  if (!/\b(?:population|populacao|poblacion|bevolkerung|unemployment|desemprego|desempleo|chomage|arbeitslosigkeit)\b/i.test(folded)) return;
  if (/\b(?:world|global|rate)\b/i.test(folded) || nativeBrainCountries(input, folded).countries.length) {
    return {query: text, domain: 'world_bank'};
  }
}

function regionCode(name) {
  const english = new Intl.DisplayNames(['en'], {type: 'region', fallback: 'none'});
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  return letters.flatMap(first => letters.map(second => first + second))
    .find(code => english.of(code) === name && new Intl.Locale('und-' + code).region === code);
}

function liveVideoList(title, items) {
  const rows = items.slice(0, 5).map((item, index) => [`${index + 1}. ${item.title}`, item.channel_title,
    item.views_per_day != null ? plainCount(item.views_per_day) + ' views a day'
      : item.view_count != null && plainCount(item.view_count) + ' views'].filter(Boolean).join(' · '));
  if (!rows.length) return webDataUnavailable;
  const [top] = items;
  const views = top.views_per_day != null ? `, about ${plainCount(top.views_per_day)} views a day`
    : top.view_count != null ? `, ${plainCount(top.view_count)} views so far` : '';
  return `Takeaway: “${shortTitle(top.title)}” tops ${title}${views}. Test your hook against it.\n\nLive Like Polling data · ${title}\n\n${rows.join('\n')}`;
}

async function webPublicDataReply(text, {domain, trend}, fetchNative) {
  const copy = domain === 'world_bank' ? macroLocale() : undefined;
  const unavailable = copy?.unavailable ?? webDataUnavailable;
  const input = upperUs(text);
  const folded = foldBrainText(input);
  const {countries} = nativeBrainCountries(input, folded);
  if (domain === 'world_bank' && !countries.length) return copy?.countryPrompt ?? 'Name a country to check live World Bank figures here, for example “US GDP”.';
  if (trend === 'tech') return 'Live tech trends aren’t on the web yet. The Windows, Mac, and Android apps have GitHub AI project data offline.';
  if (!domain || navigator.onLine === false) return unavailable;
  const get = async path => {
    if (fetchNative) return fetchNative({endpoint: path});
    const response = await fetch(path, {signal: AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error('Live data ' + response.status);
    return response.json();
  };
  try {
    if (domain === 'news') {
      const country = (countries.length && regionCode(countries[0])) || trendsCountry(curLang);
      const {items, updated_at: updated} = await get('/api/v1/news?country=' + country);
      const rows = (items || []).filter(item => item.title).slice(0, 5).map((item, index) =>
        [`${index + 1}. ${curLang.startsWith('en') && item.title_en || item.title}`, item.source].filter(Boolean).join(' · '));
      return rows.length ? [`Like Polling headlines · ${country}${updated ? ' · ' + updated.slice(0, 10) : ''}`, ...rows].join('\n') : unavailable;
    }
    if (domain === 'rankings') {
      const country = countries.length ? regionCode(countries[0]) : trendsCountry(curLang);
      const topic = trend || (/\bgam(?:ing|es?)\b/i.test(folded) ? 'gaming' : /\bmusic\b/i.test(folded) ? 'music' : '');
      if (topic === 'gaming') {
        const {countries: charts} = await get('/api/v1/gaming');
        return liveVideoList(`YouTube gaming in ${country}`, charts[country] || []);
      }
      if (topic === 'worldwide') {
        const {items} = await get('/api/v1/worldwide');
        return liveVideoList('YouTube worldwide trending', items || []);
      }
      const {items} = await get(`/api/v1/${topic === 'music' ? 'music' : 'trending'}?country=${country}`);
      return liveVideoList(`${topic === 'music' ? 'YouTube music' : 'YouTube trending'} in ${country}`, items);
    }
    const growth = /\b(?:growth|crecimiento|crescimento|croissance|wachstum)\b/i.test(folded);
    const perPerson = /\b(?:per (?:capita|person)|pro kopf|por habitante|par habitant)\b/i.test(folded);
    const gdp = /\b(?:gdp|gross domestic product|pib|bip|produto interno bruto|producto interno bruto|produit interieur brut|bruttoinlandsprodukt)\b/i.test(folded);
    const wanted = [
      perPerson && 'NY.GDP.PCAP.CD',
      growth && 'NY.GDP.MKTP.KD.ZG',
      /\b(?:inflation|inflacao|inflacion)\b/i.test(folded) && 'FP.CPI.TOTL.ZG',
      /\b(?:unemployment|desemprego|desempleo|chomage|arbeitslosigkeit)\b/i.test(folded) && 'SL.UEM.TOTL.ZS',
      /\b(?:population|populacao|poblacion|bevolkerung)\b/i.test(folded) && 'SP.POP.TOTL'
    ].filter(Boolean);
    if (gdp && !growth && !perPerson) wanted.unshift('NY.GDP.MKTP.CD', 'NY.GDP.MKTP.KD.ZG', 'NY.GDP.PCAP.CD');
    const codes = wanted.length ? wanted : Object.values(liveStatCodes);
    const documents = (await Promise.all(countries.map(async country => {
      const {key_stats: stats} = await get('/api/v1/about?q=' + encodeURIComponent(country));
      return (stats?.kind === 'country' ? stats.tiles : [])
        .filter(tile => codes.includes(liveStatCodes[tile.label]))
        .map(tile => ({title: country + ':', country_code: regionCode(country), ref_date: String(tile.year),
          body: `World Bank indicator ${liveStatCodes[tile.label]}: ${tile.value}`}));
    }))).flat();
    const rows = documents.map(doc => nativeBrainRow(doc).join('\n'));
    return rows.length ? [buyerTakeaway(documents), copy?.liveHeading ?? 'Live Like Polling data', ...rows].filter(Boolean).join('\n\n') : unavailable;
  } catch { return unavailable; }
}

function trendsCountry(locale) {
  return ({'en-GB': 'GB', pt: 'BR', 'pt-PT': 'PT', es: 'ES', fr: 'FR', de: 'DE',
    ru: 'RU', uk: 'UA', zh: 'CN', hi: 'IN', ko: 'KR', ja: 'JP'})[locale] || 'US';
}

async function fetchNativePulse(button) {
  if (!window.confirm('Check public Like Polling trends online? No files or Brand Book content will be sent.')) return;
  const results = button.closest('aside').querySelector('[data-brain-results]');
  results.textContent = 'Checking Like Polling…';
  try {
    const data = await pocketBridge.net_fetch_v1({endpoint: '/api/v1/trending?country=' + trendsCountry(curLang)});
    const names = (Array.isArray(data) ? data : data.results || data.items || data.data || []);
    results.innerHTML = Array.isArray(names) ? decisionRows(names.slice(0, 6).map(row =>
      [String(row?.title || row?.name || row?.channel_name || row?.channel_title || 'Public result'), ''])) : '';
    if (!results.textContent.trim()) results.textContent = 'No trends returned.';
  } catch { results.textContent = 'Live data is unavailable. You can still use the offline brain.'; }
}

async function openNativeOrganize(goal) {
  if (document.querySelector('.organize-card')?.dataset.busy === 'true') return;
  playCue('tap');
  const workspace = document.querySelector('[data-book]');
  if (workspace?.dataset.goal === goal) startBookTask(workspace, 'organize', 'Previewing file cleanup');
  document.querySelector('.organize-card')?.remove();
  if (!workspace) document.getElementById('chatCard').dataset.view = 'chat';
  const card = addMsg('bot organize-card', `
    <strong>Tidy my files</strong>
    <p>Choose a folder to preview moves. Files only move after you confirm.</p>
    <p role="status" data-organize-status></p>
    <div class="inline-actions"><button class="act-btn" onclick="pickNativeOrganize(this)">Choose folder</button>
      <button class="act-btn" onclick="closeOrganize()">Close</button></div>
    <div data-native-plan></div>`);
  card.dataset.goal = goal;
  scrollBrandPanel(card);
}

async function pickNativeOrganize(button) {
  const card = button.closest('.organize-card');
  await nativeOrganizeAction(card, async status => {
    const root = await pocketBridge.pick_source_folder();
    if (!root) return;
    card.dataset.root = root;
    const host = card.querySelector('[data-native-plan]');
    host.replaceChildren();
    const plan = await pocketBridge.organize_preview({root});
    const duplicates = [...new Set(plan.duplicate_groups.flat())];
    const basename = path => path.split(/[\\/]/).pop();
    const relative = path => path.slice(root.length).replace(/^[\\/]/, '');
    host.innerHTML = `
      <div class="inline-actions"><button class="act-btn primary" data-move onclick="applyNativeOrganize(this)">Move files</button>
        <button class="act-btn undo" onclick="undoNativeOrganize(this)">Undo last moves</button></div>
      <div class="card-block">${plan.moves.map(move => `<div class="row-item"><div><div class="row-main">${escapeHtml(relative(move.from))}</div>
        <div class="row-sub">→ ${escapeHtml(relative(move.to))}</div></div></div>`).join('')}</div>
      ${plan.conflicts.length ? `<p>${organizeText('{n} name conflicts left untouched.', {n: plan.conflicts.length})}</p>` : ''}
      ${duplicates.length ? `<details><summary>Duplicate files · review first</summary>${duplicates.map(path =>
        `<div class="row-item"><span>${escapeHtml(relative(path))}</span><button class="act-btn" type="button">Move to Trash</button></div>`).join('')}</details>` : ''}`;
    host.querySelector('[data-move]').disabled = !plan.moves.length;
    host.querySelectorAll('details button').forEach((control, i) => {
      control.onclick = () => trashNativeFile(card, control, duplicates[i], basename(duplicates[i]));
    });
    status.textContent = organizeText(plan.moves.length ? '{n} moves ready to preview.' : 'No moves to suggest.', {n: plan.moves.length});
  });
}

async function nativeOrganizeAction(card, action) {
  if (card.dataset.busy === 'true') return;
  card.dataset.busy = 'true';
  const status = card.querySelector('[data-organize-status]');
  try { await action(status); }
  catch { status.textContent = organizeText('Could not finish this local action.'); }
  finally { delete card.dataset.busy; }
}

let lastNativeMoveRoot;

function applyNativeOrganize(button) {
  const card = button.closest('.organize-card');
  return nativeOrganizeAction(card, async status => {
    if (!window.confirm(organizeText('Apply the previewed moves? You can undo the last batch here.'))) return;
    button.disabled = true;
    status.textContent = organizeText('Moving files…');
    const moved = await pocketBridge.organize_apply({root: card.dataset.root});
    if (moved > 0) lastNativeMoveRoot = card.dataset.root;
    status.textContent = organizeText('{n} files moved. Undo is available here.', {n: moved});
    card.querySelectorAll('[data-native-plan] details button').forEach(control => { control.disabled = true; });
    playCue('done');
  });
}

function undoNativeOrganize(button) {
  return undoNativeCard(button.closest('.organize-card'));
}

async function undoNativeRoot(root) {
  const restored = await pocketBridge.organize_undo({root});
  if (restored) playCue('done');
  return organizeText(restored ? '{n} files restored.' : 'No moves to undo.', {n: restored});
}

function undoNativeCard(card) {
  return nativeOrganizeAction(card, async status => {
    status.textContent = await undoNativeRoot(card.dataset.root);
    card.querySelector('[data-move]').disabled = true;
    card.querySelectorAll('[data-native-plan] details button').forEach(control => { control.disabled = true; });
  });
}

async function undoNativeChat() {
  const card = document.querySelector('.organize-card');
  if (card?.dataset.busy === 'true') return;
  if (lastNativeMoveRoot && card?.dataset.root === lastNativeMoveRoot && card.querySelector('[data-move]')) {
    return undoNativeCard(card);
  }
  try {
    const message = lastNativeMoveRoot ? await undoNativeRoot(lastNativeMoveRoot) : organizeText('No moves to undo.');
    addMsg('bot', escapeHtml(message));
  } catch {
    addMsg('bot', organizeText('Could not undo the moves. No files were overwritten.'));
  }
}

function trashNativeFile(card, button, path, name) {
  return nativeOrganizeAction(card, async status => {
    if (!window.confirm(organizeText('Move {name} to the system Trash?', {name}))) return;
    await pocketBridge.organize_trash({root: card.dataset.root, path});
    button.disabled = true;
    card.querySelector('[data-move]').disabled = true;
    status.textContent = organizeText('Moved to system Trash. Choose the folder again to refresh the preview.');
  });
}
