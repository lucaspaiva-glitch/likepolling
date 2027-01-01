const pocketAnalytics = (() => {
  const groups = {
    link: 'link clicks|link click|bio clicks|link in bio clicks|website clicks|external link taps',
    profile: 'profile visits|profile views|visits|visit', hold: '3-second hold rate|3s hold rate|3s hold',
    shorts: 'viewed vs swiped away|stayed to watch|chose to view',
    ctr: 'thumbnail ctr|impressions click-through rate',
    depth: 'average percentage viewed|average % viewed|avg % viewed',
    completionRate: 'completion rate|watched full video', watch: 'average watch duration|average watch time|avg watch|average view duration',
    saves: 'saves|saved|favorites', shares: 'shares', reach: 'reach|accounts reached', views: 'views|video views',
    gained: 'followers gained|subscribers gained|new followers', lost: 'followers lost|subscribers lost|unfollows|lost',
    growth: 'net followers|net subscribers|net follower growth',
    clicks: 'clicks|click|checkout clicks|product clicks', sales: 'sales|sale|orders|units sold|units|purchases',
    signups: 'signups|sign ups|registrations', conversion: 'conversion rate|checkout conversion rate',
    gross: 'gross revenue|revenue|gross sales', net: 'net revenue|net sales', fees: 'fees|gumroad fees|processing fees',
    cogs: 'cogs|cost of goods sold|cost', refundValue: 'refund amount|refund value|refunded revenue',
    spend: 'ad spend|promo spend|advertising spend', refunds: 'refunds|refund count|refunded orders', refundRate: 'refund rate',
    fixed: 'fixed cost|fixed costs', unit: 'unit margin|unit contribution|contribution per unit',
    cac: 'cac|customer acquisition cost', margin: 'margin|net margin', grossMargin: 'gross margin',
    breakEven: 'break even|break even units',
    completions: 'completions|full track completions|full track plays', plays: 'plays|track plays|streams',
    skips: 'skips|track skips', skipRate: 'skip rate', listeners: 'listeners|unique listeners', saveRate: 'save rate',
    vanity: 'likes|impressions|followers|follower count|subscribers|subscriber count'
  };
  const clean = s => s.toLowerCase().replace(/[._–—-]/g, ' ').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
  const aliases = new Map(Object.entries(groups).flatMap(([id, names]) => names.split('|').map(name => [clean(name), id])));
  const field = label => aliases.get(clean(label).replace(/ %$/, ''));
  const tags = [...aliases.keys()].sort((a, b) => b.length - a.length).map(s => s.replace(/ /g, '[ ._-]+')).join('|');
  const digitsPattern = /-?(?:\d{1,3}(?:\.\d{3})+,\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)/.source;
  const currencyPattern = /US\$|R\$|[$€£]|USD|EUR|BRL|GBP/.source;
  const amount = '(?:' + currencyPattern + ')?[ \\t]*' + digitsPattern
    + /(?:[km]\b)?(?:%|[ \t]*s\b|[ \t]*(?:USD|EUR|BRL|GBP)\b)?/.source;
  const months = /jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?/.source;
  const year = '(?:19|20)\\d{2}';
  const namedPeriod = '(?:' + months + '|q[1-4]|monthly|quarterly|annual(?:ly)?|yearly)\\b\\.?(?:[ \\t]+' + year + '\\b)?';
  const periodPrefix = '(?:\\b(' + namedPeriod + '|(?:in|for)[ \\t]+' + year + '\\b|' + year
    + '(?=[ \\t]*:))([ \\t]*:[ \\t\\r\\n]*|[ \\t]+))?';
  const periodSuffix = '(?:[ \\t]+(?:for|in)[ \\t]+(' + namedPeriod + '|' + year + '\\b))?';
  const pairs = new RegExp(periodPrefix + '\\b(' + tags + ')(?![\\w-])[ \\t]*[:=]?[ \\t]*(' + amount + ')(?![\\w:]|[.,]\\d)' + periodSuffix
    + '|' + periodPrefix + '(?<![\\w.])(' + amount + ')[ \\t]+(' + tags + ')(?![\\w-])' + periodSuffix, 'gi');
  const normalizedPeriod = label => label.toLowerCase().replace(/^(?:in|for)\s+|\./g, '').replace(/[ \t]+/g, ' ')
    .replace(/^(?:annually|yearly)\b/, 'annual')
    .replace(new RegExp('^(' + months + ')\\b'), month => month.slice(0, 3));
  const rates = ['hold', 'shorts', 'ctr', 'depth', 'completionRate', 'conversion', 'refundRate', 'margin', 'grossMargin', 'skipRate', 'saveRate'];
  const currencies = {'$': 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', 'R$': 'BRL'};
  const money = ['gross', 'net', 'fees', 'cogs', 'refundValue', 'spend', 'fixed', 'unit', 'cac'];
  const amountValue = new RegExp('^(' + currencyPattern + ')?\\s*(' + digitsPattern + ')([km])?\\s*(%|s|USD|EUR|BRL|GBP)?$', 'i');

  function metric(id, raw, currency = '') {
    if (id === 'watch' && /^\d+(?::[0-5]\d){1,2}$/.test(raw)) return [id, {n: raw.split(':').reduce((n, part) => n * 60 + Number(part), 0)}];
    const match = raw.match(amountValue);
    if (!match) return;
    const [, prefix, digits, scale, suffix] = match;
    const decimalComma = digits.lastIndexOf(',') > digits.lastIndexOf('.')
      && !/^-?\d{1,3}(?:,\d{3})+$/.test(digits);
    const n = Number(decimalComma ? digits.replaceAll('.', '').replace(',', '.') : digits.replaceAll(',', ''))
      * (scale?.toLowerCase() === 'k' ? 1e3 : scale ? 1e6 : 1);
    const suffixCode = suffix === '%' || suffix?.toLowerCase() === 's' ? '' : suffix;
    if (id === 'sales' && (prefix || suffixCode)) id = 'gross';
    const codes = [currency, prefix, suffixCode]
      .filter(Boolean).map(code => currencies[code.toUpperCase()] || code.toUpperCase());
    if (!Number.isFinite(n) || n < 0 && !['net', 'unit', 'growth', 'margin', 'grossMargin'].includes(id)
      || suffix === '%' && !rates.includes(id) && id !== 'fees' || suffix?.toLowerCase() === 's' && id !== 'watch'
      || rates.includes(id) && n > 100 && id !== 'depth'
      || (!money.includes(id) && (prefix || suffixCode))
      || money.includes(id) && (new Set(codes).size > 1 || codes[0] && !/^[A-Z]{3}$/.test(codes[0]))) return;
    return [id, {n, currency: money.includes(id) ? codes[0] || '' : '', percent: suffix === '%' && id === 'fees' || undefined}];
  }

  function parseRows(text, delimiter) {
    const rows = [];
    let row = [], cell = '', quoted = false, closed = false;
    const push = () => { row.push(cell.trim()); cell = ''; closed = false; };
    const end = () => { push(); if (row.some(Boolean)) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (char === '"') { quoted = false; closed = true; }
        else cell += char;
      } else if (char === delimiter) push();
      else if (char === '\r' || char === '\n') end();
      else if (closed) { if (char !== ' ') return; }
      else if (char === '"' && !cell.trim()) { cell = ''; quoted = true; }
      else if (char === '"') return;
      else cell += char;
    }
    if (!quoted) { end(); return rows; }
  }

  function csv(text, source = '') {
    const body = text.replace(/^\uFEFF/, '').trim();
    const first = body.split(/\r?\n/, 1)[0];
    for (const delimiter of [',', ';', '\t']) {
      if (!first.includes(delimiter)) continue;
      const rows = parseRows(body, delimiter);
      const headers = (rows?.[0] || first.split(delimiter)).map(label => clean(label.replace(/^"|"$/g, '')));
      const ids = headers.map(field);
      let fields = new Set(ids.filter(Boolean));
      if (!fields.size && headers.length === 2 && /^(metric|field|kpi|item|key|name)$/.test(headers[0]) && /^(value|amount|number|total|figure)$/.test(headers[1])) {
        const kvRows = (rows || []).slice(1).filter(row => row.length === 2 && field(row[0]));
        if (kvRows.length) {
          fields = new Set(kvRows.map(row => field(row[0])));
          return {fields, source, invalid: false,
            rows: [{title: undefined, date: NaN, platform: undefined,
              values: Object.fromEntries(kvRows.flatMap(row => [metric(field(row[0]), row[1])].filter(Boolean)))}]};
        }
      }
      if (!fields.size) continue;
      const col = (...labels) => headers.findIndex(label => labels.includes(label));
      const date = col('date', 'post date', 'publish date', 'publish time', 'video publish time', 'posted at');
      const platform = col('platform', 'format', 'content type');
      const title = col('title', 'video title', 'post title', 'content', 'post', 'creative', 'campaign', 'ad', 'name');
      const currency = col('currency', 'currency code');
      return {fields, source, invalid: !rows || rows.slice(1).some(row => row.length !== ids.length),
        rows: (rows || []).slice(1).filter(row => row.length === ids.length && !/^(total|all posts|all videos)$/i.test(row[title] || row[0]))
          .map(row => ({title: row[title]?.slice(0, 180), date: Date.parse(row[date]), platform: row[platform], values: Object.fromEntries(ids.flatMap((id, i) => {
            const entry = id && metric(id, row[i], row[currency]);
            return entry ? [entry] : [];
          }))}))};
    }
  }

  const finance = ['clicks', 'sales', 'signups', 'conversion', 'gross', 'net', 'fees', 'cogs', 'refundValue', 'spend', 'refunds',
    'refundRate', 'fixed', 'unit', 'cac', 'margin', 'grossMargin', 'breakEven'];
  const financeSource = /\b(gumroad|checkout|sales export|analytics)\b/i;
  function pasted(question, persona) {
    const fields = new Set(), values = {};
    let headerPeriod;
    for (const [, leftPeriod, leftSeparator, label, after, afterPeriod, rightPeriod, rightSeparator, before, otherLabel, beforePeriod] of question.matchAll(pairs)) {
      const id = field(label || otherLabel);
      fields.add(id);
      const prefix = leftPeriod || rightPeriod;
      if ((leftSeparator || rightSeparator)?.includes(':')) headerPeriod = prefix;
      const entry = metric(id, after || before);
      if (entry) {
        const [key, parsed] = entry;
        const periods = [prefix, afterPeriod || beforePeriod].filter(Boolean);
        if (!periods.length && headerPeriod) periods.push(headerPeriod);
        values[key] = {...parsed, periods: periods.map(normalizedPeriod)};
      }
    }
    if (!fields.size || persona === 'arnold' && !financeSource.test(question)
      && [...fields].every(id => ['sales', 'gross', 'net', 'fees', 'cogs', 'refundValue', 'refunds', 'margin', 'grossMargin'].includes(id))) return;
    return {fields, source: question, rows: [{values}]};
  }

  const titles = {carlos: 'Creative & distribution', arnold: 'Conversion & money', alan: 'Listener signals'};
  const names = {carlos: 'Carlos', arnold: 'Arnold', alan: 'Alan'};
  const has = (fields, ids) => ids.some(id => fields.has(id));
  const social = /\b(instagram|ig insights|reels?|tiktok|youtube|shorts|long.form)\b/i;
  const music = /\b(spotify|apple music|music|listener|audio release)\b/i;
  const fmt = n => n?.toLocaleString('en-US', {maximumFractionDigits: 2});
  const pct = n => n == null ? undefined : fmt(n) + '%';
  const rate = (n, d) => n != null && d > 0 ? n / d * 100 : undefined;
  const cash = (n, code) => n == null ? undefined : code ? new Intl.NumberFormat('en-US', {style: 'currency', currency: code}).format(n) : fmt(n);

  function card(persona, source) {
    const hold = {
      carlos: 'Keep the current creative as the control. There’s not enough evidence to promote or replace it.',
      arnold: 'Hold ad spend. The supplied figures don’t establish profit after ads.',
      alan: 'Keep the current edit for now. The supplied listener data doesn’t justify replacing it.',
    };
    return {persona, source, title: titles[persona], metrics: [], missing: [], notes: [],
      decision: 'HOLD', reason: hold[persona]};
  }

  function add(r, rank, label, ...parts) {
    const details = [];
    for (const [value, name, missing] of parts) {
      if (value != null) details.push(name ? name + ': ' + value : value);
      else if (missing) r.missing.push(missing);
    }
    if (details.length) r.metrics.push({rank, label, value: details.join(' · ')});
  }

  const verdict = (r, decision, reason) => Object.assign(r, {decision, reason});
  function platform(source, values) {
    if (/\bshorts\b/i.test(source) || values.shorts) return 'YouTube Shorts';
    if (/\b(youtube|long.form)\b/i.test(source) || values.ctr) return 'YouTube Long-form';
    if (/\btiktok\b/i.test(source)) return 'TikTok Studio';
    if (/\b(instagram|ig insights|reels?)\b/i.test(source)) return 'Instagram Insights';
    return 'Content analytics';
  }

  const growth = v => v.growth?.n ?? (v.gained && v.lost ? v.gained.n - v.lost.n : undefined);
  function creator(rows, source) {
    const dated = rows.length > 1 && rows.every(row => Number.isFinite(row.date));
    const ordered = dated ? [...rows].sort((a, b) => b.date - a.date) : rows;
    const current = ordered[0] || {values: {}};
    const v = id => current.values[id]?.n;
    const channel = platform(current.platform || source, current.values);
    const r = card('carlos', channel);
    const [hook, label] = channel === 'YouTube Shorts' ? ['shorts', 'Viewed vs. swiped away %']
      : channel === 'YouTube Long-form' ? ['ctr', 'Thumbnail CTR %'] : ['hold', '3-second hold rate %'];
    const visits = v('profile'), link = v('link') ?? (visits != null ? v('clicks') : undefined), reach = v('reach') ?? v('views');
    const clickRate = rate(link, visits);
    const saves = v('saves'), shares = v('shares'), net = growth(current.values);
    const comparison = ordered.filter(row => platform(row.platform || source, row.values) === channel)
      .slice(0, 11).map(row => growth(row.values)).filter(n => n != null);
    const rank = net != null && comparison.length > 1 ? 1 + comparison.filter(n => n > net).length : undefined;
    add(r, 1, 'Outcome · handoff to Arnold', [fmt(link), 'Link clicks', 'link/bio clicks'],
      [fmt(visits), 'Profile visits', 'profile visits'], [pct(rate(link, visits)), 'Click rate', visits === 0 ? 'nonzero profile visits' : '']);
    r.notes.push('Sales, signups and money belong with Arnold.');
    add(r, 2, 'Hook / stop-scroll', [pct(v(hook)), label, label]);
    add(r, 3, 'Retention / depth', [pct(v('depth') ?? v('completionRate')), v('depth') != null ? 'Average viewed' : 'Completion rate', 'average % viewed or completion rate'],
      [v('watch') == null ? undefined : fmt(v('watch')) + ' s', 'Average watch', 'average watch duration']);
    add(r, 4, 'High-intent engagement', [pct(saves != null && shares != null ? rate(saves + shares, reach) : undefined), 'Saves + shares per ' + (v('reach') != null ? 'reach' : 'view')],
      [fmt(saves), 'Saves', 'saves'], [fmt(shares), 'Shares', 'shares'], [null, '', reach > 0 ? '' : 'nonzero reach or views']);
    add(r, 5, 'Net growth', [fmt(net), 'Net followers / subscribers', 'net followers/subscribers or both gained and lost counts'],
      [rank == null ? undefined : '#' + rank + ' of ' + comparison.length, 'Net growth rank', 'comparable net growth for prior posts']);
    if (rank != null) r.notes.push('Compared with up to 10 prior posts, ' + (dated ? 'newest first.' : 'in export order.'));
    if (link === 0 && visits > 0) return verdict(r, 'CHANGE', 'Test a different bio call to action: ' + fmt(visits) + ' profile visits yielded zero link clicks.');
    if (clickRate > 0 && clickRate <= 0.01) return verdict(r, 'CUT', 'Retire this call to action: ' + fmt(link) + ' click' +
      (link === 1 ? '' : 's') + ' from ' + fmt(visits) + ' visits (' + (clickRate < 0.01 ? '<0.01%' : pct(clickRate)) + ' CTR).');
    const outcome = creativeWinner(rows, true);
    if (outcome) return verdict(r, 'KEEP', 'Keep ' + outcome.title + ' as the control: it led with ' + outcome.count + ' ' + outcome.metric + '.');
    if (rows.some(({values}) => ['sales', 'signups', 'gross', 'net'].some(id => values[id])))
      return verdict(r, 'HOLD', 'Don’t promote a winner without comparable sales, signups or revenue.');
    if (v(hook) === 0) return verdict(r, 'CHANGE', 'Replace the opening or thumbnail first: the supplied hook rate was 0%.');
    if (link > 0 && visits === 0) return verdict(r, 'HOLD', 'Don’t promote this call to action until you have a valid visit count for those clicks.');
    if (link > 0) return verdict(r, 'KEEP', 'Keep this call to action as the control: it drove ' + fmt(link) + ' clicks.');
    if (rank === 1 && net > 0) return verdict(r, 'KEEP', 'Keep this creative as the control: it ranks first for net growth in the supplied comparison.');
    if (!r.missing.length) return verdict(r, 'CHANGE', 'Test a different call to action: the supplied post produced no link clicks.');
    return r;
  }

  function totals(rows, id) {
    const entries = rows.map(row => row.values[id]);
    if (!entries.length || entries.some(entry => !entry) || new Set(entries.map(entry => entry.currency)).size > 1) return;
    if (entries.length > 1 && [...rates, 'fixed', 'unit', 'cac', 'breakEven', 'listeners'].includes(id)) return;
    const n = entries.reduce((sum, entry) => sum + entry.n, 0);
    if (Number.isFinite(n)) return {n, currency: entries[0].currency, periods: entries.flatMap(entry => entry.periods || []), percent: entries.every(entry => entry.percent) || undefined};
  }

  function feeTotal(rows, gross) {
    if (!rows.some(({values}) => values.fees?.percent)) return totals(rows, 'fees');
    if (!gross || !rows.every(({values}) => values.fees?.percent)) return;
    return {
      n: rows.reduce((sum, {values}) => sum + values.gross.n * values.fees.n / 100, 0),
      currency: gross.currency,
      periods: rows.flatMap(({values}) => values.fees.periods || [])
    };
  }

  function noReportedRefunds(rows, fields, refunds) {
    return !fields.has('refundValue') && (!fields.has('refunds') || refunds === 0)
      && (!fields.has('refundRate') || rows.every(({values}) => values.refundRate?.n === 0));
  }

  function checkout(rows, fields) {
    const r = card('arnold', 'Sales & checkout');
    const values = Object.fromEntries(finance.concat('views').map(id => [id, totals(rows, id)]));
    const n = id => values[id]?.n, code = id => values[id]?.currency;
    const same = (...ids) => ids.every(id => values[id]) && new Set(ids.map(code)).size === 1;
    const mismatches = new Set();
    const differentMonths = 'Hold ad spend: the reporting periods don’t match, or some are missing. No combined result is safe to quote.';
    const samePeriod = (...ids) => {
      const periods = ids.flatMap(id => values[id]?.periods || []);
      const labels = new Set(periods.map(period => period.split(' ')[0]));
      const years = new Set(periods.map(period => period.match(/\b\d{4}$/)?.[0]).filter(Boolean));
      if (labels.size <= 1 && years.size <= 1) return true;
      periods.forEach(period => mismatches.add(period));
      return false;
    };
    const profitPeriod = (...ids) => {
      const supplied = [...new Set(ids)].filter(id => values[id]);
      return samePeriod(...supplied) && (!supplied.some(id => values[id].periods?.length)
        || supplied.every(id => values[id].periods?.length));
    };
    const gross = n('gross'), sales = n('sales'), refunds = n('refunds'), cogs = n('cogs');
    const compatible = (...ids) => {
      const labels = ids.flatMap(id => (values[id]?.periods || []).map(period => period.split(' ')[0]));
      const years = new Set(ids.flatMap(id => values[id]?.periods || []).map(period => period.match(/\b\d{4}$/)?.[0]).filter(Boolean));
      return new Set(labels).size <= 1 && years.size <= 1;
    };
    const unitPrice = gross != null && sales > 0 && compatible('gross', 'sales') ? gross / sales : undefined;
    values.fees = feeTotal(rows, values.gross);
    if (!values.net && n('refundValue') == null && refunds > 0 && unitPrice != null && compatible('refunds', 'sales')) {
      if (!profitPeriod('gross', 'sales', 'refunds')) return verdict(r, 'HOLD', differentMonths);
      values.refundValue = {n: refunds * unitPrice, currency: code('gross'),
        periods: ['gross', 'sales', 'refunds'].flatMap(id => values[id].periods || [])};
    }
    const noRefunds = noReportedRefunds(rows, fields, refunds);
    const netKeys = noRefunds ? ['gross', 'fees'] : ['gross', 'fees', 'refundValue'];
    const derivedNetPeriods = noRefunds ? [...netKeys, 'refunds', 'refundRate'] : netKeys;
    const netPeriods = values.net ? ['net'] : derivedNetPeriods;
    const net = n('net') ?? (same(...netKeys) && profitPeriod(...netPeriods) ? gross - n('fees') - (n('refundValue') ?? 0) : undefined);
    const netCode = code('net') ?? code('gross');
    const conversions = sales != null ? 'sales' : 'signups';
    const traffic = values.clicks ? 'clicks' : 'views';
    const conversion = n('conversion') ?? (samePeriod(conversions, traffic) ? rate(n(conversions), n(traffic)) : undefined);
    const grossMargin = n('grossMargin') ?? (same('gross', 'cogs') && samePeriod('gross', 'cogs') ? rate(gross - cogs, gross) : undefined);
    const netMargin = n('margin') ?? (net != null && same('gross', 'cogs') && netCode === code('gross')
      && samePeriod('gross', 'cogs', ...netPeriods) ? rate(net - cogs, gross) : undefined);
    const cac = n('cac') ?? (sales > 0 && values.spend && samePeriod('sales', 'spend') ? n('spend') / sales : undefined);
    const refundRate = n('refundRate') ?? (samePeriod('refunds', 'sales') ? rate(refunds, sales) : undefined);
    const costs = ['fixed', 'spend'].filter(id => values[id]);
    const comparableCosts = costs.length && values.unit && samePeriod('unit', ...costs);
    const breakEven = n('breakEven') ?? (comparableCosts && n('unit') > 0 && same('unit', ...costs)
      ? Math.ceil(costs.reduce((sum, id) => sum + n(id), 0) / n('unit')) : undefined);
    add(r, 1, 'Conversion & revenue', [pct(conversion), sales == null && n('signups') != null ? 'Signup conversion' : 'Conversion', 'sales or signups and nonzero checkout clicks or views'],
      [cash(gross, code('gross')), 'Gross', 'gross revenue'], [cash(net, netCode), 'Net', 'net revenue or gross revenue, fees and refund amount (or zero refunds)']);
    add(r, 2, 'Margin', [pct(grossMargin), 'Gross after COGS', 'gross revenue and COGS in the same currency'],
      [pct(netMargin), 'Net after COGS', 'net revenue, gross revenue and COGS in the same currency']);
    add(r, 3, 'CAC', [cash(cac, code('cac') ?? code('spend')), 'Spend per sale', 'ad/promo spend and nonzero sales']);
    add(r, 4, 'Refund rate', [pct(refundRate), 'Refunds per sale', 'refund count and nonzero sales']);
    add(r, 5, 'Break-even', [fmt(breakEven), 'Units', 'fixed/ad costs and positive unit contribution in the same currency']);
    if (new Set(rows.flatMap(row => Object.values(row.values).map(entry => entry.currency)).filter(Boolean)).size > 1) r.notes.push('Mixed currencies are not combined.');
    const profitCosts = ['cogs', ...(fields.has('spend') ? ['spend'] : [])];
    const profitInputs = [...netPeriods, ...profitCosts];
    const hasProfitInputs = net != null && profitCosts.every(id => values[id]);
    const profitCurrenciesMatch = hasProfitInputs && profitCosts.every(id => code(id) === netCode);
    const blockedPeriod = profitCurrenciesMatch && !profitPeriod(...profitInputs)
      || net == null && same(...netKeys) && !profitPeriod(...netPeriods);
    const profit = profitCurrenciesMatch && !blockedPeriod ? net - cogs - (n('spend') ?? 0) : undefined;
    if (mismatches.size) {
      r.notes.push('Reporting period mismatch: ' + [...mismatches].join(', ') + '; cross-period calculations were left out.');
    }
    if (hasProfitInputs && !profitCurrenciesMatch) {
      r.missing.push('net revenue, COGS and any ad spend in the same currency');
      return verdict(r, 'HOLD', 'Hold ad spend: the supplied currencies don’t match, so there’s no comparable profit figure.');
    }
    if (profit != null && fields.has('spend') && sales > 0 && profitPeriod(...profitInputs, 'sales')) {
      const refundedOrders = refunds != null && profitPeriod('sales', 'spend', 'refunds') ? refunds
        : profitPeriod('sales', 'spend', 'refundRate') && rows.every(({values}) => values.refundRate)
          ? rows.reduce((sum, {values}) => sum + values.sales.n * values.refundRate.n / 100, 0)
          : noRefunds && profitPeriod('sales', 'spend', 'refunds', 'refundRate') ? 0 : undefined;
      const kept = refundedOrders == null ? undefined : sales - refundedOrders;
      const contribution = sales > 0 ? (net - cogs) / sales : 0;
      const breakEvenUnits = contribution > 0 ? Math.ceil(n('spend') / contribution) : undefined;
      const money = amount => cash(amount, netCode);
      const comparableGross = netCode === code('gross') && profitPeriod(...profitInputs, 'sales', 'gross');
      const profitShare = comparableGross ? pct(rate(profit, gross)) : undefined;
      r.profit = 'Net profit after ads: ' + money(profit) + (profitShare ? ' (' + profitShare + ' of gross)' : '') + '.'
        + (kept > 0 ? ' CAC: ' + money(n('spend') / kept) + ' per net sale.' : '')
        + (breakEvenUnits != null ? ' Break-even: ' + breakEvenUnits + ' net units' + (unitPrice != null && comparableGross ? ' at ' + money(unitPrice) + ' each' : '') + '.' : ' Break-even is not reachable at this contribution margin.');
      r.missing = r.missing.filter(entry => entry !== 'sales or signups and nonzero checkout clicks or views'
        && entry !== 'fixed/ad costs and positive unit contribution in the same currency');
      if (profit > 0) return verdict(r, 'KEEP', 'Net profit after ads was ' + money(profit) + '; keep this checkout as the control and raise spend only after margin holds.');
      return verdict(r, 'CUT', 'Net profit after ads was ' + money(profit) + '; pause spending on this offer until costs or refunds come down.');
    }
    if (profit != null) {
      r.profit = 'Net profit' + (fields.has('spend') ? ' after ads' : ' on the listed amounts') + ': ' + cash(profit, netCode) + '.';
      if (fields.has('spend') && profit <= 0) {
        return verdict(r, 'CUT', 'Pause spending on this offer until it can cover its costs and ads.');
      }
    }
    if (n('unit') <= 0 && comparableCosts) return verdict(r, 'CUT', 'Pause spending on this offer: the supplied unit contribution cannot cover its costs.');
    if (blockedPeriod || mismatches.size) return verdict(r, 'HOLD', differentMonths);
    if (net == null && !noRefunds && !values.refundValue && fields.has('refundRate')) {
      return verdict(r, 'HOLD', 'Keep the current ad budget. What was the total amount refunded?');
    }
    if (conversion === 0) return verdict(r, 'CHANGE', 'Fix the checkout before paying for more traffic: the supplied conversion rate is 0%.');
    if (netMargin != null && netMargin <= 0) return verdict(r, 'HOLD', 'Hold ad spend: the measured net margin is ' + pct(netMargin) + '.');
    if (fields.has('spend') && profit > 0 && netMargin > 0 && conversion > 0) {
      return verdict(r, 'KEEP', 'Keep this checkout as the control: it converted at ' + pct(conversion) + ' with a positive measured margin.');
    }
    if (r.profit && noRefunds && !values.net && !fields.has('spend')) {
      delete r.decision;
      delete r.reason;
    }
    return r;
  }

  function listener(rows) {
    const r = card('alan', 'Music release');
    const n = id => totals(rows, id)?.n;
    const plays = n('plays'), listeners = n('listeners');
    const completion = n('completionRate') ?? rate(n('completions'), plays);
    const skip = n('skipRate') ?? rate(n('skips'), plays);
    const save = n('saveRate') ?? rate(n('saves'), listeners || plays);
    add(r, 1, 'Completion rate', [pct(completion), '', 'full-track completions and nonzero plays']);
    add(r, 2, 'Skip rate', [pct(skip), 'Lower is better', 'skips and nonzero plays']);
    add(r, 3, 'Save rate', [pct(save), n('saveRate') != null ? '' : listeners > 0 ? 'Saves per listener' : 'Saves per play', 'saves and nonzero listeners or plays']);
    if (completion === 0 && skip === 100) return verdict(r, 'CUT', 'Retire this edit from the next test: every measured play was skipped and none completed.');
    if (completion != null && skip > completion) return verdict(r, 'CHANGE', 'Test a different opening: skips outnumbered full-track completions.');
    if (skip != null && completion > skip) return verdict(r, 'KEEP', 'Keep this edit as the control: more plays completed than skipped.');
    if (!r.missing.length) return verdict(r, 'CHANGE', 'Test a different opening: the supplied completion rate did not exceed the skip rate.');
    return r;
  }

  function analyze({persona, question = '', items = []}) {
    if (!Object.hasOwn(titles, persona)) return null;
    const query = !question.trim() || /\b(analytics|csv|readout|analy[sz]e (?:this|the|my)|listener signals)\b/i.test(question)
      || persona === 'carlos' && /\bwhich (?:of (?:these|the) )?(?:creative|ad|post|variant)s?\b[^.!?\n]*\b(?:won|wins?|performed best|had (?:more|the most) (?:sales|conversions))\b/i.test(question);
    const data = csv(question) || (persona === 'carlos' && pastedComparison(question)) ||
      pasted(question, persona) || (query && items.filter(item => !item.sample && /\.csv$/i.test(item.label || item.name))
      .map(item => csv(item.text || '', item.label || item.name)).filter(Boolean).at(-1));
    if (!data) return null;
    const {fields, rows} = data;
    const source = [data.source, ...rows.map(row => row.platform)].join(' ');
    const isMusic = music.test(source) || has(fields, ['completions', 'plays', 'skips', 'skipRate', 'listeners', 'saveRate']);
    const isFinance = has(fields, finance);
    const isSocial = social.test(source) || has(fields, ['link', 'profile', 'hold', 'shorts', 'ctr', 'depth', 'watch', 'shares', 'reach', 'gained', 'lost', 'growth'])
      || rows.some(row => row.title) && has(fields, ['sales', 'signups', 'gross', 'net'])
      || !isMusic && (has(fields, ['saves', 'completionRate']) || fields.has('views') && !isFinance);
    const domains = {carlos: isSocial, arnold: isFinance, alan: isMusic};
    const vanityOnly = [...fields].every(id => id === 'vanity');
    if (!domains[persona] && !vanityOnly) {
      const targets = Object.keys(domains).filter(id => domains[id]);
      if (targets.length) return verdict(card(persona, 'Edition handoff'), 'HANDOFF',
        'Send these inputs to ' + targets.map(id => names[id] + ' for ' + titles[id].toLowerCase()).join(' and ') + '.');
    }
    const usable = !data.invalid && rows.some(row => Object.keys(row.values).length);
    const input = usable ? rows : [];
    const r = persona === 'carlos' ? creator(input, source) : persona === 'arnold' ? checkout(input, fields) : listener(input);
    if (vanityOnly) {
      r.notes.push('Vanity-only input: raw likes, impressions and follower totals are not ranked evidence.');
      return r;
    }
    if (!usable) {
      r.notes.push('I couldn’t read the numbers in that spreadsheet.');
      return r;
    }
    return r;
  }

  function pastedComparison(question) {
    const parts = question.split(/\s+(?:vs\.?|versus)\s+|\r?\n/i);
    const rows = parts.flatMap(part => {
      const data = pasted(part, 'carlos');
      const values = data?.rows[0].values;
      if (!values || !(values.sales || values.signups || values.net || values.gross)) return [];
      const title = part.match(/^\s*([^:\d\n][^:\n]{0,80}):/)?.[1];
      return [{title, values}];
    });
    if (rows.length < 2) return;
    rows.forEach((row, i) => { row.title ||= 'Option ' + (i + 1); });
    return {fields: new Set(rows.flatMap(row => Object.keys(row.values))), source: question, rows};
  }

  function formatText({title, source, metrics, notes, decision, reason, profit}) {
    return [title + ' · ' + source, ...metrics.map(({rank, label, value}) => '#' + rank + ' ' + label + ': ' + value),
      ...(profit ? [profit] : []), ...notes,
      ...(decision ? [decision + ' — ' + reason] : [])].join('\n');
  }

  function creativeWinner(rows, outcomesOnly) {
    const outcomes = {net: 'net revenue', gross: 'gross revenue', sales: 'sales', signups: 'signups'};
    const proxies = {link: 'link clicks', clicks: 'clicks', hold: '3-second hold rate',
      growth: 'net followers', shares: 'shares', saves: 'saves', views: 'views', reach: 'reach'};
    const named = rows.filter(row => row.title);
    const outcomeReported = rows.some(({values}) => Object.keys(outcomes).some(id => values[id]));
    const metrics = outcomeReported ? outcomes : outcomesOnly ? {} : proxies;
    for (const [id, label] of Object.entries(metrics)) {
      const comparable = named.filter(row => row.values[id]);
      if (!comparable.length || outcomeReported && comparable.length !== named.length ||
          new Set(comparable.map(row => row.values[id].currency)).size > 1) continue;
      const best = comparable.reduce((a, b) => a.values[id].n >= b.values[id].n ? a : b);
      const {n, currency} = best.values[id];
      if (n > 0) return {title: best.title, count: currency ? cash(n, currency) : n, metric: label};
    }
  }

  function rememberCsv(item, summary) {
    const parsed = csv(item.text, item.label);
    if (!parsed || parsed.invalid || !parsed.rows.some(row => Object.keys(row.values).length)) return;
    const rows = parsed.rows.map(({title, values}) => ({title, values}));
    return {name: item.label, summary, rows, fields: [...parsed.fields], winner: creativeWinner(rows)};
  }

  function adDecision({name, rows, fields = [...new Set(rows.flatMap(row => Object.keys(row.values)))]}) {
    const gross = totals(rows, 'gross'), net = totals(rows, 'net'), spend = totals(rows, 'spend');
    const fees = feeTotal(rows, gross), refund = totals(rows, 'refundValue'), refunds = totals(rows, 'refunds');
    const cogs = totals(rows, 'cogs'), sales = totals(rows, 'sales');
    const noRefunds = noReportedRefunds(rows, new Set(fields), refunds?.n);
    const used = [...(net ? [net] : [gross, fees, refund, refunds]), spend, cogs].filter(Boolean);
    const periods = new Set(used.flatMap(metric => metric.periods || []));
    if (periods.size > 1 || periods.size && used.some(metric => !metric.periods?.length)) {
      return 'HOLD — keep the current ad budget. ' + name + ' mixes or omits reporting periods, so it does not establish profit after ads.';
    }
    const receipts = net || (gross && fees && (refund || noRefunds) &&
      [fees, refund ?? gross].every(metric => metric.currency === gross.currency)
      ? {n: gross.n - fees.n - (refund?.n || 0), currency: gross.currency} : undefined);
    const sameCurrency = receipts && spend && cogs && receipts.currency === spend.currency && receipts.currency === cogs.currency;
    if (sameCurrency) {
      const profit = receipts.n - spend.n - cogs.n;
      const decision = profit <= 0 ? 'KILL — pause the ads tomorrow.'
        : 'HOLD — keep tomorrow’s budget unchanged; this run does not show the cost of acquiring additional buyers.';
      return (profit > 0 ? 'YES — profitable. ' : 'NO — not profitable. ') + decision + ' ' +
        name + ' shows ' + cash(receipts.n, receipts.currency) + ' net revenue − ' +
        cash(cogs.n, cogs.currency) + ' COGS − ' + cash(spend.n, spend.currency) + ' ad spend = ' +
        cash(profit, receipts.currency) + ' profit after ads.';
    }
    if (receipts && cogs?.currency === receipts.currency && !fields.includes('spend')) {
      return name + ' shows ' + cash(receipts.n - cogs.n, receipts.currency) +
        ' net profit on the listed amounts. No ad spend was listed, so I can’t tell whether to change the ad budget.';
    }
    const missing = [!cogs && 'COGS', !receipts && 'net revenue after fees and refunds', !spend && 'ad spend'].filter(Boolean);
    return 'FIX — do not raise tomorrow’s ad budget. ' + name + ' shows ' +
      [sales && fmt(sales.n) + ' sales', spend && cash(spend.n, spend.currency) + ' ad spend',
        gross && cash(gross.n, gross.currency) + ' gross revenue'].filter(Boolean).join(', ').replace(/^$/, 'no comparable sales totals') +
      '; ' + (missing.length > 1 ? 'it lacks enough cost or revenue data' : missing.length ? 'it lacks ' + missing[0] : 'the currencies do not match') +
      ', so it does not establish profit after ads.' + (missing.length === 1 ? ' What was the ' + missing[0] + '?' : '');
  }

  return {analyze, formatText, rememberCsv, adDecision};
})();

if (typeof window !== 'undefined') window.pocketAnalytics = pocketAnalytics;
if (typeof module !== 'undefined') module.exports = pocketAnalytics;
