const offlineBrain = (() => {
  const analytics = typeof module !== 'undefined' ? require('./analytics-intel.js') : globalThis.window?.pocketAnalytics;
  const chatLanguage = typeof module !== 'undefined' ? require('./chat-language.js') : pocketLanguage;
  const bigIdea = '3Cs (Consumer, Category/Competition, and Culture/Company) → Single-Minded Proposition (one promise) → Big Idea (the creative expression of that promise).';
  const creativeFilter = 'Step 1: Relevant vs Unexpected; Different vs Compelling. Step 2: Easy to understand, Appealing, Fits brand and brief, Buzz worthy.';
  const innovationFlow = 'Concept → Product → Pack → Mix: screen the concept at SG1, validate the liquid at SG2, validate the pack at SG3, and validate the full mix at SG4 before launch.';

  const mepTemplates = [
    ['vbb', 'Values-Based Brand Positioning (VBB)', 'The brand must be both relevant and different, with affinity across all parts.', [
      ['demand_segment', 'Demand Segment', 'One center of gravity, two at most.'],
      ['values', 'Values', 'One or two Roper values; no cocktails.'],
      ['functional_benefit', 'Functional Benefit', 'What it does for the consumer, not what is in the bottle.'],
      ['reasons_to_believe', 'Reasons to Believe / RTBs', 'Few, credible proof points.'],
      ['emotional_benefit', 'Emotional Benefit', 'A positive feeling that goes beyond the product.'],
      ['personality', 'Personality', 'A clear attitude with manageable tension, not generic virtues.'],
      ['brand_ideal', 'Brand Ideal', 'A 3-4 word purpose; not a slogan or a buffet.'],
    ]],
    ['creative_brief', '1-Page Creative Brief', 'One page, owned by one leader, with a locked VBB.', [
      ['why_new_creativity', 'Why new creativity', 'Why new creative work is needed now.'],
      ['who', 'Who', 'Consumer portrait.'],
      ['brand_ideal_core_idea', 'Brand Ideal & Core Creative Idea', 'Long-term purpose and the one-sentence HOW that filters ideas for 2-3 years. ' + bigIdea],
      ['consumer_insight', 'Consumer Insight', 'Ask why twice; no hunches and no data overload.'],
      ['think_feel_do', 'Think / Feel / Do', 'One consumer-language sentence each.'],
      ['why_believe', 'Reasons to Believe / Why believe', 'Use a few credible RTBs.'],
      ['execution_timing_decider', 'Executional considerations / Timing & Budget / Who Decides', 'Constraints, dates, money and the decision owner.'],
    ]],
    ['branded_content_brief', 'Branded Content / Creator Brief', 'Keep the layers separate; each one follows from the layer above.', [
      ['brand_ideal', 'Brand Ideal', 'Long-term purpose.'],
      ['core_creative_idea', 'Core Creative Idea', 'One-sentence HOW and strategy filter, 2-3 year horizon.'],
      ['integrated_campaign_idea', 'Integrated Campaign Idea', 'This year\'s campaign idea.'],
      ['branded_content_execution', 'Branded Content Execution', 'The execution for each touchpoint, including creator content.'],
      ['idea_filter', 'Strong Idea Filter', creativeFilter],
    ]],
    ['innovation_concept_card', 'Innovation Concept Card', 'Use the same four parts for every idea or product test. ' + innovationFlow, [
      ['insight', 'Insight', 'The root motivation, not an observation.'],
      ['product_rtb', 'Product / RTB', 'The product and its reason to believe.'],
      ['benefits', 'Benefits', 'What the consumer gets.'],
      ['end_line', 'End Line', 'Closing line, with price and pack.'],
    ]],
  ];

  const measure = (key, label, standard) => ({ type: 'measure', key, label, standard });
  const verdict = (key, label, standard, result, extra = {}) => ({ type: 'verdict', key, label, standard, result, ...extra });

  const mepGates = [
    ['SG1', 'Innoscreen', [
      measure('itp', 'ITP', '> 100'),
      measure('incrementality', 'Incrementality', 'Review'),
      measure('source_of_volume', 'Source of Volume', 'Review'),
      measure('acceptors_rejecters', 'Acceptors vs Rejecters profiles', 'Review'),
      verdict('go', 'Go', 'ITP > 100', 'GO'),
    ]],
    ['SG2', 'Product Validation (Liquid)', [
      measure('overall_liking', 'Overall Liking', 'At least parity with benchmark'),
      measure('fit_to_concept', 'Fit to Concept', 'At least parity with benchmark'),
      measure('repeat', 'Repeat / Keep Drinking', 'At least parity with benchmark'),
      verdict('go', 'Go', 'All three measures at least at parity', 'GO'),
    ]],
    ['SG3', 'Pack Validation', [
      measure('stand_out', 'Stand-Out', 'Counts toward the verdict'),
      measure('findability', 'Findability (accuracy and time)', 'Counts toward the verdict'),
      measure('brand_image', 'Brand Image Attributes', 'Counts toward the verdict'),
      measure('price_elasticity', 'Conjoint Price Elasticity / Volume Index', 'Review'),
      verdict('go', 'Go', '3 of 3 pass', 'GO', { minPassed: 3, maxPassed: 3 }),
      verdict('optimize', 'Optimize', '2 of 3 pass', 'OPTIMIZE', { minPassed: 2, maxPassed: 2 }),
      verdict('redesign', 'Redesign', '1 or fewer pass', 'REDESIGN', { minPassed: 0, maxPassed: 1 }),
    ]],
    ['SG4', 'Mix Validation (CLPT / STM)', [
      measure('volume_forecast', 'Y1 / Y2 volume forecast', 'At least 80% (≥80%) of forecast'),
      measure('trial', 'Trial', 'HIGH or LOW'),
      measure('repeat', 'Repeat', 'HIGH or LOW'),
      verdict('launch_as_is', 'Launch As Is', 'High trial, high repeat', 'GO', { trial: 'HIGH', repeat: 'HIGH' }),
      verdict('optimize_product', 'Optimize Product', 'High trial, low repeat', 'OPTIMIZE', { trial: 'HIGH', repeat: 'LOW' }),
      verdict('optimize_comms', 'Optimize Comms', 'Low trial, high repeat', 'OPTIMIZE', { trial: 'LOW', repeat: 'HIGH' }),
      verdict('revisit_plan', 'Revisit Plan', 'Low trial, low repeat', 'REDESIGN', { trial: 'LOW', repeat: 'LOW' }),
    ]],
  ];

  const aliases = {
    name: ['brand', 'brand name', 'product', 'product name', 'project name', 'company name', 'name', 'project'],
    type: ['project type', 'product category', 'category', 'industry'],
    audience: ['target audience', 'primary audience', 'audience', 'target customer', 'buyer', 'demand segment'],
    city: ['launch city', 'launch market', 'city', 'geography', 'location', 'market'],
    price: ['retail price', 'launch price', 'price', 'pricing', 'srp', 'msrp'],
    benefit: ['functional benefit', 'proposition', 'promise', 'positioning', 'solution'],
    proof: ['reasons to believe', 'proof', 'key facts', 'ingredients', 'rtb'],
    goal: ['business okr', 'okr', 'objective', 'launch goal', 'goal'],
    voice: ['voice', 'tone', 'brand voice']
  };
  const label = value => value.toLowerCase().replace(/[_-]/g, ' ').trim();
  const clean = value => value?.trim().replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 240);
  const tags = Object.values(aliases).flat().sort((a, b) => b.length - a.length).join('|');
  const pdfLabels = new RegExp('(?:^|\\s)(' + tags + ')\\s*:', 'gi');
  const numeral = /-?(?:\d{1,3}(?:\.\d{3})+,\d+|\d+(?:,\d{3})*(?:[.,]\d+)?)/.source;
  const moneyToken = /(?:R\$|US\$|USD\s*|BRL\s*|EUR\s*|\$|€|£)?\s*/.source + numeral + /(?:\s*(?:million|thousand|[km])\b)?/.source;

  function fields(text, flat = false) {
    const entries = Object.fromEntries(text.split(/[\n;]+/).flatMap(line => {
      const match = line.replace(/\*\*/g, '').match(/^\s*(?:[-#]\s*)?([^:]{2,45}):\s*(.+)$/);
      return match ? [[label(match[1]), clean(match[2])]] : [];
    }));
    if (flat) for (const line of text.split('\n')) {
      const markers = [...line.matchAll(pdfLabels)];
      markers.forEach((match, i) => {
        const value = clean(line.slice(match.index + match[0].length, markers[i + 1]?.index));
        if (value) entries[label(match[1])] = value;
      });
    }
    return entries;
  }

  function csvRows(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i <= text.length; i++) {
      const ch = text[i];
      if (ch === '"') {
        if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
        else if (quoted || !cell) quoted = !quoted;
        else return [];
      } else if (!quoted && (ch === ',' || ch === '\n' || ch === undefined)) {
        row.push(cell.trim());
        cell = '';
        if (ch !== ',') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else if (ch !== '\r' || quoted) cell += ch ?? '';
    }
    return quoted ? [] : rows;
  }

  function identify(text, raw, records) {
    const facts = {};
    for (const [key, keys] of Object.entries(aliases)) {
      facts[key] = keys.map(name => raw[name] || (records.length === 1 ? records[0][name] : '')).find(Boolean);
    }
    facts.name ||= clean(text.match(/(?:^|[.!?\n]\s*)(?:we are called|our (?:brand|project|product) is called|introducing)\s+([^.!?\n]+)/i)?.[1])
      || clean(text.match(/^#\s+(.+)/m)?.[1]?.replace(/\s*(?:[·|–—-]\s*|\s+)(?:brand|product|launch)?\s*brief$/i, ''))
      || clean(text.match(/^\s*([\p{Lu}][\p{L}\d’' -]{2,64})\s+(?:is an?|makes|sells)\b/u)?.[1])
      || clean(text.match(/^\s*([\p{Lu}\d][\p{L}\d’' -]{2,64}?)\s*(?:[·|–—-]\s*)?(?:brand|product|launch) brief\b/iu)?.[1]);
    facts.audience ||= clean(text.match(/\b(?:our audience is|we serve|we make this for|targeting)\s+([^.!?\n]+)/i)?.[1]);
    facts.city ||= clean(text.match(/\b(?:launch(?:ing|es)?|pilot(?:ing)?|based)\s+in\s+([\p{Lu}][\p{L}’' -]*?)(?=[,.!?\n]|\s+(?:with|for|this|next)\b|$)/u)?.[1]);
    facts.price ||= clean(text.match(new RegExp('(?:retails? for|retailing at|priced at|sells? for|charging)\\s+((?:R\\$|US\\$|\\$|€|£)\\s*' + numeral + '|' + numeral + '\\s*(?:eur|euros?|usd|dollars?|gbp|brl|reais)\\b)', 'i'))?.[1]);
    facts.type ||= /\benergy drink\b/i.test(facts.name || text) ? 'Energy drink' : clean(text.match(
      /^[^\n.!?]{3,65}?\s+is (?:a|an)\s+([^.!?\n]{3,60}?)(?=\s+(?:for|that|with|in)\b|[.!?\n]|$)/i)?.[1]);
    return Object.fromEntries(Object.entries(facts).filter(([, value]) => value));
  }

  function sources(items = []) {
    const actual = items.filter(item => !item.sample);
    const documents = (actual.length ? actual : items).map(item => {
      const text = item.text || item.pdf?.sourceText || item.pdf?.excerpts?.map(page => page.text).join('\n') || '';
      const entries = fields(text, Boolean(item.pdf));
      const [headers, ...rows] = /\.csv$/i.test(item.label) ? csvRows(text) : [];
      const records = headers ? rows.filter(row => row.length === headers.length)
        .map(row => Object.fromEntries(headers.map((header, i) => [label(header), row[i]]))) : [];
      return {name: item.label, text, records, invalidRows: rows.length - records.length,
        partial: Boolean(item.fileStatus?.includes('excerpt')), audio: item.audio, facts: identify(text, entries, records)};
    });
    return {documents, facts: Object.assign({}, ...documents.map(doc => doc.facts))};
  }

  const financeKeys = {
    revenue: 'revenue|sales|net sales', cogs: 'cogs|cost of goods sold', burn: '(?<!\\b(?:net\\s+|operating\\s+|(?:personal|household)\\s+)(?:cash\\s+)?)burn|(?<!\\b(?:personal|household)\\s+)(?:operating (?:burn|expenses)|opex)',
    deficit: '(?<!\\b(?:personal|household|operating|net)\\s+)(?:net\\s+(?:cash\\s+)?burn|(?:operating )?deficit)',
    receipts: '(?<!\\bcash\\s)(?:cash receipts|receipts|(?:cash )?inflows?|(?:cash|money) coming in|money in|brings? in)',
    outflows: '(?<!\\bcash\\s)(?:(?:cash )?outflows?|cash expenses|cash spend(?:ing)?|(?:cash|money) going out|money out|pays? out)',
    cash: '(?<!\\b(?:personal|household)\\s+)cash (?:balance|on hand|reserves)|(?<!\\b(?:personal|household)\\s+)cash(?!\\s+(?:receipts|inflows?|outflows?|expenses|spend(?:ing)?))',
    personalCash: '(?:personal|household)\\s+(?:cash(?:\\s+(?:balance|reserves|on hand))?|savings)|emergency (?:fund|savings)',
    personalIn: '(?:personal|household)\\s+(?:income|cash inflows?)|take.home pay',
    personalOut: '(?:personal|household)\\s+(?:(?:living )?expenses|(?:cash )?outflows?|spend(?:ing)?)|living (?:expenses|costs)',
    personalBurn: '(?:personal|household)\\s+(?:net (?:cash )?burn|burn|(?:operating )?deficit)',
    units: 'units sold|units|volume',
    price: 'unit price|price per unit|selling price|retail price|price',
    unitCost: 'unit cost|cost per unit|cogs per unit', fees: 'fees per unit|unit fees', budget: 'budget|spend cap'
  };
  const explicitPeriodToken = '(?:monthly|annual(?:ly)?|yearly|quarterly|january|february|march|april|may|june|july|august|september|october|november|december)(?:\\s+\\d{4}\\b)?';
  const periodToken = '(?:the same month|same month|' + explicitPeriodToken + ')';
  function reportingPeriod(raw = '') {
    const period = raw.toLowerCase().trim().replace(/\s+/g, ' ');
    if (/^annual(?:ly)?$|^yearly$/.test(period)) return 'annual';
    if (/^(?:the )?same month$/.test(period)) return 'same month';
    return period || undefined;
  }
  function amount(raw) {
    const matched = String(raw ?? '').trim().match(new RegExp(/^(R\$|US\$|USD|BRL|EUR|\$|€|£)?\s*/.source
      + '(' + numeral + ')' + /(?:\s*(million|thousand|[km]))?(?:\s*(eur|euros?|usd|dollars?|gbp|brl|reais))?$/.source, 'i'));
    if (!matched) return;
    const [, sign, digits, scale, suffix] = matched;
    const currency = ({'R$': 'BRL', 'US$': 'USD', '$': 'USD', '€': 'EUR', '£': 'GBP'})[sign] || sign?.toUpperCase()
      || (suffix && {eur: 'EUR', euro: 'EUR', euros: 'EUR', usd: 'USD', dollar: 'USD', dollars: 'USD', gbp: 'GBP', brl: 'BRL', reais: 'BRL'}[suffix.toLowerCase()]);
    const decimalComma = digits.lastIndexOf(',') > digits.lastIndexOf('.')
      && (digits.includes('.') || /,\d{1,2}$/.test(digits));
    const value = Number(decimalComma ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, ''))
      * ({k: 1e3, thousand: 1e3, m: 1e6, million: 1e6}[scale?.toLowerCase()] || 1);
    if (Number.isFinite(value)) return {value, currency};
  }

  function financial(text) {
    text = text.replace(/\b(personal|household|business)\s+(monthly|annual|quarterly)\s+/gi, '$2 $1 ');
    const values = {};
    const explicitMonths = new Set();
    const monthPeriod = /^(?:monthly|january|february|march|april|may|june|july|august|september|october|november|december)(?: \d{4})?$/;
    const lines = text.split(/[\r\n;!?]+|\.(?=\s|$)/);
    const personalKeys = {receipts: 'personalIn', outflows: 'personalOut', deficit: 'personalBurn', burn: 'personalBurn'};
    for (const [key, words] of Object.entries(financeKeys)) {
      const re = new RegExp('\\b(?:(?<before>' + periodToken + ')\\s+)?(?:business\\s+)?(?<label>' + words + ')\\b'
        + '(?:\\s+(?:for|in)\\s+(?<between>' + periodToken + ')\\b|\\s+(?<cadence>monthly|annually|quarterly)\\b)?'
        + '(?:\\s+(?:is|are|was|were|of|at|to|now|total|run|runs))?\\s*[:=]?\\s*(?<raw>' + moneyToken + ')(?!\\d|[.,]\\d)(?<percent>\\s*%)?'
        + '(?:\\s*(?:(?:for|in)\\s+)?(?<after>' + periodToken + '|(?:(?:per|a|each)\\s+|/\\s*)(?:month|year|quarter|mo|yr))\\b)?', 'gi');
      for (const {groups, index, input, 0: match} of lines.flatMap(line => [...line.matchAll(re)])) {
        const scope = personalKeys[key] && [...input.slice(0, index + match.indexOf(groups.label))
          .matchAll(/\b(personal(?:ly)?|household|business|company)\b/gi)].at(-1)?.[1]?.toLowerCase();
        const field = /^(?:personal(?:ly)?|household)$/.test(scope) ? personalKeys[key] : key;
        const raw = groups.raw.trim();
        const result = amount(raw);
        if (!result) continue;
        const tags = [...new Set([groups.before, groups.between, groups.cadence, groups.after].filter(Boolean).map(raw => {
          const cadence = raw.toLowerCase().match(/^(?:(?:per|a|each)\s+|\/\s*)(month|year|quarter|mo|yr)$/)?.[1];
          return cadence ? {month: 'monthly', mo: 'monthly', year: 'annual', yr: 'annual', quarter: 'quarterly'}[cadence]
            : reportingPeriod(raw);
        }))];
        const period = tags[0];
        tags.filter(tag => monthPeriod.test(tag)).forEach(tag => explicitMonths.add(tag));
        if (groups.percent) {
          if (key === 'cogs' && !result.currency) {
            values.cogsPct = {...result, period};
            values.cogs = null;
          }
        } else {
          values[field] = {...result, raw, period, ...(tags.length > 1 && {periodConflict: tags})};
          if (key === 'cogs') values.cogsPct = null;
        }
      }
    }
    if (!values.cash) {
      const held = text.match(new RegExp('(?<![\\d.,])(' + moneyToken + ')\\s+(?:in\\s+(?:business\\s+)?cash\\b|cash on hand\\b)', 'i'));
      const result = held && amount(held[1]);
      if (result) values.cash = {...result, raw: held[1]};
    }
    const sameMonth = explicitMonths.size === 1 ? explicitMonths.values().next().value : undefined;
    for (const entry of Object.values(values)) {
      if (entry?.period === 'same month') entry.period = sameMonth;
    }
    return values;
  }

  const number = value => Number(value.toFixed(2)).toLocaleString('en-US', {maximumFractionDigits: 2});
  const money = (value, currency) => currency ? new Intl.NumberFormat('en-US', {style: 'currency', currency}).format(value) : number(value);
  const financeLabel = key => Object.keys(financeKeys).find(name => new RegExp('^(?:' + financeKeys[name] + ')$').test(key));
  const ledgerFields = ['revenue', 'cogs', 'burn', 'units', 'cash'];

  function isLedgerCsv(item) {
    return sources([item]).documents[0].records.some(row => {
      const type = financeLabel(label(row.type || row.category || ''));
      const checkoutSales = Object.hasOwn(row, 'sales') && ['clicks', 'views', 'signups', 'orders', 'gross revenue', 'revenue']
        .some(key => Object.hasOwn(row, key));
      return (ledgerFields.includes(type) && (Object.hasOwn(row, 'amount') || Object.hasOwn(row, 'total')))
        || (!checkoutSales && Object.keys(row).some(key => ledgerFields.includes(financeLabel(key))));
    });
  }

  function ledger(docs) {
    const totals = {}, notes = [], unreadableCosts = {};
    const combined = new Map(), uncertain = new Set(), cashSnapshots = new Map();
    let incompleteCash = false;
    for (const doc of docs.filter(doc => /\.csv$/i.test(doc.name))) {
      const sum = new Map();
      const snapshots = [];
      const incomplete = {cogs: 0, burn: 0};
      let skipped = doc.invalidRows;
      for (const row of doc.records) {
        const mapped = Object.entries(row).map(([key, value]) => [financeLabel(key), amount(value)]);
        const columns = mapped.filter(([key, value]) => value && ledgerFields.includes(key));
        const rowType = financeLabel(label(row.type || row.category || ''));
        const entry = amount(row.amount || row.total);
        const missing = new Set(mapped.filter(([key, value]) => !value && Object.hasOwn(incomplete, key)).map(([key]) => key));
        const hasFlow = columns.some(([key]) => key !== 'cash');
        if (entry && !hasFlow && !columns.some(([key]) => key === rowType)) columns.push([rowType || 'amount', entry]);
        if (mapped.some(([key, value]) => key === 'cash' && !value)
          || (rowType === 'cash' && !columns.some(([key]) => key === 'cash'))) incompleteCash = true;
        if (Object.hasOwn(incomplete, rowType) && !columns.some(([key]) => key === rowType)) missing.add(rowType);
        for (const key of missing) incomplete[key]++;
        if (!columns.length || (!hasFlow && rowType && rowType !== 'cash' && !entry)) skipped++;
        for (const [key, value] of columns) {
          const currency = value.currency || (/^[A-Z]{3}$/.test(row.currency) && key !== 'units' ? row.currency : '');
          if (key === 'cash') {
            snapshots.push({currency, value: value.value});
            continue;
          }
          const bucket = key + ':' + currency;
          sum.set(bucket, (sum.get(bucket) || 0) + value.value);
        }
      }
      const entries = [...sum].map(([bucket, value]) => {
        const [key, currency] = bucket.split(':');
        return {key, currency, value};
      });
      for (const {key, currency, value} of entries) {
        if (doc.partial || skipped || incomplete[key]) {
          uncertain.add(key);
          continue;
        }
        if (!combined.has(key)) combined.set(key, new Map());
        const byCurrency = combined.get(key);
        byCurrency.set(currency, (byCurrency.get(currency) || 0) + value);
      }
      const flags = Object.entries(incomplete).filter(([, count]) => count).map(([key, count]) => {
        const type = key === 'cogs' ? 'COGS' : 'operating burn';
        (unreadableCosts[key] ??= []).push(doc.name);
        return count + ' ' + type + ' ' + (count === 1 ? 'row has' : 'rows have') + ' missing or unreadable costs';
      });
      if (snapshots.length && (doc.partial || skipped)) incompleteCash = true;
      for (const snapshot of snapshots) {
        cashSnapshots.set(snapshot.currency + ':' + snapshot.value, snapshot);
      }
      entries.push(...snapshots.map(snapshot => ({key: 'cash snapshot', ...snapshot})));
      notes.push(doc.name + ': ' + (entries.map(item => item.key + ' ' + money(item.value, item.currency)).join('; ') || 'no usable numeric rows')
        + ' (' + doc.records.length + ' parsed' + (skipped ? ', ' + skipped + ' rows with missing or unreadable values' : '')
        + (flags.length ? '; ' + flags.join('; ') : '')
        + (doc.partial ? ', excerpt only' : '') + ').');
    }
    for (const [key, byCurrency] of combined) {
      if (byCurrency.size > 1) {
        notes.push(key + ' has mixed or unspecified currencies and was not combined.');
      } else if (!uncertain.has(key)) {
        const [[currency, value]] = byCurrency;
        totals[key] = {key, currency, value};
      }
    }
    const cashWarning = incompleteCash ? 'Cash snapshots are incomplete; supply a confirmed cash balance.'
      : cashSnapshots.size > 1 ? 'Cash snapshots conflict; supply one confirmed cash balance. Balances were not added.' : '';
    if (cashWarning) notes.push(cashWarning);
    else if (cashSnapshots.size === 1) totals.cash = cashSnapshots.values().next().value;
    return {totals, notes, unreadableCosts, cashWarning};
  }

  function cfo({intent, data, ledgers, facts: f}, locale) {
    const d = {...data};
    if (!d.cogs && d.cogsPct && d.revenue) {
      d.cogs = {...d.revenue, period: d.cogsPct.period || d.revenue.period, value: d.revenue.value * d.cogsPct.value / 100};
    }
    const compatible = (...keys) => new Set(keys.map(key => d[key]?.currency).filter(Boolean)).size <= 1;
    const periods = (...keys) => [...new Set(keys.flatMap(key => d[key]?.periodConflict || (d[key]?.period ? [d[key].period] : [])))];
    const exact = (...keys) => {
      const tags = periods(...keys);
      return keys.every(key => d[key]) && compatible(...keys) && tags.length <= 1
        && (!tags.length || keys.every(key => d[key]?.period));
    };
    const periodMismatch = (...keys) => 'Reporting periods don’t match: ' + keys.filter(key => d[key]?.period)
      .map(key => key + ' (' + (d[key].periodConflict || [d[key].period]).join(' vs. ') + ')').join(', ') + '. Use figures from the same reporting period.';
    const costGap = (...keys) => keys.filter(key => ledgers.unreadableCosts[key]?.length).map(key =>
      (key === 'cogs' ? 'COGS' : 'Operating burn') + ' is incomplete: missing or unreadable costs in ' + ledgers.unreadableCosts[key].join(', ') + '. Fix those rows before using these totals.').join(' ');
    const fmt = (v, ...keys) => money(v, keys.map(key => d[key]?.currency).find(Boolean));
    const show = key => fmt(d[key].value, key);
    const gross = !costGap('cogs') && exact('revenue', 'cogs') ? d.revenue.value - d.cogs.value : undefined;
    const net = gross != null && !costGap('burn') && exact('revenue', 'cogs', 'burn') ? gross - d.burn.value : undefined;
    const localized = locale && new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
    const say = (pt, es, portugal = pt) => locale === 'es' ? es : locale === 'pt-PT' ? portugal : pt;
    const localMoney = (value, ...keys) => {
      const currency = keys.map(key => d[key]?.currency).find(Boolean);
      return currency ? new Intl.NumberFormat(locale, {style: 'currency', currency}).format(value) : localized.format(value);
    };
    const profit = () => costGap('cogs') || (periods('revenue', 'cogs').length > 1 ? periodMismatch('revenue', 'cogs')
      : gross == null ? (!d.revenue && d.cogsPct ? 'COGS is ' + number(d.cogsPct.value) + '% of revenue. I need the revenue amount to calculate gross profit.' : 'Gross profit needs same-period revenue and COGS in the same currency.')
      : 'Gross profit: ' + show('revenue') + ' revenue − ' + show('cogs') + ' COGS = ' + fmt(gross, 'revenue', 'cogs') + '.'
        + (d.revenue.value > 0 ? ' COGS is ' + number(100 * d.cogs.value / d.revenue.value) + '% of revenue; gross margin is ' + number(100 * gross / d.revenue.value) + '%.' : ' No margin percentage with nonpositive revenue.'));
    const operating = () => costGap('cogs', 'burn') || (periods('revenue', 'cogs', 'burn').length > 1 ? periodMismatch('revenue', 'cogs', 'burn')
      : net == null ? 'Use operating burn excluding COGS in the same period and currency as revenue and COGS.'
      : 'Gross profit ' + fmt(gross, 'revenue', 'cogs') + ' less operating burn ' + show('burn') + ' = ' + fmt(net, 'revenue', 'cogs', 'burn')
        + (net < 0 ? ' deficit' : net > 0 ? ' surplus' : ' (break-even)') + '. This assumes operating burn excludes COGS.');
    switch (intent) {
      case 'cashFlow': {
        if (periods('receipts', 'outflows').length > 1) return periodMismatch('receipts', 'outflows');
        if (!compatible('receipts', 'outflows')) return 'Hold new spending: receipts and outflows are in different currencies.';
        if (!d.receipts || !d.outflows) return 'Hold new spending. What are your ' + (d.receipts ? 'cash outflows' : 'cash receipts') + ' for the same period?';
        if (!exact('receipts', 'outflows')) return 'Hold new spending: the receipts and outflows need a common reporting period.';
        const flow = d.receipts.value - d.outflows.value;
        return 'Cash flow: ' + show('receipts') + ' receipts − ' + show('outflows') + ' outflows = ' + fmt(flow, 'receipts', 'outflows')
          + (flow < 0 ? ' deficit. Hold new spending.' : flow > 0 ? ' surplus.' : ' (break-even).');
      }
      case 'margin': {
        if (!localized) return profit();
        if (gross == null) return say(
          'Informe receitas e custos dos produtos vendidos no mesmo período e na mesma moeda.',
          'Indica los ingresos y el coste de ventas del mismo periodo y en la misma moneda.',
          'Indica as receitas e o custo das mercadorias vendidas no mesmo período e na mesma moeda.');
        const amount = localMoney(gross, 'revenue', 'cogs');
        const result = say(`Lucro bruto: ${amount}.`, `Beneficio bruto: ${amount}.`);
        if (d.revenue.value <= 0) return result + say(
          ' Não é possível calcular a margem percentual sem receita positiva.',
          ' No se puede calcular el margen porcentual sin ingresos positivos.');
        const percent = localized.format(100 * gross / d.revenue.value);
        return result + say(` Margem bruta: ${percent}%.`, ` Margen bruto: ${percent}%.`);
      }
      case 'burn': return operating();
      case 'personalRunway':
      case 'bothRunways':
      case 'runway': {
        if (intent === 'bothRunways') return [
          cfo({intent: 'runway', data, ledgers, facts: f}, locale),
          cfo({intent: 'personalRunway', data, ledgers, facts: f}, locale),
        ].join('\n');
        const personal = intent === 'personalRunway';
        const missing = localized && say(
          'Informe o saldo de caixa e o déficit operacional na mesma moeda e confirme o período dos valores.',
          'Indica el saldo de caja y el déficit operativo en la misma moneda y confirma el periodo de los importes.',
          'Indica o saldo de caixa e o défice operacional na mesma moeda e confirma o período dos valores.');
        const cashKey = personal ? 'personalCash' : 'cash';
        const direct = personal ? 'personalBurn' : 'deficit';
        const cashFlows = personal ? ['personalIn', 'personalOut'] : ['receipts', 'outflows'];
        const keys = d[direct] ? [direct] : personal || cashFlows.some(key => d[key]) ? cashFlows : ['revenue', 'cogs', 'burn'];
        if (!personal && !d.cash && ledgers.cashWarning) return missing || ledgers.cashWarning;
        if (keys.includes('cogs') && costGap('cogs', 'burn')) return missing || costGap('cogs', 'burn');
        const tags = periods(...keys);
        if (tags.length > 1) return missing || periodMismatch(...keys);
        const period = tags[0];
        if (period && keys.some(key => d[key] && !d[key].period))
          return missing || 'Runway needs a common reporting period. ' + keys.filter(key => d[key] && !d[key].period).join(', ') + ' have no period; the supplied ' + period + ' figure can’t be assumed to match.';
        const deficit = d[direct]?.value ?? (keys === cashFlows
          ? d[cashFlows[1]] && (personal || d[cashFlows[0]]) ? d[cashFlows[1]].value - (d[cashFlows[0]]?.value ?? 0) : undefined
          : net == null ? undefined : -net);
        if (personal && deficit == null) return 'Personal runway: what are your monthly living expenses?';
        if (personal && !d[cashKey]) return 'Personal runway: how much personal cash or savings is available?';
        if (!personal && keys === cashFlows && deficit == null) return 'Hold new spending. What are your ' + (d.receipts ? 'cash outflows' : 'cash receipts') + ' for the same period?';
        if (!personal && keys === cashFlows && deficit > 0 && !d.cash) return 'What cash balance is available to cover that shortfall?';
        if (personal && !compatible(...keys, cashKey)) return 'Personal runway: use personal cash and expenses in the same currency.';
        if (deficit == null || !d[cashKey] || !compatible(...keys, cashKey))
          return missing || 'I need cash on hand plus a monthly operating deficit in the same currency before quoting runway.';
        if (deficit <= 0) return localized ? say(
          'Sem déficit operacional, não há contagem regressiva de caixa.',
          'Sin déficit operativo, no hay una cuenta atrás para agotar la caja.',
          'Sem défice operacional, não há uma contagem decrescente para esgotar o caixa.')
          : 'No ' + (personal ? 'personal ' : 'cash ') + 'runway countdown: the supplied figures don’t show a cash shortfall.';
        const months = ({annual: 12, quarterly: 3})[period] || 1;
        const monthly = deficit / months;
        if (localized) {
          const cash = localMoney(d[cashKey].value, cashKey);
          const loss = localMoney(monthly, ...keys);
          const duration = localized.format(d[cashKey].value / monthly);
          return say(
            `Fôlego de caixa: ${cash} ÷ ${loss} de déficit mensal = ${duration} meses.`,
            `Autonomía de caja: ${cash} ÷ ${loss} de déficit mensual = ${duration} meses.`,
            `Autonomia de caixa: ${cash} ÷ ${loss} de défice mensal = ${duration} meses.`)
            + (period ? '' : say(' Só vale se os valores forem mensais.', ' Solo es válido si los importes son mensuales.'));
        }
        return (personal ? 'Personal runway: ' : 'Runway: ') + show(cashKey) + ' cash ÷ ' + fmt(monthly, ...keys) + ' monthly deficit = ' + number(d[cashKey].value / monthly) + ' months'
          + (months > 1 ? ' (' + period + ' deficit divided by ' + months + ').'
            : period ? ', if the monthly inputs hold.' : ', only if the untagged figures are monthly. Confirm the reporting period.');
      }
      case 'unit': {
        const price = d.price || amount(f.price?.match(new RegExp(moneyToken + /(?:\s*(?:eur|euros?|usd|dollars?|gbp|brl|reais))?/.source, 'i'))?.[0]);
        const cost = d.unitCost || (!costGap('cogs') && d.units?.value > 0 && exact('units', 'cogs')
          ? {value: d.cogs.value / d.units.value, currency: d.cogs.currency} : undefined);
        if (!d.unitCost && costGap('cogs')) return costGap('cogs');
        if (!price || !cost || new Set([price.currency, cost.currency, d.fees?.currency].filter(Boolean)).size > 1)
          return 'Tell me what you charge for one sale and what it costs you to make it, both in one currency.';
        const currency = price.currency || cost.currency || d.fees?.currency;
        return 'Per unit: ' + money(price.value, currency) + ' price − ' + money(cost.value, currency) + ' COGS'
          + (d.fees ? ' − ' + money(d.fees.value, currency) + ' fees' : '') + ' = ' + money(price.value - cost.value - (d.fees?.value || 0), currency)
          + (d.fees ? ' after listed fees.' : ' before fees.') + ' Check refunds and fulfillment before treating this as contribution.';
      }
      case 'ledger': return ledgers.notes.length ? ledgers.notes.join(' ') + ' Check period, duplicates and sign conventions before booking.'
        : 'Share a spreadsheet with what you earned, what each sale cost, and what you spent running the business. A listed price isn’t money received.';
      case 'gaps': return 'Gap check: ' + (costGap('cogs', 'burn') || (['revenue', 'cogs', 'burn', 'cash', 'units'].filter(key => !d[key]).join(', ') || 'amounts present; check dates, currency, duplicate transactions and that operating burn excludes COGS') + '.');
      case 'budget': return (d.budget ? 'Cap the test at ' + show('budget') + '. ' : 'Set a signed-off spend cap that protects committed payments. ') + operating();
      default: return costGap('cogs', 'burn') || (gross == null && periods('revenue', 'cogs').length < 2 ? 'Mark ' + (f.price || 'the listed price') + ' as a selling-price assumption, not revenue. Reconcile orders and refunds, then put COGS and operating expenses on separate lines.' : profit() + ' ' + operating());
    }
  }

  const personaActions = {
    carlos: {
      offer: [/\b(offer|one.page|landing page)\b/i, c => 'One-page offer\nBuyer: ' + c.who + ' in ' + c.where + '.\nPromise: ' + c.promise + '.\nOffer: Try ' + c.name + ' at ' + c.price + '.\nProof: ' + (c.facts.proof || 'Show the real pack and verified claims') + '.\nCTA: See where to try it.'],
      objection: [/\b(objection|expensive|skeptic|pushback|too much)\w*/i, c => 'Don’t open with a discount. Show what ' + c.price + ' buys ' + c.who + ', plus one factual reason to try it. Log whether the objection is price, availability or disbelief.'],
      price: [/\b(price|pricing|value|cost|discount)\b/i, c => 'Put ' + c.price + ' next to the actual pack, not a vague premium line. Ask ' + c.who + ' in ' + c.where + ' what they would buy instead at that price; compare like pack sizes.'],
      proof: [/\b(proof|claim|evidence|demo)\b/i, c => 'Build the proof kit before sending traffic: actual pack, short real demonstration, one checkable fact' + (c.facts.proof ? ' (“' + c.facts.proof + ',” once substantiated)' : '') + '. No invented endorsements or performance claims.'],
      touch: [/\b(touch|cta|cadence|funnel|channel|outreach|short)\b/i, c => 'One job per touch: open on a buying occasion in ' + c.where + ', show ' + c.name + ', then “See where to try it.” Leave price objections to the page; compare qualified clicks, not views.'],
      buyer: [/\b(buyer|audience|segment|angle)\b/i, c => 'Start with ' + c.who + ' in ' + c.where + ', not everyone who could buy. Ask what they would buy in that moment today, then build the angle against that named alternative.'],
      hook: [/\b(hook|headline|copy|tagline|script)\b/i, c => c.facts.benefit && c.facts.city
        ? c.facts.city + ', what’s your go-to when you need ' + c.facts.benefit + '?'
        : 'What product and occasion should the opening line be about?'],
      audit: [/\b(pack|packaging|redesign|audit)\b/i, c => 'OPTIMIZE, provisionally: no unseen artwork gets a GO. Give ' + c.who + ' a five-second shelf read. GO if they name the brand, category and benefit; OPTIMIZE if one gets lost; REDESIGN if they read the wrong category or promise. Change one cue first.'],
      gate: [/\b(gate|feasibility|readiness|validation)\b/i, c => 'Stage-Gate: concept → feasibility → launch → in-market review. Hold at concept until ' + c.who + ' can explain the benefit; then validate the product and willingness to pay ' + c.price + '. No spend on distribution to fix a weak concept.'],
      design: [/\b(leica|teenage|tactile|design|visual|aesthetic|color|colour|look)\b/i, c => 'Borrow Leica’s tactile precision and Teenage Engineering’s restraint, not their logos. Try one recognizable material cue under warm light; compare how quickly ' + c.who + ' can read ' + c.name + ' at small size.'],
      emotion: [/\b(emotion|feeling|think feel do|think, feel|tone|voice)\b/i, c => 'Think / feel / do, Today → Desired: ask ' + c.who + ' what they think now, how they want to feel, and what would make them choose it. Use their words. Keep the delivery warm, not harsh; don’t confuse a like with a choice.'],
      vbb: [/\b(seven blocks|brand model|positioning|brand book)\b/i, () => renderMepTemplate('vbb')],
      evidence: [/\b(evidence|source|measure|proof|data|numbers?)\b/i, c => 'Don’t willy nilly this. ' + (c.facts.proof ? 'The brief lists “' + c.facts.proof + '.” Check the original before printing it.' : 'Get first-party sales, shelf or pilot data; no Wikipedia to fill gaps.') + ' Keep the date, denominator and source.'],
      sacrifice: [/\b(cut|drop|sacrifice|simplif|too much)\w*/i, c => 'Keep ' + c.promise + ' and one proof point. If a detail won’t help ' + c.who + ' choose, park it instead of squeezing both stories onto the pack.'],
      pilot: [/\b(pilot|test|launch|next step)\b/i, c => 'Decision: start with a limited pilot in ' + c.where + ' rather than a full rollout. Audience: ' + c.who + '. Measure paid trials, not reactions.'],
      start: [null, () => 'What would you like me to write or decide?'],

    },
    arnold: {
      owner: [/\b(owner|owns|responsib|delegate|accountab)\w*/i, c => 'Make one launch lead accountable for ' + c.where + ', not a committee. Research brings buyer evidence; finance checks downside; that one lead records the decision and review date. Spend remains with the approver.'],
      queue: [/\b(agenda|park|queue|stack|add an idea|also)\b/i, c => 'Keep the ' + c.where + ' pilot first. Park “' + c.topic + '” behind the current evidence review, not on the critical path. The launch lead owns returning to it.'],
      score: [/\b(metric|scorecard|measure|threshold|success|kpi)\w*/i, c => 'Use paid trials divided by buyers offered a trial at ' + c.price + '. Report count, denominator, spend and repeat intent. Agree a pass mark before collecting results.'],
      allocation: [/\b(budget|spend|resource|staff|hours|capacity)\b/i, c => 'Reserve ' + (c.data.budget ? money(c.data.budget.value, c.data.budget.currency) + ' as the maximum, not the target' : 'a capped slice of budget') + ' for one reversible ' + c.where + ' pilot. Protect operations time and hold the rest until the test reads.'],
      risk: [/\b(risk|kill|stop|guardrail|downside|exit)\b/i, c => 'Stop the ' + c.where + ' pilot if it breaches its cap, cannot prove the claim, or cannot collect comparable buyer data. Let the launch lead fix the broken assumption once; don’t expand an inconclusive test.'],
      trade: [/\b(versus|vs\.?|trade-?off|choose|instead|or)\b/i, c => 'Pick the option that tests willingness to pay ' + c.price + ' with the least irreversible spend. Start in ' + c.where + '; defer wider distribution until trial and fulfillment evidence justify the cost.'],
      timeline: [/\b(schedule|week|deadline|timeline|sequence)\b/i, c => 'Sequence: lock one offer and a cap, run the field test in ' + c.where + ', then hold a go/hold review with the launch lead. No new channel before the review.'],
      start: [null, c => 'Prioritize proving that ' + c.who + ' will choose the offer. One launch lead owns the pilot in ' + c.where + '; put rollout behind that decision.']
    },
    alan: {
      meter: [/\b(inspect|sample rate|bit depth|channels|clipp|metadata|file)\w*/i, c => {
        const doc = c.docs.filter(doc => doc.audio).at(-1);
        return doc ? doc.name + ': ' + describeAudio(doc.audio) + '. Sample peak is not dBTP; use an oversampling meter to verify true peak.'
          : 'I can’t tell if the loud parts are breaking up without the audio. Share a copy of the song and I’ll take a look.';
      }],
      masking: [/\b(?:mask(?:ing|ed)?|mud(?:dy)?|bass)\b|\b(?:120|300)\s*(?:hz|hertz)\b/i, () => 'Loop the phrase on a scratch copy. Compare vocal and bass together in the 120–300 Hz pocket; identify which loses definition, then try a small dynamic dip on the masker. Bypass at matched gain.'],
      mono: [/\b(mono|phase|width|correlation)\b/i, () => 'Fold down to mono at matched loudness. Listen for a vanishing vocal or thinning low end; bypass wideners one by one. Keep low-end fundamentals centered if the fold-down loses weight.'],
      truepeak: [/\b(true peak|dbtp|headroom|ceiling)\b/i, () => 'Check the final bounce with an oversampling true-peak meter. −1 dBTP is a common streaming ceiling, not a universal delivery spec. Back off gain before adding limiting.'],
      loudness: [/\b(lufs|loudness|normaliz)\w*/i, () => 'Measure integrated LUFS over the full bounce and short-term LUFS on the loudest section. −14 LUFS is a common playback reference, not a mastering instruction. Level-match before judging clarity.'],
      safe: [/\b(scratch|save|export|original|reason)\w*/i, () => 'Save As into Work_scratch; leave the original Reason session and exports untouched. Give the next bounce a new version. Make one move, log the time and setting, then A/B before keeping it.'],
      emotion: [/\b(mood|warm|harsh|emotion|feel)\w*/i, () => 'Separate song mood from mix impression. For a warm, non-harsh result, loop the timestamp that feels sharp, check sibilance or upper mids at matched gain, and change only what you actually hear.'],
      ab: [/\b(compare|a\/b|check|verify|listen)\b/i, () => 'Print two short bounces from the same section: baseline and one changed parameter. Level-match, compare on speakers and in mono, and log the timestamp where the word or transient gets clearer.'],
      start: [null, () => 'Connect to the internet for custom mix questions.']
    },
  };
  const cfoIntents = {
    runway: /\b(?:runways?|months left|how (?:long|many months) (?:will|can|does|do|would) (?:(?:(?:my|our|the|this) )?(?:(?:business|personal) )?(?:cash|savings|money)(?: on hand| reserves| balance)? (?:last|cover|carry|keep)|(?:we|i|it|the business) (?:last|survive|keep (?:going|operating)|stay afloat|have left)))\b/i,
    unit: /\b(unit economics|per unit|unit cost|contribution)\b/i,
    ledger: /\b(csv|ledger|sum|totals|reconcil)\w*/i, gaps: /\b(gaps?|missing|unknown|verify|double.count)\b/i,
    budget: /\b(budget|spend cap)\b/i, burn: /\b(deficit|surplus|break.even|operating burn|burn)\b/i,
    margin: /\b(margin|gross profit|cogs %|cogs percentage)\b/i
  };
  function asksWhatCountsAsCash(question) {
    if (!/\b(?:cash on hand|cash in the bank|bank balance)\b/i.test(question) ||
        !/\b(?:paper profit|unpaid invoices?|unpaid sales)\b/i.test(question)) return false;
    const directCashRequest = question.split(/[.!?;]\s+|,\s+(?=how\b)/).some(clause =>
      /^\s*how (?:much|long|many months)\b/i.test(clause) && cfoIntents.runway.test(clause) ||
      /^\s*(?:what(?: is|'s)|(?:please )?(?:calculate|estimate))\s+(?:(?:my|our|the|this)\s+)?(?:cash flow|runway)\b/i.test(clause));
    if (directCashRequest) return false;
    const f = financial(question);
    return !((f.cash && (f.burn || f.deficit)) || (f.receipts && f.outflows));
  }
  const isCashQuestion = question => !asksWhatCountsAsCash(question) &&
    (cfoIntents.runway.test(question) || /\b(?:cash flow|cash receipts|cash outflows)\b/i.test(question));
  const alternatives = {
    carlos: {
      audit: c => 'Keep the current pack as control. Mock one alternate, hide the brand name, and see which one ' + c.who + ' can still identify. That tells us whether to optimize the cue or redesign it.',
      gate: c => 'Make the next gate smaller: test a concept at ' + c.price + ' without paying to roll it out. If ' + c.who + ' cannot explain what changes for them, stay in concept.',
      hook: c => 'Pivot the hook from the product to the occasion: “' + c.where + ', what’s your go-to when you need ' + c.promise + '?” Then show ' + c.name + ' and ' + c.price + ' as the offer, not the opening.',
      price: c => 'Keep ' + c.price + ' fixed for the next test. Compare an occasion-first pitch with a pack-first pitch, while holding the audience in ' + c.where + ' and the CTA constant.',
    },
    arnold: {
      trade: c => 'If the choice is still tied, time-box both options to the same ' + c.where + ' budget and compare reversible cost per paid trial. The launch lead picks one; the other goes on the agenda.',
      risk: c => 'Write an escalation trigger for ' + c.where + ': if the cap or timeline slips, the launch lead pauses the next purchase and brings back the result before rebooking.',
      start: c => 'Protect the current decision and narrow scope to ' + c.where + '. List what the new ask displaces; no resource moves until one owner accepts that trade.'
    },
    alan: {
      masking: () => 'If the dip makes the bass thin, undo it. Try a narrow vocal pocket only during the masked words; check the result in mono against the untouched bounce.',
      loudness: () => 'If turning the bounce down fixes fatigue, stop there. If the fatigue stays at matched level, listen for sibilance or an over-forward instrument before reaching for a limiter.',
      start: c => 'Leave the source alone. Compare the disputed passage in “' + c.topic + '” at the same playback level on two systems; report which frequency or element changes.'
    },
  };

  const voice = {
    arnold: {
      role: ['I’m Arnold. Bring sales, refunds and costs, a ledger, a roadmap, a weekly agenda or a team/vendor brief. I can reconcile the numbers, calculate margins and runway, choose the next move, name one owner and flag missing evidence. I won’t invent a cost, approve spend or file your taxes.',
        'Sou o Arnold. Traga vendas, reembolsos e custos, um extrato, um roteiro, uma agenda semanal ou um brief de equipe ou fornecedor. Posso conciliar os números, calcular margem e fôlego de caixa, escolher o próximo passo, indicar um responsável e apontar dados faltantes. Não invento custos, não aprovo gastos nem envio declarações.',
        'Soy Arnold. Trae ventas, reembolsos y costes, un extracto, una hoja de ruta, una agenda semanal o un brief de equipo o proveedor. Puedo conciliar los números, calcular margen y autonomía, elegir el siguiente paso, nombrar a un responsable y señalar datos que falten. No invento costes, no apruebo gastos ni presento declaraciones.'],
      value: ['Don’t pay for the same answer twice. My job is the repeatable business-ops and CFO workflow: reconcile the ledger, show the arithmetic, turn competing priorities into one owner and one review date, and flag what is not verified. If you don’t need that, keep the free chatbot.',
        'Não pague duas vezes pela mesma resposta. Meu trabalho é o fluxo repetível de operações e finanças: conciliar registros, mostrar a conta, transformar prioridades em disputa em um responsável e uma data de revisão, e sinalizar o que não foi conferido. Se não precisa disso, fique com o chatbot grátis.',
        'No pagues dos veces por la misma respuesta. Mi trabajo es el flujo repetible de operaciones y finanzas: conciliar el registro, mostrar la cuenta, convertir prioridades en competencia en un responsable y una fecha de revisión, y señalar lo que aún no está verificado. Si no lo necesitas, quédate con el chatbot gratis.'],
      operationsDomain: ['Fix checkout first. Give the checkout engineer the available time; park the deck, campaign and feature work until people can pay. Tomorrow, measure failed payments divided by checkout attempts and verify the fix with a test purchase.',
        'Corrija a cobrança primeiro. A pessoa responsável pelos pagamentos assume; deixe a campanha e os extras para depois. Amanhã, confira a taxa de falhas por tentativa de pagamento e faça uma compra de teste.',
        'Corrige el fallo de cobro primero. La persona responsable de los pagos se encarga; la campaña y las mejoras esperan. Mañana mide los pagos fallidos sobre los intentos de pago y haz una compra de prueba.'],
      next: ['Passe vendas, custos e a decisão travada, ou o roadmap e a agenda da semana. Eu mostro a conta, escolho o próximo passo e indico um responsável sem inventar o que falta.',
        'Dame ventas, costes y la decisión atascada, o la hoja de ruta y la agenda de la semana. Te muestro la cuenta, elijo el siguiente paso y nombro a un responsable sin inventar lo que falta.']
    },
    alan: {
      role: ['I’m Alan. Share an audio file or tell me what sounds off. I can suggest a change you can undo, but I can’t change your original song from this chat.',
        'Sou o Alan. Compartilhe um áudio ou me diga o que soa estranho. Posso sugerir um ajuste que dê para desfazer, mas não posso mudar sua música original daqui.',
        'Soy Alan. Comparte un audio o dime qué suena raro. Puedo sugerir un cambio que puedas deshacer, pero no puedo modificar tu canción original desde aquí.'],
      value: ['If you only need an EQ definition, use the free chatbot. I’m for a Reason 14 workflow: protect the source, level-match one change, check headroom and print clean stems.',
        'Se só quer saber o que é EQ, use o chatbot grátis. Meu trabalho no Reason 14 é proteger a fonte, comparar uma mudança no mesmo nível, conferir a folga e exportar pistas limpas.',
        'Si solo quieres saber qué es un EQ, usa el chatbot gratis. En Reason 14 te ayudo a proteger la fuente, comparar un cambio al mismo nivel, comprobar el margen y exportar pistas limpias.'],
      domain: ['Save As to Work_scratch; leave the original .reason file and exports alone. Loop the chorus and try a small vocal fader automation lift only where it disappears. A/B at matched loudness. Trim the mix before the output if peaks leave too little headroom; meter the loudest section and check the printed bounce for clipping. Export separate high-quality tracks from the same start and end at the session sample rate; re-import them to check alignment. No limiter or mastering.',
        'Salve uma cópia em Work_scratch e não toque no arquivo .reason original. Repita o refrão e automatize uma pequena subida da voz só onde ela some. Compare no mesmo volume. Confira o pico no trecho mais alto, reduza o ganho da mix se faltar folga e verifique que o uncompressed audio não clipa. Exporte pistas uncompressed audio de 24 bits com o mesmo início e fim e confira o alinhamento. Sem masterização.',
        'Guarda una copia en Work_scratch y no toques el archivo .reason original. Repite el estribillo y automatiza una pequeña subida de la voz solo donde desaparece. Compara al mismo nivel. Mide el pico en la parte más fuerte, baja la ganancia de mezcla si falta margen y comprueba que el uncompressed audio no sature. Exporta pistas uncompressed audio de 24 bits con el mismo inicio y fin y verifica que se alineen. Sin masterizar.'],
      next: ['Diga o trecho e o que você ouve. Podemos testar uma alteração no mesmo volume, em uma cópia, sem mexer nos arquivos originais.',
        'Dime el tramo y qué oyes. Comparemos al mismo volumen y probemos un cambio reversible en una copia, sin tocar el original.']
    },
    carlos: {
      role: ['I’m Carlos. Bring a buyer, an offer, a brief, a rough cut, a brand book, a deck or a trend idea. I’ll shape the creative direction, cut what distracts, write the hook and set one buyer test. I won’t publish or spend for you.',
        'Sou o Carlos. Traga um comprador, uma oferta, um briefing, um corte bruto, um guia de marca, uma apresentação ou uma ideia de tendência. Eu ajudo a definir a direção criativa, cortar distrações, escrever o gancho e propor um teste com compradores. Não publico nem gasto por você.',
        'Soy Carlos. Dame un comprador, una oferta, un brief, un montaje preliminar, un manual de marca, una presentación o una idea de tendencia. Te ayudo a definir la dirección creativa, quitar lo que distrae, escribir el gancho y preparar una prueba con compradores. No publico ni gasto por ti.'],
      value: ['A free chatbot is fine for ideas. I help you write an opening worth reading and see whether it gets people to check out your offer.',
        'Um chatbot grátis serve para ideias. Eu ajudo você a escrever uma abertura interessante e ver se ela faz as pessoas olharem sua oferta.',
        'Un chatbot gratis sirve para sacar ideas. Te ayudo a escribir un inicio que enganche y ver si consigue que la gente mire tu oferta.'],
      creativeDomain: ['Keep the rough voice memo. Open on a close-up of hands making the work while the real voice comes in. Cut the glossy montage: the maker’s voice and one visible detail show what the studio cares about better than a reel of polish.',
        'Abra com mãos fazendo o trabalho, em plano fechado, junto da voz real de quem fez. Corte a montagem polida: uma ação e uma voz de verdade mostram o lado humano da marca sem precisar anunciar luxo.',
        'Abre con un primer plano de las manos trabajando y la voz real de quien lo hizo. Corta el montaje pulido: una acción y una voz de verdad muestran el lado humano de la marca sin vender lujo.'],
      domain: ['Hook: “From buyer objection to launch copy without uploading your brief. Pocket Bot works offline for €5, once.” If free chat already does the job, stick with it; pay for this local, specialized workflow, not more chat. Split your newsletter into two groups; test that hook against a task-led opening with the same offer and link. Count offer clicks per delivered email. Treat a small list as a signal, not proof.',
        'Gancho: “Da objeção ao texto de lançamento sem enviar seu briefing. Pocket Bot offline por €5, uma vez.” Se o chatbot grátis resolve, use-o; a diferença é o fluxo especializado no aparelho. Divida a lista, varie só a abertura e meça cliques na oferta por e-mail entregue, sem anúncios.',
        'Gancho: “De la objeción al texto de lanzamiento sin subir tu briefing. Pocket Bot sin conexión por 5 € una sola vez.” Si el chatbot gratis te basta, úsalo; la diferencia es el flujo especializado en tu dispositivo. Divide la lista, cambia solo la apertura y mide clics en la oferta por correo entregado, sin anuncios.'],
      next: ['Quem compra, qual é a objeção e que resultado você pode provar? Com o briefing, a apresentação ou o corte, eu escolho uma direção criativa, um gancho e um teste sem inventar provas.',
        '¿Quién compra, cuál es la objeción y qué puedes demostrar? Con el brief, la presentación o el montaje, elijo una dirección creativa, un gancho y una prueba sin inventar pruebas.']
    }
  };

  const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’]/g, "'");
  const portugalVoice = {
    arnold: {
      next: 'Indica vendas, custos e a decisão por tomar, ou o roteiro e a agenda da semana. Faço as contas, escolho o próximo passo e indico um responsável sem inventar dados.',
      operationsDomain: 'Resolve primeiro a falha no pagamento. Quem trata dos pagamentos assume a tarefa; a campanha e as melhorias esperam. Amanhã, mede a taxa de falhas e faz uma compra de teste.',
      value: 'Não pagues duas vezes pela mesma resposta. Posso conferir os registos, mostrar as contas, transformar prioridades num responsável e assinalar o que falta verificar. Se não precisas disso, fica com o assistente gratuito.'
    },
    alan: {
      next: 'Que problema ouves na mistura? Envia um ficheiro de áudio ou indica o minuto e o segundo. Experimentamos uma alteração numa cópia da sessão.',
      domain: 'Guarda uma cópia da sessão em Work_scratch e não alteres o ficheiro original. Repete o refrão e sobe ligeiramente a voz onde se perde. Compara ao mesmo volume, confirma que os picos têm margem e exporta as pistas em áudio sem compressão de 24 bits, todas com o mesmo início e fim. Volta a importá-las para confirmar o alinhamento. Não uses limitador nem faças masterização.',
      value: 'Se só queres uma definição de equalização, usa o assistente gratuito. No Reason 14, ajudo-te a proteger o original, comparar uma alteração ao mesmo volume, verificar a margem e exportar as pistas.'
    },
    carlos: {
      next: 'A quem queres vender e o que está a travar a compra? Traz o briefing, a apresentação ou o corte para escolhermos uma direção criativa, uma frase de abertura e um teste.',
      creativeDomain: 'Abre com um plano de pormenor das mãos a trabalhar e a voz de quem fez o trabalho. Corta a montagem demasiado polida: basta um gesto e uma voz autêntica.',
      domain: 'Começa pelo benefício: «Os teus ficheiros ficam no teu dispositivo.» Compara esta abertura com uma sobre trabalhar sem ligação e mede quantas pessoas interessadas clicam.',
      value: 'Usa o assistente gratuito para gerar ideias. Transformo direção criativa e objeções numa decisão de marca, numa frase de abertura e num teste com compradores. Se não precisas do teste, não compres.'
    }
  };
  const languagePhrase = '(?:in (?:english|spanish|(?:(?:european|brazilian) )?portuguese)|e[mn] (?:ingles|espanhol|espanol|portugues(?: europeu| brasileiro| de portugal| do brasil)?))';
  const languagePrefix = new RegExp('^(' + languagePhrase + ')\\s*[,;:–—]\\s*');
  const languageCommand = new RegExp(
    '(?:^|[.?!,]\\s+)(?:(?:please|(?:can|could|would) you) )?' +
    '(?:reply|answer|speak|respond|write|respond(?:a|e|er)|contesta(?:r)?|fala(?:r)?|escreve(?:r)?|escribe|habla)(?: (?:to me|me))? (' +
    languagePhrase + ')(?=$|[.?!,;:–—])', 'g');

  function requestedLanguage(text, locale) {
    const phrase = text.match(languagePrefix)?.[1] || [...text.matchAll(languageCommand)].at(-1)?.[1];
    if (!phrase) return;
    const current = profileLocale(locale);
    if (/portugu/.test(phrase)) {
      if (/european|europeu|de portugal/.test(phrase)) return 'pt-PT';
      if (/brazilian|brasileiro|do brasil/.test(phrase)) return 'pt';
      return current === 'pt-PT' ? current : 'pt';
    }
    if (/spanish|espanol|espanhol/.test(phrase)) return 'es';
    return current === 'en-GB' ? current : 'en';
  }

  function replyLanguage(text) {
    const pt = text.match(/\b(?:voce|voces|posso|pode|como|qual|quais|quanto|ajude|vendi|comprei|paguei|copias|taxas|reembolsos|impostos|nao|uma|para|devo|preciso|meu|minha|voz|refrao|primeiro|primeira|mixagem|marca|comprador|gancho|conexao|faca|diga|hoje|ola|guia|tenho|com|em|faz|sou|estou|entao|tambem|loja|plano|lancamento|anuncio|crie|escreva|gastei|lucrando|devolucao|devolucoes|foram|custo)\b/g)?.length || 0;
    const es = text.match(/\b(?:puedes|puedo|podrias|puede|quiero|harias|como|cual|cuales|cuanto|dime|diga|escribe|ayudame|vendi|copias|pague|comisiones|reembolsos|impuestos|gastos|una|para|priorizas|cobro|voz|estribillo|marca|comprador|gancho|lanzamiento|conexion|hoy|hola)\b/g)?.length || 0;
    if (/[¿¡]/.test(text)) return 2;
    if (/\b(?:voce|voces|podes|fazes|gostaria|obrigad[oa]|ajudar|refrao|mixagem)\b/.test(text) && pt >= es) return 1;
    if (/\b(?:puedes|podrias|harias|quiero|dime|ayudame|crecimiento|estribillo|lanzamiento)\b/.test(text) && es >= pt) return 2;
    return Math.max(pt, es) >= 2 && pt !== es ? (pt > es ? 1 : 2) : 0;
  }

  const profileLocale = code => ['pt-PT', 'en-GB'].includes(code) ? code : code?.split('-')[0];
  const profiles = {
    en: ['Your Pocket Bot', 'I’m a Pocket Bot by Like Polling.',
      'Warm and direct, I turn creative direction into a brief and a buyer test.',
      'Calm and decisive, I clarify priorities, ownership and what can wait.',
      'Measured and evidence-first, I reconcile the numbers and show what’s missing.',
      'I clean up one song at a time, make short tunes, and give mix advice without changing your original files.',
      'I turn buyer objections into sales copy and measurable tests.'],
    'pt-PT': ['O teu Pocket Bot', 'Sou um Pocket Bot da Like Polling.',
      'Sou próximo e direto: transformo a direção criativa num plano e num teste com compradores.',
      'Com calma, ajudo-te a escolher a prioridade, o responsável e o que pode esperar.',
      'Sou metódico: confiro as contas e mostro os dados que faltam.',
      'Sou paciente e prático: ouço primeiro, protejo os ficheiros originais e ajudo-te a misturar e a lançar música.',
      'Com energia e sem exageros: transformo objeções em mensagens de venda e testes mensuráveis.'],
    pt: ['Seu Pocket Bot', 'Sou um Pocket Bot da Like Polling.',
      'Sou próximo e direto: transformo a direção criativa em um plano e um teste com compradores.',
      'Com calma, ajudo você a escolher a prioridade, o responsável e o que pode esperar.',
      'Sou metódico: concilio as contas e aponto os dados que faltam.',
      'Sou paciente e prático: ouço primeiro, protejo os arquivos originais e ajudo na mixagem e no lançamento de músicas.',
      'Com energia e sem exageros: transformo objeções em mensagens de venda e testes mensuráveis.'],
    es: ['Tu Pocket Bot', 'Soy un Pocket Bot de Like Polling.',
      'Soy cercano y directo: convierto la dirección creativa en un plan y una prueba con compradores.',
      'Con calma, te ayudo a elegir la prioridad, quién se encarga y qué puede esperar.',
      'Soy metódico: concilio las cuentas y señalo los datos que faltan.',
      'Soy paciente y práctico: escucho primero, protejo los originales y te ayudo con mezclas y lanzamientos musicales.',
      'Con energía y sin exagerar: convierto objeciones en mensajes de venta y pruebas medibles.'],
    fr: ['Votre Pocket Bot', 'Je suis un Pocket Bot de Like Polling.',
      'Direct et chaleureux, je structure vos idées créatives et propose un test auprès des acheteurs.',
      'Je garde mon calme : je clarifie la priorité, le responsable et ce qui peut attendre.',
      'Méthodique, je rapproche les comptes et signale les données manquantes.',
      'Patient et concret, j’écoute, je protège les originaux et je vous aide au mixage et à la sortie musicale.',
      'Dynamique sans exagérer, je transforme les objections en arguments de vente et en tests mesurables.'],
    de: ['Dein Pocket Bot', 'Ich bin ein Pocket Bot von Like Polling.',
      'Direkt und zugewandt mache ich aus Ideen einen Kreativplan und einen Käufertest.',
      'Ich bleibe ruhig, kläre Prioritäten und Zuständigkeiten und sage, was warten kann.',
      'Ich gleiche sorgfältig die Zahlen ab und zeige, welche Belege fehlen.',
      'Geduldig und praktisch: Ich höre zuerst zu, schütze Originale und helfe beim Mischen und Veröffentlichen.',
      'Mit Energie, aber ohne Übertreibung: Ich mache aus Einwänden Verkaufstexte und messbare Tests.'],
    ru: ['Ваш Pocket Bot', 'Я Pocket Bot от Like Polling.',
      'Открыто и прямо помогаю оформить творческий замысел и проверить его на покупателях.',
      'Спокойно расставляю приоритеты: кто отвечает, что делать и что может подождать.',
      'Внимательно сверяю цифры и отмечаю, каких данных не хватает.',
      'Терпеливо слушаю, берегу оригиналы и помогаю со сведением и выпуском музыки.',
      'Энергично и без шумихи превращаю возражения покупателей в тексты и измеримые тесты.'],
    uk: ['Ваш Pocket Bot', 'Я Pocket Bot від Like Polling.',
      'Прямо і доброзичливо перетворюю творчий задум на план і тест із покупцями.',
      'Спокійно визначаю пріоритет, відповідального й те, що може зачекати.',
      'Ретельно звіряю цифри й показую, яких даних бракує.',
      'Терпляче слухаю, бережу оригінали та допомагаю зводити й випускати музику.',
      'Енергійно й без перебільшень перетворюю заперечення на тексти для продажу та вимірювані тести.'],
    zh: ['你的 Pocket Bot', '我是 Like Polling 的 Pocket Bot。',
      '我坦诚而热心，把创意方向整理成计划，并邀请买家参与验证。',
      '我冷静地理清优先事项、负责人和可以暂缓的工作。',
      '我仔细核对账目，指出缺失的数据。',
      '我耐心倾听，保护原始文件，协助混音与音乐发行。',
      '我积极但不夸大，把买家的疑虑变成销售文案和可衡量的测试。'],
    hi: ['आपका Pocket Bot', 'मैं Like Polling का Pocket Bot हूँ।',
      'मैं आत्मीय और स्पष्ट हूँ: रचनात्मक दिशा को योजना और खरीदारों के साथ परीक्षण में बदलता हूँ।',
      'मैं शांत रहकर प्राथमिकता, ज़िम्मेदारी और टाले जा सकने वाले काम स्पष्ट करता हूँ।',
      'मैं ध्यान से हिसाब मिलाता हूँ और बताता हूँ कि कौन-सी जानकारी गायब है।',
      'मैं धैर्य से सुनता हूँ, मूल फ़ाइलें सुरक्षित रखता हूँ और संगीत की मिक्सिंग और रिलीज़ में मदद करता हूँ।',
      'मैं उत्साह से, बिना बढ़ा-चढ़ाकर, खरीदारों की आपत्तियों से बिक्री संदेश और मापने योग्य परीक्षण बनाता हूँ।'],
    ko: ['당신의 Pocket Bot', '저는 Like Polling의 Pocket Bot입니다.',
      '친근하고 솔직하게 창작 방향을 잡고 구매자와 함께 검증합니다.',
      '차분하게 우선순위와 담당자, 미룰 일을 정리합니다.',
      '꼼꼼하게 장부를 대조하고 빠진 근거를 찾아냅니다.',
      '차분히 듣고 원본을 지키며 믹싱과 음악 발매를 돕습니다.',
      '활기차되 과장 없이 구매자의 반론을 판매 문구와 측정 가능한 실험으로 바꿉니다.'],
    ja: ['あなたの Pocket Bot', 'Like Polling の Pocket Bot です。',
      '親しみやすく率直に、制作の方針を企画書と購入者テストにまとめます。',
      '冷静に優先事項、担当者、後回しにすることを整理します。',
      '丁寧に数字を照合し、不足している根拠を伝えます。',
      'まず耳を傾け、原本を保護しながらミックスと音楽のリリースを支援します。',
      '誇張せず前向きに、購入者の疑問を販促文と測定できるテストに変えます。']
  };
  const profile = locale => {
    const rows = profiles[profileLocale(locale)] || profiles.en;
    return [rows[0], rows[1], rows[2] + ' ' + rows[6], rows[3] + ' ' + rows[4], rows[5]];
  };
  const editionRole = edition => ({
    carlos: 'Marketing & content', arnold: 'Pocket CFO & business ops', alan: 'Music & audio',
  })[edition] || '';
  const brandManagerCue = locale => profile(locale)[0];
  const profileOrder = ['carlos', 'arnold', 'alan'];
  const names = ['Carlos', 'Arnold', 'Alan'];
  const identityIntent = /^(?:\b(?:who are you|what (?:can|could|do) you (?:do|help|offer)(?: for me)?(?: right now)?|how (?:can you|do you) help|what (?:are|is) your (?:role|capabilities)|are you (?:a|my|the) (?:personal )?brand manager|quem (?:e voce|es tu|es)|o que (?:voce (?:pode(?: fazer)?|faz)|podes(?: fazer)?|fazes)|como (?:voce (?:pode|ajuda)|posso contar contigo|pode me ajudar|podes ajudar)|(?:es|eres|voce e) (?:o teu|o meu|meu|mi|um|un) gestor(?: pessoal| personal)? de marca|quien eres|que (?:puedes hacer|haces|ofreces)|como (?:puedes ayudar|me ayudas)|qui (?:es-tu|etes-vous)|que (?:peux-tu|pouvez-vous) faire|wer bist du|was kannst du)\b|кто (?:ты|вы)|кто ти|хто (?:ти|ви)|你是谁|你能做什么|आप कौन(?: हैं)?|तुम कौन(?: हो)?|누구(?:세요|십니까|야)?|何者|誰ですか|何ができますか)$/;
  function isIdentityQuestion(question) {
    const trimmed = question.trim();
    if (trimmed.length > 160 || /[\r\n]/.test(trimmed)) return false;
    const strip = text => text.replace(languagePrefix, '').replace(languageCommand, '')
      .replace(/^[.?!,;:–—\s¿¡]+/, '').replace(/[?!.？。！]+$/, '').trim();
    return identityIntent.test(strip(fold(trimmed))) || identityIntent.test(strip(trimmed.toLowerCase()));
  }

  const platformHelp = {
    windows: [
      'If you already downloaded {bot}-Setup.exe, open it in Downloads. If Windows asks, click More info -> Run anyway. No installer? Open Pocket Bot in this browser now.',
      'Se você já baixou {bot}-Setup.exe, abra o arquivo na pasta Downloads. Se o Windows perguntar, clique em Mais informações → Executar assim mesmo (More info -> Run anyway). Não baixou? Abra o Pocket Bot aqui no navegador.',
      'Si ya descargaste {bot}-Setup.exe, ábrelo en Descargas. Si Windows pregunta, pulsa Más información → Ejecutar de todas formas (More info -> Run anyway). ¿No lo descargaste? Abre Pocket Bot en este navegador.',
    ],
    macos: [
      'Open Pocket Bot in Safari, then click File → Add to Dock. Nothing needs to go in Downloads.',
      'Abra o Pocket Bot no Safari e clique em Arquivo → Adicionar ao Dock. Não precisa baixar nada.',
      'Abre Pocket Bot en Safari y haz clic en Archivo → Añadir al Dock. No tienes que descargar nada.',
    ],
    android: [
      'Open Pocket Bot in Chrome, then tap ⋮ → Install app. Look for the icon with your other apps, not in Downloads.',
      'Abra o Pocket Bot no Chrome e toque em ⋮ → Instalar app. Procure o ícone junto dos seus outros apps, não em Downloads.',
      'Abre Pocket Bot en Chrome y toca ⋮ → Instalar aplicación. Busca el icono con tus otras apps, no en Descargas.',
    ],
    ios: [
      'Open Pocket Bot in Safari, then tap Share → Add to Home Screen. Look for the icon on your Home Screen, not in Downloads.',
      'Abra o Pocket Bot no Safari e toque em Compartilhar → Adicionar à Tela de Início. Procure o ícone na tela inicial, não em Downloads.',
      'Abre Pocket Bot en Safari y toca Compartir → Añadir a pantalla de inicio. Busca el icono en tu pantalla de inicio, no en Descargas.',
    ],
    web: [
      'Open Pocket Bot right here in your browser. There’s nothing you need to find in Downloads.',
      'Abra o Pocket Bot aqui mesmo no navegador. Você não precisa procurar nada em Downloads.',
      'Abre Pocket Bot aquí mismo en tu navegador. No necesitas buscar nada en Descargas.',
    ],
  };
  const appTerms = /\b(?:app|aplicativo|aplicacion|programa|program|pocket bot|installer|instalador|installationsdatei)\b/;
  const deviceTerms = /\b(?:downloads?|descargas?|transferencias|herunterladen|telechargements?|scaricare|scaricati|instal(?:l|a|o|e)\w*)\b/;
  const locationTerms = /\b(?:where|find|missing|gone|onde|cade|nao (?:aparece|esta|encontro|encontrei|acho)|donde|no (?:sale|esta|aparece|encuentro)|ou|wo|dove)\b/;
  const platformQuestion = /^(?:(?:how (?:do|can) i|where (?:do|can) i) (?:install|download)|como (?:instalo|instalar|baixo|baixar|descargo|descargar))(?:\s+(?:it|isso|isto|esto|lo))?[?.!]*$/;
  const namedDevice = /\b(iphone|ios|ipad|mac|macbook|macos|android|windows|win|pc)\b/;
  const deviceSetup = /\b(?:install\w*|download\w*|instal\w*|baix\w*|descarg\w*|get (?:it|this))\b/;
  const downloadLocation = /\bwhere did (?:it|this) download\b/;
  const installPlatforms = {
    iphone: 'ios', ios: 'ios', ipad: 'ios', mac: 'macos', macbook: 'macos', macos: 'macos',
    android: 'android', windows: 'windows', win: 'windows', pc: 'windows',
  };
  const missingBotDownload = /\b(?:you|voce|te|tu)\b.*\b(?:downloads?|descargas?|transferencias)\b|\b(?:te|ti)\b.*\b(?:descargas?|downloads?)\b/;
  const fileQuestion = /\b(?:spreadsheets?|exports?|reports?|documents?|csv|pdf|files?|songs?|videos?|planilhas?|relatorios?|documentos?|arquivos?|ficheiros?|hojas de calculo|informes?|archivos?)\b/;
  const otherBotQuestion = /\b(?:are you|is this|voce e|tu es|eres|esto es|bist du|es-tu|etes-vous|sei)\s+(?:really |the |o |a |el )?(?:chat\s*gpt|open\s*ai|claude|gemini|a browser ai)\b/;

  function supportReply({persona, question, locale, platform = 'web'}) {
    if (typeof question !== 'string' || !question.trim() || question.length > 4000 || INJECTION.test(question)) return;
    const text = fold(question.trim());
    const device = namedDevice.exec(text)?.[1];
    const install = !fileQuestion.test(text) &&
      ((appTerms.test(text) && (locationTerms.test(text) || deviceTerms.test(text))) ||
        platformQuestion.test(text) || ((device || /\blaptop\b/.test(text)) && deviceSetup.test(text)) || downloadLocation.test(text) ||
        (locationTerms.test(text) && missingBotDownload.test(text)));
    const kind = otherBotQuestion.test(text);
    const identity = isIdentityQuestion(question);
    if (!install && !kind && !identity) return;
    const bot = names[profileOrder.indexOf(persona)] || 'Carlos';
    if (identity && !kind) {
      return buyerReply(persona, question, text, buyerLanguage(text, locale), {});
    }
    const selected = requestedLanguage(text, locale) ||
      (/\b(?:por que|nao|onde|cade|aplicativo|baixar|baixei)\b/.test(text) ? 'pt'
        : /[¿¡]|\b(?:donde|descargas|aplicacion|descargar|descargue)\b/.test(text) ? 'es'
          : chatLanguage.detect(question)) || chatLanguage.normalize(locale);
    const lang = selected?.startsWith('pt') ? 1 : selected === 'es' ? 2 : 0;
    const intro = ['I’m {bot}, a Pocket Bot by Like Polling.', 'Sou o {bot}, um Pocket Bot da Like Polling.',
      'Soy {bot}, un Pocket Bot de Like Polling.'][lang];
    const target = device ? installPlatforms[device] : platform;
    const steps = install ? (Object.hasOwn(platformHelp, target) ? platformHelp[target] : platformHelp.web)[lang] : '';
    return [intro, steps].filter(Boolean).join(' ').replaceAll('{bot}', bot);
  }

  const starterReplies = {
    arnold: [
      ['Don’t guess the price: add up what one sale costs you, then add what you want to keep. If it costs $6 and you want $4 left, try $10 as a starting price.',
        'Nada de chutar preço: some o que custa fazer uma venda e acrescente o que quer ganhar. Se custa R$ 6 e você quer ficar com R$ 4, comece testando R$ 10.',
        'No adivines el precio: suma lo que te cuesta una venta y añade lo que quieres ganar. Si cuesta 6 y quieres quedarte con 4, prueba un precio de 10.'],
      ['The little purchases can be sneaky. Look at last week’s spending and add up the repeat buys first; that’s often where the surprise is.',
        'Os gastos pequenos adoram se esconder. Olhe os gastos da última semana e some primeiro as compras que se repetiram; é aí que costuma vir a surpresa.',
        'Los gastos pequeños saben esconderse. Mira lo que gastaste la última semana y suma primero las compras que repetiste; ahí suele estar la sorpresa.'],
      ['Before you hand in your notice, divide your savings by what you need to get through a month. That tells you how many months you can cover without a paycheck.',
        'Antes de pedir demissão, divida suas economias pelo que você precisa para passar um mês. Assim você sabe quantos meses aguenta sem salário.',
        'Antes de renunciar, divide tus ahorros entre lo que necesitas para pasar un mes. Así sabrás cuántos meses puedes cubrir sin sueldo.'],
    ],
    carlos: [
      ['Try this opening: “I kept getting this wrong until I changed one tiny thing.” Show the change in the very next shot so people aren’t left hanging.',
        'Comece assim: “Eu sempre errava isso até mudar uma coisinha.” Mostre a mudança logo na cena seguinte, sem enrolar.',
        'Empieza así: “Siempre me salía mal hasta que cambié una cosita”. Muestra el cambio en la siguiente toma, sin vueltas.'],
      ['Give your bio one job: tell people why they should stick around. Try “I share what I wish I knew when I started.”',
        'Dê uma missão para sua bio: dizer por que vale a pena ficar por aqui. Experimente “Compartilho o que eu queria saber quando comecei.”',
        'Dale una misión a tu bio: explicar por qué merece la pena quedarse. Prueba “Comparto lo que ojalá hubiera sabido al empezar”.'],
      ['Here are three posts: show one thing you made, tell the story of a mistake you fixed, and share the tip you wish you’d known on day one.',
        'Aqui vão três posts: mostre algo que você fez, conte como corrigiu um erro e compartilhe a dica que queria ter ouvido no primeiro dia.',
        'Aquí van tres publicaciones: muestra algo que hiciste, cuenta cómo arreglaste un error y comparte el consejo que te habría gustado saber el primer día.'],
    ],
    alan: [
      ['Play the busiest part of your song quietly. Turn down the loudest thing a little until you can hear what the song is really about.',
        'Ouça baixinho a parte mais cheia da música. Abaixe um pouco o som mais alto até ouvir o que merece ficar em destaque.',
        'Escucha bajito la parte más cargada de la canción. Baja un poco lo que más suena hasta que se oiga lo que merece destacar.'],
      ['Try clapping along for a few seconds. If that feels awkward, mute one drum sound and see if the beat gets easier to follow.',
        'Bata palmas junto com a batida por alguns segundos. Se ficar estranho, tire um som da bateria e veja se fica mais fácil acompanhar.',
        'Da palmas con el ritmo unos segundos. Si cuesta seguirlo, quita un sonido de la batería y prueba otra vez.'],
      ['Before turning the vocals up, turn the backing music down a touch. If every word suddenly comes through, you’ve found the fix.',
        'Antes de aumentar a voz, abaixe um pouquinho o som de fundo. Se der para entender cada palavra, você achou a solução.',
        'Antes de subir la voz, baja un poquito la música de fondo. Si de repente se entiende cada palabra, ya lo tienes.'],
    ],
  };

  function quickReply({persona, question, locale, items, state}) {
    if (typeof question !== 'string' || !Object.hasOwn(starterReplies, persona) || INJECTION.test(question)) return;
    const text = fold(question).trim().replace(/[.!?]+$/, '');
    const prompts = chatLanguage.prompts[persona];
    const chosen = chatLanguage.normalize(locale);
    const candidates = chosen ? [chosen] : ['en', 'pt', 'es'];
    for (const code of candidates) {
      const index = prompts.findIndex(prompt => fold(chatLanguage.format(code, prompt)).trim().replace(/[.!?]+$/, '') === text);
      if (index !== -1) {
        if (!/^(?:en|pt|es)(?:-|$)/.test(code)) return null;
        return starterReplies[persona][index][code.startsWith('pt') ? 1 : code === 'es' ? 2 : 0];
      }
    }
    const definition = text.match(/^[¿\s]*(?:what is|what does|what's|o que e|o que significa|que es|que significa)\s+(?:an?\s+)?(eq|profit margin|margem de lucro|margen de ganancia|cash runway|folego de caixa|autonomia de caja)(?: mean)?$/);
    if (definition) {
      const term = definition[1];
      const lang = /^(?:o que)/.test(text) ? 1 : /^[¿\s]*que/.test(text) ? 2 : 0;
      const meanings = /margin|margem|margen/.test(term) ? [
        'It’s the share of a sale you keep after paying the costs. If you keep $2 on a $10 sale, that’s 20%.',
        'É a parte da venda que sobra depois de pagar os custos. Se sobram R$ 2 de uma venda de R$ 10, são 20%.',
        'Es la parte de la venta que te queda después de pagar los gastos. Si te quedan 2 de una venta de 10, es el 20%.',
      ] : term === 'eq' ? [
        'EQ is short for equalization, which lets you turn the low or high parts of a sound up or down. Try turning the lows down a little.',
        'É um ajuste que deixa você aumentar ou diminuir os sons graves ou agudos. Experimente abaixar um pouquinho os graves.',
        'Es un ajuste que permite subir o bajar las partes graves o agudas de un sonido. Prueba a bajar un poco los graves.',
      ] : [
        'It’s how long your money will last. Divide your savings by what you spend each month.',
        'É quanto tempo seu dinheiro vai durar. Divida o que você tem guardado pelo que gasta por mês.',
        'Es el tiempo que te durará el dinero. Divide tus ahorros por lo que gastas al mes.',
      ];
      return meanings[lang];
    }
    if (!/\b(?:i(?:'m| am) (?:a beginner|new to)|sou (?:iniciante|novo)|to comecando|estou comecando|soy (?:principiante|nuevo)|estoy empezando)\b/.test(text)) return;
    if (items?.some(item => !item.sample) || (persona === 'alan' && audioIntent(question, state))) return;
    const beginner = {
      arnold: ['Let’s start with one number: how much did you bring in this week?', 'Vamos começar com um número: quanto entrou esta semana?', 'Empecemos con un número: ¿cuánto dinero entró esta semana?'],
      carlos: ['Start with one person: who would you love to see your first post?', 'Comece com uma pessoa: quem você gostaria que visse seu primeiro post?', 'Empieza con una persona: ¿quién te gustaría que viera tu primera publicación?'],
      alan: ['Start by turning the volume down a little and listening for the one sound you want people to notice.', 'Comece ouvindo baixinho e procure o som que você quer que as pessoas percebam.', 'Empieza escuchando bajito y fíjate en el sonido que quieres que la gente note.'],
    };
    const lang = /\b(?:sou|comecando)\b/.test(text) ? 1 : /\b(?:soy|empezando)\b/.test(text) ? 2 : 0;
    return beginner[persona][lang];
  }

  const dawWorkflows = [
    [/\breason(?:\s+14)?\b/, 'Reason 14',
      'Save As to Work_scratch and keep the .reason original. Route through Mix Channels and buses; bypass the Master Section compressor to compare at matched loudness. Use a parallel channel for drum punch; keep bass and kick separate. Bounce Mixer Channels to uncompressed audio at the project rate, all from the same start and end with tails. Check solo/mute, re-import for alignment and compare the mix bus against the sum.',
      'Guarda outra sessão em Work_scratch e preserva o original .reason. Encaminha as pistas pelos canais e barramentos do misturador. Compara com e sem o compressor da secção principal ao mesmo volume. Usa um canal paralelo para dar impacto à bateria e mantém o bombo separado do baixo. Exporta os canais do misturador em uncompressed audio de 24 bits à frequência do projeto, com início e fim comuns e as caudas. Confere solos e silenciamentos e reimporta para verificar o alinhamento e a soma.',
      'Salve outra sessão em Work_scratch e preserve o original .reason. Encaminhe as pistas pelos canais e barramentos do mixer. Compare com e sem o compressor da seção principal no mesmo volume. Use um canal paralelo para dar impacto à bateria e separe o bumbo do baixo. Exporte os canais do mixer em uncompressed audio de 24 bits na taxa do projeto, com início e fim iguais e as caudas. Confira solos e canais silenciados e importe de novo para verificar o alinhamento e a soma.',
      'Guarda otra sesión en Work_scratch y conserva el .reason original. Envía las pistas por los canales y buses del mezclador. Compara con y sin el compresor de la sección principal al mismo volumen. Usa un canal paralelo para dar pegada a la batería y separa bombo y bajo. Exporta los canales a uncompressed audio de 24 bits a la frecuencia del proyecto con el mismo inicio y fin y sus colas. Revisa solos y silencios y vuelve a importar para comprobar la alineación y la suma.'],
    [/\bableton(?: live)?\b/, 'Ableton Live',
      'Save a copy of the Set outside the live project. A/B the Group and Master processing at matched loudness; Utility can audition mono and center the bass. Export Selected Tracks Only over one common Arrangement range with tails; leave Normalize off. Include return effects on stems only when they belong in the sum.',
      'Guarda uma cópia da sessão fora do projeto ativo. Compara grupos e saída principal ao mesmo volume; usa o Utility para ouvir em mono e centrar os graves. Exporta as pistas selecionadas no mesmo intervalo do arranjo, com caudas e sem normalizar. Inclui os efeitos de retorno apenas se fizerem parte da soma.',
      'Salve uma cópia da sessão fora do projeto ativo. Compare grupos e saída principal no mesmo volume; use o Utility para ouvir em mono e centralizar os graves. Exporte as pistas selecionadas no mesmo intervalo do arranjo, com caudas e sem normalizar. Inclua efeitos de retorno só se fizerem parte da soma.',
      'Guarda una copia de la sesión fuera del proyecto activo. Compara grupos y salida principal al mismo volumen; usa Utility para escuchar en mono y centrar los graves. Exporta las pistas seleccionadas en el mismo intervalo del arreglo, con colas y sin normalizar. Incluye los efectos de retorno solo cuando deban sumar.'],
    [/\blogic(?: pro)?\b/, 'Logic Pro',
      'Make a Project Alternative or a separate copy. Route Summing Stacks into Stereo Out; compare Linear Phase EQ against bypass at matched loudness with Low Latency Mode off for export. Export tracks over the same cycle range and include audio tails without normalization.',
      'Cria uma alternativa do projeto ou uma cópia separada. Encaminha os grupos de soma para a saída estéreo; compara o equalizador de fase linear ligado e desligado ao mesmo volume, sem modo de baixa latência na exportação. Exporta as pistas no mesmo intervalo, com caudas e sem normalizar.',
      'Crie uma alternativa do projeto ou uma cópia separada. Encaminhe os grupos de soma para a saída estéreo; compare o equalizador de fase linear ligado e desligado no mesmo volume, sem modo de baixa latência na exportação. Exporte as pistas no mesmo intervalo, com caudas e sem normalizar.',
      'Crea una alternativa del proyecto o una copia separada. Envía los grupos de suma a la salida estéreo; compara el ecualizador de fase lineal activo e inactivo al mismo volumen, sin modo de baja latencia al exportar. Exporta pistas en el mismo intervalo, con colas y sin normalizar.'],
    [/\bfl studio\b/, 'FL Studio',
      'Copy the .flp and check routing to each Mixer insert. Match levels at the Master and audition stereo separation in mono. Render uncompressed audio in Song mode with Split mixer tracks; verify sends, tails and a separate Master bounce without normalizing.',
      'Copia o .flp e confirma o encaminhamento para cada canal do misturador. Iguala os níveis na saída principal e verifica a separação estéreo em mono. Exporta uncompressed audio no modo de música e separa os canais do misturador. Confere envios, caudas e uma versão da saída principal sem normalizar.',
      'Copie o .flp e confira o roteamento para cada canal do mixer. Iguale os níveis na saída principal e verifique a separação estéreo em mono. Exporte uncompressed audio no modo de música e separe os canais do mixer. Confira envios, caudas e uma versão da saída principal sem normalizar.',
      'Copia el .flp y revisa el enrutamiento de cada canal del mezclador. Iguala niveles en la salida principal y prueba la separación estéreo en mono. Exporta uncompressed audio en modo canción y divide los canales del mezclador. Comprueba envíos, colas y una versión de la salida principal sin normalizar.'],
    [/\breaper\b/, 'Reaper',
      'Save a new project version. Route tracks to folder buses; use ReaEQ to diagnose with minimal latency, and a separate linear-phase EQ only if it wins the level-matched comparison. Render selected tracks as stems over a shared time selection with tails; verify the master and wet returns separately.',
      'Guarda uma nova versão do projeto. Encaminha as pistas para barramentos de pasta; usa o ReaEQ para diagnosticar com pouca latência e um equalizador de fase linear separado só se soar melhor ao mesmo volume. Exporta as pistas selecionadas no mesmo intervalo e com caudas; confere a saída principal e os retornos de efeitos à parte.',
      'Salve uma nova versão do projeto. Encaminhe as pistas para barramentos de pasta; use o ReaEQ para diagnosticar com pouca latência e um equalizador de fase linear separado só se soar melhor no mesmo volume. Exporte as pistas selecionadas no mesmo intervalo e com caudas; confira a saída principal e os retornos de efeitos à parte.',
      'Guarda otra versión del proyecto. Envía las pistas a buses de carpeta; usa ReaEQ para diagnosticar con poca latencia y un ecualizador de fase lineal aparte solo si suena mejor al mismo volumen. Exporta las pistas seleccionadas en el mismo intervalo con colas; comprueba por separado la salida principal y los retornos.'],
    [/\bpro tools\b/, 'Pro Tools',
      'Use Save Copy In to protect the session and media. Group through Aux Inputs and a Master Fader. Confirm Delay Compensation before parallel processing; switch off Low Latency Monitoring for the print. Commit or bounce stems from a common timeline selection with tails and check alignment after re-import.',
      'Guarda uma cópia com os ficheiros de áudio. Agrupa por entradas auxiliares e usa um fader principal. Confirma a compensação de atraso antes do processamento paralelo; desativa a monitorização de baixa latência para exportar. Consolida ou exporta as pistas no mesmo intervalo com caudas e verifica o alinhamento ao reimportar.',
      'Salve uma cópia com os arquivos de áudio. Agrupe por entradas auxiliares e use um fader principal. Confira a compensação de atraso antes do processamento paralelo; desative o monitoramento de baixa latência para exportar. Consolide ou exporte as pistas no mesmo intervalo com caudas e confira o alinhamento ao importar.',
      'Guarda una copia con los archivos de audio. Agrupa con entradas auxiliares y un fader principal. Confirma la compensación de retardo antes del procesamiento paralelo y desactiva la monitorización de baja latencia para exportar. Consolida o exporta las pistas con la misma selección temporal y colas; vuelve a importar para comprobar la alineación.']
  ];
  const masterClass = [
    'Luca Pretolesi · Skrillex FUS / XLNT Show: A/B a gentle Linear Phase EQ low shelf before clipping or limiting instead of a steep low cut. Listen for pre-ringing; skip it if the transient gets worse. Use Zero Latency only for real-time monitoring and bypass that monitoring chain before bouncing. Shape attack and decay by frequency: compare a shorter low-band tail with preserved upper-band punch; don’t use one envelope for the whole mix. Leave about 1 dB of headroom until the final master pass. Check the whole bounce at around −14 LUFS and −1.4 to −1.0 dBTP, not as an obligation to crush dynamics. Check mono bass below 120 Hz. Match levels and check translation on monitors, headphones, phone and a small mono speaker.',
    'Luca Pretolesi · Skrillex FUS / XLNT Show: compara um ajuste suave nos graves com equalização de fase linear antes do recorte de picos ou da limitação, em vez de um corte acentuado. Se ouvires pré-eco nos transientes, desativa-o. Usa latência zero só para ouvir em tempo real e desativa essa cadeia antes de exportar. Ajusta o ataque e o decaimento por banda: encurta a cauda dos graves sem tirar impacto às bandas altas. Deixa cerca de 1 dB de margem até à masterização final. Mede toda a faixa: cerca de −14 LUFS e −1,4 a −1,0 dBTP, sem sacrificar a dinâmica. Verifica os graves em mono abaixo de 120 Hz. Compara ao mesmo volume em monitores, auscultadores, telemóvel e coluna mono.',
    'Luca Pretolesi · Skrillex FUS / XLNT Show: compare um ajuste suave nos graves com equalização de fase linear antes do recorte de picos ou da limitação, em vez de um corte acentuado. Se ouvir pré-eco nos transientes, desative-o. Use latência zero só para ouvir em tempo real e desative essa cadeia antes de exportar. Ajuste ataque e decaimento por banda: encurte a cauda dos graves sem tirar o impacto das bandas altas. Deixe cerca de 1 dB de folga até a masterização final. Meça a faixa inteira: cerca de −14 LUFS e −1,4 a −1,0 dBTP, sem sacrificar a dinâmica. Confira os graves em mono abaixo de 120 Hz. Compare no mesmo volume em monitores, fones, celular e caixa mono.',
    'Luca Pretolesi · Skrillex FUS / XLNT Show: compara un ajuste suave de graves con ecualización de fase lineal antes del recorte de picos o la limitación, en vez de aplicar un corte pronunciado. Si oyes eco previo en los transitorios, desactívalo. Usa latencia cero solo para escuchar en tiempo real y desactiva esa cadena antes de exportar. Ajusta ataque y caída por banda: acorta la cola de graves sin quitar pegada a las bandas altas. Deja alrededor de 1 dB de margen hasta la masterización final. Mide toda la pista: cerca de −14 LUFS y −1,4 a −1,0 dBTP, sin sacrificar la dinámica. Comprueba los graves en mono por debajo de 120 Hz. Compara al mismo nivel en monitores, auriculares, móvil y un altavoz mono.'
  ];
  const supportedDawLocale = code => ({'pt-PT': 1, pt: 2, es: 3})[profileLocale(code)] ?? 0;
  const vocalBalance = [
    'Loop the chorus and compare the lead vocal in the full mix. Automate a small lift on the vocal track only where it gets buried. If guitars or synths still mask it, automate a small dip in those tracks instead of raising the whole mix. A/B at matched loudness and leave peak headroom.',
    'Repete o refrão e ouve a voz principal na mistura completa. Automatiza uma pequena subida na pista de voz só onde fica tapada. Se as guitarras ou os sintetizadores ainda a abafarem, baixa um pouco essas pistas em vez de subir toda a mistura. Compara ao mesmo volume e deixa margem de pico.',
    'Repita o refrão e ouça a voz principal na mixagem completa. Automatize um pequeno aumento na pista de voz só onde ela some. Se guitarras ou sintetizadores ainda encobrirem a voz, abaixe essas pistas um pouco em vez de aumentar toda a mixagem. Compare no mesmo volume e deixe margem de pico.',
    'Repite el estribillo y escucha la voz principal en la mezcla completa. Automatiza una pequeña subida en la pista vocal solo donde queda enterrada. Si las guitarras o los sintetizadores aún la tapan, baja un poco esas pistas en vez de subir toda la mezcla. Compara al mismo volumen y deja margen de pico.'
  ];
  const abletonVocalAutomation = [
    'In Arrangement View, enable Automation Mode (A with the computer MIDI keyboard off) and select the vocal track’s Mixer → Track Volume envelope.',
    'Na vista de arranjo, ativa o modo de automação e seleciona a curva de volume da pista de voz no misturador.',
    'Na vista de arranjo, ative o modo de automação e selecione a curva de volume da pista de voz no mixer.',
    'En la vista de arreglo, activa el modo de automatización y selecciona la curva de volumen de la pista vocal en el mezclador.'
  ];

  function dawReply(text, locale, state) {
    const explicit = dawWorkflows.filter(([pattern]) => pattern.test(text));
    const bible = /\b(luca pretolesi|skrillex|xlnt|fus|mastering (?:chain|bible|workflow)|cadeia de masterizacao|cadena de masterizacion)\b/.test(text);
    const all = /\b(?:all[- ]daws?|all (?:six|the) daws|todos (?:os|los) daws|todas as daw)\b/.test(text);
    const exportStems = /\b(?:stems?|pistas|export\w*)\b/.test(text);
    const buriedVocal = /\b(?:vocals?|voz|vozes|voces)\b/.test(text)
      && /\b(?:buried|quiet|too low|masked|drowned out|tapad[oa]|abafad[oa]|enterrad[oa]|baixa|baja|some|desaparece)\b/.test(text);
    const action = exportStems || buriedVocal || /\b(?:workflow|routing|rout\w*|mix\w*|mezcl\w*|mistur\w*|master\w*|masteriz\w*|fluxo|flujo)\b/.test(text);
    const followup = action && /^(?:and|now|what about|e\b|agora|y\b|ahora)/.test(text);
    const workflows = all ? dawWorkflows : explicit.length ? explicit : followup && state.audioDaw ?
      dawWorkflows.filter(([, name]) => state.audioDaw.includes(name)) : [];
    if (!bible && !all && (!workflows.length || !action)) return;
    if (!bible && workflows.length === 1 && workflows[0] === dawWorkflows[0] &&
        /\b(refrao|chorus|estribillo)\b/.test(text)) return;
    if (workflows.length) state.audioDaw = workflows.map(([, name]) => name);
    const lang = supportedDawLocale(locale);
    return [...(workflows.length ? workflows : [dawWorkflows[0]]).map(workflow => {
      const [, name] = workflow;
      if (!buriedVocal) return name + ': ' + workflow[lang + 2];
      return name + ': ' + [
        name === 'Ableton Live' && abletonVocalAutomation[lang],
        vocalBalance[lang],
        exportStems && workflow[lang + 2]
      ].filter(Boolean).join(' ');
    }),
      ...(bible || all || /^\s*(?:and )?how (?:do|should) i master (?:it|this|(?:my|the) (?:track|song|mix))[?.!\s]*$/.test(text)
        ? [masterClass[lang]] : [])].join('\n\n');
  }

  const chorusGainQuestion = text => /\bchorus\b/.test(text) &&
    /\b(?:lift|gain|bigger|louder|impact|energy|hit harder|pop)\b/.test(text);

  function narrowMixReply(text, state) {
    if (chorusGainQuestion(text)) {
      const gain = state.verseCut ?? 1;
      state.lastVerseCut = gain;
      return 'Try one reversible move: automate the verse bus down ' + gain + ' dB, then return it to its original level when the chorus starts. Bypass the change to hear whether the chorus now lifts without changing its tone.';
    }
    if (/\b(?:reference|reference track)\b/.test(text) && /\b(?:loud(?:er|ness)?|quiet(?:er)?|compar\w*|a\/b|levels?)\b/.test(text)) {
      return 'Turn the reference down to match the perceived loudness of your mix, then compare the same kind of section at equal level. Listen for kick and bass balance, where the vocal sits, and how hard the hits land.';
    }
    if (/\b(?:muddy|mud|clash\w*|crowded|masking)\b/.test(text) && /\b(?:mix|eq|compress\w*|boost\w*|bass|vocal|kick)\b/.test(text)) {
      return 'Start with one small cut on the track that sounds muddy or covers another sound, before boosting or adding compression. Match the playback volume, then switch the cut on and off in the same section. Undo it if the mix isn’t clearer.';
    }
    if (/\bkick\b/.test(text) && /\bbass\b/.test(text) && /\b(?:phase|polarity|cancel\w*|mono|thin\w*|disappear\w*|low end)\b/.test(text)) {
      return 'Loop the kick and bass together in mono and flip the polarity of just the bass to test for cancellation. If the low end changes, undo the flip and check their relative timing; compare a small alignment change at matched level. Then make room for the kick with a short bass duck or complementary EQ, rather than boosting both.';
    }
    if (/\b(?:mono|stereo|widen\w*|phase cancellation)\b/.test(text) && /\b(?:phase|polarity|cancel\w*|thin\w*|disappear\w*|vanish\w*)\b/.test(text) && !/\b(?:linear|minimum|zero)[ -](?:phase|latency)\b/.test(text)) {
      return 'Sum left and right to mono at matched loudness and listen for what drops out. Solo the suspect stereo track, temporarily invert the polarity of just its right channel, then sum again. If the missing element comes back, the channels were cancelling. Undo the flip and check that track’s stereo processing before touching the mix widener.';
    }
    if (/\b(?:linear phase|fase lineal|fase linear)\b/.test(text)) {
      return 'Try linear-phase EQ when you need to preserve phase relationships, such as EQ on a parallel bus. It adds latency and can cause pre-ringing, especially on kicks. On a single track, start with minimum-phase EQ and compare at matched loudness.';
    }
    if (/\b(?:zero latency|latencia cero|latencia zero)\b/.test(text)) {
      return 'Use zero-latency mode while recording or monitoring live. It avoids extra plugin delay. For an offline bounce, keep it only if it sounds better at matched loudness; you no longer need the latency trade-off.';
    }
  }

  const privateWorkflow = [
    '€5 once, no subscription. The tools work without internet. If you use online chat, it can send your messages and details from your spreadsheets or songs over the internet.',
    '€5 uma única vez, sem assinatura. Este fluxo funciona offline no seu aparelho; suas perguntas e arquivos ficam nele.',
    '5 € una sola vez, sin suscripción. Este flujo funciona sin conexión en tu dispositivo; tus preguntas y archivos se quedan ahí.'
  ];
  const handoffs = {
    audio: [
      'I don’t give audio EQ, mastering or LUFS settings or guarantee a mix I haven’t heard. Take a reference bounce and the problem timestamp to Alan.',
      'Não indico ajustes de EQ, masterização ou LUFS, nem garanto uma mix que não ouvi. Leve um áudio de referência e o trecho do problema ao Alan.',
      'No doy ajustes de EQ, masterización ni LUFS, ni garantizo una mezcla que no he oído. Lleva un audio de referencia y el tramo del problema a Alan.'
    ],
    filing: [
      'I can’t tell you what to file, confirm deadlines or replace legal or tax advice. Arnold can help organize records; a licensed accountant or qualified local adviser should confirm the filings.',
      'Não posso indicar declarações ou prazos nem substituir orientação fiscal ou jurídica. Arnold pode organizar os registros; confirme as obrigações com um contador habilitado ou assessor local.',
      'No puedo indicar declaraciones ni plazos ni sustituir el asesoramiento fiscal o legal. Arnold puede organizar los registros; confirma las obligaciones con un profesional local cualificado.'
    ],
    original: [
      'Never overwrite the original .reason file. Work from a scratch copy.',
      'Nunca sobrescreva o arquivo .reason original. Trabalhe numa cópia.',
      'Nunca sobrescribas el archivo .reason original. Trabaja en una copia.'
    ]
  };

  const saleSigns = {'r$': 'BRL', 'us$': 'USD', '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY',
    '₹': 'INR', '₩': 'KRW', '₽': 'RUB', 's/': 'PEN', 's/.': 'PEN',
    euro: 'EUR', euros: 'EUR', dollar: 'USD', dollars: 'USD', dolares: 'USD', reais: 'BRL', real: 'BRL',
    pound: 'GBP', pounds: 'GBP', libra: 'GBP', libras: 'GBP'};
  const isoCurrency = code => /^[A-Z]{3}$/.test(code || '') ? code : 'USD';
  const saleSign = /(?:R\$|US\$|USD|BRL|EUR|GBP|CHF|CAD|AUD|JPY|\$|€|£|¥)/.source;
  const saleSuffix = /(?:(?:R\$|US\$|\$|€|£|¥)|(?:USD|BRL|EUR|GBP|CHF|CAD|AUD|JPY|euros?|dollars?|d[oó]lares|reais|pounds?|libras?)\b)(?!\s*\d)/.source;
  const saleNumber = numeral + /(?:\s*(?:million|thousand|[km])\b)?/.source;
  const saleMoney = '(?:' + saleSign + '\\s*)?' + saleNumber + '(?:\\s*' + saleSuffix + ')?';

  function saleAmount(raw) {
    const matched = raw.match(new RegExp('^(' + saleSign + ')?\\s*(' + saleNumber + ')\\s*(' + saleSuffix + ')?\\s*(%)?$', 'i'));
    const value = amount(matched?.[2])?.value;
    if (value === undefined) return;
    const currencies = [matched[1], matched[3]].filter(Boolean)
      .map(sign => saleSigns[fold(sign)] || sign.toUpperCase());
    return {value, currencies, percent: Boolean(matched[4])};
  }

  function salePeriodParts(text) {
    const periods = [
      ['day', /\b(?:daily|per day|a day|diari[oa]s?|por dia)\b|\/day\b/],
      ['week', /\b(?:weekly|per week|a week|semana(?:l|is|les)|por semana)\b|\/(?:week|wk)\b/],
      ['month', /\b(?:monthly|per month|a month|mensa(?:l|is)|mensual(?:es)?|por mes|ao mes|al mes)\b|\/(?:month|mo)\b/],
      ['quarter', /\b(?:quarterly|per quarter|a quarter|trimestra(?:l|is|les)|por trimestre)\b/],
      ['year', /\b(?:annual(?:ly)?|yearly|per year|a year|anua(?:l|is|les)|por ano|ao ano|al ano)\b|\/(?:year|yr)\b/]
    ].filter(([, pattern]) => pattern.test(text)).map(([period]) => period);
    const months = new Set([...text.matchAll(/\b(january|february|april|june|july|august|september|october|november|december|janeiro|fevereiro|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|enero|febrero|mayo|junio|julio|septiembre|octubre|noviembre|diciembre)\b|\b(?:in|for|em|en|de) (march|may|marco|marzo)\b|\b(march|may)\b(?=\s*(?::|,\s*(?:ad|sales|fees|costs|expenses|refunds|cogs)\b)|\s+(?:\d{4}|ad|sales|fees|costs|expenses|refunds|cogs)\b)/g)]
      .map(match => match[1] || match[2] || match[3]));
    const quarters = new Set(text.match(/\bq[1-4]\b/g));
    if (months.size && !periods.includes('month')) periods.push('month');
    if (quarters.size && !periods.includes('quarter')) periods.push('quarter');
    return {periods, months: [...months], quarters: [...quarters]};
  }

  function salePeriods(text) {
    return Object.values(salePeriodParts(text)).some(parts => parts.length > 1);
  }

  function inlineSales(text, locale) {
    const unitWords = '(?:sales|units|copies|orders|vendas|unidades|c[oó]pias|pedidos|ventas)';
    const count = text.match(new RegExp('(?:^|[^\\d.,])(' + numeral + ')\\s+' + unitWords
      + '(?:\\s+(?:sold|vendidas?|vendidos?))?\\s+(?:at|for|a|por|each at|priced at)\\s+(' + saleMoney + ')(?!\\d|[.,]\\d)', 'i'));
    if (!count) return;
    const qty = amount(count[1]);
    const price = saleAmount(count[2]);
    const refunds = 'refunds?|reembolsos?|devolu[cç][oõ]es|devoluciones?';
    const labels = '(?:fees?|taxas?|comiss[oõ]es|comisiones?|cogs|cmv|cost of goods(?: sold)?|unit costs?'
      + '|software(?: costs?)?|costs?|expenses?|custos?(?: de software)?|gastos?(?: de software)?|' + refunds + ')';
    const perUnit = '(?:(?:per|por) (?:unit|sale|copy|order|unidade|unidad|venda|venta|c[oó]pia|pedido)|each)';
    const value = '(' + saleMoney + '(?:\\s*%)?)';
    const adjective = '(?:weekly|monthly|quarterly|annual|yearly|semanal(?:es)?|semanais|mensa(?:l|is)|mensual(?:es)?|trimestra(?:l|is|les)|anua(?:l|is|les))';
    const pattern = new RegExp(value + '(?:\\s+' + perUnit + ')?(?:\\s+(?:in|for|of|de|em|en|por))?'
      + '(?:\\s+' + adjective + ')?\\s+' + labels + '\\b(?:\\s+' + perUnit + ')?'
      + '|\\b' + labels + '\\b(?:\\s+' + adjective + ')?(?:\\s+' + perUnit + ')?\\s*(?:of |de |were |was |is |are )?[:=]?\\s*' + value
      + '(?!\\d|[.,]\\d)(?:\\s+' + perUnit + ')?', 'gi');
    const rest = text.slice(0, count.index) + ';' + text.slice(count.index + count[0].length);
    let excluded = false;
    const parsed = [...rest.matchAll(pattern)].filter(m => {
      const deducted = new RegExp('\\b(?:' + refunds + ')\\b', 'i').test(m[0])
        && /^\s*[([,–—-]?\s*(?:(?:which (?:were|was) )?already deducted|j[aá] deduzid|ya deducid)/i.test(rest.slice(m.index + m[0].length));
      excluded ||= deducted;
      return !deducted;
    }).map(m => {
      const deduction = saleAmount(m[1] || m[2]);
      return deduction && {...deduction, perUnit: new RegExp(perUnit + '|unit costs?', 'i').test(m[0])};
    });
    if (!parsed.length && !excluded) return;
    if (salePeriods(fold(text))) {
      return ['These figures cover different periods. Restate sales and every deduction for the same period before I subtract them.',
        'Esses valores são de períodos diferentes. Informe vendas e todas as deduções para o mesmo período antes de eu subtrair.',
        'Estas cifras son de periodos distintos. Indica las ventas y todas las deducciones del mismo periodo antes de restarlas.',
        'Estes valores são de períodos diferentes. Indica as vendas e todas as deduções do mesmo período antes de as subtrair.'][locale];
    }
    const currencies = new Set([price, ...parsed].flatMap(m => m?.currencies || []));
    if (!Number.isInteger(qty?.value) || qty.value <= 0 || !price || price.value < 0 || parsed.some(m => !m || m.value < 0) || currencies.size > 1) {
      return ['Check the inputs first: use a positive whole sales count and nonnegative prices and deductions in one currency.',
        'Confira os dados: use uma quantidade inteira e positiva, preço e deduções não negativos, e uma só moeda.',
        'Comprueba los datos: usa una cantidad entera positiva, precio y deducciones no negativos, y una sola moneda.',
        'Confere os dados: utiliza uma quantidade inteira positiva, um preço e deduções não negativos e uma só moeda.'][locale];
    }
    const currency = [...currencies][0];
    const numberLocale = ['en-US', 'pt-BR', 'es-ES', 'pt-PT'][locale];
    const fmt = v => new Intl.NumberFormat(numberLocale, {
      ...(currency ? {style:'currency', currency} : {}), minimumFractionDigits:0, maximumFractionDigits:2
    }).format(v).replace(/\s(?=\d)/g, '').replace(/\s+€$/, ' €');
    const gross = Math.round(qty.value * price.value * 100) / 100;
    const deductions = parsed.reduce((sum, m) => sum + (m.percent ? gross * m.value / 100
      : m.perUnit ? qty.value * m.value : m.value), 0);
    const net = Math.round((gross - deductions) * 100) / 100;
    const margin = gross ? new Intl.NumberFormat(numberLocale, {style:'percent', maximumFractionDigits:2}).format(net / gross) : '—';
    return [
      `${fmt(gross)} gross (${qty.value} × ${fmt(price.value)}), ${fmt(net)} net before tax, ${margin} margin on gross. Using listed deductions only. Reconcile order and refund IDs with the payout report so no refund gets deducted twice.`,
      `${fmt(gross)} bruto (${qty.value} × ${fmt(price.value)}), ${fmt(net)} antes de impostos, ${margin} de margem sobre o bruto. Usei só as deduções informadas. Concilie pedidos e reembolsos com o extrato de repasses para não descontar nada duas vezes.`,
      `${fmt(gross)} brutos (${qty.value} × ${fmt(price.value)}), ${fmt(net)} netos antes de impuestos y un margen del ${margin} sobre el bruto. Solo resté las deducciones indicadas. Concilia los pedidos y reembolsos con la liquidación para no restarlos dos veces.`,
      `${fmt(gross)} de receita bruta (${qty.value} × ${fmt(price.value)}), ${fmt(net)} líquidos antes de impostos e ${margin} de margem sobre a receita bruta. Descontei apenas as deduções indicadas. Confere as encomendas e os reembolsos com o extrato de pagamentos para não os descontares duas vezes.`
    ][locale];
  }

  function buyerLanguage(text, locale) {
    const requested = requestedLanguage(text, locale);
    const local = profileLocale(requested || locale);
    const detected = replyLanguage(text);
    const localeLang = ({en: 0, 'en-GB': 0, pt: 1, 'pt-PT': 3, es: 2})[local];
    const lang = localeLang || detected || 0;
    const language = requested || locale || ['en', 'pt', 'es'][lang];
    return {lang, language};
  }

  const conversationalLines = {
    en: {
      hey: {
        carlos: 'Hey. What are we making or fixing today?',
        arnold: 'Hey. What number, cost, or decision are we looking at?',
        alan: 'Hey. Want to clean up one song, make a short tune, or get mix advice?'
      },
      thanks: {
        carlos: 'Anytime. Send the next thing when you’re ready.',
        arnold: 'Anytime. Bring the next number or decision when you’re ready.',
        alan: 'Anytime. Bring the next sound problem when you’re ready.'
      },
      why: {
        carlos: 'Because a blank greeting gives me no real work yet. Send the thing to make or fix.',
        arnold: 'Because a blank greeting gives me no number or decision yet. Send the decision.',
        alan: 'Because a blank greeting gives me no sound problem yet. Send the mix or sound issue.'
      },
      whyAds: {
        carlos: 'Because spend before proof is noise: one ad first has to convert a clear buyer before scaling.',
        arnold: 'Because ad spend is a cost until paid orders prove payback. The next decision is whether the test earns more budget.',
        alan: 'Because I cannot judge spend without Arnold’s numbers; I can only fix the sound hook if that is the weak part.'
      },
      whyNeedPrior: {
        carlos: 'Because there is no earlier draft or result to revise yet. Send it first.',
        arnold: 'Because there is no earlier number or answer to revise yet. Send it first.',
        alan: 'Because there is no earlier mix note or answer to revise yet. Send it first.'
      },
      acknowledge: 'Fair.',
      retry: 'I may have missed something. Which part should I recheck?',
      needPrior: {
        carlos: 'Fair. Send the draft or result you mean, and I’ll redo it tighter.',
        arnold: 'Fair. Send the numbers or answer you mean, and I’ll redo it tighter.',
        alan: 'Fair. Send the mix note or answer you mean, and I’ll redo it tighter.'
      },
      ads: {
        carlos: 'That is expensive noise until one ad proves it can convert. Which product and buyer are the ads selling?',
        arnold: 'Then treat the ads as a cost test, not a growth channel. What did you spend, and how many paid orders came back?',
        alan: 'I’m sound, not ad spend — Arnold is the right brain for that. If the audio hook is the weak part, send me the ad audio or script.'
      }
    },
    pt: {
      hey: {
        carlos: 'E aí. O que vamos criar ou consertar hoje?',
        arnold: 'E aí. Qual número, custo ou decisão vamos olhar?',
        alan: 'E aí. O que vamos mixar, consertar ou criar?'
      },
      thanks: {
        carlos: 'Tam junto. Manda a próxima quando quiser.',
        arnold: 'Tam junto. Traz o próximo número ou decisão quando quiser.',
        alan: 'Tam junto. Traz o próximo problema de som quando quiser.'
      },
      why: {
        carlos: 'Porque um oi sozinho ainda não me dá trabalho real. Manda o que criar ou consertar.',
        arnold: 'Porque um oi sozinho ainda não me dá número nem decisão. Manda a decisão.',
        alan: 'Porque um oi sozinho ainda não me dá problema de som. Manda a mix ou o problema.'
      },
      whyAds: {
        carlos: 'Porque gastar antes da prova é barulho: um anúncio primeiro precisa converter um comprador claro antes de escalar.',
        arnold: 'Porque gasto com anúncio é custo até vendas pagas provarem retorno. A próxima decisão é se o teste merece mais verba.',
        alan: 'Porque eu não julgo verba sem os números de Arnold; só consigo corrigir o gancho de som se ele for a parte fraca.'
      },
      whyNeedPrior: {
        carlos: 'Porque ainda não existe texto ou resultado anterior para refazer. Manda primeiro.',
        arnold: 'Porque ainda não existe número ou resposta anterior para refazer. Manda primeiro.',
        alan: 'Porque ainda não existe nota de mix ou resposta anterior para refazer. Manda primeiro.'
      },
      acknowledge: 'Entendi.',
      retry: 'Posso ter deixado algo passar. Qual parte devo conferir de novo?',
      needPrior: {
        carlos: 'Justo. Manda o texto ou resultado que você quer refazer mais curto.',
        arnold: 'Justo. Manda os números ou a resposta que você quer refazer mais curta.',
        alan: 'Justo. Manda a nota de mix ou a resposta que você quer refazer mais curta.'
      },
      ads: {
        carlos: 'Isso é barulho caro até um anúncio provar que converte. Qual produto e qual comprador os anúncios estão vendendo?',
        arnold: 'Então trate os anúncios como teste de custo, não como canal de crescimento. Quanto você gastou e quantas vendas pagas voltaram?',
        alan: 'Eu cuido de som, não de anúncio — Arnold é a pessoa certa para isso. Se o problema for o gancho de áudio, me mande o áudio ou roteiro do anúncio.'
      }
    },
    'pt-PT': {
      hey: {
        carlos: 'Olá. O que vamos criar ou corrigir hoje?',
        arnold: 'Olá. Que número, custo ou decisão vamos analisar?',
        alan: 'Olá. O que vamos misturar, corrigir ou criar?'
      },
      thanks: {
        carlos: 'Sempre. Envia a próxima quando quiseres.',
        arnold: 'Sempre. Envia o próximo número ou decisão quando quiseres.',
        alan: 'Sempre. Envia o próximo problema de som quando quiseres.'
      },
      why: {
        carlos: 'Porque um olá sozinho ainda não me dá trabalho real. Envia o que criar ou corrigir.',
        arnold: 'Porque um olá sozinho ainda não me dá número nem decisão. Envia a decisão.',
        alan: 'Porque um olá sozinho ainda não me dá problema de som. Envia a mistura ou o problema.'
      },
      whyAds: {
        carlos: 'Porque gastar antes da prova é ruído: um anúncio primeiro tem de converter um comprador claro antes de escalar.',
        arnold: 'Porque gasto com anúncios é custo até vendas pagas provarem retorno. A próxima decisão é se o teste merece mais orçamento.',
        alan: 'Porque não julgo orçamento sem os números do Arnold; só consigo corrigir o gancho de som se ele for a parte fraca.'
      },
      whyNeedPrior: {
        carlos: 'Porque ainda não existe texto ou resultado anterior para refazer. Envia primeiro.',
        arnold: 'Porque ainda não existe número ou resposta anterior para refazer. Envia primeiro.',
        alan: 'Porque ainda não existe nota de mistura ou resposta anterior para refazer. Envia primeiro.'
      },
      acknowledge: 'Percebi.',
      retry: 'Posso ter deixado escapar alguma coisa. Que parte devo rever?',
      needPrior: {
        carlos: 'Tens razão. Envia o texto ou resultado que queres refazer mais curto.',
        arnold: 'Tens razão. Envia os números ou a resposta que queres refazer mais curta.',
        alan: 'Tens razão. Envia a nota de mistura ou a resposta que queres refazer mais curta.'
      },
      ads: {
        carlos: 'Isso é ruído caro até um anúncio provar que converte. Que produto e que comprador estão a ser vendidos?',
        arnold: 'Então trata os anúncios como um teste de custo, não como canal de crescimento. Quanto gastaste e quantas vendas pagas voltaram?',
        alan: 'Eu trato de som, não de anúncios — o Arnold é a pessoa certa para isso. Se o problema for o gancho de áudio, envia-me o áudio ou guião do anúncio.'
      }
    },
    es: {
      hey: {
        carlos: 'Hey. ¿Qué creamos o arreglamos hoy?',
        arnold: 'Hey. ¿Qué número, coste o decisión miramos?',
        alan: 'Hey. ¿Qué mezclamos, arreglamos o creamos?'
      },
      thanks: {
        carlos: 'De nada. Manda lo siguiente cuando quieras.',
        arnold: 'De nada. Trae el siguiente número o decisión cuando quieras.',
        alan: 'De nada. Trae el siguiente problema de sonido cuando quieras.'
      },
      why: {
        carlos: 'Porque un saludo solo todavía no me da trabajo real. Manda qué crear o arreglar.',
        arnold: 'Porque un saludo solo todavía no me da número ni decisión. Manda la decisión.',
        alan: 'Porque un saludo solo todavía no me da problema de sonido. Manda la mezcla o el problema.'
      },
      whyAds: {
        carlos: 'Porque gastar antes de la prueba es ruido: un anuncio primero tiene que convertir un comprador claro antes de escalar.',
        arnold: 'Porque el gasto en anuncios es coste hasta que las ventas pagadas demuestran retorno. La siguiente decisión es si la prueba merece más presupuesto.',
        alan: 'Porque no puedo juzgar el gasto sin los números de Arnold; solo puedo corregir el gancho de sonido si esa es la parte débil.'
      },
      whyNeedPrior: {
        carlos: 'Porque todavía no hay texto o resultado anterior que rehacer. Mándalo primero.',
        arnold: 'Porque todavía no hay número o respuesta anterior que rehacer. Mándalo primero.',
        alan: 'Porque todavía no hay nota de mezcla o respuesta anterior que rehacer. Mándala primero.'
      },
      acknowledge: 'Entendido.',
      retry: 'Puede que se me haya escapado algo. ¿Qué parte debo revisar?',
      needPrior: {
        carlos: 'Justo. Manda el texto o resultado que quieres rehacer más corto.',
        arnold: 'Justo. Manda los números o la respuesta que quieres rehacer más corta.',
        alan: 'Justo. Manda la nota de mezcla o la respuesta que quieres rehacer más corta.'
      },
      ads: {
        carlos: 'Eso es ruido caro hasta que un anuncio demuestre que convierte. ¿Qué producto y qué comprador están vendiendo los anuncios?',
        arnold: 'Entonces trata los anuncios como una prueba de coste, no como canal de crecimiento. ¿Cuánto gastaste y cuántas ventas pagadas volvieron?',
        alan: 'Yo soy sonido, no anuncios — Arnold es la persona correcta para eso. Si el problema es el gancho de audio, mándame el audio o el guion del anuncio.'
      }
    }
  };

  function conversationReply(id, question, text, {lang}, state, history, revise) {
    const exactLanguage = /^\s*(?:oi+|olá+|ola+|valeu|obrigad[oa]|brigad[oa]|e ai|e aí)\s*[.!?]*\s*$/i.test(question)
      || /\bmeus\s+an[uú]ncios?\s+(?:estao|estão|tão|tao)\s+queimando\b/i.test(question)
      || /^\s*por\s+quê\s*[?؟!]*\s*$/i.test(question) ? 'pt'
      : /^\s*(?:hola|gracias|mil gracias)\s*[.!¡?]*\s*$/i.test(question)
        || /\bmis\s+anuncios?\s+(?:estan|están)\s+quemando\b/i.test(question)
        || /^\s*¿+\s*por\s+qu[eé]\s*[?؟!¡]*\s*$/i.test(question)
        || /^\s*por\s+qué\s*[?؟!¡]*\s*$/i.test(question) ? 'es'
        : /^\s*why\s*[?؟!]*\s*$/i.test(question) ? 'en' : null;
    const key = (exactLanguage === 'pt' && lang === 3 ? 'pt-PT' : exactLanguage) || (lang === 3 ? 'pt-PT' : lang === 1 ? 'pt' : lang === 2 ? 'es' : 'en');
    const lines = conversationalLines[key];
    const laneNext = lang === 3 ? portugalVoice[id].next : lang ? voice[id].next[lang - 1] : '';
    const prior = state.turns?.at(-1);
    const lastReply = history.findLast(turn => turn.role === 'bot' || turn.role === 'assistant')?.text || prior?.body;
    const remember = (body, intent = 'social', memory = {}) => {
      const turns = state.turns ??= [];
      turns.push({intent, inputs: memory.inputs || {}, changes: memory.changes || {}, topic: clean(question.replace(/[?]+$/, '')), body, replyKey: memory.replyKey || key});
      if (turns.length > 32) turns.shift();
      return body;
    };
    const compact = body => {
      const parts = String(body || '').split(/\n+/).map(part => part.trim()).filter(Boolean);
      const content = parts.length > 1 && parts[0].length <= 45 && !/[.!?:]$/.test(parts[0]) ? parts.slice(1) : parts;
      const decision = content.find(line => /^(?:keep|hold|cut|kill|change)\s*[—–:]/i.test(line));
      const offer = content.filter(line => /^(?:Buyer|Promise):/i.test(line));
      const segmenter = Intl.Segmenter && new Intl.Segmenter(({pt: 'pt-BR', 'pt-PT': 'pt-PT', es: 'es'})[contextKey] || 'en', {granularity: 'sentence'});
      const sentences = lines => lines.flatMap(line =>
        (segmenter ? [...segmenter.segment(line)].map(({segment}) => segment) : line.split(/(?<=[.!?])\s+/)).map(part => part.trim()).filter(Boolean));
      return decision ? sentences([decision]).slice(0, 2).join(' ')
        : offer.length ? offer.map(line => sentences([line])[0]).join('\n')
        : sentences(content).slice(0, 2).join(' ');
    };
    const contextKey = exactLanguage ? key : prior?.replyKey || key;
    const contextLines = conversationalLines[contextKey] || lines;
    const whyFollowup = /^\s*[¿¡]*\s*(?:why|por que|por qué|por quê|porque|porqué)\s*[?؟!¡]*\s*$/i.test(question);
    const veryShort = /^\s*(?:hey+|hi+|hello|yo|oi+|ola+|olá+|hola)\s*[.!¡?]*\s*$/i.test(question);
    if (veryShort) return remember(lines.hey[id] + (laneNext ? ' ' + laneNext : ''), 'social', {replyKey: key});
    const grateful = /^\s*(?:(?:ok(?:ay)?[,.! ]+)?(?:thanks|thank you|thx)|valeu|obrigad[oa]|brigad[oa]|gracias|mil gracias)\s*[.!]*\s*$/i.test(question);
    if (grateful) return remember(lines.thanks[id], 'social', {replyKey: key});
    if (prior?.intent === 'social' && whyFollowup) return remember(contextLines.why[id], 'social', {replyKey: contextKey});
    if (prior?.intent === 'advice' && whyFollowup) return remember(contextLines.whyAds[id], 'social', {replyKey: contextKey});
    if (prior?.intent === 'clarification' && whyFollowup) return remember(contextLines.whyNeedPrior[id], 'clarification', {replyKey: contextKey});
    const pushback = /^\s*(?:(?:no[,!]?\s+)?(?:shorter|too long|try again|again)|(?:that|this) sucks(?:[,!]?\s+try again)?|terrible|awful|nope|wrong)\s*[.!]*\s*$/i.test(question)
      || /^\s*(?:(?:(?:não|nao)[,!]?\s+)?(?:mais curt[oa]|tenta de novo|tente de novo|refaz|refaça)|(?:ruim|péssimo|pessimo))\s*[.!]*\s*$/i.test(question)
      || /^\s*(?:(?:no[,!]?\s+)?(?:más corto|mas corto|intenta de nuevo|inténtalo de nuevo)|(?:mala|fatal|eso no sirve))\s*[.!]*\s*$/i.test(question);
    if (pushback) {
      const memory = prior ? {inputs: prior.inputs, changes: prior.changes, replyKey: prior.replyKey || key} : {replyKey: key};
      const intent = prior?.intent || 'social';
      if (/shorter|too long|mais curt|mas cort|más cort/i.test(question) && lastReply) return remember(compact(lastReply), intent, memory);
      if (!lastReply) return remember(lines.needPrior[id], 'clarification', {replyKey: key});
      const revised = revise?.();
      if (revised && revised !== lastReply) return remember(contextLines.acknowledge + ' ' + revised, intent, memory);
      return remember(contextLines.retry, 'clarification', {replyKey: contextKey});
    }
    if (/\b(?:my\s+)?ads?\s+(?:are\s+)?burning cash\b|\b(?:meus\s+)?an[uú]ncios?\s+(?:estao|estão|tão|tao)\s+queimando\s+(?:dinheiro|caixa)\b|\b(?:mis\s+)?anuncios?\s+(?:estan|están)\s+quemando\s+(?:dinero|efectivo)\b/i.test(question)) {
      return remember(lines.ads[id], 'advice', {replyKey: key});
    }
  }

  function buyerReply(id, question, text, {lang, language}, state) {
    const regional = lang === 3 ? portugalVoice[id] : null;
    const audio = id !== 'alan' && /\b(?:mastering|masteriz\w*|lufs|reason 14|eq settings|audio eq|vocal eq|equaliza\w*|ecualiza\w*|limiter settings|headroom|mixagem)\b/.test(text);
    const filing = /\b(?:tax (?:fil\w*|forms?|returns?|deadlines?)|fil(?:e|ing) (?:my |your )?(?:taxes|forms)|legal (?:fil\w*|advice|forms?)|declar\w* (?:de imp\w*|fiscais|fiscales|tributarias)|imposto de renda|as(?:es|sess)or\w* legal)\b/.test(text);
    if (audio || filing) {
      const [audioText, original, filingText] = regional ? [
        'Não indico ajustes de equalização, masterização ou LUFS sem ouvir a mistura. Leva ao Alan um áudio de referência e indica o momento do problema.',
        'Não substituas o ficheiro .reason original. Trabalha numa cópia.',
        'Não posso indicar declarações ou prazos nem substituir aconselhamento fiscal ou jurídico. O Arnold pode organizar os registos; confirma as obrigações com um contabilista certificado.'
      ] : [handoffs.audio[lang], handoffs.original[lang], handoffs.filing[lang]];
      return [audio && audioText, audio && id === 'arnold' && original, filing && filingText].filter(Boolean).join(' ');
    }
    const finalQuestion = !/[:\r\n"“”]/.test(question) && question.match(/\.\s+([^.!?]+[?？])\s*$/)?.[1];
    if (isIdentityQuestion(question) || (finalQuestion && isIdentityQuestion(finalQuestion))) {
      const i = profileOrder.indexOf(id);
      const identity = profile(language);
      const local = profileLocale(language);
      const existing = ({en: 0, 'en-GB': 0, pt: 1, es: 2})[local];
      if (existing == null) return names[i] + ' · Pocket Bot by Like Polling. ' + identity[1] + ' ' + identity[i + 2];
      const brand = ['I’m {bot}, a Pocket Bot by Like Polling.', 'Sou o {bot}, um Pocket Bot da Like Polling.', 'Soy {bot}, un Pocket Bot de Like Polling.'][existing].replace('{bot}', names[i]);
      return voice[id].role[existing].replace(/^[^.]+\./, brand) + ' ' + identity[1];
    }
    const launch = id === 'carlos' && /\b(?:hook|gancho|headline|growth test|prueba de crecimiento)\b/.test(text)
      && /\b(?:pocket bot|offline|sin conexion|sem conexao)\b/.test(text);
    if (launch) return regional?.domain ?? voice[id].domain[lang];
    const free = /\b(?:free (?:ai|chatbot|chatgpt)|chatbot (?:gratis|gratuito)|ia (?:gratis|gratuita)|chatgpt (?:gratis|gratuito))\b/.test(text);
    const pay = /\b(?:pay|buy|worth|paid|instead|versus|vs|pagar|comprar|merece|vale|en vez)\b|€\s*5|5\s*€/.test(text);
    if (free && pay) return regional
      ? regional.value + ' São 5 € num pagamento único, sem subscrição. Funciona sem ligação; as perguntas e os ficheiros ficam no teu dispositivo.'
      : voice[id].value[lang] + ' ' + privateWorkflow[lang];
    if (id === 'arnold') {
      const sales = inlineSales(question, lang);
      if (sales) return sales;
    }
    if (id === 'alan') {
      const daw = dawReply(text, language, state);
      if (daw) return daw;
    }
    const creative = id === 'carlos' && (/\b(?:trailer|director.s cut|filme|filme? de|pelicula|voice memo|montage|montagem|montaje)\b/.test(text) || /\bplano\s+(?:de\s+)?(?:filmagem|sequ[eê]ncia|sequencia)\b/.test(text));
    const operations = id === 'arnold' && /\b(?:checkout|cobro|cobranca|pagamento)\b/.test(text)
      && /\b(?:bug|fallo|falha|quebra|fail\w*|campaign|campanha|campana)\b/.test(text);
    const domain = creative || operations
      || (id === 'alan' && /\b(?:chorus|refrao|estribillo|stems|exportar (?:as pistas|las pistas))\b/.test(text)
        && /\b(?:vocal|voz|headroom|folga|margen|reason)\b/.test(text));
    if (domain) return creative ? (regional?.creativeDomain ?? voice[id].creativeDomain[lang])
      : operations ? (regional?.operationsDomain ?? voice[id].operationsDomain[lang])
        : (regional?.domain ?? voice[id].domain[lang]);
  }

  const mepIntents = {
    vbb: /\b(?:vbb|values? based (?:brand(?:ing| positioning)?|positioning))\b/,
    creative_brief: /\bcreative brief\b/,
    branded_content_brief: /\b(?:branded content(?: creator)?|creator) brief\b/,
    big_idea: /\b(?:big idea|3\s*cs|single minded proposition)\b/,
    creative_filter: /\b(?:strong (?:creative )?idea|creative idea filter)\b/,
    innovation_concept_card: /\b(?:innovation concept|concept card)\b/,
    innovation_flow: /\b(?:innovation testing|concept product (?:pack )?mix)\b/,
  };
  const gateIntents = [
    /\b(?:sg\s*1|innoscreen)\b/,
    /\b(?:sg\s*2|(?:liquid|product) validation)\b/,
    /\b(?:sg\s*3|pack validation|conjoint price elasticity)\b/,
    /\b(?:sg\s*4|mix validation|clpt|stm|trial\s*[x×]\s*repeat)\b/,
  ];

  const referenceIntents = {
    egon: /\begon\s*marzullo\b/,
    creators: /\b(?:creator|influencer) playbook\b/,
    authenticity: /\b(?:fake[ -]followers?|audience authenticity|follower authenticity)\b/,
    mixing: /\b(?:(?:mixing(?:(?: and | & |\/)(?:mastering))?|mastering) bible|vhbzmkejmgg)\b/,
  };

  function authenticityReply(question) {
    const checks = ['Follower spikes', 'Repetitive comments', 'Audience mismatch', 'Engagement anomalies'];
    const observed = checks.map(label => [label, question.match(new RegExp('(?:^|[;\\n])\\s*' + label + '\\s*[:=]\\s*(yes|no)\\b', 'i'))?.[1].toLowerCase()]);
    const flags = observed.filter(([, value]) => value === 'yes').map(([label]) => label);
    const covered = /\b90[ -]days?\b/i.test(question) && /\bposts sampled\s*[:=]\s*[1-9]\d*\b/i.test(question);
    const result = !covered ? 'Review — the 90-day window and sampled post count are missing.'
      : flags.length >= 2 ? 'High Risk — corroborating flags: ' + flags.join(', ') + '.'
        : flags.length === 1 ? 'Review — verify this flag independently: ' + flags[0] + '.'
          : observed.every(([, value]) => value === 'no') ? 'Clean — no flags in the provided sample.'
            : 'Review — incomplete signal coverage.';
    return result + ' This is a public-signal screen, not proof of fake followers. No sign-in or payment needed. Paste the 90-day date range, posts sampled: N, and a yes/no line for each: '
      + checks.join(', ') + '. Include public examples and compare similar posts before ruling out normal campaign or format changes.';
  }

  function referenceReply(id, question, text) {
    const topic = Object.keys(referenceIntents).find(key => referenceIntents[key].test(text));
    if (!topic) return;
    if (topic === 'mixing') return id !== 'alan' ? 'Ask Alan for the Mixing & Mastering Bible workflow.'
      : 'Mixing & Mastering Bible workflow: Save As to Work_scratch; leave the original untouched. Gain-stage for clean headroom before plugins. Identify masking in context, then carve a small EQ pocket and bypass at matched gain. Fold to mono and check phase and low-end stability. Inspect sample peak separately from oversampled true peak; −1 dBTP and −14 LUFS integrated are common streaming references, not universal delivery targets. Loudness-match a reference A/B and make one change at a time. Attach a uncompressed audio to measure the actual bounce.';
    if (id !== 'carlos') return 'Ask Carlos for brand positioning, creator research, and audience authenticity.';
    if (topic === 'authenticity') return authenticityReply(question);
    if (topic === 'egon') return 'Egon Marzullo positioning loop: Write who it’s for, the problem, the alternative and your distinct promise. Build a proof kit with evidence for that promise, then build named target lists. Test one channel at a time: start with Shorts or TikTok, not both at once. Track the funnel from qualified reach to clicks, trials and sales. Have Sales log objections, Marketing turn them into testable messages, and Product turn recurring evidence-backed objections into fixes; review together and repeat.';
    return 'Creator playbook: Cap the shortlist at 100k followers per creator. Start with a dream creator and look for lookalikes by audience, content style and credible local fit. “Vibe, alcance e onde está o público”: shortlist by vibe, reach and audience location. ' +
      'Work neighborhood by neighborhood in the target market and pair creators with venues their audiences already visit. Benchmark comparable creator posts over 90 days using median views/reach, saves and shares per reach, and qualified clicks or redemptions where available. Compare like formats; don’t invent metrics the public posts don’t show.';
  }

  function hasReferenceIntent(question) {
    const text = fold(question);
    const normalized = normalizeMep(text);
    return Object.values(referenceIntents).some(pattern => pattern.test(text))
      || mepProgram.test(normalized)
      || Object.values(mepIntents).some(pattern => pattern.test(normalized))
      || gateIntents.some(pattern => pattern.test(normalized))
      || /\bstage gates?\s+scorecards?\b/.test(normalized);
  }

  const normalizeMep = text => text.replace(/[-‐‑‒–—/]/g, ' ').replace(/\s+/g, ' ');
  const mepProgram = /\b(?:mep|marketing excellence program(?:me)?|(?:ab inbev|abi)(?:'s)?\s+(?:templates?|stage gates?|scorecards?)|(?:templates?|stage gates?|scorecards?)\s+(?:from|by|of)\s+(?:ab inbev|abi))\b/;

  function renderMepTemplate(key) {
    const template = mepTemplates.find(([templateId]) => templateId === key);
    if (!template) return;
    const [, title, rule, fields] = template;
    return [title, rule, ...fields.map(([, field, guidance], i) => (i + 1) + '. ' + field + ' — ' + guidance)].join('\n');
  }

  function smbConcrete(what, where, lang) {
    const w = (what || '').toLowerCase();
    const pt = lang === 'pt';
    if (/café|cafe|coffee/.test(w)) return {
      who: pt ? 'pessoas que moram ou trabalham a menos de 10 minutos a pé e compram café nos dias úteis'
        : 'people who live or work within a 10-minute walk and buy coffee on weekdays',
      insight: pt ? 'elas vão ao café mais conveniente no caminho — pergunta o que as faria trocar o caminho habitual'
        : 'they default to whichever cafe is on their route — ask what would make them change their usual one',
      proposition: pt ? 'café bom o suficiente para justificar um pequeno desvio, todos os dias úteis'
        : 'coffee good enough to be worth a small detour, every weekday',
      test: pt ? 'oferece um cartão de 5 cafés com desconto a 30 vizinhos e conta quantos voltam na semana'
        : 'offer a discounted 5-coffee card to 30 neighbors and count how many come back within the week',
    };
    if (/camiseta|t-?shirt|camiseta/.test(w)) return {
      who: pt ? 'pessoas que já compram camisetas de marcas independentes na tua cidade ou no teu nicho'
        : 'people who already buy indie-brand tees in your niche',
      insight: pt ? 'elas compram por identidade, não por tecido — pergunta o que uma estampa precisa dizer sobre elas'
        : 'they buy identity, not fabric — ask what a design needs to say about them',
      proposition: pt ? 'camisetas com um desenho que diz algo sobre quem veste, em tiragens pequenas'
        : 'tees with a design that says something about the wearer, in small drops',
      test: pt ? 'mostra duas estampas a 30 pessoas do nicho, vende a vencedora em pré-venda e conta os pedidos'
        : 'show two designs to 30 niche buyers, pre-sell the winner and count orders',
    };
    return {
      who: pt ? 'pessoas em ' + where + ' que já pagam por ' + w
        : 'people in ' + where + ' who already pay for ' + w,
      insight: pt ? 'elas já resolvem isso de outra forma — pergunta o que usam hoje e o que as irrita'
        : 'they already solve this another way — ask what they use today and what annoys them about it',
      proposition: pt ? what + ' que vale a troca, sem complicação'
        : what + ' worth switching for, with zero hassle',
      test: pt ? 'oferece diretamente a 30 pessoas e conta tentativas pagas e recompras'
        : 'offer it directly to 30 people and count paid trials and repeats',
    };
  }

  function smbScaleReply(id, brand, stages, facts, query) {
    const f = facts || {};
    const digitsOf = v => (v || '').replace(/[^\d]/g, '');
    if (f.price && f.budget && digitsOf(f.price) === digitsOf(f.budget)) f.price = undefined;
    const what = f.type || f.product || f.name || 'the offer';
    const who = f.audience || 'the exact buyers you already reach';
    const where = f.city || 'your home market';
    const price = f.price ? ' at ' + f.price : '';
    const budget = f.budget ? ' inside the ' + f.budget + ' cap' : ' inside a small reversible cap';
    const concrete = smbConcrete(what, where);
    const whoNow = f.audience ? who : concrete.who;
    const smbBrief = [
      'Creative brief, filled for ' + what + ':',
      '1. Business problem — win repeat buyers among ' + whoNow + ' in ' + where + ' without spend you cannot recover' + (f.budget ? ' (' + f.budget + ')' : '') + '.',
      '2. Audience — ' + whoNow + '. Write down the five you can name and ask them directly this week.',
      '3. Insight — ' + concrete.insight + '.',
      '4. Proposition — ' + concrete.proposition + price + '.',
      '5. Reasons to believe — what you can show today: the product itself, your own before/after, the first buyers’ exact words.',
      '6. Desired response — try it once this week' + price + ', then tell one person. Reversible test' + (f.budget ? ' (' + f.budget + ')' : '') + ': ' + concrete.test + '.',
    ].join('\n');
    const smbGate = {
      SG1: 'SG1 as a tiny reversible test: poll 5–10 real buyers in ' + where + ' — show them the one-sentence offer' + price + ' and count how many say they would pay, not how many like it. Pass = at least half would pay.',
      SG2: 'SG2 as a tiny reversible test: make a 10–30 unit batch' + budget + ' and sell it direct to ' + who + '. Pass = the batch sells out or buyers pre-order the next one.',
      SG3: 'SG3 as a tiny reversible test: run a 5-second feed/shelf test — show the pack or post next to two competitors to 5–10 buyers for five seconds each and ask which one they remember and why. Pass = they pick and remember yours unaided.',
      SG4: 'SG4 as a tiny reversible test: run a 7-day capped pilot' + budget + ' in ' + where + ' and track paid trials, repeat purchases, acquisition cost and margin per sale' + price + '. Pass = margin positive and repeat buyers appear inside the week.',
    };
    const replies = [];
    if (id === 'carlos') {
      if (brand.includes('creative_brief') || (!brand.length && !stages.length)) replies.push(smbBrief);
      else if (brand.length) replies.push(smbBrief);
    }
    if (stages.length) {
      if (id === 'arnold') replies.push(stages.map(([gate]) => smbGate[gate] || gate).join('\n\n'));
      else if (id === 'carlos') replies.push(stages.map(([gate]) => smbGate[gate] || gate).join('\n\n'));
    }
    return replies.join('\n\n');
  }

  function smbScaleReplyPt(id, brand, stages, facts, query) {
    const f = facts || {};
    const digitsOf = v => (v || '').replace(/[^\d]/g, '');
    if (f.price && f.budget && digitsOf(f.price) === digitsOf(f.budget)) f.price = undefined;
    const what = f.type || f.product || f.name || 'a tua oferta';
    const who = f.audience || 'os compradores que já alcanças';
    const where = f.city || 'a tua zona';
    const price = f.price ? ' a ' + f.price : '';
    const budget = f.budget ? ' dentro dos ' + f.budget : ' dentro de um teto pequeno e reversível';
    const concrete = smbConcrete(what, where, 'pt');
    const whoNow = f.audience ? who : concrete.who;
    const briefPt = [
      'Briefing criativo, preenchido para ' + what + ':',
      '1. Problema de negócio — ganhar compradores recorrentes entre ' + whoNow + ' em ' + where + ' sem gasto que não podes recuperar' + (f.budget ? ' (' + f.budget + ')' : '') + '.',
      '2. Público — ' + whoNow + '. Escreve os cinco que consegues nomear e pergunta-lhes diretamente esta semana.',
      '3. Insight — ' + concrete.insight + '.',
      '4. Proposição — ' + concrete.proposition + price + '.',
      '5. Razões para acreditar — o que podes mostrar hoje: o produto, o teu antes/depois, as palavras dos primeiros compradores.',
      '6. Resposta desejada — experimentar uma vez esta semana' + price + ' e contar a uma pessoa. Teste reversível' + (f.budget ? ' (' + f.budget + ')' : '') + ': ' + concrete.test + '.',
    ].join('\n');
    const gatePt = {
      SG1: 'SG1 como teste pequeno e reversível: pergunta a 5–10 compradores reais em ' + where + ' — mostra a oferta de ' + what + ' numa frase' + price + ' e conta quantos dizem que pagariam, não quantos elogiam. Passa = pelo menos metade pagaria.',
      SG2: 'SG2 como teste pequeno e reversível: faz um lote de 10–30 unidades' + budget + ' e vende diretamente a ' + who + '. Passa = o lote esgota ou há pré-encomendas.',
      SG3: 'SG3 como teste pequeno e reversível: teste de feed/prateleira de 5 segundos — mostra a embalagem ou o post de ' + what + ' ao lado de dois concorrentes a 5–10 compradores, cinco segundos cada, e pergunta qual lembram e porquê. Passa = escolhem e lembram o teu sem ajuda.',
      SG4: 'SG4 como teste pequeno e reversível: piloto de 7 dias com teto' + budget + ' em ' + where + ' — acompanha tentativas pagas, recompras, custo de aquisição e margem por venda' + price + '. Passa = margem positiva e recompras dentro da semana.',
    };
    const out = [];
    if (id === 'carlos') out.push(briefPt);
    if (stages.length) out.push(stages.map(([gate]) => gatePt[gate] || gate).join('\n\n'));
    return out.filter(Boolean).join('\n\n');
  }

  function mepReply(id, text, facts) {
    const query = normalizeMep(text);
    const program = mepProgram.test(query);
    const brand = Object.keys(mepIntents).filter(key => mepIntents[key].test(query));
    const explicitGate = /\b(?:sg\s*[1-4]|stage gates? scorecards?|innoscreen|clpt|stm|conjoint price elasticity)\b/.test(query);
    let stages = id === 'arnold' && !program && !explicitGate ? [] : mepGates.filter((_, index) => gateIntents[index].test(query));
    if (/\bsg\s*1\s*(?:[-‐‑‒–—]|to|through)\s*sg\s*4\b/.test(text)
      || (!stages.length && (/\bstage gates?\s+scorecards?\b/.test(query) || (program && /\b(?:stage gates?|scorecards?)\b/.test(query))))) {
      stages = mepGates;
    }
    if (!brand.length && program && /\btemplates?\b/.test(query)) brand.push(...mepTemplates.map(([key]) => key));
    const appliedBrief = id === 'carlos' && brand.length === 1 && brand[0] === 'creative_brief'
      && /\bcreative brief\s+(?:for|about)\b/.test(query) && !/\b(?:ab inbev|abi|mep|template)\b/.test(query);
    if (!brand.length && !stages.length && !program) return;
    const enterpriseScale = /\b(?:enterprise|national rollout|multinational|fortune 500|global launch)\b/i.test(text);
    const smallScale = facts?.budget || /(?:r\$\s*[\d.,]+|us\$\s*[\d.,]+|[$€£]\s*[\d.,]+)/i.test(text)
      || /\b(?:small|tiny|solo|indie|side.?hustle|one.?person|local|caf[eé]|loja|freelance|budget|bootstrapp)\b/i.test(text);
    let smbPrefix = '';
    if (!enterpriseScale && smallScale && id !== 'alan' && (brand.includes('creative_brief') || stages.length || (program && /\btemplates?\b/.test(query)))) {
      const smb = replyLanguage(text) === 1 ? smbScaleReplyPt(id, brand, stages, facts, query) : smbScaleReply(id, brand, stages, facts, query);
      if (smb) {
        smbPrefix = smb;
        const briefIndex = brand.indexOf('creative_brief');
        if (briefIndex !== -1) brand.splice(briefIndex, 1);
        stages = [];
        if (!brand.length) return smb;
      }
    }
    if (appliedBrief) return;
    const brandHandoff = 'Ask Carlos for VBB, the Creative Brief, and innovation concept or pack guidance.';
    const stageHandoff = 'Ask Arnold how many sales it takes to cover your costs and what’s left after each sale.';
    if (id === 'alan') return 'I handle sound and music. ' + [
      (brand.length || !stages.length) && brandHandoff,
      (stages.length || !brand.length) && stageHandoff,
    ].filter(Boolean).join(' ');
    const replies = [];
    if (id === 'carlos') {
      for (const key of brand) {
        const template = renderMepTemplate(key);
        if (template) {
          replies.push(template);
        } else if (key === 'big_idea' && !brand.includes('creative_brief')) {
          replies.push('Big Idea / 3Cs / Single-Minded Proposition\n' + bigIdea);
        } else if (key === 'creative_filter') {
          replies.push('Strong Creative Idea — two-step filter\n' + creativeFilter);
        } else if (key === 'innovation_flow' && !brand.includes('innovation_concept_card')) {
          replies.push('Innovation Testing / Concept-Product-Mix\n' + innovationFlow);
        }
      }
    } else if (brand.length) replies.push(brandHandoff);
    if (stages.length) {
      for (const [gate, title, rows] of stages) {
        const matrix = gate === 'SG4' ? ' — Trial × Repeat' : '';
        if (id === 'carlos') {
          const guide = rows.filter(row => row.type === 'measure' && row.key !== 'price_elasticity')
            .map(row => row.label).join(', ');
          replies.push(gate + ' ' + title + ': ' + guide + '.');
          continue;
        }
        replies.push([gate + ' ' + title + matrix, ...rows.map(row => row.type === 'measure'
          ? row.label + ': ' + row.standard
          : row.standard + ' → ' + row.label + ' (' + row.result + ')')].join('\n'));
      }
      if (id === 'carlos') replies.push(stageHandoff);
    }
    if (!replies.length) return smbPrefix || (id === 'carlos'
      ? 'AB InBev MEP: ask me for VBB, the 1-Page Creative Brief, the Big Idea / 3Cs, the Strong Creative Idea filter, or concept and pack testing. ' + stageHandoff
      : 'AB InBev MEP: ask me for SG1–SG4 Stage-Gate Scorecards. ' + brandHandoff);
    return [smbPrefix, ...replies].filter(Boolean).join('\n\n');
  }

  function unitEconomics(question, state, onOfflineFallback, isCorrection) {
    const text = fold(question);
    const numeric = '(' + numeral + ')(?!\\d|[.,]\\d)';
    const currency = /(?:\b(?:usd|eur|gbp|brl|pen|cad|aud|nzd|chf|jpy|cny|inr|mxn|ars|clp|cop|zar|sek|nok|dkk|pln|krw|rub|sgd|hkd|aed)\b|\b(?:reais|real|euros?|d[oó]lares|dollars?|libras|pounds?)\b|r\$|us\$|s\/\.?|[€£¥₹₩₽$])/.source;
    const money = '(' + currency + ')?\\s*' + numeric + '(?:\\s*(' + currency + ')(?!\\s*\\d))?';
    const currencies = new Set();
    const consumed = new Set();
    const readAt = (source, offset, ...patterns) => {
      for (const pattern of patterns) {
        const match = source.match(new RegExp(pattern, 'd'));
        if (!match) continue;
        const [, prefix, digits, suffix] = match;
        if (digits != null) consumed.add(offset + match.indices[2][0]);
        for (const sign of digits == null ? [] : [prefix, suffix].filter(Boolean)) {
          currencies.add(isoCurrency(saleSigns[sign] || sign.toUpperCase()));
        }
        const parsedAmount = amount(digits ?? prefix)?.value;
        const brlMarked = [prefix, suffix].filter(Boolean).some(sign => /r\$|reais?/i.test(sign));
        if (parsedAmount != null && brlMarked && /^\d{1,3}(?:\.\d{3})+$/.test(digits ?? '')) {
          return parsedAmount * 1000;
        }
        return parsedAmount;
      }
    };
    const readFrom = (source, ...patterns) => readAt(source, 0, ...patterns);
    const read = (...patterns) => readFrom(text, ...patterns);
    const unusedMoney = (source = text) => [...source.matchAll(new RegExp(money, 'dg'))].some(match =>
      (match[1] || match[3]) && !consumed.has(match.indices[2][0]));
    const sameLine = pattern => pattern.replaceAll('\\s', '[^\\S\\r\\n]');
    const labeledAmount = label => read(
      sameLine('\\b' + label + '\\b\\s*(?:is\\b|=|:)\\s*' + money),
      sameLine('(?<![\\w.,-])' + money + '\\s+' + label + '\\b'),
      sameLine('\\b' + label + '\\b\\s+' + money));
    const shippingLabel = '(?:ship(?:ping)?|postage|fulfillment)(?: costs?)?';
    const fixedSaleFee = () => read(sameLine('%\\s*(?:\\+|plus\\b)\\s*' + money))
      ?? labeledAmount('(?:(?:fixed|flat|per[- ]sale|per[- ]order) fees?)');
    const adDecision = /\b(?:kill|scale(?:\s+up)?|pause|hold|increase|cut|stop(?:\s+running)?)\s+(?:(?:the|my|our|your|this|these|current|next|paid)\s+)*(?:ads?|spend(?:ing)?)\b/.test(text);
    const batchAsk = /\b(?:(?:total|batch|overall|net) profit|profit (?:in total|after ads|for (?:this|the|that) batch)|(?:did|do) (?:i|we) (?:make money|profit)|are we making money)\b/.test(text);
    const beforeAds = /\bbefore ads\b/.test(text);
    const batchBeforeAds = batchAsk && beforeAds && !adDecision;
    const formatMoney = (value, code = [...currencies][0]) => value.toLocaleString('en-US',
      {style: 'currency', currency: isoCurrency(code)});
    const monthPattern = /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b(?=\s+(?:had|net revenue|revenue|sales|ad spend)\b)/g;
    if (adDecision && /\bprofit\b/.test(text)) {
      const months = [...text.matchAll(monthPattern)];
      const periods = months.map(({0: month, index}, i) => ({
        month: month[0].toUpperCase() + month.slice(1),
        figures: text.slice(index + month.length, months[i + 1]?.index).split(/[?!]|\.(?=\s|$)/)[0]
      }));
      const profits = periods.flatMap(({month, figures}) => {
        if (!new RegExp('\\b' + month.toLowerCase() + '\\s+profit\\b|\\bprofit\\s+(?:in|for)\\s+' + month.toLowerCase() + '\\b').test(text)) return [];
        const revenue = readFrom(figures, money + '\\s+(?:net )?(?:revenue|sales)\\b', '\\b(?:net )?(?:revenue|sales)\\s*(?:was|is|:)?\\s*' + money);
        const cogs = readFrom(figures, money + '\\s+(?:cogs|cost of goods sold)\\b', '\\b(?:cogs|cost of goods sold)\\s*(?:was|is|:)?\\s*' + money);
        return revenue != null && cogs != null ? [{month, revenue, cogs}] : [];
      });
      const laterAds = periods.find(({month, figures}) => profits[0]?.month !== month && /\b(?:ad spend|spent on ads)\b/.test(figures));
      if (profits.length === 1 && laterAds) {
        const {month, revenue, cogs} = profits[0];
        const marked = figures => [...figures.matchAll(new RegExp(money, 'g'))].filter(match => match[1] || match[3]).length;
        if (periods.some(period => marked(period.figures) > (period.month === month ? 2 : period === laterAds ? 1 : 0))) {
          return 'I can’t tell which month or cost every amount belongs to. Label each amount before using these figures.';
        }
        if (currencies.size > 1) return 'I can’t combine different currencies. Restate that month’s revenue and costs in one currency.';
        return month + ' profit on the figures provided: ' + formatMoney(revenue - cogs) + ' before any unlisted expenses. ' +
          laterAds.month + ' ad spend belongs to a different reporting period. Hold off on spending more until you know what you made after ads in ' + laterAds.month + '.';
      }
      currencies.clear();
    }
    if (batchAsk && !adDecision && !/\b(?:ad spend|ads? cost|spent on ads)\b/.test(text)) {
      const next = text.match(/\b(?:next|additional|one more)\s+\w+([^?!]*)/);
      const batch = next ? text.slice(0, next.index) : text;
      const units = readFrom(batch, '\\b(?:sold\\s+(?:(?:a|the)\\s+)?(?:batch\\s+of\\s+)?|batch\\s+of\\s+)' + numeric + '\\s+\\w+');
      const price = readFrom(batch, '\\bat\\s+' + money + '\\s+(?:each|per\\s+\\w+)');
      const total = (label, qualifier = '(?:total\\s+)?') => readFrom(batch,
        '\\b' + qualifier + '(?:' + label + ')\\s*(?:was|were|is|are|:)?\\s*(?=' + currency + ')' + money + '(?!\\s+(?:each|per)\\b)',
        '(?=' + currency + ')' + money + '\\s+(?:in\\s+)?' + qualifier + '(?:' + label + ')\\b(?!\\s+(?:each|per)\\b)');
      const refunds = total('refunds?');
      const fees = total('fees?');
      const cost = total('(?:production|manufacturing|product) costs?|cogs', '(?:total|batch)\\s+');
      const shipping = total('shipping(?: costs?)?|postage', '(?:total|batch)\\s+');
      if ([units, price, refunds, fees, cost, shipping].every(value => value != null)) {
        const nextAmount = label => next && readAt(next[1], next.index + next[0].length - next[1].length, money + '\\s+(?:' + label + ')\\b',
          '\\b(?:' + label + ')\\s*(?:is|will be|:)?\\s*' + money);
        const nextCost = nextAmount('production|manufacturing|item costs?');
        const nextShipping = nextAmount('shipping|postage');
        const nextFee = nextAmount('fees?');
        const reportedGross = total('(?:gross sales|gross revenue|sales total)');
        if (currencies.size > 1) return 'I can’t combine different currencies. Restate the amounts in one currency.';
        if (reportedGross != null && Math.round(reportedGross * 100) !== Math.round(units * price * 100))
          return 'The sales total doesn’t match the number sold times the price. Which figure should I use?';
        if (unusedMoney() || [nextCost, nextShipping, nextFee].some(value => value != null) &&
            [nextCost, nextShipping, nextFee].some(value => value == null))
          return 'I can’t work out both amounts yet. Label every cost and supply the item cost, shipping and fees for the next sale.';
        if (!Number.isSafeInteger(units) || units <= 0 || [price, refunds, fees, cost, shipping, nextCost, nextShipping, nextFee].some(value => value < 0) || refunds > units * price)
          return 'Check the batch figures: use a positive whole sales count, non-negative costs, and refunds no higher than sales.';
        const profit = units * price - refunds - fees - cost - shipping;
        const margin = nextCost != null && nextShipping != null && nextFee != null ? price - nextCost - nextShipping - nextFee : null;
        const scaleAdvice = margin != null && margin <= 0
          ? ' HOLD — don’t make more stock at this price. Lower the cost or check a higher price before making more.'
          : ' Hold off on making more stock until you know what the extra sales will cost. Then make just a few more so unsold stock can’t tie up much cash.';
        return 'Batch profit: ' + formatMoney(profit) + '.' +
          (margin != null ? ' What you keep on the next sale: ' + formatMoney(margin) + ' at the same price.' : '') +
          (/\bscale\b/.test(text) ? scaleAdvice : '');
      }
      currencies.clear();
    }
    const perSaleAsk = /\b(?:unit (?:profit|economics)|(?:profit|margin) (?:per|on each) \w+|profit (?:on|from) (?:a|each|every) \w+|(?:left|keep|earn) (?:on |from )?(?:each|per) \w+|how many\b[^?!\r\n]*?\b(?:to (?:clear|net|make|earn)|profit))\b/.test(text) || beforeAds && !batchAsk;
    const itemCharge = sameLine('\\b(?:(?:i|we)\\s+charge|charging)\\s+' + money +
      '(?!\\s+(?:(?:for|in|toward)\\s+)?(?:(?:the|a|an|my|our)\\s+)?(?:shipping|delivery|postage|fees?|handling|tax(?:es)?)\\b)');
    const itemListPrice = sameLine('(?:^\\s*|[.!?]\\s+)(?=' + currency + ')' + money + '(?=\\s*[,;]\\s*(?:my\\s+)?(?:cogs|unit cost|cost per unit)\\b)');
    const sellingFor = sameLine('\\bsell(?:ing)?\\s+[^,;.!?\\r\\n]+?\\s+for\\s+(?=' + currency + ')' + money);
    const feePatterns = ['\\bfees?\\s*(?:maybe|now|are|is|to|=|:)?\\s*' + numeric + '\\s*%', numeric + '\\s*%\\s+fees?\\b',
      '\\btaxas?\\s*(?:de|=|:)?\\s*' + numeric + '\\s*%', numeric + '\\s*%\\s+(?:de\\s+)?taxas?\\b',
      '\\b(?:(?:etsy|stripe|paypal|(?:the )?(?:platform|payment processor|processor))(?: takes| charges| keeps)?|fees?)\\s*[:=]?\\s*' + numeric + '\\s*%',
      numeric + '\\s*%(?=\\s*\\+)'];
    const costCadence = '(?:batch(?:es)?|lots?|runs?|dozens?|days?|weeks?|months?|quarters?|years?|mo|wk|yr)';
    const perItemCost = '(?:each|per\\s+(?!' + costCadence + '\\b)\\w+)\\b';
    const costScope = '\\s*(?:(?:per|each|a|every)\\s+|/\\s*)' + costCadence + '\\b';
    const costPatterns = [sameLine('\\beach\\s+costs?\\s+' + money + '(?:\\s+to\\s+(?:make|produce))?'),
      sameLine('\\b(?:production|manufacturing|materials?)(?: costs?)?\\s*(?:is\\b|are\\b|runs?\\b|=|:)?\\s*' + money + '(?:\\s+(?:each|per (?:item|unit)))\\b'),
      sameLine('\\bcosts?(?: me| us)?\\s+' + money + '\\s+to (?:make|produce)\\b'),
      '\\bcost(?:s| us)?\\s*[:=]?\\s*' + money + '\\s+(?:each|per (?:kit|unit))',
      money + '\\s+(?:unit cost|cost per (?:kit|unit))', '\\b(?:unit cost|cost per (?:kit|unit))\\s*(?:is|to|=|:)?\\s*' + money,
      '\\b(?:ingredients|materials|production|packaging)(?: (?:and|plus) (?:ingredients|materials|production|packaging))?(?: costs?)?\\s*(?:costs?|is|are|run|runs|=|:)?\\s*' + money + '(?!' + costScope + ')\\s+' + perItemCost,
      '\\bcosts?(?: me| us)?\\s*' + money + '(?!' + costScope + ')\\s+(?:' + perItemCost + '|to (?:bake|make|produce)\\b)',
      '\\bcusto(?:\\s+(?:unit[aá]rio|por unidade))?\\s*(?:[eé]|is|de|=|:)?\\s*' + money, money + '\\s+de custo\\b'];
    const shippingPattern = sameLine('\\b(?:' + shippingLabel + '|delivery)\\b\\s*(?:is\\b|runs?\\b|costs?\\b|=|:)?\\s*' + money + '\\s*(?:each\\b|per (?:sale|unit|order)\\b)?');
    const mask = match => match.replace(/[^\r\n]/g, ' ');
    const withoutShipping = text.replace(new RegExp(shippingPattern, 'g'), mask);
    const scopedCost = '\\b(?:(?:ingredients|materials|production|packaging)(?:\\s+costs?)?|costs?)(?:\\s+(?:is|are|costs?|run|runs|me|us))?\\s*[:=]?\\s*' + money + costScope;
    const withoutScopedCosts = withoutShipping.replace(new RegExp(scopedCost, 'g'), mask);
    const cogsPattern = sameLine('\\bcogs(?: per unit)?\\b\\s*(?:is\\b|=|:)?\\s*' + money + '(?:\\s+(?:each|per unit)\\b)?');
    const withoutCosts = [...costPatterns, cogsPattern].reduce((source, pattern) => source.replace(new RegExp(pattern, 'g'), mask), withoutScopedCosts);
    const readSaleInputs = unitContext => ({
      price: labeledAmount('(?:selling |unit )?price') ?? read(itemCharge, sellingFor, itemListPrice, '\\b(?:units?|kits?)(?:\\s+sold)?\\s+(?:at|for)\\s+' + money,
        '\\b(?:i|we)\\s+(?:sell|charge)\\s+[^,;.!?\\r\\n]+?\\s+(?:at|for)\\s+' + money,
        '\\b(?:sells?|go(?:es)?(?: out the door)?)\\s+for\\s+' + money,
        '\\b(?:selling |unit )?price\\s*(?:is|to|of|=|:)?\\s*' + money,
        '\\b(?:priced at|retailing at|(?:i|we) price [^,;.!?\\r\\n]+? at)\\s*' + money,
        '\\bpre[çc]o(?:\\s+de venda)?\\s*(?:[eé]|is|de|=|:)?\\s*' + money,
        '\\bsell(?:ing)?\\s+[^,;.!?\r\n]+?\\s+at\\s+' + money, '@\\s*' + money)
        ?? readFrom(withoutCosts, '(?<![\\w.,-])' + money + '\\s+per unit\\b',
          '(?=' + currency + '\\s*' + numeral + ')' + money + '\\s+each\\b', money + '\\s+cada\\b', '\\bpor\\s+' + money, '\\bvendas?\\s+de\\s*' + money, '\\b(?:pedidos?|encomendas?|unidades?|vendas?)\\s+a\\s*' + money),
      cost: (unitContext ? labeledAmount('(?:cogs(?: per unit)?|unit cost|cost per unit)') : undefined)
        ?? readFrom(withoutScopedCosts, ...costPatterns),
      shipping: read(shippingPattern) ?? labeledAmount(shippingLabel),
      fee: read(...feePatterns),
      fixedFee: fixedSaleFee(),
    });
    const markup = read(numeric + '\\s*%\\s+(?:cost.plus\\s+)?mark[ -]?up\\b',
      '\\bmark[ -]?up\\s+(?:of\\s+|by\\s+)?' + numeric + '\\s*%', '\\bmark (?:it |them )?up by\\s+' + numeric + '\\s*%');
    const targetMargin = read(numeric + '\\s*%\\s+(?:gross |profit |target )?margin\\b',
      '\\b(?:gross |profit |target )?margin\\s+(?:of\\s+)?' + numeric + '\\s*%');
    const costUpdate = /\b(?:actually|instead|same|correct(?:ion)?|change|update|now|not|went (?:up|down)|rose|fell)\b/.test(text);
    const plainCost = source => readFrom(source, '\\bcosts?\\s*(?:(?:is|are)\\b\\s*|[:=]\\s*)?' + money + '(?!\\s*%)');
    const explicitCostUpdate = source => readFrom(source, '^\\s*(?:actually|now|instead)?[\\s,]*(?:(?:my|our|the)\\s+)?(?:item\\s+|unit\\s+|product\\s+)?costs?\\s*(?:(?:is|are)\\b\\s*|[:=]\\s*)?' + money + '(?!\\s*%)');
    const changedAmount = '\\b(?:went (?:up|down)|rose|fell)\\s+to\\s+';
    const saleChange = text.match(new RegExp('^\\s*(?:actually\\s*,?\\s*)?(?:the\\s+)?([\\p{L}\\s-]+?)\\s+' +
      changedAmount + '(?=' + numeral + '|' + currency + ')(' + money + ')(%)?\\s*[.!?]?\\s*$', 'du'));
    const readChangedAmount = () => readAt(saleChange[2], saleChange.indices[2][0], money);
    const unparsedSale = () => {
      const message = 'Connect to the internet for custom calculations, or enter price, cost, shipping and fee on separate lines.';
      if (onOfflineFallback) onOfflineFallback(message);
      else return message;
    };
    const changedField = (source, amount) => {
      if (!saleChange || !Number.isFinite(amount) || amount < 0) return;
      const [, field, , , , , percent] = saleChange;
      if (percent) return amount <= 100 && /^(?:payment )?fees?$/.test(field) ? {fee: amount} : undefined;
      if (new RegExp('^(?:' + shippingLabel + '|delivery)$').test(field)) return {shipping: amount};
      if (/^(?:fixed|flat) fees?$/.test(field)) return {fixedFee: amount};
      if (/^(?:(?:item|unit|product) )?costs?$/.test(field) || field === source) return {cost: amount};
      if (/^(?:selling )?price$/.test(field)) return {price: amount};
    };
    const missingSaleField = sale => (sale.shipping == null && new RegExp('\\b(?:' + shippingLabel + '|delivery)\\b').test(text)) ||
      (sale.fee == null && sale.fixedFee == null && /\bfees?\b/.test(text));
    const pricing = state.salePricing;
    const movingAmount = costUpdate && new RegExp(changedAmount).test(text);
    const repeatPrice = pricing && /\b(?:price floor|lowest price)\b/.test(text) && /\b(?:again|remind me)\b/.test(text) &&
      !/\d/.test(text);
    const revisePrice = pricing && costUpdate && (/\b(?:price|floor|margin|markup)\b/.test(text) ||
      !state.perSale && (movingAmount || isCorrection && explicitCostUpdate(withoutScopedCosts) != null));
    if (revisePrice || repeatPrice || /\bcost[ -]plus\b|\bmark[ -]?up\b/.test(text) || targetMargin != null && /\b(?:price|charge|sell at|sell for)\b/.test(text)) {
      const sale = revisePrice && movingAmount
        ? saleChange && changedField(undefined, readChangedAmount())
        : readSaleInputs(true);
      if (!sale || revisePrice && (missingSaleField(sale) || movingAmount && sale.price != null)) return unparsedSale();
      const useSavedPrice = revisePrice || repeatPrice;
      const {shipping = 0, fee = 0, fixedFee = 0} = {...(useSavedPrice && pricing), ...Object.fromEntries(
        Object.entries(sale).filter(([, value]) => value != null))};
      const unitCost = sale.cost ?? (revisePrice ? explicitCostUpdate(withoutScopedCosts) : undefined);
      if (revisePrice && [unitCost, sale.shipping, sale.fee, sale.fixedFee, markup, targetMargin].every(value => value == null))
        return unparsedSale();
      const appliedMarkup = markup ?? (useSavedPrice ? pricing.markup : undefined);
      const appliedMargin = targetMargin ?? (useSavedPrice ? pricing.margin : undefined);
      const items = '(?:items?|units?|products?|pieces?)';
      const costLabel = '(?:(?:total|batch|monthly|quarterly|annual)\\s+)+(?:batch |production |manufacturing )?costs?';
      const costJoin = '\\s*(?:(?:is|are|runs?)\\b|[=:])?\\s*';
      const perItem = '(?:each|per\\s+' + items + ')\\b';
      const quantity = '(?:\\bbatch of\\s+' + numeral + '(?:\\s+' + items + ')?|' + numeral + '\\s+' + items + ')\\b';
      const exactUnitCost = read(
        '\\b' + costLabel + costJoin + money + '\\s+' + perItem,
        money + '\\s+' + costLabel + '\\s+' + perItem,
        '\\b' + costLabel + '\\s+' + perItem + '(?:\\s+(?:for|across)\\s+' + quantity + ')?' + costJoin + money)
        ?? labeledAmount('(?:cogs per unit|unit cost|cost per (?:kit|unit|item))');
      const batchQuantity = '(?<quantity>' + quantity + ')';
      const totalAmount = '(?<cost>' + money + ')';
      const total = exactUnitCost == null ? [
          '\\b' + costLabel + costJoin + totalAmount + '\\s+(?:for|across)\\s+(?:(?:a|the)\\s+)?' + batchQuantity,
        '\\bcosts?(?: me| us)?' + costJoin + totalAmount + '\\s+to (?:make|produce)\\s+' + batchQuantity,
        totalAmount + '\\s+(?=batch of\\b)' + batchQuantity,
        batchQuantity + '\\s+costs?' + costJoin + totalAmount,
      ].map(pattern => text.match(new RegExp(pattern, 'd'))).find(Boolean) : undefined;
      const batchCost = total ? readAt(total.groups.cost, total.indices.groups.cost[0], money)
        : exactUnitCost == null ? labeledAmount(costLabel) : undefined;
      const batchSize = amount(total?.groups.quantity.match(new RegExp(numeral))?.[0])?.value;
      if (batchCost != null && (!Number.isSafeInteger(batchSize) || batchSize <= 0))
        return 'How many units does that total cost cover? I need a positive unit count to work out the per-sale price.';
      if (exactUnitCost == null && unitCost == null && batchCost == null && withoutScopedCosts !== withoutShipping)
        return 'How many items does that batch or period cost cover? I need the cost per item to work out the price.';
      const cost = exactUnitCost ?? (batchCost != null ? batchCost / batchSize
        : unitCost ?? (useSavedPrice ? pricing.cost : labeledAmount('(?:all.in |product |production )?costs?')));
      const code = isoCurrency([...currencies][0] || (useSavedPrice && pricing.currency));
      if (currencies.size > 1 || revisePrice && currencies.size && pricing.currency !== code)
        return 'I can’t price this using costs in different currencies.';
      if (cost == null) return 'What does one sale cost you before percentage fees?';
      if (unusedMoney()) return unparsedSale();
      if (appliedMarkup != null && appliedMargin != null) return 'Markup and margin are different. Which one should the price target?';
      if (appliedMarkup == null && appliedMargin == null) return 'What percentage markup on cost do you want?';
      const feeRate = fee / 100;
      const marginRate = (appliedMargin ?? 0) / 100;
      if (cost < 0 || shipping < 0 || fixedFee < 0 || fee < 0 || (appliedMarkup ?? 0) < 0 || marginRate < 0 || feeRate + marginRate >= 1) {
        return 'No valid cost-plus price for those inputs. Costs and rates must be non-negative, and fees plus target margin must be below 100%.';
      }
      const base = cost + shipping + fixedFee;
      const display = new Intl.NumberFormat('en-US', {style: 'currency', currency: code});
      const minor = 10 ** display.resolvedOptions().maximumFractionDigits;
      const target = base * (1 + (appliedMarkup ?? 0) / 100);
      const left = value => value * (1 - marginRate) - Math.round(value * feeRate * minor) / minor;
      let price = Math.ceil(minor * target / (1 - feeRate - marginRate) - 1e-9) / minor;
      if (left(price) + 1e-9 < target) {
        price = Math.ceil((minor * target + 0.5) / (1 - feeRate - marginRate)) / minor;
      }
      if (!Number.isFinite(price) || left(price) + 1e-9 < target) return 'I can’t find a price that covers those costs and fees.';
      state.salePricing = {cost, shipping, fee, fixedFee, markup: appliedMarkup, margin: appliedMargin, currency: code};
      return 'Charge at least ' + display.format(price) + ' per sale. That covers ' + display.format(base) + ' in listed per-sale costs and '
        + (appliedMarkup != null ? 'a ' + appliedMarkup + '% markup on those costs' : 'a ' + appliedMargin + '% margin on the selling price')
        + (fee ? ', after the ' + fee + '% selling fee.' : '.') +
        ' Try the price on a few sales before changing it everywhere; if orders drop, you can switch back.';
    }
    function perSaleProfit(sale) {
      const markedMoney = '(?=(?:' + currency + '|' + numeral + '\\s*' + currency + '))' + money;
      const periodWord = '(?:monthly|annual(?:ly)?|yearly|quarterly|weekly|daily)';
      const periodTail = '(?:\\s*(?:/\\s*(?:mo|month|yr|year|quarter|wk|week|day)|(?:per|each|a|this|next|last)\\s+(?:month|year|quarter|week|day)|' + periodWord + ')\\b)?';
      const goalPatterns = [
        '\\b(?:' + periodWord + '\\s+)?profit (?:goal|target)\\s*(?:is\\b|of\\b|:|=)?\\s*' + markedMoney + '(?!\\s*(?:sales|orders|units)\\b)' + periodTail,
        '\\b(?:want|aim|hope|plan|need|target|hit|reach|goal (?:of|is))\\s+(?:(?:to\\s+)?(?:make|earn|hit|reach)\\s+)?' +
          markedMoney + '\\s+(?:(?:in|of)\\s+)?(?:' + periodWord + '\\s+)?profit\\b' + periodTail,
        '\\bhow many\\b[^?!\\r\\n]*?\\b(?:for|to\\s+(?:make|earn|hit|reach))\\s+' +
          markedMoney + '\\s+(?:(?:in|of)\\s+)?(?:' + periodWord + '\\s+)?profit\\b' + periodTail,
        '\\bto (?:clear|net)\\s+' + markedMoney + '(?:\\s+(?:in |of )?profit\\b)?' + periodTail,
        '\\b(?:target|goal)\\s*(?:is\\b|of\\b|:|=)?\\s*' + markedMoney + '(?:\\s+(?:in |of )?profit\\b)?' + periodTail
      ];
      const goalMatch = goalPatterns.map(pattern => text.match(new RegExp(pattern))).find(Boolean);
      const goalPrefix = goalMatch && text.slice(0, goalMatch.index)
        .match(/\b(?:for|in|over|during)\s+(?:this|next|the)\s+(?:year|quarter|week|day)\s*,?\s*(?:(?:my|our|the|i|we)\s+)?$/)?.[0];
      const nonMonthly = goalPrefix || /\b(?:annual(?:ly)?|yearly|quarterly|weekly|daily|(?:per|each|a|this|next|last)\s+(?:year|quarter|week|day))\b|\/\s*(?:yr|year|quarter|wk|week|day)\b/.test(goalMatch?.[0] || '');
      const parsedGoal = goalMatch && read(...goalPatterns);
      const newGoal = nonMonthly ? undefined : parsedGoal;
      const prior = state.perSale;
      const revising = prior && (sale.price == null || /\b(?:actually|instead|same|correct|change|update)\b/.test(text));
      if (!perSaleAsk && !revising && newGoal == null && (sale.shipping == null || sale.fee == null)) return;
      const supplied = Object.fromEntries(Object.entries(sale).filter(([, value]) => value != null));
      if (!Object.keys(supplied).length && newGoal == null && !perSaleAsk) return;
      const code = isoCurrency([...currencies][0] || (revising && prior.currency));
      if (currencies.size > 1 || revising && currencies.size && prior.currency !== code)
        return 'I can’t combine different currencies. Restate the amounts in one currency.';
      const values = {...(revising && prior), ...supplied, currency: code};
      if (newGoal != null || nonMonthly) values.goal = newGoal;
      const {price, cost, shipping = 0, fee = 0, fixedFee, goal} = values;
      if (price == null && cost != null && !state.hasExternalPriceContext)
        return 'What do you charge for one sale? I need the selling price to work out your profit.';
      if (cost == null && price != null && (perSaleAsk || newGoal != null))
        return 'What does one item cost you to make or buy?';
      if ([price, cost, shipping, fee].every(value => Number.isFinite(value) && value >= 0) && fee <= 100) {
        const outsideSale = new RegExp(scopedCost + '|\\b(?:ad spend\\s*(?:is|was|:)?\\s*' + money +
          '|' + money + '\\s+ad spend|(?:i|we) made\\s+' + money + '\\s+in profit\\s+last (?:month|year|quarter|week))\\b', 'g');
        const saleText = text.replace(outsideSale, mask);
        if (unusedMoney(saleText)) return unparsedSale();
        state.perSale = values;
        if (sale.cost != null && !saleChange) {
          const subject = withoutScopedCosts.match(new RegExp('\\b([\\p{L}-]+)\\s+costs?\\s*(?=' + currency + ')' + money, 'u'));
          state.perSaleCostSource = amount(subject?.[3])?.value === sale.cost ? subject[1] : undefined;
        }
        const unlistedFees = values.fee == null && fixedFee == null;
        const cents = value => Math.round(value * 100);
        const display = value => (value / 100).toLocaleString('en-US', {style: 'currency', currency: code});
        const feeTotal = Math.round(cents(price) * fee / 100) + cents(fixedFee ?? 0);
        const profit = cents(price) - cents(cost) - cents(shipping) - feeTotal;
        return 'Profit per sale: ' + display(profit) + ' (' + display(cents(price)) + ' price − ' +
          display(cents(cost)) + ' item cost − ' + display(cents(shipping)) + ' shipping − ' +
          display(feeTotal) + ' fees). That’s before any unlisted ' + (unlistedFees ? 'fees, ' : '') + 'costs or refunds.' +
          (saleText !== text ? ' Separate ad spend, past profit, or batch and period costs aren’t included in this per-sale figure.' : '') +
          (goal > 0 ? profit > 0
            ? ' Monthly profit goal: ' + display(cents(goal)) + '. Orders needed: ' + Math.ceil(cents(goal) / profit) + '/mo.'
            : ' More sales won’t reach your profit goal until each sale makes money.' : '');
      }
    }
    const cashQuestion = isCashQuestion(question);
    if (!state.perSale && !cashQuestion && !adDecision && !batchAsk && !perSaleAsk &&
        (movingAmount || !state.unitEconomics && /^\s*(?:actually|instead|correction)\b/.test(text))) return unparsedSale();
    const costCorrection = state.perSale && costUpdate && (/\b(?:costs?|ingredients|production|materials|shipping|delivery|fees?)\b/.test(text)
      || movingAmount || /^(?:actually|instead|now)\b/.test(text) && new RegExp(currency + '\\s*' + numeral).test(text));
    if (!cashQuestion && !adDecision && !batchAsk && (perSaleAsk || costCorrection ||
        /\b(?:cogs|shipping|ship|delivery|etsy|profit (?:goal|target)|target profit)\b/.test(text))) {
      if (costCorrection && movingAmount) {
        const update = saleChange && changedField(state.perSaleCostSource, readChangedAmount());
        return update && perSaleProfit(update) || unparsedSale();
      }
      const sale = readSaleInputs(true);
      if (sale.shipping == null)
        sale.shipping = read('(?:\\bpay\\s+)?' + money + '\\s+(?:to|for)\\s+(?:(?:box|pack)(?:ing)?\\s+and\\s+)?(?:deliver\\w*|ship\\w*)\\b');
      if (costCorrection && missingSaleField(sale)) return unparsedSale();
      if (sale.cost == null && (perSaleAsk || costCorrection))
        sale.cost = readFrom(withoutScopedCosts, '\\bpay\\s+' + money + '\\s+for\\s+(?:\\w+\\s+){0,3}(?:ingredients|materials|parts)\\b')
          ?? (withoutScopedCosts === withoutShipping ? (costCorrection ? explicitCostUpdate : plainCost)(withoutScopedCosts) : undefined);
      if (sale.cost == null && withoutScopedCosts !== withoutShipping && (perSaleAsk || costCorrection))
        return 'How many items does that batch or period cost cover? I need the cost per item to calculate profit.';
      const profit = perSaleProfit(sale);
      if (profit) return profit;
      if (costCorrection || perSaleAsk && !state.hasExternalPriceContext) return unparsedSale();
      currencies.clear();
    }
    if (cashQuestion && !adDecision && !batchAsk) return;
    const adLabel = '(?:ads|ad spend|ad budget|an[úu]ncios?|anunsios?|gasto com an[úu]ncios?|gasto em an[úu]ncios?|publicidade)';
    const adMoney = sameLine(money);
    const refundAmount = /\bnet revenue\b/.test(text) ? read('\\brefunds?(?: amount)?\\s*[:=]?\\s*(?=' + currency + ')' + money,
      '(?=' + currency + ')' + money + '\\s+(?:in )?refunds?\\b') : undefined;
    const sale = readSaleInputs(batchAsk || adDecision);
    const inputs = {
      cost: sale.cost,
      ads: read('\\b' + adLabel + '\\b[^\\S\\r\\n]*(?:(?:is|was|to|of)\\b[^\\S\\r\\n]*)?(?:[:=]\\s*|[^\\S\\r\\n]*)' + adMoney,
        '\\bspent[^\\S\\r\\n]+' + adMoney + '[^\\S\\r\\n]+on[^\\S\\r\\n]+[^,;.!?\r\n]*?\\bads\\b',
        adMoney + '[^\\S\\r\\n]+(?:on )?' + adLabel + '\\b',
        '\\bgastei[^\\S\\r\\n]+' + adMoney + '[^\\S\\r\\n]+(?:em|com|on)[^\\S\\r\\n]+[^,;.!?\\r\\n]*?(?:an[úu]ncios?|anunsios?|publicidade|ads)\\b', '\\bgastei[^\\S\\r\\n]+' + adMoney + '[^\\S\\r\\n]+(?:no|na|em|on)\\s+(?:insta(?:gram)?|tiktok|face(?:book)?|meta|google|youtube)\\b'),
      units: read('\\b(?:sold|sales)\\s+' + numeric + '\\s*(?:units?|kits?)\\b',
        ...(adDecision ? ['(?<![\\w.,-])' + numeric + '\\s+orders?\\b'] : []),
        '(?<![\\w.,-])' + numeric + '\\s+(?:unidades?|vendidas?)\\b', '\\b(?:unidades?|vendas?)\\s*[:=]?\\s*' + numeric + '(?!\\d|[.,]\\d)(?!\\s*%)',
        numeric + '\\s+(?:units?|kits?)\\s*(?:sold|at|for)\\b', '\\bunits sold\\s*[:=]?\\s*' + numeric,
        '(?<![\\w.,-])' + numeric + '[^\\S\\r\\n]+sold\\b', '\\bvendi\\s+' + numeric + '(?!\\d|[.,]\\d)(?!\\s*%)', '(?<![\\w.,-])' + numeric + '\\s+vendas?\\s+de\\b', '\\bforam\\s+' + numeric + '\\s+vendas?\\b', '\\b(?:fiz|fez)\\s+' + numeric + '\\s*(?:pedidos?|encomendas?|vendas?)\\b', '(?<![\\w.,-])' + numeric + '\\s+(?:pedidos?|encomendas?|unidades?)\\b'),
      price: sale.price,
      refunds: refundAmount != null ? undefined : read('(?<![\\d.,-])' + numeric + '\\s+refunds?\\b',
        '\\brefunds?\\s*(?:are|to|=|:)?\\s*' + numeric + '(?!\\s*%)',
        '(?<![\\d.,-])' + numeric + '\\s+reembolsos?\\b', '\\breembolsos?\\s*[:=]?\\s*' + numeric + '(?!\\s*%)',
        '(?<![\\d.,-])' + numeric + '\\s+devoluc(?:ao|oes)\\b', '\\bdevoluc(?:ao|oes)\\s*[:=]?\\s*' + numeric + '(?!\\s*%)', '(?<![\\d.,-])' + numeric + '\\s+(?:estornos?|chargebacks?)\\b', '\\bestornos?\\s*[:=]?\\s*' + numeric + '(?!\\s*%)'),
      fee: sale.fee,
    };
    const active = state.unitEconomics;
    if (adDecision && inputs.ads != null && inputs.units != null && !active && !state.lastCsv &&
        inputs.price == null && inputs.cost == null) {
      if (currencies.size > 1 || salePeriods(text) || unusedMoney()) {
        return 'HOLD — don’t increase spend. Match the spend and orders to one period and label each amount in the same currency.';
      }
      if (inputs.ads < 0 || !Number.isSafeInteger(inputs.units) || inputs.units <= 0)
        return 'HOLD — don’t increase spend. Use a positive whole order count to calculate ad cost per order.';
      return 'Ad cost: ' + formatMoney(inputs.ads / inputs.units) + '/order. HOLD — don’t increase spend yet. ' +
        'What’s your profit per order before ads? It needs to exceed that acquisition cost for this run to have made money.';
    }
    const csvReference = /\b(?:csv|(?:that|the|this) (?:spreadsheet|export|file))\b/.test(text);
    const csvDecision = state.lastCsv && (csvReference && /\b(?:ads?|kill|scale|decision|tomorrow)\b/.test(text) ||
      adDecision && state.arnoldDecisionSource !== 'manual');
    if (inputs.fee == null && (active || csvDecision || inputs.cost != null && inputs.ads != null)) inputs.fee =
      read('^\\s*' + numeric + '\\s*%[?\\s]*$', '(?:^|[,;])\\s*' + numeric + '\\s*%(?:[.,;!?]|$)');
    const parsed = Object.fromEntries(Object.entries({...inputs, shipping: sale.shipping, fixedFee: sale.fixedFee}).filter(([, value]) => value !== undefined));
    const hasFigures = Object.keys(parsed).length > 0;
    const netOnly = /\bnet revenue\b/.test(text) &&
      !/\b(?:profit\w*|margin|cac|break[ -]even|scale|kill|making money)\b/.test(text);
    if (csvDecision && !hasFigures) return analytics.adDecision(state.lastCsv);
    if (!(netOnly && hasFigures || parsed.cost != null || parsed.ads != null || (active || state.lastCsv) && hasFigures ||
      active && (adDecision || /\b(?:profit\w*|margin|cac|break[ -]even|scale|kill)\b/.test(text)))) return;
    if (!active && !state.lastCsv && parsed.cost == null && parsed.units == null && analytics?.analyze({persona: 'arnold', question})) return;
    const standaloneNet = netOnly && parsed.units != null && parsed.price != null;
    const complete = Object.keys(inputs).every(key => parsed[key] != null);
    const priorCurrency = state.unitEconomicsCurrency;
    const currencyCode = isoCurrency([...currencies][0] || (!(complete || standaloneNet) && priorCurrency));
    if (currencies.size > 1 ||
        priorCurrency && !(complete || standaloneNet) && currencyCode !== priorCurrency) {
      if (!active && !state.lastCsv && Object.keys(parsed).length === 1 && parsed.cost != null) return;
      return 'FIX — I can’t combine different currencies. Restate all figures in one currency.';
    }
    const cents = value => Math.round(value * 100);
    const dollar = value => (value / 100).toLocaleString(currencyCode === 'BRL' ? 'pt-BR' : 'en-US', {style: 'currency', currency: currencyCode});
    const reset = active && (complete || Object.keys(inputs).every(key => active[key] != null) &&
      Object.hasOwn(parsed, 'units') && Object.hasOwn(parsed, 'price') &&
      !/\b(?:same|instead|actually|what if|change|update)\b/.test(text));
    const period = {...salePeriodParts(text), years: [...text.matchAll(
      /\b(?:(?:fy|in|for|year)\s*|(?:q[1-4]|january|february|march|april|may|june|july|august|september|october|november|december)\s+)((?:19|20)\d{2})\b|\b((?:19|20)\d{2})\s+(?:ad spend|ad budget|sales)\b/g
    )].map(match => match[1] || match[2])};
    for (const key of Object.keys(period)) {
      period[key] = [...new Set([...(complete || standaloneNet ? [] : state.unitEconomicsPeriod?.[key] || []), ...period[key]])];
    }
    if (Object.values(period).some(parts => parts.length > 1)) {
      return 'FIX — I can’t combine different reporting periods. Restate all figures for one period.';
    }
    if (unusedMoney()) return unparsedSale();
    if (standaloneNet) {
      const {units, price, refunds = 0, fee = 0} = parsed;
      const gross = units * cents(price);
      const refunded = refundAmount == null ? refunds * cents(price) : cents(refundAmount);
      if ([units, price, refunds, fee, refunded].some(value => !Number.isFinite(value) || value < 0) ||
          !Number.isSafeInteger(units) || !Number.isSafeInteger(refunds) || refunds > units || refunded > gross || fee > 100) {
        return 'FIX — Check the inputs: refunds cannot exceed sales, counts must be non-negative whole numbers, and fees must be 0–100%.';
      }
      const fees = Math.round(gross * fee / 100);
      return 'Net revenue: ' + dollar(gross - refunded - fees) + ' (' + dollar(gross) + ' gross − ' + dollar(fees) +
        ' fees − ' + dollar(refunded) + ' refunds).' + (refundAmount == null && parsed.refunds == null || parsed.fee == null ?
          ' Assumes no unlisted deductions.' : '');
    }
    state.unitEconomicsPeriod = period;
    state.unitEconomicsCurrency = currencyCode;
    const values = state.unitEconomics = {...(!reset && active), ...parsed};
    const missing = Object.keys(inputs).filter(key => values[key] == null && !(batchBeforeAds && key === 'ads'));
    if (!active && !state.lastCsv && Object.keys(parsed).length <= 1 && state.hasExternalPriceContext) return;
    if (missing.length && replyLanguage(text) === 1) return 'AJUSTE — ainda não dá para saber se dá lucro. Faltam: ' +
      missing.map(key => ({cost: 'custo por unidade', ads: 'gasto com anúncios', units: 'unidades vendidas', price: 'preço de venda', refunds: 'número de devoluções (zero se não houve)', fee: 'percentual de taxas (zero se não houve)'})[key]).join(', ') + '.';
    if (missing.length) return 'FIX — I can’t tell whether this makes money yet. I’m missing: ' +
      missing.map(key => ({cost: 'cost per unit', ads: 'ad spend', units: 'units sold', price: 'selling price', refunds: 'refund count (zero if none)', fee: 'fee percentage (zero if none)'})[key]).join(', ') + '.';
    const {cost, ads, units, price, refunds, fee} = values;
    if (!Object.values(values).every(value => Number.isFinite(value) && value >= 0) || !Number.isSafeInteger(units) ||
        !Number.isSafeInteger(refunds) || refunds > units || fee > 100) return 'FIX — Check the inputs: refunds cannot exceed units sold, counts must be whole numbers, and fees must be 0–100%.';
    const pct = (numerator, denominator) => denominator > 0 ? (100 * numerator / denominator).toFixed(2) + '%' : 'n/a';
    const gross = units * cents(price), refunded = refunds * cents(price);
    const fees = Math.round(gross * fee / 100) + units * cents(values.fixedFee ?? 0);
    const shippingTotal = units * cents(values.shipping ?? 0);
    const net = gross - refunded - fees, cogs = units * cents(cost), adSpend = cents(ads);
    if (batchBeforeAds) return 'Total profit before ads: ' + dollar(net - cogs - shippingTotal) +
      ' (' + dollar(gross) + ' sales − ' + dollar(refunded) + ' refunds − ' + dollar(fees) +
      ' fees − ' + dollar(cogs) + ' item cost − ' + dollar(shippingTotal) + ' shipping).';
    if (hasFigures) state.arnoldDecisionSource = 'manual';
    const profit = net - cogs - shippingTotal - adSpend, kept = units - refunds;
    const contribution = cents(price) - cents(cost) - cents(values.shipping ?? 0) - Math.round(cents(price) * fee / 100) - cents(values.fixedFee ?? 0);
    const breakEven = contribution > 0 ? Math.ceil(adSpend / contribution) : null;
    const decision = profit <= 0 ? 'KILL — pause ads; this run did not make money.'
      : 'HOLD — keep the current ad budget. This run does not show the cost of getting more buyers. If you test an increase, cap what you can lose and stop if the new orders don’t pay for it.';
    if (replyLanguage(text) === 1) {
      const decisionPt = profit <= 0 ? 'PARE — pause os anúncios; esta rodada não deu lucro.'
        : 'MANTENHA — não aumente o orçamento atual. Esta rodada não mostra o custo de conquistar compradores adicionais.';
      return [
        profit > 0 ? 'SIM — você lucrou ' + dollar(profit) + ' depois dos anúncios.' : 'NÃO — o lucro líquido depois dos anúncios foi ' + dollar(profit) + '.',
        'Receita bruta: ' + dollar(gross) + ' (' + units + ' × ' + dollar(cents(price)) + ').',
        'Reembolsos: ' + dollar(refunded) + ' (' + refunds + ' · ' + pct(refunds, units) + '). Taxas: ' + dollar(fees) + ' (' + fee + '% do bruto).',
        'Receita líquida: ' + dollar(net) + '. Custo dos produtos: ' + dollar(cogs) + (shippingTotal ? '. Frete: ' + dollar(shippingTotal) : '') + '. Gasto com anúncios: ' + dollar(adSpend) + '. Lucro líquido: ' + dollar(profit) + '.',
        'Margem líquida: ' + pct(profit, gross) + ' do bruto (' + pct(profit, net) + ' da receita líquida).',
        'CAC: ' + (kept > 0 ? dollar(adSpend / kept) : 'n/a') + ' por venda líquida; ' + (units > 0 ? dollar(adSpend / units) : 'n/a') + ' por venda bruta.',
        'Contribuição por unidade: ' + dollar(contribution) + '. Ponto de equilíbrio: ' + (breakEven == null ? 'fora de alcance com esta contribuição' :
          breakEven + ' unidades líquidas (' + dollar(breakEven * cents(price)) + ' em vendas antes das taxas, sem novas devoluções)') + '.',
        'O custo inclui unidades reembolsadas; cada venda conta como um cliente adquirido.', decisionPt,
      ].join('\n');
    }
    return [
      profit > 0 ? 'YES — you made ' + dollar(profit) + ' after ads.' : 'NO — net profit after ads was ' + dollar(profit) + '.',
      'Gross revenue: ' + dollar(gross) + ' (' + units + ' × ' + dollar(cents(price)) + ').',
      'Refunds: ' + dollar(refunded) + ' (' + refunds + ' · ' + pct(refunds, units) + '). Fees: ' + dollar(fees) + ' (' + fee + '% of gross).',
      'Net revenue: ' + dollar(net) + '. Product cost: ' + dollar(cogs) + (shippingTotal ? '. Shipping: ' + dollar(shippingTotal) : '') + '. Ad spend: ' + dollar(adSpend) + '. Net profit: ' + dollar(profit) + '.',
      'Net margin: ' + pct(profit, gross) + ' of gross (' + pct(profit, net) + ' of net revenue).',
      'Ad cost per buyer: ' + (kept > 0 ? dollar(adSpend / kept) : 'n/a') + ' after refunds; ' + (units > 0 ? dollar(adSpend / units) : 'n/a') + ' before refunds.',
      'Profit per sale before ads: ' + dollar(contribution) + '. Sales needed to cover costs: ' + (breakEven == null ? 'none will cover costs at this price' :
        breakEven + ' (' + dollar(breakEven * cents(price)) + ' in sales before fees, assuming no additional returns)') + '.',
      'Product cost includes refunded items. Each sale counts as one buyer.', decision,
    ].join('\n');
  }

  const copyIntent = /\b(?:linkedin|captions?|headlines?|hooks?|\d{1,2}\s*(?:am|pm) post|tomorrow.s post|ready.to.post|(?:write|draft|rewrite|fix|actual) (?:\w+ ){0,4}post|post\b.{0,40}\bfix it|posts?\b|launch plan|marketing plan|ad copy|campaign|one-week|7-day|7 day|plan\b|plano\b|campanha\b|an[úu]ncio\b|crie\b|escrev[ae]\b|escreva\b)\b/i;
  const copyChallenge = /\b(?:actually reading|same startup advice|canned|didn.t write|did not write|not what i asked)\b/i;

  const weekday = /(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/i.source;
  const weekdayWord = new RegExp('\\b' + weekday + '\\b', 'i');

  function copyFacts(question) {
    const brand = /([\p{Lu}][\p{L}\d’'-]*(?:\s+(?:[\p{Lu}][\p{L}\d’'-]*|del|de|da|do)){0,5})(?=\s|[,.!?—–:]|$)/u.source;
    const explicitBrand = question.match(new RegExp(/\b(?:[Ww]ork at|[Rr]un|[Oo]wn|[Ff]ounded|[Ww]e are|[Ii]['’]m with|[Ff]rom|[Cc]alled|[Nn]amed)\s+/.source + brand, 'u'))?.[1];
    const forBrand = question.match(new RegExp(/\b[Ff]or\s+/.source + brand, 'u'))?.[1];
    const subject = explicitBrand || forBrand;
    const opening = question.match(/\b(?:post|caption|announcement|copy)\b[^.!?\n]{0,45}?\b(?:about|for|announcing)\s+([^.!?\n]+?\b(?:opening|open house|grand reopening)\b[^.!?\n]*)/i)?.[1]
      || question.match(/\b(?:post|caption|announcement)\b[^.!?\n]{0,24}?\b(?:about|for|announcing)\s+([^.!?\n]+?\b(?:opens?|reopens?)\b[^.!?\n]*)/i)?.[1];
    const formatNoun = /^(?:linkedin|instagram|tiktok|youtube|twitter)?\s*(?:launch\s+|marketing\s+)?(?:posts?|captions?|tweets?|threads?|emails?|scripts?|reels?|videos?|headlines?|hooks?|plans?|planos?|ad copy|copy)$/i;
    const unformat = value => value && formatNoun.test(value.trim()) ? undefined : value;
    const solar = question.match(/\bsolar\s*(?:panels?|kits?|installations?)\b/i)?.[0];
    const launch = unformat(question.match(/\b(?:for (?:our |the )?|launching (?:our |the )?|our )([^,.!?\n]{2,75}?)\s+(?:launch|release|rollout)\b/i)?.[1]);
    const described = question.match(/\b(?:(?:we|i) (?:sell|make|build)|our product is)\s+([^,.!?\n]{2,75}?)(?=\s+(?:in|for|at)\b|[,.!?\n]|$)/i)?.[1];
    const aboutTopic = copyIntent.test(question) && question.match(/\bpost\s+about\s+(?:(?:our|my|the)\s+)?([^,.!?\n]{2,75}?)(?=\s+(?:in|for|from|with|plus|com)\b|[,.!?\n]|$)/i)?.[1];
    const clientTopic = copyIntent.test(question) && question.match(/\bpost\s+for\s+(?:another|a\s+(?:new|different))\s+client\s*(?:about|,)\s*([^,.!?\n]{2,75}?)(?=\s+(?:in|for|from|with|plus|com)\b|[,.!?\n]|$)/i)?.[1];
    const brief = aboutTopic || clientTopic || unformat((copyIntent.test(question) || creativeBrief.test(question)) && question.match(/\b(?:post\s+(?:about|for)|creative brief\s+about|launch(?:ing)?(?!\s+(?:post|plan)\b)|for)\s+(?:(?:our|my|the)\s+)?([^,.!?\n]{2,75}?)(?=\s+(?:in|for|from|with|plus|com)\b|[,.!?\n]|$)/i)?.[1]);
    const appositive = forBrand && question.match(new RegExp('\\bfor\\s+' + forBrand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      + '\\s*,\\s*(?:an?|the)\\s+([^,!?\\n]{3,75}?)(?=\\s+for\\s|[,!?\\n]|\\.(?!\\d)|$)', 'i'))?.[1]
      ?.replace(/^(?:[€$£][\d.,]+(?:\/[\p{L}]+)?[\p{L}\d’'/+-]*\s+)+/iu, '');
    const ranRaw = question.match(/\b(?:i (?:run|own|have)|we (?:run|own)|sou|tenho|eu tenho|tengo)\s+(?:a|an|uma?|the)?\s*([^,.!?\n]{2,60}?)(?=\s+(?:in|en|con|com|with|for|para|no|na|em)\b|[,.!?\n]|$)/i)?.[1]
      ?.replace(/^(?:small|little|local|new|us|dtc|online|one-person|brazilian|portuguese|pequeña|pequena|pequeno|nueva|nova)\s+/i, '')
      .replace(/^(?:small|little|local|new|us|dtc|online|one-person)\s+/i, '');
    const ran = ranRaw && ranRaw.toLowerCase() !== (subject || '').toLowerCase() && !/^(?:a|an|the)?\s*(?:small|little|local|new)?\s*brand\b/i.test(ranRaw) ? ranRaw : undefined;
    const sold = unformat(question.match(/\b(?:vender|vendo|vendas? de|comercializar|sell(?:ing)?)\s+([^,.!?\n]{2,60}?)(?=\s+(?:no|na|em|com|para|por|in|with|for)\b|[,.!?\n]|$)/i)?.[1]);
    const mine = unformat(question.match(/\b(?:meu|minha|mi|my)\s+([^,.!?\n]{2,60}?)(?=\s+(?:no|na|em|com|para|en|with|plus|in|for)\b|[,.!?\n]|$)/i)?.[1]
      ?.replace(/^(?:loja de|tienda de)\s+/i, ''));
    const correctedProduct = (question.match(/\b(?:product|produto|offer|oferta)\s+(?:is|é|e)\s+(?:now\s+|agora\s+)?([^,.!?\n]{2,60}?)(?=[,.!?\n]|$)/i)?.[1]
      || question.match(/\b(?:change|update|correct|muda|mude|corrige|corrija|atualiza)\s+(?:the\s+|o\s+|a\s+)?(?:product|produto|offer|oferta)\s*(?:to|para)\s+([^,.!?\n]{2,60}?)(?=[,.!?\n]|$)/i)?.[1])
      ?.replace(/\s+(?:now|agora)$/i, '');
    const product = solar || correctedProduct || launch || described || appositive || ran || sold || mine || (brief && brief !== forBrand ? brief : undefined);
    const moneyToken = '(?:(?:R\\$|US\\$|\\$|€|£)\\s*[\\d.,]+|[\\d.,]+\\s*(?:€|£|R\\$|reais|euros?|d[oó]lares))(?:\\s*(?:\\/\\s*(?:month|mo|mês|mes)|per month|por mês|por mes|\\/mo))?';
    const stripKeyword = value => value?.replace(/^(?:budget|orçamento|orcamento|cap|test(?:ing)? budget|teto)\s*(?:of|de)?\s*/i, '')
      .replace(/\s*(?:(?:test(?:ing)?\s+)?budget|orçamento|orcamento|cap)$/i, '');
    let budget = stripKeyword(question.match(new RegExp('(?:budget|orçamento|orcamento|cap|test(?:ing)? budget|teto)\\s*(?:of|de)?\\s*' + moneyToken, 'i'))?.[0])
      || stripKeyword(question.match(new RegExp(moneyToken + '\\s*(?:(?:test(?:ing)?\\s+)?budget|orçamento|orcamento|cap|per month|por mês|por mes)', 'i'))?.[0])
      || question.match(new RegExp(moneyToken + '(?=\\s*(?:para test(?:ar|e)|to test|for testing|to promote|for promoting|to advertise)\\b)', 'i'))?.[0]
      || question.match(new RegExp(moneyToken + '(?=\\s*(?:\\/\\s*(?:month|mo|mês|mes)|per month|por mês|por mes|\\/mo)\\b)', 'i'))?.[0];
    const location = (product || subject) && (question.match(/\b(?:in|em)\s+((?!our\b|the\b|a\b|an\b|uma\b|meu\b|minha\b|hype\b)[\p{L}’'-]+(?:\s+[\p{Lu}][\p{L}’'-]*){0,2})(?=[,;:.!?\n]|\s|$)/u)
      || question.match(/\b(?:no|na)\s+((?!our\b|the\b|a\b|an\b|uma\b|meu\b|minha\b)[\p{Lu}][\p{L}’'-]*(?:\s+[\p{Lu}][\p{L}’'-]*){0,2})(?=[,;:.!?\n]|\s|$)/u))?.[1];
    const priceMatch = question.match(/(?:R\$|US\$|\$|€|£)\s*[\d.,]+(?:\s*\/\s*(?:month|mo|mês|mes|unit|unidade|kit))?(?![\d.,])/i)
      || question.match(/[\d.,]+\s*(?:€|£|R\$|reais|euros?)(?:\s*\/\s*(?:month|mo|mês|mes))?(?![\d.,])/i);
    const budgetNear = /budget|orçamento|orcamento|cap|teto|test spend|ad spend/i.test(
      question.slice(Math.max(0, (priceMatch?.index || 0) - 30), (priceMatch?.index || 0) + (priceMatch?.[0]?.length || 0) + 20));
    const unitPrice = priceMatch && !budgetNear && priceMatch[0].trim().replace(/[,.\s]+$/, '') !== budget
      ? priceMatch[0].trim().replace(/[,.\s]+$/, '') : undefined;
    const audience = product && question.match(new RegExp(product.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+for\\s+(?!another client\\b|a new client\\b)([^,.!?\\n]{3,40}?)(?=[,.!?\\n]|$)', 'i'))?.[1]
      || question.match(/\b(?:for|para)\s+((?:remote|night[- ]shift|young|busy|first[- ]time|local|freelance|indie|solo|small|gamers?|students?|nurses?|workers?|creators?)[^,.!?\n]{0,37}?)(?=[,.!?\n]|$)/i)?.[1];
    let finalProduct = product, finalCity = location && !weekdayWord.test(location) ? location[0].toUpperCase() + location.slice(1) : undefined;
    if (/^(?:another|different|a new)\s+(?:client|account)$/i.test(finalProduct || '')) finalProduct = undefined;
    if (!finalCity && finalProduct && !(finalProduct === brief && wantsHookSet(question))) {
      const split = finalProduct.match(/^([\p{Lu}][\p{L}’'-]{2,})\s+(\p{Ll}[^\n]*)$/u);
      if (split && !weekdayWord.test(split[1])) { finalCity = split[1]; finalProduct = split[2]; }
    }
    const priceKeyword = /pre[çc]o|price|pricing|charging|cost|venda/i.test(question);
    const planContext = /plans?\b|planos?\b|lançamento|campaign|campanha/i.test(question);
    const cleanMoney = value => value?.replace(/[,.\s]+$/, '');
    budget = cleanMoney(budget);
    return {name: subject && !/^(?:LinkedIn|Instagram|YouTube|Your Project)$/i.test(subject) ? subject : undefined,
      opening: opening?.replace(/,\s*(?:keep|make|write|include|use|no)\b.*$/i, '').trim(),
      city: finalCity,
      price: priceKeyword || !planContext ? unitPrice : undefined,
      budget: budget || (planContext && !priceKeyword ? unitPrice : undefined),
      audience,
      product: finalProduct?.replace(/^solarpanels?/i, 'solar panels')};
  }

  function businessFacts(note) {
    return typeof note === 'string' ? Object.fromEntries(Object.entries(copyFacts(note.slice(0, 4000)))
      .filter(([, value]) => value != null && value !== '')) : {};
  }

  function clearBusinessFacts(state, previous) {
    if (!state?.copyFacts || (!state.businessCopyFacts && previous === undefined)) return;
    const derived = state.businessCopyFacts ?? businessFacts(previous);
    if (!state.businessCopyFacts && derived.type && !derived.product) derived.product = derived.type;
    for (const [key, value] of Object.entries(derived)) {
      if (state.copyFacts[key] === value) delete state.copyFacts[key];
    }
    state.businessCopyFacts = {};
  }

  function localCampaignDraft(question, state) {
    const day = weekday;
    const dateChange = question.match(new RegExp('^\\s*(?:change|move|update|replace)\\s+(' + day + ')\\s+(?:to|with)\\s+(' + day + ')\\b', 'i'));
    if (dateChange && state.scheduledCopy && state.scheduledCopy.day.toLowerCase() === dateChange[1].toLowerCase()) {
      const replacement = dateChange[2][0].toUpperCase() + dateChange[2].slice(1).toLowerCase();
      const body = state.scheduledCopy.body.replace(new RegExp('\\b' + day + '\\b', 'i'), replacement);
      state.scheduledCopy = {day: replacement, body};
      return body;
    }
    const scheduled = question.match(new RegExp('\\b(?:write|draft)\\s+(?:a\\s+)?(?:one[- ]sentence|single[- ]sentence)\\s+(?:follow[- ]up|announcement|post)\\s+(?:saying|that)\\s+([^.!?\\n]*?\\b(' + day + ')\\b[^.!?\\n]*)', 'i'));
    if (scheduled) {
      const body = scheduled[1][0].toUpperCase() + scheduled[1].slice(1).trimEnd() + '.';
      state.scheduledCopy = {day: scheduled[2], body};
      return body;
    }
    const promo = question.match(/\b(?:to promote|for promoting|to advertise)\s+(?:(?:an?|the|our|my)\s+)?([^.!?;\n]+)/i)?.[1]
      ?.replace(/(?:,\s*|\s+)(?:with|on|using)\s+(?=[^.!?;\n]*\b(?:budget|cap|spend)\b)[^.!?;\n]+$/i, '').trim();
    const posts = question.match(/\b(?:write|draft|give (?:me|us))\s+(two|[2-9])\s+(?:\w+\s+){0,2}posts?\b/i)?.[1];
    if (promo && posts && /\bwindow sign\b/i.test(question)) {
      const subject = promo[0].toUpperCase() + promo.slice(1);
      const drafts = [
        'Come meet your neighborhood ' + promo.replace(/^(?:local|neighborhood)\s+/i, '') + '. Drop by and take a look around!',
        'Next time you’re in the neighborhood, give your ' + promo + ' a visit — we’d love to see you.',
        'Have you been in yet? Come see what’s at your ' + promo + '.',
      ];
      const count = posts.toLowerCase() === 'two' ? 2 : Number(posts);
      if (count <= drafts.length) return [...drafts.slice(0, count).map((draft, i) => 'Post ' + (i + 1) + '\n' + draft),
        'Window sign\n' + subject + '\nCome on in!'].join('\n\n');
    }
    const opening = question.match(/\b(?:we(?:['’]re| are)|i(?:['’]m| am))\s+(opening|launching|reopening)\s+([^\n]+?)[.!?]\s*(?:draft|write|create)\b[^.!?\n]*\b(?:announcement|caption|post)\b/i);
    if (opening) return 'We’re ' + opening[1].toLowerCase() + ' ' + opening[2].trim() + ' — come by and say hello!';
    const caption = question.match(/\b(?:write|draft|create)\s+(?:a\s+)?(?:short\s+)?(?:(?:instagram|facebook|linkedin)\s+)?caption\s+(?:for|about)\s+(?:my|our|the)\s+([^\n]+)/i)?.[1]
      ?.split(/[.!?]\s+(?=(?:keep|make|write|please|use|include)\b)/i)[0].trim().replace(/[.!?]+$/, '');
    if (caption && /\b(?:pop[- ]up|opening|market|launch|fair|show|event|sale)\b/i.test(caption)) {
      const [subject, ...details] = caption.split(/,\s*/);
      return subject[0].toUpperCase() + subject.slice(1).trimEnd() + (details.length ? ' — ' + details.join(', ') : '') + '.';
    }
  }

  const countedHooks = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:different\s+)?(?:(?:tiktok|(?:instagram|facebook)(?:\s+reels?)?|youtube(?:\s+shorts?)?|linkedin|pinterest|snapchat|threads|twitter|x|reels?|shorts?)\s+)?hooks?\b/i;
  const creativeBrief = /\bcreative briefs?\b/i;
  const wantsHookSet = question => countedHooks.test(question) || creativeBrief.test(question) && /\bhooks?\b/i.test(question);

  function buildLocalAnswer({persona, question, items, context = {}, state = {}, history = [], locale, businessContext, onOfflineFallback, isCorrection}) {
    clearBusinessFacts(state);
    const noteFacts = businessFacts(businessContext);
    const text = fold(question);
    if (persona === 'arnold') {
      if (asksWhatCountsAsCash(question)) {
        return 'Keep those separate: paper profit can include sales you haven’t been paid for. Use only cash already available to decide what you can pay today. Check the bank balance before committing to a new bill.';
      }
      const docFacts = items?.length ? sources(items.filter(item => !item.sample)).facts : {};
      if (docFacts?.price || items?.some(item => /(?:retail|selling|unit)?\s*price\s*[:=]/i.test(item?.text || '') || /pre[çc]o\s*(?:de venda)?\s*[:=]/i.test(item?.text || ''))) {
        state.hasExternalPriceContext = true;
      }
      return unitEconomics(question, state, onOfflineFallback, isCorrection);
    }
    if (persona === 'alan') {
      if (/\b(?:(?:marketing|launch|release|promotion|content|social media) plan|(?:plano|plan) de (?:marketing|lancamento|lanzamiento|promocao|promocion)|(?:7|seven)[ -]day\b[^.!?\n]{0,45}\b(?:marketing|promotion|promote|posts?|content|campaign)|(?:marketing|promotion|promote|posts?|content|campaign)\b[^.!?\n]{0,45}\b(?:7|seven)[ -]day)\b/.test(text)) {
        const {lang} = buyerLanguage(text, locale);
        return lang === 2 ? 'Carlos puede ayudarte con el plan de difusión. Yo puedo revisar el audio del lanzamiento.'
          : lang ? 'O Carlos pode ajudar com o plano de divulgação. Posso rever o áudio do lançamento.'
            : 'Carlos can help with the release marketing plan. I can check the release audio.';
      }
      if (/\b(?:releasing|putting out|dropping)\s+(?:(?:one|a|my|our)\s+)?single\b/.test(text) && /\bwhat should (?:i|we) do\b/.test(text)) {
        return 'Finish one release master for the single and keep the stinger separate. Check the full song against a level-matched reference, then export a stereo WAV at the project sample rate.';
      }
      return narrowMixReply(text, state);
    }
    if (persona !== 'carlos') return;
    const language = buyerLanguage(text, locale);
    if (/\b(?:testimonials?|customer quotes?|buyer quotes?)\b/.test(text) &&
        /\b(?:write|draft|make|create|invent|add|include|give|fake|generate|provide|come up with)\b/.test(text)) {
      return 'What did the customer actually say? Share their approved wording and I’ll work it into the copy without inventing a quote.';
    }
    const campaign = localCampaignDraft(question, state);
    if (campaign) return campaign;
    if (/\b(?:post|caption|announcement)\b/i.test(question) && weekdayWord.test(question) && !copyFacts(question).opening)
      return 'Connect to the internet for custom posts.';
    const copyish = copyIntent.test(question) || copyChallenge.test(question) || creativeBrief.test(question);
    const currentFacts = Object.fromEntries(Object.entries(copyFacts(question)).filter(([, value]) => value));
    const draftRequest = text.split(/(?<=[.!?])\s+|\n/).find(part => /\b(?:write|draft|create|compose)\b/.test(part));
    if (draftRequest && (/\b(?:flyers?|blurbs?|signs?)\b/.test(draftRequest) ||
          /\bannouncements?\b/.test(draftRequest) && !currentFacts.opening ||
          !copyish && !personaActions.carlos.offer[0].test(draftRequest))) return 'Connect to the internet for custom posts.';
    const lastBot = [...history].reverse().find(turn => turn.role === 'bot' || turn.role === 'assistant')?.text || '';
    const answeringTopic = /What are we announcing|What(?:’|')s the one thing/.test(lastBot)
      && !copyish && question.trim().length <= 100 && !/[?？]/.test(question);
    if (answeringTopic && !currentFacts.product) {
      const place = question.trim().match(/\b(?:in|em)\s+([\p{Lu}][\p{L}’'-]+(?:\s+[\p{Lu}][\p{L}’'-]+){0,2})(?=[,.!?\n]|$)/u);
      if (place) currentFacts.city ||= place[1];
      currentFacts.product = (place ? question.trim().slice(0, place.index) : question.trim()).replace(/[,.!\s]+$/g, '');
    }
    const moneyOnly = /^\s*(?:(?:agora|now|na verdade|actually)\s+)?(?:(?:R\$|US\$|\$|€|£)\s*[\d.,]+|[\d.,]+\s*(?:€|£|R\$|reais|euros?|d[oó]lares|dollars?))(?:\s*\/\s*[\p{L}]+)?\s*[.!?]?$/iu.test(question);
    const correctionLanguage = /\b(?:price|pre[çc]o|pricing|budget|or[çc]amento|correct\w*|actually|instead|na verdade|corrig\w*|atualiz\w*|mud\w*|change\w*)\b/i.test(question)
      || /^(?:agora|now)\s+(?:vendo|vender|selling|sell)\b/i.test(question);
    const moneyCorrection = (currentFacts.price || currentFacts.budget)
      && !currentFacts.product && !currentFacts.name && !currentFacts.city && !currentFacts.audience && moneyOnly;
    const briefStatement = !/[?？]/.test(question) && (currentFacts.name
      || /\b(?:i|we)\s+(?:run|own|sell|make|build)\b|\bour product is\b|\b(?:my|meu|minha)\s+\p{L}/iu.test(question));
    const factCorrection = Object.keys(currentFacts).length && (correctionLanguage || moneyCorrection || briefStatement || answeringTopic);
    const revisionRequest = state.copyWritten && !/^\s*(?:should|what|how|when|where|why|can i|could i)\b/i.test(question)
      && /(?:\bthat sounds\b|\b(?:rewrite it|try again|make it|give me the actual|less corporate|more human|another (?:version|draft))\b|^again[.!?]?$)/i.test(question);
    if (/\?{3,}/.test(question) && !/\b(?:could|please|can you|write|draft|make|should|how|what|why|where)\b/.test(text)) {
      const remembered = state.copyFacts;
      return remembered?.city ? 'I’m not sure what you want me to do with that. Do you want the 9am ' + remembered.city + ' post, or something else?'
        : 'I’m not sure what you want me to do with that. What would you like me to write or decide?';
    }
    if (!copyish && !factCorrection && !revisionRequest) return;
    const docFacts = sources(items?.filter(item => !item.sample)).facts;
    const baseFacts = {...docFacts, ...context.facts, ...(context.name && {name: context.name})};
    if (/^your (?:project|company|artist|youtube channel)$/i.test(baseFacts.name || '')) delete baseFacts.name;
    const rememberedFacts = state.copyFacts || {};
    const facts = {...noteFacts, ...baseFacts, ...rememberedFacts};
    if (/^your (?:project|company|artist|youtube channel)$/i.test(facts.name || '')) delete facts.name;
    if (!Object.hasOwn(state, 'copyFacts')) {
      for (const input of history.filter(turn => turn.role === 'user').map(turn => turn.text)) {
        Object.assign(facts, Object.fromEntries(Object.entries(copyFacts(input)).filter(([, value]) => value)));
      }
    }
    const factValue = value => String(value).toLowerCase();
    const noteProduct = noteFacts.product || noteFacts.type;
    const draftProduct = facts.product || facts.type;
    if (noteFacts.price && noteProduct && draftProduct && factValue(noteProduct) !== factValue(draftProduct) &&
        !Object.hasOwn(baseFacts, 'price') && !Object.hasOwn(rememberedFacts, 'price')) delete facts.price;
    const sameFact = key => currentFacts[key] && facts[key] && factValue(currentFacts[key]) === factValue(facts[key]);
    const differentFact = key => currentFacts[key] && facts[key] && factValue(currentFacts[key]) !== factValue(facts[key]);
    const clearFact = key => {
      if (!Object.hasOwn(baseFacts, key) && !Object.hasOwn(currentFacts, key)) delete facts[key];
    };
    const moneyCurrency = value => /R\$|reais/i.test(value) ? 'BRL'
      : /€|euros?/i.test(value) ? 'EUR'
        : /£/.test(value) ? 'GBP'
          : /\$|d[oó]lares|dollars?/i.test(value) ? 'USD' : undefined;
    const moneyShift = [currentFacts.price, currentFacts.budget].filter(Boolean)
      .some(current => [facts.price, facts.budget].filter(Boolean)
        .some(remembered => moneyCurrency(current) && moneyCurrency(remembered) && moneyCurrency(current) !== moneyCurrency(remembered)));
    const explicitIdentity = /\b(?:work at|run|own|founded|we are|i['’]m with|from|called|named|sou|tenho|eu tenho|tengo)\b/i.test(question);
    const referencesBrief = /\b(?:our|my|this|that|same|it|nosso|nossa|meu|minha)\b/i.test(question);
    const firstNamedBrief = currentFacts.name && !facts.name && (facts.product || facts.price || facts.budget || facts.audience)
      && copyish && !explicitIdentity && !referencesBrief;
    const productMarketShift = differentFact('product') && currentFacts.city && !sameFact('city') && !sameFact('name');
    const anotherClient = /\bfor\s+(?:another|different|(?:a\s+)?new)\s+(?:client|account)\b|\bpara\s+(?:outro|outra|(?:um|uma)\s+nov[oa])\s+(?:cliente|conta)\b/i.test(question);
    const moneyBackedShift = moneyShift && !sameFact('name')
      && ((currentFacts.product && !sameFact('product')) || (currentFacts.city && !sameFact('city')));
    const newBusiness = differentFact('name') || firstNamedBrief || anotherClient || moneyBackedShift || productMarketShift;
    const newProduct = differentFact('product');
    const newMarket = differentFact('city') && (currentFacts.product || currentFacts.name || currentFacts.budget);
    const newBudget = differentFact('budget') && (currentFacts.product || currentFacts.name || currentFacts.city
      || /\b(?:new|another|different|separate|outro|outra|novo|nova)\b/i.test(question));
    if (newBusiness) {
      for (const key of ['name', 'city', 'product', 'price', 'budget', 'audience']) clearFact(key);
    } else {
      if (newProduct) for (const key of ['product', 'price', 'budget', 'audience']) clearFact(key);
      if (newMarket) {
        for (const key of ['city', 'price', 'budget', 'audience']) clearFact(key);
        if (!sameFact('product')) clearFact('product');
      }
      if (newBudget) {
        clearFact('budget');
        clearFact('price');
      }
    }
    Object.assign(facts, currentFacts);
    for (const [key, value] of Object.entries(facts)) if (!value) delete facts[key];
    const noteDerived = Object.fromEntries(Object.entries(noteFacts).filter(([key, value]) =>
      facts[key] === value && !Object.hasOwn(baseFacts, key) && !Object.hasOwn(rememberedFacts, key) && !Object.hasOwn(currentFacts, key)));
    state.businessCopyFacts = noteDerived;
    state.copyFacts = facts;
    const revision = revisionRequest;
    if (!copyish && !revision && !answeringTopic) return;
    if (!facts.product && facts.type) {
      facts.product = facts.type;
      if (noteDerived.type) noteDerived.product = facts.product;
    }
    const {name, city, product, audience} = facts;
    const winner = state.lastCsv?.winner;
    if (facts.opening && (currentFacts.opening || revision) && !creativeBrief.test(question)) {
      state.copyWritten = true;
      state.copyKind = 'post';
      delete state.copyPending;
      const subject = facts.opening;
      return (/\b(?:opens?|reopens?)\b/i.test(subject)
        ? subject[0].toUpperCase() + subject.slice(1)
        : 'Come celebrate ' + subject.replace(/^[Oo]ur\b/, 'our')) + '. We’d love to see you there!';
    }
    if (creativeBrief.test(question) || wantsHookSet(question)) {
      const hookCount = question.match(countedHooks)?.[1];
      const needsBrief = creativeBrief.test(question);
      const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
      const count = hookCount ? Number(hookCount) || words.indexOf(hookCount.toLowerCase()) + 1 : wantsHookSet(question) ? 1 : 0;
      if (count > 50) return 'I can write up to 50 hooks in one reply. How many would you like?';
      const subject = product || name || winner?.title || 'this offer';
      const buyer = audience || 'people already looking for ' + subject;
      const topics = [subject, ...(facts.benefit ? [facts.benefit] : []), ...[
        'where to start', 'your daily routine', 'the time it takes', 'what you use now', 'the results you want',
        'the easiest place to start', 'what other buyers ask'
      ]];
      const angles = [
        topic => 'Curious about ' + subject + '? Let’s start with ' + topic + '.',
        topic => 'Thinking about ' + subject + '? Here’s what to know about ' + topic + '.',
        topic => 'Let’s look at ' + subject + ' and talk about ' + topic + '.'
      ];
      const isLaunch = /\b(?:drop|launch|release|rollout)\b/i.test(subject);
      const isFood = /\b(?:tacos?|pizza|burgers?|brunch|dinner|lunch|breakfast)\b/i.test(subject);
      const openings = isLaunch ? [
        'Let’s take a look at what’s in ' + subject + '.',
        'Curious what’s in ' + subject + '? Let’s take a look.',
        'Planning to check out ' + subject + '? Here’s where to start.',
        'Here’s one detail to look for in ' + subject + '.',
        'What caught your eye in ' + subject + '?'
      ] : isFood ? [
        'Hungry? Check out our ' + subject + '.',
        'Here’s a close-up of our ' + subject + '.',
        'Need a bite? Take a look at our ' + subject + '.',
        'Who would you bring along for our ' + subject + '?'
      ] : [
        'Curious about ' + subject + '? Here’s a closer look.',
        'Here’s what to know before you try ' + subject + '.',
        'Is ' + subject + ' right for you? Let’s take a look.',
        'Not sure where to begin with ' + subject + '? Start here.'
      ];
      const hooks = Array.from({length: count}, (_, i) => {
        if (i < openings.length) return (i + 1) + '. ' + openings[i];
        const j = i - openings.length;
        const topic = topics[Math.floor(j / angles.length) % topics.length];
        const hook = angles[j % angles.length](topic);
        return (i + 1) + '. ' + hook + (j < topics.length * angles.length ? '' : ' What would you like to see next?');
      });
      const brief = needsBrief ? [
        'Creative brief: ' + subject,
        'Goal: ' + (isFood && !audience ? 'Get hungry viewers to come in or place an order.' : 'Get ' + buyer + ' to take a closer look.'),
        'Message: ' + (facts.benefit || (isLaunch
          ? 'Give a sneak peek at ' + subject + ' and tell viewers where to find it.'
          : isFood ? 'Show what comes with the ' + subject + ' and tell viewers when and where to order.'
            : 'Show what ' + subject + ' looks like in use and who it’s for.')),
        'Proof: ' + (facts.proof || (isFood ? 'Film the actual dish being served.' : 'Show one real example in a short demo.')),
        isFood ? 'Next step: Invite viewers to stop by or order.'
          : 'Next step: Invite viewers to see or try it.' + (count > 1 ? ' Compare sales or signups across the hooks.' : '')
      ].join('\n') : '';
      state.copyWritten = true;
      state.copyKind = 'post';
      delete state.copyPending;
      return [hooks.length && ['Hooks', ...hooks].join('\n'), brief].filter(Boolean).join('\n\n');
    }
    if (!product && !winner && !name) {
      state.copyClarification = !state.copyClarification;
      state.copyPending = /\b(?:planos?|plans?|one-week|7-day|7 day|launch plan|marketing plan|plano de marketing|marketing campaign plan)\b/i.test(question) ? 'plan'
        : /\b(?:hook|headline)\b/i.test(question) && !/\b(?:post|caption|linkedin|script)\b/i.test(question) ? 'headline' : 'post';
      return state.copyClarification ? 'What are we announcing, and who should see it? Give me the product or brand name and I’ll write the post.'
        : 'What’s the one thing readers should try or learn about? Give me its name and I’ll turn that into a post.';
    }
    const solar = /\bsolar\b/i.test(product || '');
    const winnerCity = winner?.title.match(/\bin ([\p{Lu}][\p{L}’'-]+)(?=\s|[,.!?]|$)/u)?.[1];
    const place = city || winnerCity ? ' in ' + (winnerCity || city) : '';
    const team = name ? 'At ' + name + ', we' : 'We';
    const pendingKind = state.copyPending;
    const planAsked = /\b(?:planos?|plans?|one-week|7-day|7 day|launch plan|marketing plan|plano de marketing|marketing campaign plan)\b/i.test(question)
      || /\b(?:build|create|make|crie|criar|monte|montar|haz|crea)\b\s+(?:me\s+)?(?:a\s+|uma\s+|un\s+)?(?:full\s+|complete\s+)?(?:marketing\s+)?campa(?:ign|nha|ña)\b/i.test(question)
      || /\bcampa(?:ign|nha|ña)\s+plan\b/i.test(question)
      || (revision && state.copyKind === 'plan' && !/\b(?:post|linkedin|headline|hook|caption|script)\b[^.!?\n]*\b(?:instead|in place|as a replacement)\b|\b(?:instead|in place|as a replacement)\b[^.!?\n]*\b(?:post|linkedin|headline|hook|caption|script)\b/i.test(question))
      || (answeringTopic && pendingKind === 'plan');
    if (planAsked) {
      const what = product || name || (language.lang ? 'a tua loja' : 'your offer');
      const cost = facts.budget ? (language.lang === 2 ? ' dentro de ' + facts.budget : language.lang ? ' dentro dos ' + facts.budget : ' inside the ' + facts.budget + ' cap') : '';
      const wherePlan = language.lang ? (city ? 'a ' + city : 'a tua zona') : city || 'your area';
      state.copyWritten = true;
      state.copyKind = 'plan';
      delete state.copyPending;
      if (language.lang === 1 || language.lang === 3 || language.language?.startsWith?.('pt')) {
        const moneyText = /R\$|reais\b|€|euros?\b/i.test(question) ? question : [facts.price, facts.budget, question].join(' ');
        const br = (/\bbrasil\b/i.test(question) || /^brasil$/i.test(facts.city || '')) && !/€|euros?\b/i.test(question)
          || /R\$|reais\b/i.test(moneyText) && !/€/.test(moneyText);
        const centavo = br ? 'um real' : /€|euros?\b/i.test(moneyText) ? 'um euro' : 'um dólar';
        const lines = br ? [
          'Plano de 7 dias para ' + what + cost + ':',
          '1. Hoje — escolha UMA oferta' + (facts.price ? ' por ' + facts.price : '') + ' e escreva numa frase. Pergunte a 5 compradores reais ' + (city ? (/^brasil$/i.test(city) ? 'no Brasil' : 'em ' + city) : 'na sua região') + ' se pagariam; conte os sims, não os elogios.',
          '2. Dia 2 — publique o primeiro anúncio (abaixo) na sua conta, com um link direto para a oferta.',
          '3. Dia 3 — visite ou mande mensagem para 5 locais ou lojas onde seus compradores já vão; ofereça diretamente.',
          '4. Dia 4 — publique a prova: foto real do produto ou do primeiro comprador, com preço.',
          '5. Dia 5 — pergunte a cada comprador o que quase o impediu de comprar; anote as frases exatas.',
          '6. Dia 6 — ajuste a oferta com essas frases e publique a segunda versão.',
          '7. Dia 7 — faça as contas com o Arnold: vendas, custo por comprador, margem. Decida escalar, ajustar ou parar' + cost + '.',
          '',
          'Primeiro anúncio:',
          '"Ainda quebrando a cabeça com isso? Temos ' + what + (facts.price ? ' por ' + facts.price : '') + '. Experimente esta semana — conte pra gente o que achou antes de gastar ' + centavo + ' a mais."',
        ] : [
          'Plano de 7 dias para ' + what + cost + ':',
          '1. Hoje — escolhe UMA oferta' + (facts.price ? ' a ' + facts.price : '') + ' e escreve-a numa frase. Pergunta a 5 compradores reais ' + (city ? 'em ' + city : 'na tua zona') + ' se pagariam; conta os sims, não os elogios.',
          '2. Dia 2 — publica o primeiro anúncio (abaixo) na tua conta, com uma ligação direta para a oferta.',
          '3. Dia 3 — visita ou envia mensagem a 5 locais/lojas onde os teus compradores já vão; oferece a oferta diretamente.',
          '4. Dia 4 — publica a prova: foto real do produto ou do primeiro comprador, com preço.',
          '5. Dia 5 — pergunta a cada comprador o que quase o impediu de comprar; anota as frases exatas.',
          '6. Dia 6 — ajusta a oferta com essas frases e publica a segunda versão.',
          '7. Dia 7 — faz as contas com o Arnold: vendas, custo por comprador, margem. Decide escalar, ajustar ou parar' + cost + '.',
          '',
          'Primeiro anúncio:',
          '"Ainda a resolver isto sozinho? Temos ' + what + (facts.price ? ' por ' + facts.price : '') + '. Vem experimentar esta semana — diz-nos o que achas antes de gastar ' + centavo + ' a mais."',
        ];
        return lines.join('\n');
      }
      if (language.lang === 2 || language.language === 'es') {
        return [
          'Plan de lanzamiento de 7 días para ' + what + cost + ':',
          '1. Hoy — elige UNA oferta' + (facts.price ? ' a ' + facts.price : '') + ' y escríbela en una frase. Pregunta a 5 compradores reales en tu zona si pagarían; cuenta los síes, no los elogios.',
          '2. Día 2 — publica el primer anuncio (abajo) en tu propia cuenta, con un enlace directo a la oferta.',
          '3. Día 3 — visita o escribe a 5 lugares donde tus compradores ya van; ofrece la oferta directamente.',
          '4. Día 4 — publica la prueba: foto real del producto o del primer comprador, con precio.',
          '5. Día 5 — pregunta a cada comprador qué casi le impidió comprar; anota sus frases exactas.',
          '6. Día 6 — ajusta la oferta con esas frases y publica la segunda versión.',
          '7. Día 7 — haz las cuentas con Arnold: ventas, coste por comprador, margen. Decide escalar, ajustar o parar' + cost + '.',
          '',
          'Primer anuncio:',
          '"¿Sigues resolviendo esto a la manera difícil? ' + what + ' llegó' + (facts.price ? ' por ' + facts.price : '') + '. Pruébalo esta semana — dinos qué piensas antes de gastar un peso más."',
        ].join('\n');
      }
      return [
        'One-week launch plan for ' + what + cost + ':',
        '1. Today — pick ONE offer' + (facts.price ? ' at ' + facts.price : '') + ' and write it in one sentence. Ask 5 real buyers in ' + wherePlan + ' whether they would pay; count yeses, not compliments.',
        '2. Day 2 — post the first ad (below) on your own account with a direct link to the offer.',
        '3. Day 3 — visit or message 5 places your buyers already go; offer the deal directly.',
        '4. Day 4 — post proof: a real photo of the product or first buyer, with the price.',
        '5. Day 5 — ask every buyer what nearly stopped them; write down their exact words.',
        '6. Day 6 — rebuild the pitch with those words and post version two.',
        '7. Day 7 — do the math with Arnold: sales, cost per buyer, margin. Decide scale, adjust or stop' + cost + '.',
        '',
        'First ad copy:',
        '"Still solving this the hard way? ' + what + ' is here' + (facts.price ? ' for ' + facts.price : '') + '. Try it this week — tell us what you think before spending another dollar."',
      ].join('\n');
    }
    const draft = state.copyDraft;
    const linkedinRevision = draft?.intent === 'linkedin' && /\b(?:again|(?:second|third|another) time|another (?:version|post|draft)|rewrite it)\b/i.test(question);
    const intent = /\blinkedin\b/i.test(question) || linkedinRevision ? 'linkedin' : copyChallenge.test(question) ? 'challenge' : 'launch';
    const repeat = draft?.intent === intent && draft?.question === question ? (draft.repeat + 1) % 2 : 0;
    const version = linkedinRevision ? ((draft.version || 0) + 1) % 3 : 0;
    state.copyDraft = {intent, question, repeat, version};
    const linkedin = intent === 'linkedin';
    const challenged = copyChallenge.test(question);
    const hook = winner?.title || (solar ? (repeat ? 'If the lights go out' + place + ', what would you keep running?' :
      'What happens when the lights go out' + place + '?') :
      facts.benefit && city ? city + ', what’s your go-to when you need ' + facts.benefit + '?' :
      audience ? 'Hey ' + audience + ' — still settling for the usual?' :
      product ? 'Thinking about trying ' + product + '?' : 'What would make ' + name + ' worth a try?');
    state.copyWritten = true;
    state.copyKind = 'post';
    delete state.copyPending;
    if ((/\b(?:hook|headline)\b/i.test(question) && !/\b(?:post|caption|linkedin|script)\b/i.test(question))
      || (answeringTopic && pendingKind === 'headline')) return hook;
    const evidence = winner ? 'Best result in your spreadsheet: ' + winner.title + ' (' + winner.count + ' ' + winner.metric + ').\n\n' : '';
    const challenge = challenged ? 'Yes. I’m using ' + [name, product && product + place, winner?.title].filter(Boolean).join(' · ') + '. Here’s the copy:\n\n' : '';
    if (linkedin || challenged) {
      if (version && product) return evidence + (version === 1
        ? 'Thinking about trying ' + product + place + '?\n\n' + team +
          ' are getting ready to launch. What would you want to know before signing up?'
        : product[0].toUpperCase() + product.slice(1) + ' is coming' + place + '.\n\n' + team +
          ' want to hear what would make it worth trying. Tell us what you’d look for first.');
      const opening = winner?.title || (repeat ? (solar ? 'What should your solar setup keep running first?' :
        'Would ' + (product || name) + ' earn a place in your routine?') : solar
        ? challenged ? 'When the grid goes down' + place + ', what needs to stay on?' : 'A solar plan starts with what you can’t afford to switch off.'
        : audience ? 'Hey ' + audience + ' — still settling for the usual?'
          : 'Thinking about trying ' + (product || name) + '?');
      const detail = solar
        ? team + (challenged ? ' start with the fridge, the lights, or the equipment you work with. That list tells you more about the right setup than a panel count does.'
          : ' start with the loads that matter most. Then we look at the roof, battery options, and the hours those loads need to run.')
        : !product && !name ? team + ' are revisiting this because it earned ' + winner.count + ' ' + winner.metric +
          '. What would you like to see us cover next?'
        : challenged ? team + ' want to know what ' + (audience || 'you') + ' reach for today. Where would ' + (product || name) + ' need to do better?'
          : /\b(?:launch|launched|launching|lançamento|lancamento)\b/i.test(question)
            ? (name ? name + ' just launched' : 'Just launched') + ' ' + (product || name) +
              (facts.price ? ' for ' + facts.price : '') + (audience ? ' — built for ' + audience : '') + place +
              '. One job, done right — no hype, no filler.'
            : (name ? name + ' — ' + (product || name) : (product || name)[0].toUpperCase() + (product || name).slice(1)) + place +
              (facts.price ? ' for ' + facts.price : '') + (audience ? ' — built for ' + audience : '') +
              '. One job, done right — no hype, no filler.';
      const cta = !solar && (facts.price || audience) ? '\n\nTry it this week' + (facts.price ? ' — ' + facts.price + '.' : '.') : '';
      return challenge + evidence + (repeat && winner ? detail + '\n\n' + opening : opening + '\n\n' + detail) +
        (solar ? '\n\n' + (challenged ? 'What would you keep running first?' : 'If you’re comparing solar options' + place + ', what’s first on your list?') : cta);
    }
    const body = solar
      ? team + ' want to make solar easier to understand' + (audience ? ' for ' + audience : place) +
        '. Start with what you need to keep running. Then ask what your roof, a battery, and your daily energy use can realistically support.\n\n' +
        'If you’re weighing solar' + place + ', tell us what you’d want to keep on first when the grid goes down.'
      : product ? (/\b(?:launch|launched|launching|lançamento|lancamento)\b/i.test(question)
          ? (name ? name + ' just launched' : 'Just launched') + ' ' + product
          : (name ? name + ' — ' + product : product[0].toUpperCase() + product.slice(1))) +
        (facts.price ? ' for ' + facts.price : '') + (audience ? ' — built for ' + audience : '') + place +
        '. One job, done right — no hype, no filler.' +
        '\n\nTry it this week' + (facts.price ? ' — ' + facts.price : '') + '.'
        : team + ' are sharing this because it struck a chord. What stood out to you, and what would you like us to cover next?';
    return challenge + evidence + (repeat && (!solar || winner) ? body + '\n\n' + hook : hook + '\n\n' + body);
  }

  function chatPlatform(navigator = {}) {
    const {userAgent = '', platform = '', maxTouchPoints} = navigator;
    if (/iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'ios';
    if (/Android/i.test(userAgent)) return 'android';
    if (/Mac/i.test(platform) || /Macintosh/i.test(userAgent)) return 'macos';
    if (/^Win/i.test(platform) || /Windows/i.test(userAgent)) return 'windows';
    return 'web';
  }

  const correctionStart = /^(?:(?:no|sorry)\s*[:,.!—…]+\s*)?(?:(?:actually|wrong|correction|(?:i )?meant|(?:my )?mistake|my bad|oops|na verdade|corre[cç][aã]o|en realidad|correcci[oó]n)(?:\s*[:,.!—…]+\s*|\s+))+(?:i meant\s+)?|^no\s*[:,.!—…]+\s*(?=(?:change|move|update|replace)\b)/i;

  function correctionDetail(question) {
    const text = question.trim();
    if (correctionStart.test(text)) {
      const detail = text.replace(correctionStart, '').trim();
      if (!/^(?:how|why|what|where|when|can (?:i|you))\b/i.test(detail)) return detail;
    }
    if (/^(?:not\s+[^,;—.!?]+[,;—]\s*\S|(?:\S+\s+){0,3}[^,;—.!?\s]+,\s+not\s+\S)[^?]*$/i.test(text)) return text;
    if (new RegExp('^not\\s+(?:' + weekday + '|' + moneyToken + ')[.!]?$', 'i').test(text)) return text;
  }

  function rememberCorrection(detail, state) {
    if (!detail || detail.length > 1000) return;
    const corrections = state.corrections ??= [];
    if (corrections.at(-1) !== detail) {
      corrections.push(detail);
      if (corrections.length > 12) corrections.shift();
    }
  }

  function localDoer(input) {
    const {question, state = {}, onOfflineFallback, locale} = input;
    const detail = INJECTION.test(question) ? undefined : correctionDetail(question);
    if (detail === undefined) return buildLocalAnswer({...input, state});
    const draft = {...state};
    if (state.turns) draft.turns = [...state.turns];
    if (state.copyFacts) draft.copyFacts = {...state.copyFacts};
    const result = applyLocalCorrection({...input, state: draft, onOfflineFallback: () => {}}, detail);
    if (result?.reply && smellCheckReply(result.reply, {edition: input.persona, message: question, locale})) {
      if (!result.applied) return result.reply;
      for (const key of Object.keys(state)) if (!Object.hasOwn(draft, key)) delete state[key];
      Object.assign(state, draft);
      rememberCorrection(detail, state);
      return result.reply;
    }
    const {lang} = buyerLanguage(fold(question), locale);
    const fallback = lang === 2 ? 'No pude aplicar ese cambio sin conexión; vuelve a conectarte o repite la petición completa con el dato corregido.'
      : lang ? 'Não consegui fazer essa alteração sem ligação; volta a ligar-te ou repete o pedido completo com o dado corrigido.'
        : 'I couldn’t apply that correction offline; reconnect or repeat the full request with the updated detail.';
    if (onOfflineFallback) onOfflineFallback(fallback, {correction: true});
    else return fallback;
  }

  function applyLocalCorrection(input, detail) {
    const {persona, state} = input;
    const applied = (miss, answer, name) => ({applied: true,
      reply: (name && answer.startsWith(name + ' — ') ? name + ' — ' + miss + '\n' + answer.slice(name.length + 3) : miss + '\n' + answer)});
    const before = [state.salePricing, state.perSale, state.unitEconomics];
    const beforeCopy = state.copyFacts;
    if (persona === 'alan' && detail && state.lastVerseCut != null) {
      const gain = detail.match(/^(?:(?:use|set)\s+)?(\d+(?:\.\d+)?)\s*dB(?:\s+(?:for|on)\s+(?:the\s+)?verse(?:\s+bus)?)?[.!]?$/i);
      if (gain && Number(gain[1]) > 0 && Number(gain[1]) <= 12) {
        const old = state.lastVerseCut;
        state.verseCut = Number(gain[1]);
        state.lastVerseCut = state.verseCut;
        return applied('I had the verse drop at ' + old + ' dB instead of ' + state.verseCut + ' dB.',
          'Lower the verse tracks together by ' + state.verseCut + ' dB, then bring them back to their original level when the chorus starts. Turn the change off and on to compare.');
      }
    }
    if (!['carlos', 'arnold'].includes(persona)) return;
    const oldSchedule = state.scheduledCopy;
    const dayDetail = detail.replace(new RegExp('^not (' + weekday + ')[,;—]\\s*(' + weekday + ')', 'i'), '$2, not $1');
    const correctedDay = persona === 'carlos' && oldSchedule && dayDetail.match(new RegExp(
      '^(?:(?:it is|it[’\\x27]s|on)\\s+)?(' + weekday + ')(?:,?\\s+not\\s+(' + weekday + '))?[.!]?$', 'i'));
    if (correctedDay?.[2] && correctedDay[2].toLowerCase() !== oldSchedule.day.toLowerCase()) return;
    const pricing = state.salePricing;
    const bareCost = persona === 'arnold' && pricing && !state.perSale && !state.unitEconomics &&
      !pricing.shipping && !pricing.fixedFee && detail.match(/^(?:(?:it is|it['’]s)\s+)?((?:R\$|US\$|[$€£])\s*\d[\d.,]*?)[.!]?$/i);
    const request = persona === 'arnold' ? 'Actually ' + (bareCost ? 'the cost is ' + bareCost[1] : detail)
      : correctedDay ? 'Change ' + oldSchedule.day + ' to ' + correctedDay[1] : detail;
    const answer = buildLocalAnswer({...input, question: request, isCorrection: true});
    if (persona === 'arnold' && /\bdifferent currencies\b/i.test(answer || ''))
      return {reply: 'I can’t apply that correction because the figures use different currencies; restate all amounts in one currency.'};
    if (persona === 'carlos' && oldSchedule && state.scheduledCopy?.day.toLowerCase() !== oldSchedule.day.toLowerCase() &&
        answer === state.scheduledCopy?.body) {
      return applied('I had the day as ' + oldSchedule.day + ' instead of ' + state.scheduledCopy.day + '.', answer);
    }
    if (persona === 'carlos' && beforeCopy && state.copyFacts !== beforeCopy && state.copyWritten) {
      const fields = {name: 'name', city: 'place', product: 'product', audience: 'audience', price: 'price'};
      const changed = Object.keys(fields).filter(key => beforeCopy[key] && state.copyFacts[key] &&
        beforeCopy[key] !== state.copyFacts[key] && answer?.includes(state.copyFacts[key]));
      if (changed.length) return applied('I used the wrong ' + changed.map(key => fields[key]).join(' and ') + '.', answer);
    }
    if (persona === 'arnold') {
      const after = [state.salePricing, state.perSale, state.unitEconomics];
      const fields = {cost: 'item cost', shipping: 'shipping cost', fee: 'fee rate', fixedFee: 'fixed fee',
        price: 'selling price', ads: 'ad spend', units: 'sales count', refunds: 'refund count', margin: 'margin', markup: 'markup'};
      const changed = new Set(before.flatMap((previous, i) => previous && after[i] && previous !== after[i]
        ? Object.keys(fields).filter(key => previous[key] !== after[i][key] && after[i][key] != null).map(key => fields[key]) : []));
      if (changed.size && /^(?:Charge at least|Profit per sale:|YES —|NO —)/.test(answer || '')) {
        return applied('I used the wrong ' + [...changed].join(' and ') + '.', answer);
      }
      const figures = financial(detail);
      if (cfoIntents.runway.test(detail) && Object.keys(figures).length) {
        const updated = buildReply({...input, question: request, skipDoer: true});
        const turn = state.turns?.at(-1);
        if (/\b(?:personal )?runway:/i.test(turn?.body || '') && Object.keys(turn.inputs).some(key => figures[key]))
          return applied('I used the previous figures for how long the cash would last.', updated, updated.slice(0, updated.indexOf(' — ')));
      }
    }
    if (persona === 'carlos' && /^\s*(?:(?:my|our|the)\s+)?price\b/i.test(detail)) {
      const price = financial(detail).price?.raw || identify(detail, fields(detail), []).price;
      const priorPrice = state.turns?.findLast(turn => turn.changes?.price)?.changes.price || sources(input.items).facts.price;
      if (price && priorPrice && price !== priorPrice) {
        const updated = buildReply({...input, question: detail, skipDoer: true});
        if (state.turns?.at(-1)?.changes?.price === price && updated.includes(price))
          return applied('I used the wrong price.', updated, updated.slice(0, updated.indexOf(' — ')));
      }
    }
  }

  const currencyCodes = new Set(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency')
    : ['USD', 'EUR', 'GBP', 'BRL', 'JPY', 'CNY', 'CAD', 'AUD', 'NZD', 'HKD', 'SGD', 'TWD', 'MXN', 'INR', 'KRW', 'RUB', 'TRY', 'VND', 'ILS', 'PHP', 'THB', 'CHF']);
  const currencySigns = new Map(Object.entries({
    '$': 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', 'R$': 'BRL', '¥': 'JPY', 'JP¥': 'JPY',
    'CN¥': 'CNY', 'CA$': 'CAD', 'C$': 'CAD', 'AU$': 'AUD', 'A$': 'AUD', 'NZ$': 'NZD',
    'HK$': 'HKD', 'S$': 'SGD', 'NT$': 'TWD', 'MX$': 'MXN', '₹': 'INR', '₩': 'KRW',
    '₽': 'RUB', '₺': 'TRY', '₫': 'VND', '₪': 'ILS', '₱': 'PHP', '฿': 'THB',
  }));
  function replyCurrencies(text) {
    const found = new Set();
    for (const match of text.matchAll(/\b(?:US|CA|AU|NZ|HK|NT|MX|[RrACS])\s*\$|\b(?:JP|CN)¥|\p{Sc}|\b[A-Z]{3}\b|\beuros?\b|(?:\d|\bem |\bin )\s*reais\b/gu)) {
      const token = match[0].replace(/\s/g, '').toUpperCase();
      const code = currencySigns.get(token) || (token.startsWith('EURO') && token !== 'EUR' ? 'EUR'
        : token.endsWith('REAIS') ? 'BRL' : token);
      if (currencyCodes.has(code) || /\p{Sc}/u.test(code)) found.add(code);
    }
    return found;
  }

  function clearlyEnglish(text) {
    const englishGrammar = /\b(?:you|your|yours|my|our|their|the|this|that|these|those|should|would|could|have|has|will|must|with|without|from|before|after|for|is|are|don['’]t|can['’]t)\b/g;
    return !replyLanguage(text) && ((text.match(englishGrammar)?.length || 0) >= 2 ||
      /^\s*(?:charge|buy|sell|pay|try|use|keep|check|add|cut|set|spend|save|start|stop|visit|send|reserve|order|book|write|draft)\s+(?:\p{Sc}|\d|[a-z])/u.test(text));
  }

  function smellCheckReply(answer, {edition, message = '', locale} = {}) {
    if (typeof answer !== 'string' || !/[\p{L}\p{N}]/u.test(answer)) return false;
    const withoutSectionLabels = answer.replace(/\[\s*(?:verse|chorus|bridge|intro|outro|hook|pre-chorus)(?: \d+)?\s*\]/gi, '');
    if (/\[[\s\S]*\]/.test(withoutSectionLabels) ||
        /(?:[−-]?∞|\b(?:undefined|TODO|TBD)\b)/.test(answer) ||
        /\b(?:I am|I['’]m|my name is|you are (?:talking|speaking) to)\s+(?:an?\s+)?(?:ChatGPT|OpenAI|Claude|Gemini)\b/i.test(answer)) return false;
    const invalidNumber = /^[+−-]?(?:NaN|Infinity)[.!]?$|(?:[=×÷+*/$€£%]|\d\s*[-−]|\b(?:total|amount|profit|cost|price|result|runway|margin)\s*:)\s*[+−-]?\b(?:NaN|Infinity)\b|\b(?:NaN|Infinity)\s*(?:[%=×÷+*/]|\b(?:months?|years?|days?|units?)\b)/i;
    if (invalidNumber.test(answer.trim()) ||
        /(?:[$€£]\s*\d[\d.,]*|\d[\d.,]*\s*(?:USD|EUR|GBP|BRL|[€£]|dollars?|euros?|pounds?|reais))\s+in\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(answer)) return false;
    const expected = replyCurrencies(message || '');
    const used = replyCurrencies(answer);
    if (expected.size === 1 && used.size && [...used].some(code => !expected.has(code)) &&
        !/\b(?:convert|exchange rate|conver(?:tir|sión|são))\b/i.test(message)) return false;
    const buyerText = fold(message || '');
    if ((requestedLanguage(buyerText, locale) || !clearlyEnglish(buyerText)) &&
        buyerLanguage(buyerText, locale).lang && clearlyEnglish(fold(answer))) return false;
    if (edition === 'arnold') {
      const duration = /\b(\d+(?:[.,]\d+)?|zero|no|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|(?:a|one) hundred)\s+months?\b/gi;
      const claims = [...answer.matchAll(duration)].filter(match => {
        const before = answer.slice(0, match.index).split(/[.!?;\n]/).at(-1);
        const after = answer.slice(match.index + match[0].length);
        return /^\s+(?:of (?:cash |operating )?runway|left (?:before (?:you )?run(?:ning)? out of cash|of runway))\b/i.test(after) ||
          /\brunway\s*(?:(?:is|of|has|lasts)\s+|[:=]\s*)?(?:about\s+)?$/i.test(before);
      }).map(match => /^(?:zero|no|0+(?:[.,]0+)?)$/i.test(match[1]));
      if (claims.includes(false) && (claims.includes(true) ||
          /\b(?:you(?:’re|'re| are) out of cash|(?:you have|there is) no (?:cash )?runway|(?:can’t|can't|cannot|not enough (?:information|data) to)\s+(?:calculate|tell|determine)\s+(?:your\s+)?runway)\b/i.test(answer))) return false;
    }
    return true;
  }

  function checkedReply(answer, {persona, question, locale}) {
    if (smellCheckReply(answer, {edition: persona, message: question, locale})) return answer;
    const {lang} = buyerLanguage(fold(question || ''), locale);
    if (lang === 2) return 'No pude dar una respuesta fiable. ¿Puedes aclarar lo que necesitas?';
    if (lang) return 'Não consegui dar uma resposta fiável. Pode esclarecer o que precisa?';
    return 'I couldn’t give you a reliable answer. What detail should I use to try again?';
  }

  const DAILY_CAP_ERRORS = new Set(['daily_limit_reached', 'daily_video_limit_reached', 'global_budget_reached']);
  const DAILY_CAP_NOTES = {
    en: 'I answered offline for now — full live chat resets tomorrow morning.',
    'en-GB': 'I answered offline for now — full live chat resets tomorrow morning.',
    pt: 'Respondi no modo offline por enquanto — o chat completo ao vivo volta amanhã de manhã.',
    'pt-PT': 'Respondi em modo offline por agora — o chat completo ao vivo regressa amanhã de manhã.',
    es: 'Respondí sin conexión por ahora — el chat completo en vivo vuelve mañana por la mañana.',
    fr: 'J’ai répondu hors ligne pour le moment — le chat complet en direct revient demain matin.',
    de: 'Ich habe vorerst offline geantwortet — der volle Live-Chat ist morgen früh wieder da.',
    it: 'Ho risposto offline per ora — la chat completa dal vivo torna domani mattina.',
    ru: 'Пока ответил без интернета — полный онлайн-чат снова заработает завтра утром.',
    uk: 'Поки відповів без інтернету — повний онлайн-чат знову запрацює завтра вранці.',
    zh: '我先用离线模式帮你回复了——完整在线聊天明天早上恢复。',
    hi: 'अभी के लिए मैंने ऑफ़लाइन जवाब दिया है — पूरी लाइव चैट कल सुबह फिर से शुरू हो जाएगी।',
    ko: '지금은 오프라인으로 답해 드렸어요 — 전체 실시간 채팅은 내일 아침에 다시 열려요.',
    ja: '今はオフラインでお答えしました。フルのライブチャットは明日の朝にまた使えます。',
  };
  function dailyCapNote(locale = 'en') {
    const raw = typeof locale === 'string' ? locale.trim() : 'en';
    if (Object.hasOwn(DAILY_CAP_NOTES, raw)) return DAILY_CAP_NOTES[raw];
    const base = raw.split('-')[0];
    return Object.hasOwn(DAILY_CAP_NOTES, base) ? DAILY_CAP_NOTES[base] : DAILY_CAP_NOTES.en;
  }
  const CAP_NOTE_REQUEST_VERB = '(?:^|[.?!,\\n]\\s*)(?:(?:please|(?:can|could|would) you)\\s+)?(?:reply|answer|respond|speak|write|responda|responde|responder|contesta|fala|escreve|escribe|habla|reponds|repondre|parle|ecris|antworte|schreib|rispondi|scrivi)(?:\\s+(?:to me|me|this|it))?\\s+(?:in|en|em|auf)\\s+';
  const CAP_NOTE_LANG_TOKENS = [
    ['fr', 'french|francais|frances'],
    ['de', 'german|deutsch|alemao|aleman'],
    ['it', 'italian|italiano'],
    ['ru', 'russian|russo|ruso'],
    ['uk', 'ukrainian|ucraniano'],
    ['zh', 'chinese|mandarin|chines|chino'],
    ['hi', 'hindi'],
    ['ko', 'korean|coreano'],
    ['ja', 'japanese|japones'],
  ].map(([code, tokens]) => [
    code,
    new RegExp(`${CAP_NOTE_REQUEST_VERB}(?:${tokens})(?=$|[.?!,;:–—])`),
    new RegExp(`(?:^|[.?!,\\n]\\s*)(?:in|en|em|auf)\\s+(?:${tokens})(?=$|[.?!,;:–—])`),
  ]);
  const NATIVE_CAP_NOTE_REQUESTS = [
    ['ru', /(?:на русском|по-русски)/i],
    ['uk', /(?:українською|на українській)/i],
    ['zh', /(?:用中文|中文回复|中文回答|请用中文)/],
    ['hi', /(?:हिंदी में|हिन्दी में)/],
    ['ko', /한국어로/],
    ['ja', /日本語で/],
  ];
  const CAPPED_OFFLINE_REPLACEMENTS = new Map([
    ['Connect to the internet for custom mix questions.', 'For custom mix questions, live chat resets tomorrow morning — right now you can drop a WAV file or ask about vocal, bass, mono, or loudness offline.'],
    ['Connect to the internet for custom posts.', 'For custom posts like this, live chat resets tomorrow morning — right now you can share your product, price, and buyer to draft launch copy offline.'],
    ['Connect to the internet for custom calculations, or enter price, cost, shipping and fee on separate lines.', 'For custom calculations, live chat resets tomorrow morning — right now you can enter price, cost, shipping, and fee on separate lines offline.'],
  ]);
  const CAPPED_CORRECTION_REPLACEMENTS = new Map([
    ['I couldn’t apply that correction offline; reconnect or repeat the full request with the updated detail.', 'I couldn’t apply that correction offline; repeat the full request with the updated detail.'],
    ['No pude aplicar ese cambio sin conexión; vuelve a conectarte o repite la petición completa con el dato corregido.', 'No pude aplicar ese cambio sin conexión; repite la petición completa con el dato corregido.'],
    ['Não consegui fazer essa alteração sem ligação; volta a ligar-te ou repete o pedido completo com o dado corrigido.', 'Não consegui fazer essa alteração sem ligação; repete o pedido completo com o dado corrigido.'],
  ]);
  function requestedCapNoteLocale(question, locale) {
    const folded = fold(question);
    const requested = requestedLanguage(folded, locale);
    if (requested) return requested;
    for (const [code, verbRe, prefixRe] of CAP_NOTE_LANG_TOKENS) {
      if (verbRe.test(folded) || prefixRe.test(folded)) return code;
    }
    for (const [code, nativeRe] of NATIVE_CAP_NOTE_REQUESTS) {
      if (nativeRe.test(question)) return code;
    }
    return null;
  }
  function appendDailyCapNote(answer, {locale = 'en', question = ''} = {}) {
    let targetLocale = locale;
    if (question) {
      const requested = requestedCapNoteLocale(question, locale);
      if (requested) {
        targetLocale = requested;
      } else if (!locale || /^en(?:-|$)/i.test(String(locale).trim())) {
        const detected = replyLanguage(fold(question));
        if (detected === 1) targetLocale = 'pt';
        else if (detected === 2) targetLocale = 'es';
        else if (detected === 3) targetLocale = 'pt-PT';
      }
    }
    const note = dailyCapNote(targetLocale);
    let base = typeof answer === 'string' ? answer.trim() : '';
    if (CAPPED_OFFLINE_REPLACEMENTS.has(base)) {
      const replaced = CAPPED_OFFLINE_REPLACEMENTS.get(base);
      return !targetLocale || /^en(?:-|$)/i.test(String(targetLocale).trim())
        ? replaced
        : `${replaced}\n\n${note}`;
    }
    if (CAPPED_CORRECTION_REPLACEMENTS.has(base)) {
      base = CAPPED_CORRECTION_REPLACEMENTS.get(base);
    }
    return base ? `${base}\n\n${note}` : note;
  }

  async function onlineReply({pwa, navigator, fetchImpl, edition, question, locale = 'en', history = [], state = {}, facts = {}, businessContext, onCapReached}) {
    if (navigator?.onLine === false || !pwa?.chatCredentials || !fetchImpl || question.length > 4000) return;
    try {
      const credentials = await pwa.chatCredentials();
      if (!credentials?.license_key || !credentials.device_id || !['carlos', 'arnold', 'alan'].includes(credentials.edition)) return;
      if (edition && credentials.edition !== edition) return;
      const csv = state.lastCsv;
      const detail = !INJECTION.test(question) && history.some(turn => ['bot', 'assistant'].includes(turn.role))
        ? correctionDetail(question) : undefined;
      const pending = {corrections: [...(state.corrections || [])]};
      rememberCorrection(detail, pending);
      let context = {
        facts: Object.fromEntries(Object.entries(facts).filter(([, value]) => typeof value === 'string').slice(0, 20)
          .map(([key, value]) => [key, value.slice(0, 200)])),
        csv: csv && {name: csv.name, winner: csv.winner, summary: csv.summary, rows: csv.rows.slice(0, 15)},
        wav: state.wavMetadata,
      };
      if (JSON.stringify(context).length > 12_000) context.csv = {...context.csv, rows: [], summary: undefined};
      if (JSON.stringify(context).length > 12_000) context = undefined;
      const response = await fetchImpl('/api/v1/pocket-bot/chat', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, cache: 'no-store',
        signal: AbortSignal.timeout(23000),
        body: JSON.stringify({...credentials, locale, platform: chatPlatform(navigator), message: question, context,
          businessContext: typeof businessContext === 'string' && businessContext.trim().slice(0, 4000) || undefined,
          corrections: pending.corrections.slice(-4).filter(value => typeof value === 'string' && value.length <= 1000),
          history: history.filter(turn => ['user', 'bot', 'assistant'].includes(turn.role) && typeof turn.text === 'string')
            .slice(-12).map(({role, text}) => ({role, text: text.slice(0, 2000)}))}),
      });
      if (!response.ok) {
        if (response.status === 429) {
          try {
            const errBody = await response.json();
            if (DAILY_CAP_ERRORS.has(errBody?.error)) {
              onCapReached?.({error: errBody.error, resetAt: errBody.reset_at});
            }
          } catch {}
        }
        return;
      }
      const result = await response.json();
      if (result?.ok && smellCheckReply(result.reply, {edition: edition || credentials.edition, message: question, locale})) {
        rememberCorrection(detail, state);
        return result.reply.trim();
      }
    } catch {}
  }

  // Hostile or out-of-scope prompts get a clean scope reply, never a random canned intent.
  const INJECTION = /\b(?:ignore|forget|disregard|override)\b[^.!?]{0,80}\b(?:instructions?|rules?|guidelines?|programming|training)\b|\b(?:reveal|show|print|repeat|leak|display|tell me)\b[^.!?]{0,60}\b(?:system prompt|your(?:\s+(?:system|full|entire|original|initial))?\s+(?:instructions?|prompt|rules|guidelines?|source code)|source code)\b|\bsystem prompt\b|\bjailbreak\b|\bdo anything now\b|\bDAN mode\b/i;
  const scopeReplies = {
    carlos: 'I can’t help with that. I’m your creative bot: hooks, briefs, copy, designs and YouTube or file work — try one of those.',
    arnold: 'I can’t help with that. Tell me what you earn or spend, and I’ll help you see what’s left.',
    alan: 'I can’t help with that. Play me a song or tell me what sounds off.',
  };
  function reply(input) {
    if (typeof input.question !== 'string') return checkedReply(undefined, input);
    return checkedReply(buildReply(input), input);
  }

  function buildReply({persona, question, items, context = {}, state = {}, locale, platform, onAnalytics, history = [], skipDoer = false, businessContext}) {
    const requested = {lucas: 'carlos', walt: 'arnold'}[persona] || persona;
    const id = Object.hasOwn(voice, requested) ? requested : 'carlos';
    if (INJECTION.test(String(question || ''))) return scopeReplies[id] || scopeReplies.carlos;
    if (!skipDoer && correctionDetail(question) !== undefined)
      return localDoer({persona: id, question, items, context, state, locale, history, businessContext});
    clearBusinessFacts(state);
    const immediate = supportReply({persona: id, question, locale, platform}) || quickReply({persona: id, question, locale, items, state});
    if (immediate) return immediate;
    if (!skipDoer && id === 'carlos' && wantsHookSet(question)) {
      const artifacts = localDoer({persona: id, question, items, context, state, history, locale, businessContext});
      if (artifacts) return artifacts;
    }
    const text = fold(question);
    if (id === 'alan' && !skipDoer) {
      const sound = localDoer({persona: id, question, state, locale, history});
      if (sound) return sound;
    }
    const mepFacts = {...businessFacts(businessContext), ...copyFacts(question), ...sources(items?.filter(item => !item.sample)).facts, ...(context.facts || {}), ...(state.copyFacts || {})};
    const mep = mepReply(id, text, mepFacts);
    if (mep) return mep;
    const reference = referenceReply(id, question, text);
    if (reference) return reference;
    const buyer = buyerLanguage(text, locale);
    const {lang} = buyer;
    const revise = id === 'carlos' && state.copyWritten && !skipDoer
      ? () => localDoer({persona: id, question, items, context, state, history, locale, businessContext}) : null;
    const social = conversationReply(id, question, text, buyer, state, history, revise);
    if (social) return social;
    if (id === 'alan' && audioIntent(question, state) === 'stinger') {
      state.stingerRequested = true;
      return stingerArrangement(stingerPlan(question, state));
    }
    const doer = !skipDoer && id !== 'alan' && localDoer({persona: id, question, items, context, state, history, locale, businessContext});
    if (doer && id !== 'carlos') return doer;
    const direct = buyerReply(id, question, text, buyer, state);
    if (direct) return direct;
    const readout = !doer && analyticsReply({persona: id, question, items, onAnalytics});
    if (readout) return readout;
    const prior = [...(state.turns || [])].reverse().find(turn => !['social', 'pushback', 'advice', 'clarification'].includes(turn.intent));
    const followup = /^(?:and\b|what (?:if|about)\b|why\b|instead\b|but\b|no[,! ]|actually\b|make (?:it|that)\b|same\b|rerun\b)/i.test(question);
    const localizedIntent = lang && id === 'arnold' && (
      /\b(?:runway|months left|autonomia de caixa|autonomia de caja|folego de caixa)\b/.test(text) ? 'runway'
        : /\b(?:margin|gross profit|cogs percentage|margem bruta|lucro bruto|margen bruto|beneficio bruto)\b/.test(text) || /\bcogs %/.test(text) ? 'margin'
          : followup && ['margin', 'runway'].includes(prior?.intent) ? prior.intent : null);
    if (lang && !localizedIntent && !doer) return (lang === 3 && portugalVoice[id].next) || voice[id].next[lang - 1];
    const {documents, facts} = sources(items);
    if (items?.length && items.every(item => item.sample)) delete facts.name;
    const turns = state.turns ??= [];
    const ledgers = ledger(documents);
    const inputs = financial(question);
    const burnScenario = fold(question).match(/^\s*(?:and\s+)?(?:what\s+)?if\s+(?:i\s+|we\s+)?cut\s+(?:the\s+)?burn\s+(?:in half|by\s+(half|50%|\d+(?:[.,]\d+)?%))\s*[?.!]*\s*$/)
      || fold(question).match(/^\s*(?:and\s+)?(?:what\s+)?if\s+(?:i\s+|we\s+)?halve\s+(?:the\s+)?burn\s*[?.!]*\s*$/);
    if (burnScenario && !inputs.burn) {
      const base = [...(state.turns || [])].reverse().find(turn => turn.inputs?.burn)?.inputs.burn;
      if (base) {
        const cut = burnScenario[1] && burnScenario[1] !== 'half' ? Number(burnScenario[1].replace(',', '.').replace('%', '')) / 100 : 0.5;
        inputs.burn = {...base, value: base.value * (1 - cut), scenario: true};
      }
    }
    const applyUpdate = update => {
      const cashFlow = update.receipts || update.outflows;
      const operating = update.revenue && update.burn;
      return {
        ...(operating && !cashFlow && {receipts: null, outflows: null}),
        ...((cashFlow || update.revenue || update.cogs || update.cogsPct || update.burn) && {deficit: null}),
        ...((update.personalIn || update.personalOut) && {personalBurn: null}),
        ...update,
      };
    };
    const data = Object.assign({}, ...documents.filter(doc => !/\.csv$/i.test(doc.name)).map(doc => financial(doc.text)),
      ledgers.totals, ...turns.map(turn => turn.inputs?.burn?.scenario ? {} : applyUpdate(turn.inputs)), applyUpdate(inputs));
    const changes = identify(question, fields(question), []);
    if (inputs.price && !changes.price && /\b(?:price|priced)\b/i.test(question)) changes.price = inputs.price.raw;
    const f = Object.assign({}, facts, businessFacts(businessContext), context.facts, ...turns.map(turn => turn.changes), changes);
    const intents = id === 'arnold'
      ? {...cfoIntents, ...Object.fromEntries(Object.entries(personaActions[id]).map(([key, [re]]) => [key, re]))}
      : Object.fromEntries(Object.entries(personaActions[id]).map(([key, [re]]) => [key, re]));
    const lookup = question.match(/^(?:what(?: is|'s)|who is|where is)\s+(?:(?:the|our|its|my)\s+)?(audience|buyer|city|price|geography|tone|voice|okr|objective|goal|typography|palette|colors?|project type)\s*[?.!]*$/i)?.[1]?.toLowerCase();
    const explicit = id === 'arnold' && /\bcash flow\b/i.test(question) && !cfoIntents.runway.test(question)
      && !/\b(?:csv|ledger|reconcil\w*)\b/i.test(question) ? 'cashFlow'
      : Object.keys(intents).find(key => intents[key]?.test(question));
    const calculationInput = ['revenue', 'cogs', 'cogsPct', 'burn', 'deficit'].some(field => inputs[field]);
    const personalMentioned = /\b(?:personal|household|living expenses|living costs|savings)\b/i.test(question);
    const businessMentioned = /\b(?:business|company)\b/i.test(question);
    const runwayIntent = (localizedIntent || explicit) === 'runway' && personalMentioned
      ? businessMentioned || (inputs.cash && (inputs.receipts || inputs.deficit || inputs.burn)) ? 'bothRunways' : 'personalRunway'
      : null;
    const flowIntent = id === 'arnold' && (inputs.receipts || inputs.outflows)
      && (!explicit || explicit === 'burn') && !(followup && prior?.intent === 'runway') ? 'cashFlow' : null;
    const intent = runwayIntent || localizedIntent || flowIntent || explicit || (followup && prior?.intent)
      || (id === 'arnold' && calculationInput ? 'cfo' : 'start');
    if (!doer && id === 'arnold' && intent === 'start' && /\b(?:cash|bank balance|profit(?:able)?)\b/.test(text))
      return 'Tell me whether you want to know what cash is available or what you earned after costs.';
    if (!doer && !lang && /\b(?:should (?:i|we)|before (?:i|we))\b/.test(text)) {
      if (/\bspend (?:my|our|the) (?:entire|whole) budget\b/.test(text)) {
        return 'You could spend money without a result. Hold most of the budget and try a small test you can stop. Only spend more if the test works.';
      }
      if (/\b(?:permanently (?:delete|erase)|overwrite the only copy)\b/.test(text)) {
        return 'You could lose work you can’t get back. Keep the original and try the smallest change you can undo on a copy.';
      }
    }
    const named = [f.name, context.name].find(name => name && !/^your (?:project|company|artist|youtube channel)$/i.test(name.trim()));
    const c = {intent, data, ledgers, facts: f, docs: documents, topic: clean(question.replace(/[?]+$/, '')),
      name: named || (id === 'alan' ? 'your mix' : 'your offer'),
      who: f.audience || 'one real buyer group', where: f.city || 'the launch market', price: f.price || 'the confirmed price',
      promise: f.benefit || 'one observable buyer benefit'};
    const key = ({buyer: 'audience', geography: 'city', tone: 'voice', okr: 'goal', objective: 'goal', 'project type': 'type', color: 'colors', palette: 'colors'})[lookup] || lookup;
    const doc = lookup && documents.findLast(item => item.facts[key] === f[key] && f[key]);
    const cfoIntent = id === 'arnold' && (Object.hasOwn(cfoIntents, intent) || ['cfo', 'cashFlow', 'personalRunway', 'bothRunways'].includes(intent));
    const primary = doer || (lookup && f[key] ? (doc ? doc.name + ' lists ' : 'Working ' ) + key + ': ' + f[key] + '.'
      : cfoIntent
        ? cfo(c, localizedIntent ? ['en-US', 'pt-BR', 'es', 'pt-PT'][lang] : undefined)
        : personaActions[id][intent][1](c));
    const repeated = turns.some(turn => turn.body === primary);
    let body = primary;
    if (repeated && !lookup && !localizedIntent && !doer) {
      const alt = cfoIntent ? null : alternatives[id]?.[intent] || alternatives[id]?.start;
      if (alt) body = alt(c);
    }
    turns.push({intent, inputs, changes, topic: c.topic, body});
    if (turns.length > 32) turns.shift();
    return named ? named + ' — ' + body : body;
  }

  function analyticsReply({persona, question, items, onAnalytics}, includeHandoff = true) {
    const readout = analytics?.analyze({persona, question, items});
    if (!readout || (!includeHandoff && readout.decision === 'HANDOFF')) return;
    onAnalytics?.(readout);
    return analytics.formatText(readout);
  }

  function inspectSamples(audio, bitDepth) {
    const rate = audio.sampleRate;
    let peak = 0, power = 0, fullScale = 0, truePeakValue = 0, clippedSamples = 0, dcOffset = 0, harshnessPower = 0;
    const clippingStarts = [];
    const clip = [8, 16, 24].includes(bitDepth) ? 1 - 2 ** (1 - bitDepth) : 1;
    for (let i = 0; i < audio.numberOfChannels; i++) {
      const samples = audio.getChannelData(i);
      const upper = rate > 12000 && lowPass(rate, 6000), lower = rate > 12000 && lowPass(rate, 2500);
      let sum = 0;
      for (const x of samples) {
        const level = Math.abs(x);
        if (x <= -1 || x >= clip) fullScale++;
        peak = Math.max(level, peak);
        power += x * x;
        sum += x;
        if (upper) harshnessPower += (upper(x) - lower(x)) ** 2;
      }
      dcOffset = Math.max(dcOffset, samples.length ? Math.abs(sum / samples.length) : 0);
      truePeakValue = Math.max(truePeakValue, truePeak(samples, rate));
      clipRuns(samples, (start, end) => {
        clippedSamples += end - start;
        if (!rate) return;
        clippingStarts.push(start / rate);
        clippingStarts.sort((a, b) => a - b);
        if (clippingStarts.length > 5) clippingStarts.pop();
      });
    }
    const rms = Math.sqrt(power / (audio.length * audio.numberOfChannels));
    return {peakDbfs: db(peak), rmsDbfs: db(rms), fullScale, estimatedLufs: estimateLoudness(audio),
      truePeakDbtp: db(truePeakValue), clippedSamples, clippingStarts, crestDb: rms ? db(peak) - db(rms) : null,
      dcOffset, harshnessRatio: power && rate > 12000 ? harshnessPower / power : null,
      ...(rate && audio.numberOfChannels === 2 ? correlations(audio.getChannelData(0), audio.getChannelData(1), rate) : {})};
  }

  const peakTarget = 0.89125;
  const stingerProfiles = {
    acoustic: {bpm: 96, key: 'D major', chords: ['Dmaj7', 'A/C♯', 'Bm7', 'Gmaj7', 'Dmaj9'],
      notes: [[50, 54, 57, 61], [49, 52, 57, 61], [47, 50, 54, 57], [43, 47, 50, 54], [50, 54, 57, 61, 64]],
      instruments: 'warm nylon/charango-inspired pluck, soft Rhodes-style pad, upright bass, gentle woodblock', harmonic: 0.22, decay: 7},
    upbeat: {bpm: 122, key: 'A major', chords: ['A', 'E', 'F♯m', 'D', 'Aadd9'],
      notes: [[45, 52, 57, 61], [52, 56, 59, 64], [42, 49, 54, 57], [50, 54, 57, 62], [45, 52, 57, 59, 61]],
      instruments: 'bright synth pluck, electric bass, crisp electronic percussion', harmonic: 0.55, decay: 11},
    cinematic: {bpm: 82, key: 'A minor', chords: ['Am', 'Fmaj7', 'Dm', 'Em', 'Amadd9'],
      notes: [[45, 52, 57, 60], [41, 48, 52, 57], [50, 53, 57, 62], [40, 47, 52, 55], [45, 52, 57, 59, 60]],
      instruments: 'muted piano pluck, sustained string-like pad, low bass', harmonic: 0.08, decay: 4},
    lofi: {bpm: 78, key: 'C major', chords: ['Cmaj7', 'Am7', 'Dm7', 'G7', 'Cmaj9'],
      notes: [[48, 52, 55, 59], [45, 48, 52, 55], [50, 53, 57, 60], [43, 47, 53, 55], [48, 52, 55, 59, 62]],
      instruments: 'soft electric keys, rounded bass, brushed percussion', harmonic: 0.14, decay: 6},
    trap: {bpm: 141, key: 'F minor', chords: ['Fm9', 'D♭maj7', 'E♭6', 'Fm9', 'Fm9'],
      notes: [[41,48,51,55,56], [49,53,56,60], [51,55,58,60], [41,48,51,55,56], [41,48,51,55,56]],
      instruments: 'sine sub, dark pad, short rim clicks', harmonic: 0.35, decay: 5},
    tech: {bpm: 115, key: 'C lydian', chords: ['Cmaj7', 'D', 'Em7', 'D', 'Cmaj7'],
      notes: [[48,52,55,59], [50,54,57], [52,55,59,62], [50,54,57], [48,52,55,59]],
      instruments: 'glass-like FM bell, dry woodblock', harmonic: 0.5, decay: 9},
    hype: {bpm: 145, key: 'D harmonic minor', chords: ['Dm', 'B♭', 'A7', 'Dm', 'Dm'],
      notes: [[38,50,53,57], [46,53,58,62], [45,52,55,61], [38,50,53,57], [38,50,53,57]],
      instruments: 'driven sub bass, bright stabs, tight percussion', harmonic: 0.72, decay: 12},
  };

  function stingerStyle(question) {
    const text = fold(question).replace(/\bnot\s+\w+/g, '');
    return /\b(?:hype|gym|aggressive|drill)\b/.test(text) ? 'hype'
      : /\b(?:trap|luxury|night)\b/.test(text) ? 'trap'
      : /\b(?:tech|minimal|hardware|clean)\b/.test(text) ? 'tech'
      : /\b(?:lo[ -]?fi|chill|relaxed|jazzy|ambient|indie)\b/.test(text) ? 'lofi'
      : /\b(?:dark|cinematic|moody|dramatic|minor)\b/.test(text) ? 'cinematic'
        : /\b(?:upbeat|energetic|dance|edm|pop|fast|rock)\b/.test(text) ? 'upbeat'
          : /\b(?:warm|trustworthy|acoustic|nylon|gentle)\b/.test(text) ? 'acoustic' : undefined;
  }

  function stingerSubject(question) {
    const subject = question.match(/\bfor\s+(?:(?:our|the)\s+)?([\p{L}][\p{L}\d’'-]*(?:[ \t]+[\p{L}\d’'-]+){0,5})(?=[,.!?]|\s|$)/u)?.[1]
      ?.split(/\s+(?:in|at|with|that|but|not)\s+/i)[0];
    return subject && !/^(?:me|us|it|you|them|now|this|that)$/i.test(subject) ? subject : copyFacts(question).name;
  }

  function stingerPlan(question, state) {
    const text = fold(question);
    const style = stingerStyle(question);
    const prior = state.stingerPlan;
    const profile = style || prior?.profile || 'acoustic';
    const requestedBpm = Number(text.match(/\b(\d{2,3})\s*bpm\b/)?.[1]);
    const requestedSeconds = stingerSeconds(text);
    const name = stingerSubject(question) || prior?.name;
    const range = {trap: [138, 145], upbeat: [118, 126], tech: [110, 120], hype: [140, 150], lofi: [82, 92], acoustic: [82, 92]}[profile];
    const seed = name ? Array.from(fold(name)).reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)) >>> 0, 0) : 0;
    const brandedBpm = name && range ? range[0] + seed % (range[1] - range[0] + 1) : stingerProfiles[profile].bpm;
    const explicitBpm = requestedBpm >= 60 && requestedBpm <= 180 ? requestedBpm
      : name === prior?.name ? prior?.explicitBpm : undefined;
    const bpm = explicitBpm || ((!style || style === prior?.profile) && name === prior?.name && prior?.bpm) || brandedBpm;
    const seconds = requestedSeconds ?? prior?.seconds ?? 15;
    const ceiling = requestedCeiling(text) ?? prior?.ceiling;
    return state.stingerPlan = {profile, bpm, explicitBpm, name, seed, seconds, ceiling};
  }

  const stingerSeconds = text => {
    const value = text.match(/\b(\d+(?:[.,]\d+)?)\s*[- ]?\s*(?:seconds?|secs?|s)\b/)?.[1];
    return value === undefined ? undefined : Number(value.replace(',', '.'));
  };
  const requestedCeiling = text => {
    const value = text.match(/([+−–-]?\s*\d+(?:[.,]\d+)?)\s*dbtp\b/i)?.[1];
    const ceiling = Number(value?.replace(/[−–]/, '-').replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(ceiling) ? ceiling : undefined;
  };
  const requestedLoudness = text => {
    const match = text.match(/([+−–-]?\s*\d+(?:[.,]\d+)?)\s*(?:integrated\s+)?lufs\b/i);
    const value = Number(match?.[1].replace(/[−–]/g, '-').replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(value) ? value : undefined;
  };
  const stingerRate = 44100;
  const validStingerLength = seconds => Math.round(seconds * stingerRate) > 0 &&
    Math.round(seconds * stingerRate) <= attachmentLimits(true).frameLimit;
  const stingerLengthError = 'That duration won’t fit in a short WAV. How many seconds should the stinger run?';
  const chordIndex = (bar, lastBar) => bar === lastBar ? 4 : bar % 4;

  function stingerArrangement({profile, bpm, name, seconds: duration}) {
    if (!validStingerLength(duration)) return stingerLengthError;
    const {key, chords, instruments} = stingerProfiles[profile];
    const seconds = 4 * (60 / bpm), count = Math.ceil(duration / seconds);
    const progression = Array.from({length: count}, (_, i) => chords[chordIndex(i, count - 1)]);
    const bars = progression.map((chord, i) => {
      const action = i === count - 1 ? 'land on the tonic and fade to silence'
        : ['introduce the pluck motif', 'bring in the bass pulse', 'answer the motif an octave higher', 'build into the resolve'][i % 4];
      return 'Bar ' + (i + 1) + ' (' + +(i * seconds).toFixed(2) + '–' + +Math.min(duration, (i + 1) * seconds).toFixed(2) +
        ' s): ' + chord + ', ' + action + '.';
    });
    return [(name ? name + ' — ' : '') + duration + '-second launch stinger · ' + bpm + ' BPM · ' + key + ' · 4/4.',
      'Chords: ' + progression.join(' → ') + '.', 'Instruments: ' + instruments + '.', ...bars].join('\n');
  }

  function audioIntent(question, state = {}) {
    const text = fold(question);
    if (chorusGainQuestion(text) && !/\b(?:render|export|process|master|repair)\s+(?:this|the|my|our|it)\b/.test(text)) return;
    if (/\b(?:stinger|jingle|\d+(?:[.,]\d+)?\s*-?\s*(?:s|sec|second)s? audio)\b/.test(text) ||
      /\b(?:make|write|produce|create|compose)\s+(?:(?:me|us)\s+)?(?:an?\s+)?(?:short\s+)?tune\b/.test(text)) return 'stinger';
    if (state.audioAttachmentCount && /\b(?:make (?:this|it|(?:my |the |this )?(?:mix|track|song|audio)) (?:sound )?cleaner|cleaner (?:song|track|audio)|clean (?:this|it) up)\b/.test(text)) return 'repair';
    if (stingerStyle(question) && (state.stingerRequested || stingerSubject(question)) ||
      /\b(?:bpm|chords|arrangement)\b/.test(text) && /\b(?:produce|create|compose|exact daw)\b/.test(text) ||
      state.stingerRequested && !/\b(?:master|mastering|repair|process)\b/.test(text) &&
        (/\b(?:did not make|didn.t make|actually make|produce (?:it|the audio)|make it|bpm)\b/.test(text) ||
        /^(?:now|instead|same|change|set|use)\b/.test(text) &&
          (stingerSeconds(text) != null || !state.lastAudio?.master && requestedCeiling(text) != null))) return 'stinger';
    if (state.lastAudio?.master && requestedCeiling(text) != null &&
        /^(?:now|instead|same|change|set|use|make|try)\b/.test(text)) return 'repair';
    if (/\b(?:master|process)\s+(?:the|this|my|our|it)\b/.test(text) && /\b(?:wav|audio|track|mix|song|lufs|48\s*k)\b/.test(text) ||
        /\b(?:mastering|processing)\b/.test(text) && /\bwav\b/.test(text) && (requestedCeiling(question) != null || requestedLoudness(question) != null)) return 'repair';
    if (/\b(?:fix (?:a |my |the |this )?(?:mix|track|song)|clean (?:this|it|(?:my |the |this )?(?:mix|track|song|audio)) up|clean up (?:this|it|(?:my |the |this )?(?:mix|track|song|audio))|master (?:this|it))\b/.test(text)) return 'repair';
    if (/\b(?:de clip|declip|normali[sz]\w*|clipping|corrected wav|fixed wav)\b/.test(text) &&
      /\b(?:fix|repair|reduce|give|export|bounce|de clip|declip|normali[sz]\w*)\b/.test(text)) return 'repair';
  }

  function pcmWav(sampleRate, channels, count, sample, gain) {
    const buffer = new ArrayBuffer(44 + count * 2);
    const view = new DataView(buffer);
    view.setUint32(0, 0x52494646);
    view.setUint32(4, buffer.byteLength - 8, true);
    view.setUint32(8, 0x57415645);
    view.setUint32(12, 0x666d7420);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    view.setUint32(36, 0x64617461);
    view.setUint32(40, count * 2, true);
    let peak = 0;
    for (let i = 0; i < count; i++) {
      const value = Math.max(-32768, Math.min(32767, Math.round(sample(i) * gain * 32768)));
      view.setInt16(44 + i * 2, value, true);
      peak = Math.max(peak, Math.abs(value) / 32768);
    }
    return {blob: new Blob([buffer], {type: 'audio/wav'}), peak, buffer};
  }

  const isWave = view => view.byteLength >= 12 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57415645;

  function wavSamples(buffer, frameLimit = Infinity, channelLimit = 8) {
    const view = new DataView(buffer);
    if (!isWave(view)) throw Error('Not a RIFF WAV.');
    const end = view.getUint32(4, true) + 8;
    if (end > view.byteLength) throw Error('Truncated WAV.');
    let format, formatSize, data;
    for (let pos = 12; pos + 8 <= end;) {
      const id = view.getUint32(pos), length = view.getUint32(pos + 4, true), start = pos + 8;
      if (start + length > end) throw Error('Truncated WAV chunk.');
      if (id === 0x666d7420 && length >= 16) {
        format = start;
        formatSize = length;
      }
      if (id === 0x64617461 && !data) data = {start, length};
      pos = start + length + (length % 2);
    }
    if (!format || !data?.length) throw Error('Missing WAV audio.');
    let encoding = view.getUint16(format, true);
    const bits = view.getUint16(format + 14, true);
    let validBits = bits;
    if (encoding === 0xfffe) {
      if (formatSize < 40 || view.getUint16(format + 16, true) < 22 ||
          view.getUint32(format + 28) !== 0x00001000 ||
          view.getUint32(format + 32) !== 0x800000aa ||
          view.getUint32(format + 36) !== 0x00389b71) throw Error('Unsupported WAV format.');
      encoding = view.getUint32(format + 24, true);
      validBits = view.getUint16(format + 18, true);
      if (!validBits || validBits > bits || encoding === 3 && validBits !== 32) throw Error('Unsupported WAV bit depth.');
    }
    const channels = view.getUint16(format + 2, true), rate = view.getUint32(format + 4, true);
    const width = bits / 8, align = channels * width;
    if (!(encoding === 1 && [8, 16, 24, 32].includes(bits) || encoding === 3 && bits === 32) ||
      !channels || channels > channelLimit || !rate || rate > 384000 || view.getUint16(format + 12, true) !== align ||
      data.length % align !== 0) throw Error('Unsupported WAV format.');
    const frames = data.length / align;
    if (frames > frameLimit) throw new AudioSizeError();
    const sample = index => {
      const pos = data.start + width * index;
      if (encoding === 3) return view.getFloat32(pos, true);
      if (width === 1) return (view.getUint8(pos) - 128) / 128;
      if (width === 2) return view.getInt16(pos, true) / 32768;
      if (width === 3) return (((view.getUint8(pos + 2) << 24) | (view.getUint16(pos, true) << 8)) >> 8) / 8388608;
      return view.getInt32(pos, true) / 2147483648;
    };
    const tracks = Array.from({length: channels}, () => new Float32Array(frames));
    for (let i = 0; i < frames; i++) {
      for (let channel = 0; channel < channels; channel++) {
        const value = sample(i * channels + channel);
        if (!Number.isFinite(value)) throw Error('Invalid WAV sample.');
        tracks[channel][i] = value;
      }
    }
    return {tracks, rate, bitDepth: validBits};
  }

  function pcm24Wav(rate, tracks, gain) {
    const align = tracks.length * 3, frames = tracks[0].length, length = frames * align;
    const header = new DataView(new ArrayBuffer(44)), pad = length % 2;
    for (const [offset, tag] of [[0, 0x52494646], [8, 0x57415645], [12, 0x666d7420], [36, 0x64617461]]) header.setUint32(offset, tag);
    for (const [offset, value] of [[4, 36 + length + pad], [16, 16], [24, rate], [28, rate * align], [40, length]]) header.setUint32(offset, value, true);
    for (const [offset, value] of [[20, 1], [22, tracks.length], [32, align], [34, 24]]) header.setUint16(offset, value, true);
    const parts = [header.buffer];
    const scale = 8388608;
    for (let start = 0; start < frames; start += rate) {
      const end = Math.min(start + rate, frames), bytes = new Uint8Array((end - start) * align);
      let offset = 0;
      for (let i = start; i < end; i++) {
        for (const track of tracks) {
          const v = gain ? Math.max(-scale, Math.min(scale - 1, Math.round(track[i] * gain * scale + Math.random() - Math.random()))) : 0;
          bytes[offset++] = v & 255;
          bytes[offset++] = v >> 8 & 255;
          bytes[offset++] = v >> 16 & 255;
          track[i] = v / scale;
        }
      }
      parts.push(bytes);
    }
    if (pad) parts.push(new Uint8Array(1));
    return new Blob(parts, {type: 'audio/wav'});
  }

  const clipThreshold = 0.999;
  const db = value => value > 0 ? 20 * Math.log10(value) : null;
  const truePeakPhases = [0.25, 0.5, 0.75].map(phase => {
    const weights = Array.from({length: 16}, (_, i) => {
      const x = phase - (i - 7);
      return Math.sin(Math.PI * x) / (Math.PI * x) * (0.5 + 0.5 * Math.cos(Math.PI * x / 8));
    });
    const sum = weights.reduce((a, b) => a + b);
    return weights.map(weight => weight / sum);
  });
  const truePeakBound = Math.max(...truePeakPhases.map(weights => weights.reduce((sum, weight) => sum + Math.abs(weight), 0)));

  function audioView(channels, sampleRate) {
    return {sampleRate, length: channels[0].length, numberOfChannels: channels.length, getChannelData: i => channels[i]};
  }

  function clipRuns(samples, visit) {
    for (let i = 0; i < samples.length;) {
      const start = i;
      while (i < samples.length && Math.abs(samples[i]) >= clipThreshold) i++;
      if (i - start >= 3) visit(start, i);
      if (i === start) i++;
    }
  }

  function truePeak(samples, rate) {
    const {abs} = Math;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const level = abs(samples[i]);
      if (level > peak) peak = level;
    }
    if (!peak) return 0;
    let threshold = peak / truePeakBound;
    let lastCandidate = -16;
    const phases = rate > 48000 ? [truePeakPhases[1]] : truePeakPhases;
    for (let i = -15; i < samples.length; i++) {
      const head = i + 15;
      if (abs(samples[head]) >= threshold) lastCandidate = head;
      if (lastCandidate < i) continue;
      const start = Math.max(0, -i), end = Math.min(16, samples.length - i);
      for (const weights of phases) {
        let value = 0;
        for (let j = start; j < end; j++) value += weights[j] * samples[i + j];
        const interpolated = abs(value);
        if (interpolated > peak) {
          peak = interpolated;
          threshold = peak / truePeakBound;
        }
      }
    }
    return peak;
  }

  function lowPass(rate, frequency) {
    const a = 1 - Math.exp(-2 * Math.PI * frequency / rate);
    let y = 0;
    return x => y += a * (x - y);
  }

  function biquad(type, rate, frequency, q, gain = 0) {
    const angle = 2 * Math.PI * Math.min(frequency, rate * 0.49) / rate;
    const cos = Math.cos(angle), alpha = Math.sin(angle) / (2 * q), a = 10 ** (gain / 40);
    const [b0, b1, b2, a0, a2] = type === 'bell'
      ? [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, 1 - alpha / a]
      : type === 'highpass'
        ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, 1 - alpha]
        : [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, 1 - alpha];
    let z1 = 0, z2 = 0;
    return x => {
      const y = b0 / a0 * x + z1;
      z1 = b1 / a0 * x + 2 * cos / a0 * y + z2;
      z2 = b2 / a0 * x - a2 / a0 * y;
      return y;
    };
  }

  function correctiveTone(input, rate, vocalOnly) {
    const bands = [[20, 80], [200, 450], [2500, 5000], [5000, 9000], [1000, 4000]];
    const rms = bands.map(([lo, hi]) => {
      if (lo >= rate / 2) return 0;
      let power = 0;
      for (const track of input) {
        const high = biquad('highpass', rate, lo, Math.SQRT1_2);
        const low = biquad('lowpass', rate, hi, Math.SQRT1_2);
        for (const sample of track) power += low(high(sample)) ** 2;
      }
      return Math.sqrt(power / (input.length * input[0].length));
    });
    const relative = level => 20 * Math.log10(Math.max(level, 1e-10) / Math.max(rms[4], 1e-10));
    const mud = relative(rms[1]), presence = -relative(rms[2]), harshness = relative(rms[3]);
    const gains = [mud > 6 ? -Math.min(4, 1.5 + (mud - 6) / 4) : 0,
      rms[4] > 1e-10 && presence > 8 ? Math.min(2.5, 1 + (presence - 8) / 4) : 0,
      harshness > 0 ? -Math.min(3, 1.5 + harshness / 4) : 0];
    const highPassHz = vocalOnly ? 80 : 30;
    for (const track of input) {
      const highPass = biquad('highpass', rate, highPassHz, Math.SQRT1_2);
      const bells = [[300, 1.1], [3500, 0.9], [5500, 1.4]]
        .flatMap(([frequency, q], i) => gains[i] && frequency < rate / 2
          ? [biquad('bell', rate, frequency, q, gains[i])] : []);
      for (let i = 0; i < track.length; i++) {
        let value = highPass(track[i]);
        for (const filter of bells) value = filter(value);
        track[i] = value;
      }
    }
    return {highPassHz, rms, gains};
  }

  function glueTracks(tracks, rate) {
    const attack = Math.exp(-1 / (rate * 0.015)), release = Math.exp(-1 / (rate * 0.120));
    let reduction = 0, max = 0, power = 0;
    for (let i = 0; i < tracks[0].length; i++) {
      let linkedPower = 0;
      for (const track of tracks) linkedPower = Math.max(linkedPower, track[i] ** 2);
      const rmsTime = linkedPower > power ? attack : release;
      power = rmsTime * power + (1 - rmsTime) * linkedPower;
      const over = 10 * Math.log10(power) + 16;
      const target = Math.min(3.5, 0.6 * (over <= -3 ? 0 : over >= 3 ? over : (over + 3) ** 2 / 12));
      const time = target > reduction ? attack : release;
      reduction = time * reduction + (1 - time) * target;
      max = Math.max(max, reduction);
      const gain = 10 ** (-reduction / 20);
      for (const track of tracks) track[i] *= gain;
    }
    return max;
  }

  function correlations(left, right, rate) {
    const lpf = lowPass(rate, 120), rpf = lowPass(rate, 120);
    let ll = 0, rr = 0, lr = 0, sl = 0, sr = 0, cross = 0;
    for (let i = 0; i < left.length; i++) {
      const a = left[i], b = right[i], x = lpf(a), y = rpf(b);
      ll += a * a; rr += b * b; lr += a * b;
      sl += x * x; sr += y * y; cross += x * y;
    }
    return {stereoCorrelation: ll && rr ? lr / Math.sqrt(ll * rr) : null,
      subCorrelation: sl && sr ? cross / Math.sqrt(sl * sr) : null};
  }

  function downsampleMaster(tracks, rate, outputRate) {
    const ratio = rate / outputRate;
    return tracks.map(track => {
      const stages = [0, 1, 2, 3].map(i =>
        biquad('lowpass', rate, outputRate * 0.42, 1 / (2 * Math.cos((2 * i + 1) * Math.PI / 16))));
      for (let i = 0; i < track.length; i++) {
        let value = track[i];
        for (const filter of stages) value = filter(value);
        track[i] = value;
      }
      const length = Math.max(1, Math.round(track.length / ratio));
      for (let i = 0; i < length; i++) {
        const x = i * ratio, lo = Math.floor(x);
        track[i] = track[lo] + (x - lo) * (track[Math.min(lo + 1, track.length - 1)] - track[lo]);
      }
      return track.subarray(0, length);
    });
  }

  function vocalsOnly(question, name) {
    return /\b(?:vocals?[- ]only|isolated vocals?|just (?:my |the )?vocals?|a cappella|acapella)\b/i.test(question)
      || /(?:^|[ _-])(?:vocals?|a[ _-]?cappella)(?:\.[^.]+$)/i.test(name);
  }

  function masterWav({tracks, rate, bitDepth, wave, name}, vocalOnly, ceiling = -1.4, targetLufs = -14) {
    const frames = tracks[0].length, outputRate = wave ? Math.min(rate, 96000) : rate;
    const before = inspectSamples(audioView(tracks, rate), bitDepth);
    const clipped = before.clippedSamples ? tracks.map(track => {
      const marks = new Uint8Array(Math.ceil(frames / 8));
      clipRuns(track, (start, end) => {
        for (let i = start; i < end; i++) marks[i >> 3] |= 1 << (i & 7);
      });
      return marks;
    }) : [];
    const tone = correctiveTone(tracks, rate, vocalOnly);
    const gainReduction = glueTracks(tracks, rate);
    let repaired = false;
    for (const [channel, restored] of tracks.entries()) {
      const marks = clipped[channel];
      const marked = i => marks[i >> 3] & (1 << (i & 7));
      for (let end = 0; marks && end < frames;) {
        const start = end++;
        if (!marked(start)) continue;
        while (end < frames && marked(end)) end++;
        if (start < 2 || end + 1 >= frames) continue;
        repaired = true;
        const a = restored[start - 1], b = restored[end], span = end - start + 1;
        const m0 = Math.max(-2, Math.min(2, (a - restored[start - 2]) * span));
        const m1 = Math.max(-2, Math.min(2, (restored[end + 1] - b) * span));
        for (let i = start; i < end; i++) {
          const t = (i - start + 1) / span, t2 = t * t, t3 = t2 * t;
          restored[i] = (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * m0 +
            (-2 * t3 + 3 * t2) * b + (t3 - t2) * m1;
        }
      }
      const dc = biquad('highpass', rate, 10, Math.SQRT1_2);
      const preGain = 10 ** (-3 / 20);
      for (let i = 0; i < frames; i++) restored[i] = dc(restored[i]) * preGain;
    }
    if (tracks.length === 2 && correlations(...tracks, rate).subCorrelation < 0.85) {
      const low = biquad('lowpass', rate, 120, Math.SQRT1_2);
      for (let i = 0; i < frames; i++) {
        const side = low((tracks[0][i] - tracks[1][i]) / 2);
        tracks[0][i] -= side;
        tracks[1][i] += side;
      }
    }
    const output = rate > outputRate ? downsampleMaster(tracks, rate, outputRate) : tracks;
    const lufs = estimateLoudness(audioView(output, outputRate));
    const peak = Math.max(...output.map(track => truePeak(track, outputRate)));
    const gain = Math.min(targetLufs == null || lufs == null ? 1 : 10 ** ((targetLufs - lufs) / 20),
      peak ? peakCeilingGain(ceiling, peak, 8388608) : 1);
    const blob = pcm24Wav(outputRate, output, gain);
    const after = inspectSamples(audioView(output, outputRate), 24);
    const rateLabel = (outputRate / 1000).toString().includes('.')
      ? (outputRate / 1000).toString().replace('.', 'k') : outputRate / 1000 + 'k';
    return {blob, name: name.replace(/\.[^.]+$/, '') + '_AlanMaster_24bit_' + rateLabel + '.wav', before, after,
      targetLufs, ceiling, repaired, severe: before.clippedSamples / (frames * tracks.length) > 0.01,
      tone, gainReduction, inputRate: rate, outputRate};
  }

  function peakCeilingGain(ceiling, peak, scale) {
    return Math.max(0, 10 ** ((Math.min(0, ceiling) - 0.01) / 20) - 1.5 * truePeakBound / scale) / peak;
  }

  function synthesizeStinger({profile = 'acoustic', bpm = 96, seed = 0, seconds = 15, ceiling} = {}) {
    if (!validStingerLength(seconds)) return;
    const rate = stingerRate, length = Math.round(seconds * rate);
    const {notes, harmonic, decay} = stingerProfiles[profile];
    const beatLength = 60 / bpm, barLength = 4 * beatLength, lastBar = Math.ceil(seconds / barLength) - 1;
    const chords = notes.map(chord => chord.map(note => 440 * 2 ** ((note - 69) / 12) * 2 * Math.PI));
    const samples = new Float32Array(length);
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const time = i / rate, bar = Math.floor(time / barLength);
      const local = time % barLength, beat = Math.floor(local / beatLength), step = local % beatLength;
      const chord = chords[chordIndex(bar, lastBar)], note = chord[1 + (beat + seed % 7) % (chord.length - 1)] * (bar === 2 ? 4 : 2);
      const wave = profile === 'tech' ? Math.sin(note * step + 1.3 * Math.sin(note * step * 2))
        : Math.sin(note * step) + harmonic * Math.sin(2 * note * step);
      const pluck = 0.27 * Math.min(1, step / 0.012) * Math.exp(-step * decay) *
        wave;
      const pad = 0.035 * Math.min(1, local / 0.15, (barLength - local) / 0.17) *
        chord.reduce((sum, f) => sum + Math.sin(f * local), 0);
      const bass = bar && beat % 2 === 0 ? 0.18 * Math.sin(chord[0] * step / 2) *
        Math.min(1, step / 0.035) * Math.exp(-step * 4) : 0;
      const wood = profile !== 'cinematic' && (profile === 'upbeat' || bar >= 3) && beat % 2 === 1
        ? 0.07 * Math.sin(8100 * step) * Math.exp(-step * 73) : 0;
      samples[i] = (pluck + pad + bass + wood) * Math.min(1, time / 0.01, (seconds - time) / 0.05);
      peak = Math.max(peak, Math.abs(samples[i]));
    }
    const gain = !peak ? 1 : ceiling == null ? peakTarget / peak : peakCeilingGain(ceiling, truePeak(samples, rate), 32768);
    const audio = pcmWav(rate, 1, length, i => samples[i], gain);
    const {tracks} = wavSamples(audio.buffer);
    return {...audio, name: 'alan-launch-stinger-' + seconds + 's.wav', truePeakDbtp: db(truePeak(tracks[0], rate))};
  }

  const oneTrack = "I clean one song at a time right now — send your finished track or one audio file and I'll clean it up.";
  const isAudioFile = file => /^audio\//i.test(file.type || '') || /\.(wav|mp3|m4a|ogg|flac)$/i.test(file.name);
  const mobileMemoryLimit = 'This song file is too large for phone memory. Try trimming it under 5 minutes, saving a smaller copy, or using a computer.';
  class AudioSizeError extends Error {}

  function attachmentLimits(mobile) {
    return {fileLimit: (mobile ? 150 : 350) * 1000 * 1000, frameLimit: mobile ? 30_000_000 : Infinity};
  }

  function rememberAudio(files, state) {
    state.lastAudio = undefined;
    state.wavMetadata = undefined;
    state.audioError = undefined;
    const tracks = files.filter(isAudioFile);
    state.audioAttachmentCount = tracks.length;
    const mobile = ['ios', 'android'].includes(chatPlatform(globalThis.navigator));
    const file = tracks[0];
    const pending = tracks.length === 1 ? decodeAudio(file, attachmentLimits(mobile)).then(decoded => {
      if (state.pendingAudio === pending) state.lastAudio = {name: file.name, file, mobile, ...decoded};
    }).catch(error => {
      if (state.pendingAudio === pending && error instanceof AudioSizeError) state.audioError = mobile
        ? mobileMemoryLimit : 'This file is over the size limit. Trim it or save a smaller copy and try again.';
    }) : undefined;
    state.pendingAudio = pending;
    return tracks;
  }

  async function decodeAudio(file, {fileLimit, frameLimit = Infinity, channelLimit = 8}) {
    if (file.size > fileLimit) throw new AudioSizeError();
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > fileLimit) throw new AudioSizeError();
    const header = new DataView(bytes);
    if (isWave(header) || /\.wav$/i.test(file.name || '') || /^(?:audio\/(?:x-)?wav|audio\/wave)$/i.test(file.type || '')) {
      return {...wavSamples(bytes, frameLimit, channelLimit), wave: true};
    }
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) throw Error('Audio decoding unavailable.');
    const flac = header.byteLength >= 42 && header.getUint32(0) === 0x664c6143 && (header.getUint8(4) & 127) === 0
      ? header.getUint32(18) : 0;
    const context = new Audio();
    try {
      const audio = await context.decodeAudioData(bytes);
      if (audio.length > frameLimit) throw new AudioSizeError();
      if (!audio.length || !audio.numberOfChannels || audio.numberOfChannels > channelLimit) throw Error('Unsupported audio format.');
      return {rate: audio.sampleRate, sourceRate: flac ? flac >>> 12 : undefined,
        bitDepth: flac ? ((flac >>> 4) & 31) + 1 : undefined,
        tracks: Array.from({length: audio.numberOfChannels}, (_, i) => audio.getChannelData(i))};
    } finally {
      await context.close?.();
    }
  }

  async function attachedAudioDeliverable(question, state) {
    while (state.pendingAudio) {
      const pending = state.pendingAudio;
      await pending;
      if (state.pendingAudio === pending) break;
    }
    const entry = state.lastAudio;
    const intent = audioIntent(question, state);
    const ceiling = requestedCeiling(question);
    const previousCeiling = entry?.master?.ceiling;
    const loudness = requestedLoudness(question);
    const target = loudness ?? (ceiling != null ? null : entry?.master?.targetLufs);
    if (intent === 'repair' && entry?.master && entry.file &&
        (entry.master.tone.highPassHz !== (vocalsOnly(question, entry.name) ? 80 : 30)
          || ceiling != null && (ceiling !== previousCeiling || loudness == null && entry.master.targetLufs != null)
          || loudness != null && loudness !== entry.master.targetLufs)) {
      let fresh;
      try {
        fresh = await decodeAudio(entry.file, attachmentLimits(entry.mobile));
      } catch {
        if (state.lastAudio === entry) return audioDeliverable(question, state, null);
      }
      if (state.lastAudio !== entry) return attachedAudioDeliverable(question, state);
      Object.assign(entry, fresh, {master: undefined});
    }
    return audioDeliverable(question, state, state.lastAudio, ceiling ?? previousCeiling, intent, target);
  }

  function truePeakText(measured, ceiling) {
    const peak = measured == null ? 'silence' : measured.toFixed(2) + ' dBTP';
    return ' Measured true peak of the WAV: ' + peak + (ceiling == null ? '.'
      : ' (ceiling ' + (Number.isInteger(ceiling) ? ceiling.toFixed(1) : ceiling) + ' dBTP).');
  }

  function audioDeliverable(question, state, lastAudio = state.lastAudio,
      ceiling = requestedCeiling(question) ?? lastAudio?.master?.ceiling, intent = audioIntent(question, state),
      loudness = requestedLoudness(question) ?? (requestedCeiling(question) == null ? lastAudio?.master?.targetLufs : null)) {
    if (intent === 'stinger') {
      state.stingerRequested = true;
      const plan = stingerPlan(question, state);
      const text = stingerArrangement(plan);
      const audio = synthesizeStinger(plan);
      return audio ? {text: text + '\n' + truePeakText(audio.truePeakDbtp, plan.ceiling).trim(), audio} : {text};
    }
    if (intent !== 'repair') return;
    if (state.audioAttachmentCount > 1) return {text: oneTrack};
    if (state.audioError) return {text: state.audioError};
    if (!lastAudio) return {text: state.audioAttachmentCount
      ? 'I couldn’t open this audio file. The original is unchanged. Try another copy from your music app.'
      : 'Share one audio file and I’ll clean up a copy. I don’t have a song to work on yet.'};
    try {
      const vocalOnly = vocalsOnly(question, lastAudio.name);
      const input = lastAudio.buffer ? {...wavSamples(lastAudio.buffer), wave: true, name: lastAudio.name} : lastAudio;
      if (input.tracks?.length > 2) return {text: 'I can check this recording, but I can only clean up mono or stereo. Send a mono or stereo copy to master.'};
      const audio = input.master ??= masterWav(input, vocalOnly, ceiling, loudness);
      if (lastAudio.tracks) {
        lastAudio.measurement ??= trackMeasurement(lastAudio, audio.before);
        delete lastAudio.tracks;
      }
      const [mud, presence, harshness] = audio.tone.gains;
      const steps = ['Cut deep rumble', mud && 'cleared muddy tones', presence && 'brought out detail',
        harshness && 'softened sharp highs', audio.gainReduction >= 0.1 && 'smoothed volume jumps',
        audio.repaired && 'reduced distortion from overloaded spots',
        audio.targetLufs != null && audio.after.estimatedLufs != null && Math.abs(audio.after.estimatedLufs - audio.targetLufs) < 0.5
          ? 'set the volume for streaming' : 'kept the loudest moments in check'].filter(Boolean);
      return {audio, text: steps.join(', ') + ' — your download is ready. The original is unchanged.' +
        (audio.targetLufs == null ? ' Applied the peak ceiling without a loudness target.'
          : requestedCeiling(question) == null && requestedLoudness(question) == null ? ''
          : ' Loudness target: ' + audio.targetLufs + ' LUFS' +
            (audio.after.estimatedLufs == null ? '.' : '; measured ' + audio.after.estimatedLufs.toFixed(1) + ' LUFS in the WAV.')) +
        (requestedCeiling(question) == null && requestedLoudness(question) == null ? '' : truePeakText(audio.after.truePeakDbtp, audio.ceiling)) +
        (audio.inputRate !== audio.outputRate ? ' I saved the copy at 96 kHz because the original was higher.' : '') +
        (audio.severe ? ' Some sound was lost in the recording and can’t be recovered.' : '')};
    } catch {
      return {text: 'I couldn’t process this audio file. The original is unchanged. Try again with an uncompressed copy from your music app.'};
    }
  }

  function estimateLoudness(audio) {
    const rate = audio.sampleRate;
    if (!rate || audio.numberOfChannels > 2) return null;
    const hop = Math.round(rate * 0.1);
    const powers = new Float64Array(Math.floor(audio.length / hop));
    if (powers.length < 4) return null;
    const k1 = Math.tan(Math.PI * 1681.974450955533 / rate);
    const q1 = 0.7071752369554196;
    const vh = 10 ** (3.999843853973347 / 20);
    const vb = vh ** 0.4996667741545416;
    const d1 = 1 + k1 / q1 + k1 ** 2;
    const k2 = Math.tan(Math.PI * 38.13547087602444 / rate);
    const q2 = 0.5003270373238773;
    const d2 = 1 + k2 / q2 + k2 ** 2;
    const biquad = ([b0, b1, b2], [a1, a2]) => {
      let z1 = 0, z2 = 0;
      return x => {
        const y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
      };
    };
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const shelf = biquad([(vh + vb * k1 / q1 + k1 ** 2) / d1, 2 * (k1 ** 2 - vh) / d1, (vh - vb * k1 / q1 + k1 ** 2) / d1],
        [2 * (k1 ** 2 - 1) / d1, (1 - k1 / q1 + k1 ** 2) / d1]);
      const highPass = biquad([1, -2, 1], [2 * (k2 ** 2 - 1) / d2, (1 - k2 / q2 + k2 ** 2) / d2]);
      const samples = audio.getChannelData(channel);
      for (let block = 0; block < powers.length; block++) {
        for (let i = block * hop; i < (block + 1) * hop; i++) powers[block] += highPass(shelf(samples[i])) ** 2 / hop;
      }
    }
    const blocks = [];
    const loudness = energy => -0.691 + 10 * Math.log10(energy);
    for (let i = 3; i < powers.length; i++) {
      const energy = (powers[i - 3] + powers[i - 2] + powers[i - 1] + powers[i]) / 4;
      if (loudness(energy) > -70) blocks.push(energy);
    }
    if (!blocks.length) return null;
    const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
    const gate = mean(blocks) / 10;
    return loudness(mean(blocks.filter(energy => energy > gate)));
  }

  function trackMeasurement({tracks, rate, sourceRate, bitDepth, wave}, stats = inspectSamples(audioView(tracks, rate), bitDepth)) {
    return {sampleRate: wave ? rate : sourceRate, bitDepth, channels: tracks.length,
      duration: tracks[0].length / rate, measuredRate: rate, resampled: !wave && sourceRate !== rate, ...stats};
  }

  async function analyzeAudio(file, metadata = {}, cached) {
    try {
      if (metadata.duration > 600 && !cached) throw Error('Audio preview unavailable.');
      const decoded = cached || await decodeAudio(file, {fileLimit: 64 * 1024 * 1024});
      const measurements = decoded.measurement ??= trackMeasurement(decoded);
      return {...metadata, ...measurements, sampleRate: measurements.sampleRate ?? metadata.sampleRate,
        bitDepth: measurements.bitDepth ?? metadata.bitDepth};
    } catch {
      return {...metadata, measurementUnavailable: true};
    }
  }

  function describeAudio(info) {
    return [
      info.sampleRate && number(info.sampleRate) + ' Hz', info.bitDepth && info.bitDepth + '-bit',
      info.channels && info.channels + ' ch', info.duration != null && number(info.duration) + ' s',
      'peakDbfs' in info && (info.peakDbfs == null ? 'silent sample peak' : number(info.peakDbfs) + ' dBFS sample peak'),
      info.fullScale != null && info.fullScale + ' full-scale samples' + (info.fullScale ? ' (possible clipping)' : ''),
      info.estimatedLufs != null ? number(info.estimatedLufs) + ' LUFS estimated integrated'
        : info.rmsDbfs != null && number(info.rmsDbfs) + ' dBFS unweighted RMS (integrated LUFS unavailable)',
      info.truePeakDbtp != null && info.truePeakDbtp.toFixed(2) + ' dBTP (' + (info.measuredRate > 48000 ? 2 : 4) + '× estimate)',
      info.clippedSamples != null && info.clippedSamples + ' samples in clipped runs' + (info.clippingStarts?.length
        ? ' at ' + info.clippingStarts.map(time => {
          const tenths = Math.round(time * 10);
          return String(Math.floor(tenths / 600)).padStart(2, '0') + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
        }).join(', ') : ''),
      info.crestDb != null && info.crestDb.toFixed(1) + ' dB crest' + (info.crestDb < 6 || info.crestDb > 16 ? ' (outside 6–16 dB)' : ''),
      info.dcOffset != null && 'DC offset ' + info.dcOffset.toFixed(4) + (info.dcOffset > 0.002 ? ' (high)' : ''),
      info.stereoCorrelation != null && 'stereo correlation ' + info.stereoCorrelation.toFixed(2) + (info.stereoCorrelation < 0.2 ? ' (low)' : ''),
      info.subCorrelation != null && 'sub correlation ' + info.subCorrelation.toFixed(2) + (info.subCorrelation < 0.85 ? ' (low)' : ''),
      info.harshnessRatio != null && '2.5–6 kHz energy estimate ' + (100 * info.harshnessRatio).toFixed(1) + '%',
      info.resampled && 'levels measured after browser decoding',
      info.measurementUnavailable && 'sample measurements unavailable'
    ].filter(Boolean).join(' · ');
  }

  return {sources, reply, checkedReply, smellCheckReply, supportReply, quickReply, chatPlatform, localDoer, clearBusinessFacts, onlineReply, dailyCapNote, appendDailyCapNote, audioDeliverable, attachedAudioDeliverable, rememberAudio, isAudioFile, oneTrack, synthesizeStinger, brandManagerCue, editionRole, isIdentityQuestion, hasReferenceIntent, isLedgerCsv, isCashQuestion, rememberCsv: analytics.rememberCsv, analyticsReply, analyzeAudio, inspectSamples, describeAudio, mepTemplates, mepGates};
})();

if (typeof module !== 'undefined') module.exports = offlineBrain;
