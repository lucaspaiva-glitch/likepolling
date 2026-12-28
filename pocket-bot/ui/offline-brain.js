const offlineBrain = (() => {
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
    facts.price ||= clean(text.match(/(?:retails? for|priced at|sells? for)\s+((?:R\$|US\$|\$|€|£)\s*\d+(?:[.,]\d+)?)/i)?.[1]);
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
    revenue: 'revenue|sales|net sales', cogs: 'cogs|cost of goods sold', burn: '(?<!\\bnet\\s+(?:cash\\s+)?)burn|operating (?:burn|expenses)|opex',
    deficit: 'net\\s+(?:cash\\s+)?burn|(?:operating )?deficit',
    cash: 'cash balance|cash on hand|cash|cash reserves', units: 'units sold|units|volume',
    price: 'unit price|price per unit|selling price|retail price|price',
    unitCost: 'unit cost|cost per unit|cogs per unit', fees: 'fees per unit|unit fees', budget: 'budget|spend cap'
  };
  const periodToken = '(?:monthly|annual(?:ly)?|yearly|quarterly|january|february|march|april|may|june|july|august|september|october|november|december)(?:\\s+\\d{4}\\b)?';
  function reportingPeriod(raw = '') {
    const period = raw.toLowerCase().trim();
    if (/^annual(?:ly)?$|^yearly$/.test(period)) return 'annual';
    return period || undefined;
  }
  function amount(raw) {
    const matched = String(raw ?? '').trim().match(new RegExp(/^(R\$|US\$|USD|BRL|EUR|\$|€|£)?\s*/.source
      + '(' + numeral + ')' + /(?:\s*(million|thousand|[km]))?$/.source, 'i'));
    if (!matched) return;
    const [, sign, digits, scale] = matched;
    const currency = ({'R$': 'BRL', 'US$': 'USD', '$': 'USD', '€': 'EUR', '£': 'GBP'})[sign] || sign?.toUpperCase();
    const decimalComma = digits.lastIndexOf(',') > digits.lastIndexOf('.')
      && (digits.includes('.') || /,\d{1,2}$/.test(digits));
    const value = Number(decimalComma ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, ''))
      * ({k: 1e3, thousand: 1e3, m: 1e6, million: 1e6}[scale?.toLowerCase()] || 1);
    if (Number.isFinite(value)) return {value, currency};
  }

  function financial(text) {
    const values = {};
    const lines = text.split(/[\r\n;]+/);
    for (const [key, words] of Object.entries(financeKeys)) {
      const re = new RegExp('\\b(?:(?<before>' + periodToken + ')\\s+)?(?:' + words + ')'
        + '(?:\\s+(?:for|in)\\s+(?<between>' + periodToken + ')\\b)?'
        + '(?:\\s+(?:is|was|of|at|to|now))?\\s*[:=]?\\s*(?<raw>' + moneyToken + ')(?!\\d|[.,]\\d)(?<percent>\\s*%)?'
        + '(?:\\s+(?:(?:for|in)\\s+)?(?<after>' + periodToken + '|per (?:month|year|quarter))\\b)?', 'gi');
      for (const {groups} of lines.flatMap(line => [...line.matchAll(re)])) {
        const raw = groups.raw.trim();
        const result = amount(raw);
        if (!result) continue;
        const period = reportingPeriod(groups.before || groups.between || groups.after?.toLowerCase()
          .replace(/^per month$/, 'monthly').replace(/^per year$/, 'annual').replace(/^per quarter$/, 'quarterly'));
        if (groups.percent) {
          if (key === 'cogs' && !result.currency) {
            values.cogsPct = {...result, period};
            values.cogs = null;
          }
        } else {
          values[key] = {...result, raw, period};
          if (key === 'cogs') values.cogsPct = null;
        }
      }
    }
    return values;
  }

  const number = value => Number(value.toFixed(2)).toLocaleString('en-US', {maximumFractionDigits: 2});
  const money = (value, currency) => currency ? new Intl.NumberFormat('en-US', {style: 'currency', currency}).format(value) : number(value);
  const financeLabel = key => Object.keys(financeKeys).find(name => new RegExp('^(?:' + financeKeys[name] + ')$').test(key));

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
        const columns = mapped.filter(([key, value]) => value && ['revenue', 'cogs', 'burn', 'units', 'cash'].includes(key));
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

  function cfo({intent, data, ledgers, facts: f}) {
    const d = {...data};
    if (!d.cogs && d.cogsPct && d.revenue) {
      d.cogs = {...d.revenue, period: d.cogsPct.period || d.revenue.period, value: d.revenue.value * d.cogsPct.value / 100};
    }
    const compatible = (...keys) => new Set(keys.map(key => d[key]?.currency).filter(Boolean)).size <= 1;
    const periods = (...keys) => [...new Set(keys.map(key => d[key]?.period).filter(Boolean))];
    const exact = (...keys) => keys.every(key => d[key]) && compatible(...keys) && periods(...keys).length <= 1;
    const periodMismatch = (...keys) => 'Reporting periods don’t match: ' + keys.filter(key => d[key]?.period)
      .map(key => key + ' (' + d[key].period + ')').join(', ') + '. Use figures from the same reporting period.';
    const costGap = (...keys) => keys.filter(key => ledgers.unreadableCosts[key]?.length).map(key =>
      (key === 'cogs' ? 'COGS' : 'Operating burn') + ' is incomplete: missing or unreadable costs in ' + ledgers.unreadableCosts[key].join(', ') + '. Fix those rows before using these totals.').join(' ');
    const fmt = (v, ...keys) => money(v, keys.map(key => d[key]?.currency).find(Boolean));
    const show = key => fmt(d[key].value, key);
    const gross = !costGap('cogs') && exact('revenue', 'cogs') ? d.revenue.value - d.cogs.value : undefined;
    const net = gross != null && !costGap('burn') && exact('revenue', 'cogs', 'burn') ? gross - d.burn.value : undefined;
    const profit = () => costGap('cogs') || (periods('revenue', 'cogs').length > 1 ? periodMismatch('revenue', 'cogs')
      : gross == null ? (!d.revenue && d.cogsPct ? 'COGS is ' + number(d.cogsPct.value) + '% of revenue. I need the revenue amount to calculate gross profit.' : 'Gross profit needs same-period revenue and COGS in the same currency.')
      : 'Gross profit: ' + show('revenue') + ' revenue − ' + show('cogs') + ' COGS = ' + fmt(gross, 'revenue', 'cogs') + '.'
        + (d.revenue.value > 0 ? ' COGS is ' + number(100 * d.cogs.value / d.revenue.value) + '% of revenue; gross margin is ' + number(100 * gross / d.revenue.value) + '%.' : ' No margin percentage with nonpositive revenue.'));
    const operating = () => costGap('cogs', 'burn') || (periods('revenue', 'cogs', 'burn').length > 1 ? periodMismatch('revenue', 'cogs', 'burn')
      : net == null ? 'Use operating burn excluding COGS in the same period and currency as revenue and COGS.'
      : 'Gross profit ' + fmt(gross, 'revenue', 'cogs') + ' less operating burn ' + show('burn') + ' = ' + fmt(net, 'revenue', 'cogs', 'burn')
        + (net < 0 ? ' deficit' : net > 0 ? ' surplus' : ' (break-even)') + '. This assumes operating burn excludes COGS.');
    switch (intent) {
      case 'margin': return profit();
      case 'burn': return operating();
      case 'runway': {
        if (!d.cash && ledgers.cashWarning) return ledgers.cashWarning;
        if (!d.deficit && costGap('cogs', 'burn')) return costGap('cogs', 'burn');
        const keys = d.deficit ? ['deficit'] : ['revenue', 'cogs', 'burn'];
        const tags = periods(...keys);
        if (tags.length > 1) return periodMismatch(...keys);
        const deficit = d.deficit ? d.deficit.value : net == null ? undefined : -net;
        if (deficit == null || !d.cash || !compatible(...keys, 'cash'))
          return 'I need cash on hand plus a monthly operating deficit in the same currency before quoting runway.';
        if (deficit <= 0) return 'No cash runway countdown at these operating inputs: ' + (d.deficit ? 'the supplied deficit is not positive.' : operating());
        const period = tags[0];
        const months = ({annual: 12, quarterly: 3})[period] || 1;
        if (period && keys.some(key => !d[key]?.period))
          return 'Runway needs a common reporting period. ' + keys.filter(key => !d[key]?.period).join(', ') + ' have no period; the supplied ' + period + ' figure can’t be assumed to match.';
        const monthly = deficit / months;
        return 'Runway: ' + show('cash') + ' cash ÷ ' + fmt(monthly, ...keys) + ' monthly deficit = ' + number(d.cash.value / monthly) + ' months'
          + (months > 1 ? ' (' + period + ' deficit divided by ' + months + ').'
            : period ? ', if the monthly inputs hold.' : ', only if the untagged figures are monthly. Confirm the reporting period.');
      }
      case 'unit': {
        const price = d.price || amount(f.price?.match(new RegExp(moneyToken, 'i'))?.[0]);
        const cost = d.unitCost || (!costGap('cogs') && d.units?.value > 0 && exact('units', 'cogs')
          ? {value: d.cogs.value / d.units.value, currency: d.cogs.currency} : undefined);
        if (!d.unitCost && costGap('cogs')) return costGap('cogs');
        if (!price || !cost || new Set([price.currency, cost.currency, d.fees?.currency].filter(Boolean)).size > 1)
          return 'Unit economics need a selling price and unit COGS in one currency (or total COGS and units for the same period).';
        const currency = price.currency || cost.currency || d.fees?.currency;
        return 'Per unit: ' + money(price.value, currency) + ' price − ' + money(cost.value, currency) + ' COGS'
          + (d.fees ? ' − ' + money(d.fees.value, currency) + ' fees' : '') + ' = ' + money(price.value - cost.value - (d.fees?.value || 0), currency)
          + (d.fees ? ' after listed fees.' : ' before fees.') + ' Check refunds and fulfillment before treating this as contribution.';
      }
      case 'ledger': return ledgers.notes.length ? ledgers.notes.join(' ') + ' Check period, duplicates and sign conventions before booking.'
        : 'Drop the ledger CSV with revenue, COGS and operating-expense amounts, or type those totals. The brief’s listed price isn’t money received.';
      case 'gaps': return 'Gap check: ' + (costGap('cogs', 'burn') || (['revenue', 'cogs', 'burn', 'cash', 'units'].filter(key => !d[key]).join(', ') || 'amounts present; check dates, currency, duplicate transactions and that operating burn excludes COGS') + '.');
      case 'budget': return (d.budget ? 'Cap the test at ' + show('budget') + '. ' : 'Set a signed-off spend cap that protects committed payments. ') + operating();
      default: return costGap('cogs', 'burn') || (gross == null && periods('revenue', 'cogs').length < 2 ? 'Mark ' + (f.price || 'the listed price') + ' as a selling-price assumption, not revenue. Reconcile orders and refunds, then put COGS and operating expenses on separate lines.' : profit() + ' ' + operating());
    }
  }

  const personaActions = {
    lucas: {
      audit: [/\b(pack|packaging|redesign|audit)\b/i, c => 'OPTIMIZE, provisionally: no unseen artwork gets a GO. Give ' + c.who + ' a five-second shelf read. GO if they name the brand, category and benefit; OPTIMIZE if one gets lost; REDESIGN if they read the wrong category or promise. Change one cue first.'],
      gate: [/\b(gate|feasibility|readiness|validation)\b/i, c => 'Stage-Gate: concept → feasibility → launch → in-market review. Hold at concept until ' + c.who + ' can explain the benefit; then validate the product and willingness to pay ' + c.price + '. No spend on distribution to fix a weak concept.'],
      design: [/\b(leica|teenage|tactile|design|visual|aesthetic|color|colour|look)\b/i, c => 'Borrow Leica’s tactile precision and Teenage Engineering’s restraint, not their logos. Try one recognizable material cue under warm light; compare how quickly ' + c.who + ' can read ' + c.name + ' at small size.'],
      emotion: [/\b(emotion|feeling|think feel do|think, feel|tone|voice)\b/i, c => 'Think / feel / do, Today → Desired: ask ' + c.who + ' what they think now, how they want to feel, and what would make them choose it. Use their words. Keep the delivery warm, not harsh; don’t confuse a like with a choice.'],
      vbb: [/\b(vbb|seven blocks|brand model|positioning|brand book)\b/i, c => 'Build the ABI Visual Brand Board: consumer values, brand ideal, demand segment, functional benefit, emotional benefit, reasons to believe, and personality. Start with ' + c.who + ' and ' + c.promise + '; leave unproved claims out.'],
      evidence: [/\b(evidence|source|measure|proof|data|numbers?)\b/i, c => 'Don’t willy nilly this. ' + (c.facts.proof ? 'The brief lists “' + c.facts.proof + '.” Check the original before printing it.' : 'Get first-party sales, shelf or pilot data; no Wikipedia to fill gaps.') + ' Keep the date, denominator and source.'],
      sacrifice: [/\b(cut|drop|sacrifice|simplif|too much)\w*/i, c => 'Keep ' + c.promise + ' and one proof point. If a detail won’t help ' + c.who + ' choose, park it instead of squeezing both stories onto the pack.'],
      pilot: [/\b(pilot|test|launch|next step)\b/i, c => 'Keep it simple: one buyer, one occasion, one test in ' + c.where + '. Compare with what people buy today and ask for a real choice at ' + c.price + '; no rollout on compliments.'],
      start: [null, c => 'Sell the outcome, not the artifact. Ask ' + c.who + ' which moment makes ' + c.promise + ' worth switching for. Put that in the first line.']
    },
    walt: {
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
          : 'Attach a WAV, MP3 or FLAC bounce. I can inspect the file but can’t infer clipping, levels, or bit depth from a brief.';
      }],
      masking: [/\b(mask|mud|bass|120|300)\w*/i, () => 'Loop the phrase on a scratch copy. Compare vocal and bass together in the 120–300 Hz pocket; identify which loses definition, then try a small dynamic dip on the masker. Bypass at matched gain.'],
      mono: [/\b(mono|phase|width|correlation)\b/i, () => 'Fold down to mono at matched loudness. Listen for a vanishing vocal or thinning low end; bypass wideners one by one. Keep low-end fundamentals centered if the fold-down loses weight.'],
      truepeak: [/\b(true peak|dbtp|headroom|ceiling)\b/i, () => 'Check the final bounce with an oversampling true-peak meter. −1 dBTP is a common streaming ceiling, not a universal delivery spec. Back off gain before adding limiting.'],
      loudness: [/\b(lufs|loudness|normaliz|master)\w*/i, () => 'Measure integrated LUFS over the full bounce and short-term LUFS on the loudest section. −14 LUFS is a common playback reference, not a mastering instruction. Level-match before judging clarity.'],
      safe: [/\b(scratch|save|export|original|reason)\w*/i, () => 'Save As into Work_scratch; leave the original Reason session and exports untouched. Give the next bounce a new version. Make one move, log the time and setting, then A/B before keeping it.'],
      emotion: [/\b(mood|warm|harsh|emotion|feel)\w*/i, () => 'Separate song mood from mix impression. For a warm, non-harsh result, loop the timestamp that feels sharp, check sibilance or upper mids at matched gain, and change only what you actually hear.'],
      ab: [/\b(compare|a\/b|check|verify|listen)\b/i, () => 'Print two short bounces from the same section: baseline and one changed parameter. Level-match, compare on speakers and in mono, and log the timestamp where the word or transient gets clearer.'],
      start: [null, c => 'Mark the first audible problem in “' + c.topic + '” with a timestamp. Level-match against the original and make only one change on a scratch copy.']
    },
    carlos: {
      offer: [/\b(offer|one.page|landing page)\b/i, c => 'One-page offer\nBuyer: ' + c.who + ' in ' + c.where + '.\nPromise: ' + c.promise + '.\nOffer: Try ' + c.name + ' at ' + c.price + '.\nProof: ' + (c.facts.proof || 'Show the real pack and verified claims') + '.\nCTA: See where to try it.'],
      objection: [/\b(objection|expensive|skeptic|pushback|too much)\w*/i, c => 'Don’t open with a discount. Show what ' + c.price + ' buys ' + c.who + ', plus one factual reason to try it. Log whether the objection is price, availability or disbelief.'],
      price: [/\b(price|pricing|value|cost|discount)\b/i, c => 'Put ' + c.price + ' next to the actual pack, not a vague premium line. Ask ' + c.who + ' in ' + c.where + ' what they would buy instead at that price; compare like pack sizes.'],
      proof: [/\b(proof|claim|evidence|demo)\b/i, c => 'Build the proof kit before sending traffic: actual pack, short real demonstration, one checkable fact' + (c.facts.proof ? ' (“' + c.facts.proof + ',” once substantiated)' : '') + '. No invented endorsements or performance claims.'],
      touch: [/\b(touch|cta|cadence|funnel|channel|outreach|short)\b/i, c => 'One job per touch: open on a buying occasion in ' + c.where + ', show ' + c.name + ', then “See where to try it.” Leave price objections to the page; compare qualified clicks, not views.'],
      buyer: [/\b(buyer|audience|segment|angle)\b/i, c => 'Start with ' + c.who + ' in ' + c.where + ', not everyone who could buy. Ask what they would buy in that moment today, then build the angle against that named alternative.'],
      hook: [/\b(hook|headline|copy|tagline|script)\b/i, c => 'Try “' + c.name + ' — try it in ' + c.where + ' for ' + c.price + '” against an occasion-led line filmed with ' + c.who + '. Same offer and CTA; change only the opening and count qualified clicks.'],
      start: [null, c => 'Write for ' + c.who + '. Sell the buying outcome in one line and make trying ' + c.name + ' in ' + c.where + ' the only next step.']
    }
  };
  const cfoIntents = {
    runway: /\b(runway|months left)\b/i, unit: /\b(unit economics|per unit|unit cost|contribution)\b/i,
    ledger: /\b(csv|ledger|sum|totals|reconcil)\w*/i, gaps: /\b(gaps?|missing|unknown|verify|double.count)\b/i,
    budget: /\b(budget|spend cap)\b/i, burn: /\b(deficit|surplus|break.even|operating burn|burn)\b/i,
    margin: /\b(margin|gross profit|cogs %|cogs percentage)\b/i
  };
  const alternatives = {
    lucas: {
      audit: c => 'Keep the current pack as control. Mock one alternate, hide the brand name, and see which one ' + c.who + ' can still identify. That tells us whether to optimize the cue or redesign it.',
      gate: c => 'Make the next gate smaller: test a concept at ' + c.price + ' without paying to roll it out. If ' + c.who + ' cannot explain what changes for them, stay in concept.',
      start: c => 'Keep the first choice narrow: ask ' + c.who + ' when they would choose ' + c.name + ' over the thing they buy now. Don’t add a second benefit to fix a weak first one.'
    },
    walt: {
      trade: c => 'If the choice is still tied, time-box both options to the same ' + c.where + ' budget and compare reversible cost per paid trial. The launch lead picks one; the other goes on the agenda.',
      risk: c => 'Write an escalation trigger for ' + c.where + ': if the cap or timeline slips, the launch lead pauses the next purchase and brings back the result before rebooking.',
      start: c => 'Protect the current decision and narrow scope to ' + c.where + '. List what the new ask displaces; no resource moves until one owner accepts that trade.'
    },
    alan: {
      masking: () => 'If the dip makes the bass thin, undo it. Try a narrow vocal pocket only during the masked words; check the result in mono against the untouched bounce.',
      loudness: () => 'If turning the bounce down fixes fatigue, stop there. If the fatigue stays at matched level, listen for sibilance or an over-forward instrument before reaching for a limiter.',
      start: c => 'Leave the source alone. Compare the disputed passage in “' + c.topic + '” at the same playback level on two systems; report which frequency or element changes.'
    },
    carlos: {
      hook: c => 'Pivot the hook from the product to the occasion: “' + c.where + ', what’s your go-to when you need ' + c.promise + '?” Then show ' + c.name + ' and ' + c.price + ' as the offer, not the opening.',
      price: c => 'Keep ' + c.price + ' fixed for the next test. Compare an occasion-first pitch with a pack-first pitch, while holding the audience in ' + c.where + ' and the CTA constant.',
      start: c => 'Don’t broaden the whole funnel. Pick one objection from ' + c.who + ' in ' + c.where + ', answer it with proof, and see if more people take the same next step.'
    }
  };

  const voice = {
    lucas: {
      role: ['I’m Lucas. Give me a brief, rough cut or brand idea. I’ll help you choose the opening, cut what distracts, and turn the strongest idea into a buyer test. I don’t edit or publish the film for you.',
        'Sou o Lucas. Traga um roteiro, um corte bruto ou uma ideia de marca. Eu ajudo a escolher a abertura, cortar distrações e testar a ideia com quem compra. Não edito nem publico o filme por você.',
        'Soy Lucas. Dame un guion, un montaje preliminar o una idea de marca. Te ayudo a elegir la apertura, quitar lo que distrae y probar la idea con compradores. No edito ni publico el vídeo por ti.'],
      value: ['Keep the free chatbot if you just want ideas. I’m for turning a brief into a creative decision: one opening, one cut, one buyer test.',
        'Fique com o chatbot grátis se só quer ideias. Eu ajudo a transformar um briefing em decisão criativa: uma abertura, um corte e um teste com compradores.',
        'Quédate con el chatbot gratis si solo quieres ideas. Yo convierto un encargo en una decisión creativa: una apertura, un corte y una prueba con compradores.'],
      domain: ['Keep the rough voice memo. Open on a close-up of hands making the work while the real voice comes in. Cut the glossy montage: the maker’s voice and one visible detail show what the studio cares about better than a reel of polish.',
        'Abra com mãos fazendo o trabalho, em plano fechado, junto da voz real de quem fez. Corte a montagem polida: uma ação e uma voz de verdade mostram o lado humano da marca sem precisar anunciar luxo.',
        'Abre con un primer plano de las manos trabajando y la voz real de quien lo hizo. Corta el montaje pulido: una acción y una voz de verdad muestran el lado humano de la marca sin vender lujo.'],
      next: ['O que você quer que o comprador entenda no primeiro olhar? Traga um exemplo; eu ajudo a escolher um sinal de marca e cortar o resto.',
        '¿Qué debe entender el comprador a primera vista? Dame un ejemplo; te ayudo a elegir una señal de marca y cortar el resto.']
    },
    walt: {
      role: ['I’m Walt. Put the competing priorities on the table. I’ll pick the next move, name one owner, say what waits and set a check-in metric. You still approve spend and launches.',
        'Sou o Walt. Liste as prioridades em disputa. Eu ajudo a escolher o próximo passo, indicar um responsável e definir o que espera e como medir. Você aprova gastos e lançamentos.',
        'Soy Walt. Pon las prioridades sobre la mesa. Te ayudo a elegir el siguiente paso, nombrar a un responsable y decidir qué espera y cómo medirlo. Tú apruebas gastos y lanzamientos.'],
      value: ['Use the free chatbot for general questions. Use me when a decision is stuck: one priority, one owner, one measure. If that isn’t a recurring need, don’t buy.',
        'Use o chatbot grátis para perguntas gerais. Use o Walt quando uma decisão travar: uma prioridade, um responsável e uma métrica. Se não precisa disso sempre, não compre.',
        'Usa el chatbot gratis para preguntas generales. Úsame cuando una decisión se atasque: una prioridad, un responsable y una métrica. Si no lo necesitas a menudo, no compres.'],
      domain: ['Fix checkout first. Give the checkout engineer the available time; park the deck, campaign and feature work until people can pay. Tomorrow, measure failed payments divided by checkout attempts and verify the fix with a test purchase.',
        'Corrija a cobrança primeiro. A pessoa responsável pelo checkout assume; deixe a campanha e os extras para depois. Amanhã, confira a taxa de falhas por tentativa de pagamento e faça uma compra de teste.',
        'Corrige el fallo de cobro primero. La persona responsable del checkout se encarga; la campaña y las mejoras esperan. Mañana mide los pagos fallidos sobre los intentos de pago y haz una compra de prueba.'],
      next: ['Qual decisão está travada? Diga as opções e o prazo; eu ajudo a escolher um responsável e uma métrica.',
        '¿Qué decisión está atascada? Dame las opciones y el plazo; te ayudo a elegir un responsable y una métrica.']
    },
    arnold: {
      role: ['I’m Arnold. Give me sales, refunds and costs or a ledger. I can calculate margins and runway, reconcile totals and flag missing evidence. I won’t invent a cost or file your taxes.',
        'Sou o Arnold. Passe vendas, reembolsos e custos, ou um extrato. Posso calcular margem e fôlego de caixa, conciliar os totais e apontar dados faltantes. Não invento custos nem envio declarações.',
        'Soy Arnold. Dame ventas, reembolsos y costes, o un extracto. Puedo calcular el margen y la autonomía de caja, conciliar totales y señalar datos que falten. No invento costes ni presento declaraciones.'],
      value: ['Don’t pay for the same answer twice. My job is the repeatable CFO workflow: reconcile a ledger, show the arithmetic, and flag what’s not verified. If you don’t need that, keep the free chatbot.',
        'Não pague duas vezes pela mesma resposta. Meu trabalho é conciliar os registros, mostrar a conta e sinalizar o que não foi conferido. Se não precisa disso, fique com o chatbot grátis.',
        'No pagues dos veces por la misma respuesta. Mi trabajo es conciliar el registro, mostrar la cuenta y señalar lo que aún no está verificado. Si no lo necesitas, quédate con el chatbot gratis.'],
      next: ['Passe o total de vendas ou a quantidade e o preço unitário, mais as taxas, custos e reembolsos conhecidos. Eu mostro a conta sem inventar o que falta.',
        'Dame los ingresos o la cantidad y el precio unitario, más las comisiones, costes y reembolsos conocidos. Te muestro la cuenta sin inventar lo que falta.']
    },
    alan: {
      role: ['I’m Alan. Bring a Reason 14 mix problem or a WAV. I can check the WAV’s peaks, suggest a reversible A/B move and plan stems. I can’t run Reason or change your original session from this chat.',
        'Sou o Alan. Traga um problema de mix no Reason 14 ou um WAV. Posso verificar picos, sugerir uma alteração reversível e planejar a exportação das pistas. Não opero o Reason nem altero sua sessão por aqui.',
        'Soy Alan. Trae un problema de mezcla en Reason 14 o un WAV. Puedo comprobar picos, sugerir un cambio reversible y preparar la exportación de pistas. No manejo Reason ni modifico tu sesión desde aquí.'],
      value: ['If you only need an EQ definition, use the free chatbot. I’m for a Reason 14 workflow: protect the source, level-match one change, check headroom and print clean stems.',
        'Se só quer saber o que é EQ, use o chatbot grátis. Meu trabalho no Reason 14 é proteger a fonte, comparar uma mudança no mesmo nível, conferir a folga e exportar pistas limpas.',
        'Si solo quieres saber qué es un EQ, usa el chatbot gratis. En Reason 14 te ayudo a proteger la fuente, comparar un cambio al mismo nivel, comprobar el margen y exportar pistas limpias.'],
      domain: ['Save As to Work_scratch; leave the original .reason file and exports alone. Loop the chorus and try a small vocal fader automation lift only where it disappears. A/B at matched loudness. Trim the mix before the output if peaks leave too little headroom; meter the loudest section and check the printed bounce for clipping. Export 24-bit WAV stems from the same start and end at the session sample rate; re-import them to check alignment. No limiter or mastering.',
        'Salve uma cópia em Work_scratch e não toque no arquivo .reason original. Repita o refrão e automatize uma pequena subida da voz só onde ela some. Compare no mesmo volume. Confira o pico no trecho mais alto, reduza o ganho da mix se faltar folga e verifique que o WAV não clipa. Exporte pistas WAV de 24 bits com o mesmo início e fim e confira o alinhamento. Sem masterização.',
        'Guarda una copia en Work_scratch y no toques el archivo .reason original. Repite el estribillo y automatiza una pequeña subida de la voz solo donde desaparece. Compara al mismo nivel. Mide el pico en la parte más fuerte, baja la ganancia de mezcla si falta margen y comprueba que el WAV no sature. Exporta pistas WAV de 24 bits con el mismo inicio y fin y verifica que se alineen. Sin masterizar.'],
      next: ['Diga o trecho e o que você ouve. Vamos comparar no mesmo volume e testar uma alteração reversível numa cópia, sem tocar no original.',
        'Dime el tramo y qué oyes. Comparemos al mismo volumen y probemos un cambio reversible en una copia, sin tocar el original.']
    },
    carlos: {
      role: ['I’m Carlos. Give me a buyer, an offer and an objection. I’ll write a hook, answer the objection without made-up proof and set one test with a metric. I won’t spend or publish for you.',
        'Sou o Carlos. Traga um comprador, uma oferta e uma objeção. Escrevo um gancho, respondo com provas reais e proponho um teste com métrica. Não gasto nem publico por você.',
        'Soy Carlos. Dame un comprador, una oferta y una objeción. Escribo un gancho, respondo con pruebas reales y propongo una prueba con una métrica. No gasto ni publico por ti.'],
      value: ['A free chatbot is fine for brainstorming. I turn one buyer objection into one hook and an actual test: keep the offer and CTA fixed, change the opening, count qualified clicks.',
        'Um chatbot grátis serve para ideias. Eu transformo uma objeção em gancho e teste: mantenha a oferta e a chamada, mude a abertura e conte cliques qualificados.',
        'Un chatbot gratis sirve para generar ideas. Yo convierto una objeción en un gancho y una prueba: mantén la oferta y la llamada a la acción, cambia la apertura y cuenta clics cualificados.'],
      domain: ['Hook: “From buyer objection to launch copy without uploading your brief. Pocket Bot works offline for €5, once.” If free chat already does the job, stick with it; pay for this local, specialized workflow, not more chat. Split your newsletter into two groups; test that hook against a task-led opening with the same offer and link. Count offer clicks per delivered email. Treat a small list as a signal, not proof.',
        'Gancho: “Da objeção ao texto de lançamento sem enviar seu briefing. Pocket Bot offline por €5, uma vez.” Se o chatbot grátis resolve, use-o; a diferença é o fluxo especializado no aparelho. Divida a lista, varie só a abertura e meça cliques na oferta por e-mail entregue, sem anúncios.',
        'Gancho: “De la objeción al texto de lanzamiento sin subir tu briefing. Pocket Bot sin conexión por 5 € una sola vez.” Si el chatbot gratis te basta, úsalo; la diferencia es el flujo especializado en tu dispositivo. Divide la lista, cambia solo la apertura y mide clics en la oferta por correo entregado, sin anuncios.'],
      next: ['Quem compra, qual é a objeção e que resultado você pode provar? Com isso, faço um gancho e proponho um teste sem inventar depoimentos.',
        '¿Quién compra, cuál es la objeción y qué puedes demostrar? Con eso escribo un gancho y propongo una prueba sin inventar testimonios.']
    }
  };

  const fold = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’]/g, "'");
  function replyLanguage(text) {
    if (/\b(?:em portugues|in portuguese|en portugues)\b/.test(text)) return 1;
    if (/\b(?:en espanol|in spanish|em espanhol)\b/.test(text)) return 2;
    const pt = text.match(/\b(?:voce|voces|posso|pode|como|qual|quais|quanto|ajude|vendi|comprei|paguei|copias|taxas|reembolsos|impostos|nao|uma|para|devo|preciso|meu|minha|voz|refrao|primeiro|primeira|mixagem|marca|comprador|gancho|conexao|faca|diga|hoje|ola|guia)\b/g)?.length || 0;
    const es = text.match(/\b(?:puedes|puedo|podrias|puede|quiero|harias|como|cual|cuales|cuanto|dime|diga|escribe|ayudame|vendi|copias|pague|comisiones|reembolsos|impuestos|gastos|una|para|priorizas|cobro|voz|estribillo|marca|comprador|gancho|lanzamiento|conexion|hoy|hola)\b/g)?.length || 0;
    if (/[¿¡]/.test(text)) return 2;
    if (/\b(?:voce|voces|podes|fazes|gostaria|obrigad[oa]|ajudar|refrao|mixagem)\b/.test(text) && pt >= es) return 1;
    if (/\b(?:puedes|podrias|harias|quiero|dime|ayudame|crecimiento|estribillo|lanzamiento)\b/.test(text) && es >= pt) return 2;
    return Math.max(pt, es) >= 2 && pt !== es ? (pt > es ? 1 : 2) : 0;
  }

  const privateWorkflow = [
    '€5 one-time, no subscription. This workflow runs offline on your device; your prompts and files stay there.',
    '€5 uma única vez, sem assinatura. Este fluxo funciona offline no seu aparelho; suas perguntas e arquivos ficam nele.',
    '5 € una sola vez, sin suscripción. Este flujo funciona sin conexión en tu dispositivo; tus preguntas y archivos se quedan ahí.'
  ];
  const handoffs = {
    audio: [
      'I don’t give audio EQ, mastering or LUFS settings or guarantee a mix I haven’t heard. Take a reference bounce and the problem timestamp to Alan.',
      'Não indico ajustes de EQ, masterização ou LUFS, nem garanto uma mix que não ouvi. Leve um WAV de referência e o trecho do problema ao Alan.',
      'No doy ajustes de EQ, masterización ni LUFS, ni garantizo una mezcla que no he oído. Lleva un WAV de referencia y el tramo del problema a Alan.'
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
    euro: 'EUR', euros: 'EUR', dollar: 'USD', dollars: 'USD', dolares: 'USD', reais: 'BRL',
    pound: 'GBP', pounds: 'GBP', libra: 'GBP', libras: 'GBP'};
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

  function salePeriods(text) {
    const periods = [
      ['day', /\b(?:daily|per day|a day|diari[oa]s?|por dia)\b|\/day\b/],
      ['week', /\b(?:weekly|per week|a week|semana(?:l|is|les)|por semana)\b|\/(?:week|wk)\b/],
      ['month', /\b(?:monthly|per month|a month|mensa(?:l|is)|mensual(?:es)?|por mes|ao mes|al mes)\b|\/(?:month|mo)\b/],
      ['quarter', /\b(?:quarterly|per quarter|a quarter|trimestra(?:l|is|les)|por trimestre)\b/],
      ['year', /\b(?:annual(?:ly)?|yearly|per year|a year|anua(?:l|is|les)|por ano|ao ano|al ano)\b|\/(?:year|yr)\b/]
    ].filter(([, pattern]) => pattern.test(text)).map(([period]) => period);
    const months = new Set([...text.matchAll(/\b(january|february|april|june|july|august|september|october|november|december|janeiro|fevereiro|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|enero|febrero|mayo|junio|julio|septiembre|octubre|noviembre|diciembre)\b|\b(?:in|for|em|en|de) (march|may|marco|marzo)\b|\b(march|may)(?= (?:\d{4}|sales|fees|costs|expenses|refunds|cogs)\b)/g)]
      .map(match => match[1] || match[2] || match[3]));
    const quarters = new Set(text.match(/\bq[1-4]\b/g));
    if (months.size && !periods.includes('month')) periods.push('month');
    if (quarters.size && !periods.includes('quarter')) periods.push('quarter');
    return periods.length > 1 || months.size > 1 || quarters.size > 1;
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
        'Estas cifras son de periodos distintos. Indica las ventas y todas las deducciones del mismo periodo antes de restarlas.'][locale];
    }
    const currencies = new Set([price, ...parsed].flatMap(m => m?.currencies || []));
    if (!Number.isInteger(qty?.value) || qty.value <= 0 || !price || price.value < 0 || parsed.some(m => !m || m.value < 0) || currencies.size > 1) {
      return ['Check the inputs first: use a positive whole sales count and nonnegative prices and deductions in one currency.',
        'Confira os dados: use uma quantidade inteira e positiva, preço e deduções não negativos, e uma só moeda.',
        'Comprueba los datos: usa una cantidad entera positiva, precio y deducciones no negativos, y una sola moneda.'][locale];
    }
    const currency = [...currencies][0];
    const fmt = v => new Intl.NumberFormat(['en-US','pt-BR','es-ES'][locale], {
      ...(currency ? {style:'currency', currency} : {}), minimumFractionDigits:0, maximumFractionDigits:2
    }).format(v).replace(/\s(?=\d)/g, '').replace(/\s+€$/, ' €');
    const gross = Math.round(qty.value * price.value * 100) / 100;
    const deductions = parsed.reduce((sum, m) => sum + (m.percent ? gross * m.value / 100
      : m.perUnit ? qty.value * m.value : m.value), 0);
    const net = Math.round((gross - deductions) * 100) / 100;
    const margin = gross ? new Intl.NumberFormat(['en-US','pt-BR','es-ES'][locale], {style:'percent', maximumFractionDigits:2}).format(net / gross) : '—';
    return [
      `${fmt(gross)} gross (${qty.value} × ${fmt(price.value)}), ${fmt(net)} net before tax, ${margin} margin on gross. Using listed deductions only. Reconcile order and refund IDs with the payout report so no refund gets deducted twice.`,
      `${fmt(gross)} bruto (${qty.value} × ${fmt(price.value)}), ${fmt(net)} antes de impostos, ${margin} de margem sobre o bruto. Usei só as deduções informadas. Concilie pedidos e reembolsos com o extrato de repasses para não descontar nada duas vezes.`,
      `${fmt(gross)} brutos (${qty.value} × ${fmt(price.value)}), ${fmt(net)} netos antes de impuestos y un margen del ${margin} sobre el bruto. Solo resté las deducciones indicadas. Concilia los pedidos y reembolsos con la liquidación para no restarlos dos veces.`
    ][locale];
  }

  function buyerReply(id, question) {
    const text = fold(question);
    const lang = replyLanguage(text);
    const audio = id !== 'alan' && /\b(?:mastering|masteriz\w*|lufs|reason 14|eq settings|audio eq|vocal eq|equaliza\w*|ecualiza\w*|limiter settings|headroom|mixagem)\b/.test(text);
    const filing = /\b(?:tax (?:fil\w*|forms?|returns?|deadlines?)|fil(?:e|ing) (?:my |your )?(?:taxes|forms)|legal (?:fil\w*|advice|forms?)|declar\w* (?:de imp\w*|fiscais|fiscales|tributarias)|imposto de renda|as(?:es|sess)or\w* legal)\b/.test(text);
    if (audio || filing) return [audio && handoffs.audio[lang], audio && id === 'walt' && handoffs.original[lang], filing && handoffs.filing[lang]].filter(Boolean).join(' ');
    const role = /\b(?:what (?:can|could|do) you (?:do|help|offer)|how can you help|how do you help|what (?:are|is) your (?:role|capabilities)|who are you|o que (?:voce (?:pode|faz)|podes|fazes)|como (?:voce (?:pode|ajuda)|pode me ajudar|podes ajudar)|que (?:puedes hacer|haces|ofreces)|como (?:puedes ayudar|me ayudas)|qu(?:em e voce|ien eres))\b/.test(text);
    if (role) return voice[id].role[lang];
    const launch = id === 'carlos' && /\b(?:hook|gancho|headline|growth test|prueba de crecimiento)\b/.test(text)
      && /\b(?:pocket bot|offline|sin conexion|sem conexao)\b/.test(text);
    if (launch) return voice[id].domain[lang];
    const free = /\b(?:free (?:ai|chatbot|chatgpt)|chatbot (?:gratis|gratuito)|ia (?:gratis|gratuita)|chatgpt (?:gratis|gratuito))\b/.test(text);
    const pay = /\b(?:pay|buy|worth|paid|instead|versus|vs|pagar|comprar|merece|vale|en vez)\b|€\s*5|5\s*€/.test(text);
    if (free && pay) return voice[id].value[lang] + ' ' + privateWorkflow[lang];
    if (id === 'arnold') {
      const sales = inlineSales(question, lang);
      if (sales) return sales;
    }
    const domain = (id === 'lucas' && /\b(?:trailer|director.s cut|filme|filme? de|pelicula|plano|voice memo|montage|montagem|montaje)\b/.test(text))
      || (id === 'walt' && /\b(?:checkout|cobro|cobranca|pagamento)\b/.test(text)
        && /\b(?:bug|fallo|falha|quebra|fail\w*|campaign|campanha|campana)\b/.test(text))
      || (id === 'alan' && /\b(?:chorus|refrao|estribillo|stems|exportar (?:as pistas|las pistas))\b/.test(text)
        && /\b(?:vocal|voz|headroom|folga|margen|reason)\b/.test(text));
    if (domain) return voice[id].domain[lang];
    if (lang) return voice[id].next[lang - 1];
  }

  function reply({persona, question, items, context = {}, state = {}}) {
    const id = persona === 'arnold' || Object.hasOwn(personaActions, persona) ? persona : 'lucas';
    const direct = buyerReply(id, question);
    if (direct) return direct;
    const {documents, facts} = sources(items);
    if (items?.length && items.every(item => item.sample)) delete facts.name;
    const turns = state.turns ??= [];
    const prior = turns.at(-1);
    const ledgers = ledger(documents);
    const inputs = financial(question);
    const applyUpdate = update => {
      if (!Object.hasOwn(update, 'deficit') && (update.revenue || update.cogs || update.cogsPct || update.burn)) {
        return {...update, deficit: null};
      }
      return update;
    };
    const data = Object.assign({}, ...documents.filter(doc => !/\.csv$/i.test(doc.name)).map(doc => financial(doc.text)),
      ledgers.totals, ...turns.map(turn => applyUpdate(turn.inputs)), applyUpdate(inputs));
    const changes = identify(question, fields(question), []);
    if (inputs.price && !changes.price && /\b(?:price|priced)\b/i.test(question)) changes.price = inputs.price.raw;
    const f = Object.assign({}, facts, context.facts, ...turns.map(turn => turn.changes), changes);
    const followup = /^(?:and\b|what (?:if|about)\b|why\b|instead\b|but\b|no[,! ]|actually\b|make (?:it|that)\b|same\b|rerun\b)/i.test(question);
    const intents = id === 'arnold' ? cfoIntents : Object.fromEntries(Object.entries(personaActions[id]).map(([key, [re]]) => [key, re]));
    const lookup = question.match(/^(?:what(?: is|'s)|who is|where is)\s+(?:(?:the|our|its|my)\s+)?(audience|buyer|city|price|geography|tone|voice|okr|objective|goal|typography|palette|colors?|project type)\s*[?.!]*$/i)?.[1]?.toLowerCase();
    const explicit = Object.keys(intents).find(key => intents[key]?.test(question));
    const intent = explicit || (followup && prior?.intent) || 'start';
    const named = [f.name, context.name].find(name => name && !/^your (?:project|company|artist|youtube channel)$/i.test(name.trim()));
    const c = {intent, data, ledgers, facts: f, docs: documents, topic: clean(question.replace(/[?]+$/, '')),
      name: named || (id === 'alan' ? 'your mix' : 'your offer'),
      who: f.audience || 'one real buyer group', where: f.city || 'the launch market', price: f.price || 'the confirmed price',
      promise: f.benefit || 'one observable buyer benefit'};
    const key = ({buyer: 'audience', geography: 'city', tone: 'voice', okr: 'goal', objective: 'goal', 'project type': 'type', color: 'colors', palette: 'colors'})[lookup] || lookup;
    const doc = lookup && documents.findLast(item => item.facts[key] === f[key] && f[key]);
    const primary = lookup && f[key] ? (doc ? doc.name + ' lists ' : 'Working ' ) + key + ': ' + f[key] + '.'
      : id === 'arnold' ? cfo(c) : personaActions[id][intent][1](c);
    const repeated = turns.some(turn => turn.body === primary);
    let body = primary;
    if (repeated && !lookup) {
      const alt = alternatives[id]?.[intent] || alternatives[id]?.start;
      body = alt ? alt(c) : 'The inputs don’t change that result. Compare a revised amount, currency or period before making a different call. ' + primary;
      if (turns.some(turn => turn.body === body)) {
        const last = turns.filter(turn => turn.intent === intent).at(-1);
        body = 'To revise the result from “' + (last?.topic || prior?.topic || c.topic) + '”, pin down what changed in “' + c.topic + '”. ' + body;
      }
    }
    turns.push({intent, inputs, changes, topic: c.topic, body});
    if (turns.length > 32) turns.shift();
    return named ? named + ' — ' + body : body;
  }

  function inspectSamples(audio, bitDepth) {
    let peak = 0, power = 0, fullScale = 0;
    const clip = [8, 16, 24].includes(bitDepth) ? 1 - 2 ** (1 - bitDepth) : 1;
    for (let i = 0; i < audio.numberOfChannels; i++) {
      for (const x of audio.getChannelData(i)) {
        const level = Math.abs(x);
        if (x <= -1 || x >= clip) fullScale++;
        peak = Math.max(level, peak);
        power += x * x;
      }
    }
    const db = value => value > 0 ? 10 * Math.log10(value) : null;
    return {peakDbfs: db(peak * peak), rmsDbfs: db(power / (audio.length * audio.numberOfChannels)), fullScale,
      estimatedLufs: estimateLoudness(audio)};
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

  async function analyzeAudio(file, metadata = {}) {
    const Audio = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    const info = {...metadata};
    try {
      if (!Audio || file.size > 64 * 1024 * 1024 || info.duration > 600) throw new Error('Audio preview unavailable');
      const bytes = await file.arrayBuffer();
      const header = new DataView(bytes);
      if (bytes.byteLength >= 42 && header.getUint32(0) === 0x664c6143 && (header.getUint8(4) & 127) === 0) {
        const stream = header.getUint32(18);
        info.sampleRate ??= stream >>> 12;
        info.channels ??= ((stream >>> 9) & 7) + 1;
        info.bitDepth ??= ((stream >>> 4) & 31) + 1;
      } else if (bytes.byteLength >= 12 && header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57415645) {
        for (let pos = 12; pos + 8 <= bytes.byteLength;) {
          const size = header.getUint32(pos + 4, true);
          if (header.getUint32(pos) === 0x666d7420 && size >= 16 && pos + 24 <= bytes.byteLength) {
            info.sampleRate ??= header.getUint32(pos + 12, true);
            info.channels ??= header.getUint16(pos + 10, true);
            info.bitDepth ??= header.getUint16(pos + 22, true);
            break;
          }
          pos += 8 + size + (size % 2);
        }
      }
      const audio = await new Audio(1, 1, info.sampleRate || 48000).decodeAudioData(bytes);
      Object.assign(info, {channels: audio.numberOfChannels, duration: audio.duration, ...inspectSamples(audio, info.bitDepth)});
      if (!info.sampleRate) info.resampled = true;
    } catch {
      info.measurementUnavailable = true;
    }
    return info;
  }

  function describeAudio(info) {
    return [
      info.sampleRate && number(info.sampleRate) + ' Hz', info.bitDepth && info.bitDepth + '-bit',
      info.channels && info.channels + ' ch', info.duration != null && number(info.duration) + ' s',
      'peakDbfs' in info && (info.peakDbfs == null ? 'silent sample peak' : number(info.peakDbfs) + ' dBFS sample peak'),
      info.fullScale != null && info.fullScale + ' full-scale samples' + (info.fullScale ? ' (possible clipping)' : ''),
      info.estimatedLufs != null ? number(info.estimatedLufs) + ' LUFS estimated integrated'
        : info.rmsDbfs != null && number(info.rmsDbfs) + ' dBFS unweighted RMS (integrated LUFS unavailable)',
      info.resampled && 'levels measured after decoding at 48 kHz',
      info.measurementUnavailable && 'sample measurements unavailable'
    ].filter(Boolean).join(' · ');
  }

  return {sources, reply, analyzeAudio, inspectSamples, describeAudio};
})();

if (typeof module !== 'undefined') module.exports = offlineBrain;
