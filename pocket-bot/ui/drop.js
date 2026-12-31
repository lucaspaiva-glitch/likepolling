(() => {
  const BADGE = 'Originals untouched · 1-Click Undo';
  const MEMORY_KEY = 'pocket-brand-memory';
  const WATCH_KEY = 'pocket-watch-folders';
  const TEXT_FILE = /\.(txt|md|markdown|csv|json)$/i;
  const DRAFT_FILE = /\.(txt|md|markdown|json)$/i;
  const PHOTO_FILE = /\.(png|jpe?g|webp)$/i;
  const CSV_FILE = /\.csv$/i;
  const AUDIO_FILE = /\.(wav|flac|mp3)$/i;
  const MAX_TEXT = 200000;
  const FACT_LINES = [
    ['font', /^(?:brand )?(?:fonts?|typeface|typography)\s*[:=]\s*(.+)$/i],
    ['tone', /^(?:brand )?(?:tone(?: of voice)?|voice)\s*[:=]\s*(.+)$/i],
    ['asset', /^(?:locked assets?|brand assets?|logo|tagline)\s*[:=]\s*(.+)$/i],
    ['banned', /^(?:banned(?: claims?| words?)?|never (?:say|claim)|do not (?:say|claim)|don['’]t (?:say|claim)|avoid)\s*[:=]\s*(.+)$/i]
  ];
  let facts = [];

  function extractBrand(text, name = '') {
    const found = [];
    const add = (kind, value) => {
      value = value.trim().replace(/^["'“]|["'”.]$/g, '');
      if (value && value.length <= 120) found.push({kind, value});
    };
    if (/logo/i.test(name) && /\.(png|jpe?g|svg|webp)$/i.test(name)) add('asset', name);
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.replace(/^[\s>#*\-•]+/, '').replace(/\*\*/g, '');
      if (/\b(colou?rs?|palette|hex)\b/i.test(line))
        for (const [color] of line.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) add('color', color.toUpperCase());
      for (const [kind, pattern] of FACT_LINES) {
        const value = line.match(pattern)?.[1];
        if (value) (kind === 'tone' ? [value] : value.split(/[;,|]/)).forEach(part => add(kind, part));
      }
    }
    return found;
  }

  const stored = () => { try { return JSON.parse(localStorage.getItem(MEMORY_KEY)) || []; } catch { return []; } };

  async function remember(found) {
    try {
      if (window.pocketBridge.available) facts = await window.pocketBridge.brand_memory({facts: found});
      else {
        const all = new Map([...stored(), ...found].map(fact => [fact.kind + '\n' + fact.value.toLowerCase(), fact]));
        facts = [...all.values()];
        localStorage.setItem(MEMORY_KEY, JSON.stringify(facts));
      }
    } catch {}
  }

  function applyMemory(fields, locks) {
    const values = kind => facts.filter(fact => fact.kind === kind).map(fact => fact.value);
    const merge = (list, extra) => list.push(...extra.filter(value => !list.includes(value)));
    merge(locks.colors, values('color'));
    merge(locks.visual, [...values('font'), ...values('asset')]);
    merge(locks.banned, values('banned'));
    const tones = values('tone');
    if (tones.length && !fields.has('tone') && !fields.has('voice')) fields.set('tone', [tones.at(-1)]);
  }

  function counted(element, key, n) {
    Object.assign(element.dataset, {i18n: key, n});
    element.textContent = ui(key).replace('{n}', n);
  }

  function localize() {
    for (const element of document.querySelectorAll('.drop-card [data-i18n]')) counted(element, element.dataset.i18n, element.dataset.n);
    for (const element of document.querySelectorAll('.drop-card [data-action-label]')) element.textContent = ui(element.dataset.actionLabel);
  }

  const columns = () => ['File', 'Folder', 'Bytes'].map(key => ui(key));
  const folderFor = name => /\.(pdf|docx|txt|md|markdown|json|csv)$/i.test(name) ? 'Documents'
    : /\.(png|jpe?g|svg|webp|gif)$/i.test(name) ? 'Assets'
    : /\.(wav|aiff?|mp3|flac|ogg|opus|m4a)$/i.test(name) ? 'Audio' : 'Review';
  const cell = value => `"${/^[=+\-@]/.test(value) ? "'" : ''}${value.replace(/"/g, '""')}"`;
  const label = key => typeof ui === 'function' ? ui(key) : key;

  function brandNotes(clean) {
    return [['color', 'Colors'], ['font', 'Fonts'], ['tone', 'Tone'], ['asset', 'Locked assets']]
      .flatMap(([kind, title]) => {
        const values = facts.filter(fact => fact.kind === kind).map(fact => clean(fact.value)).filter(Boolean);
        return values.length ? [`${label(title)}: ${values.join(' · ')}`] : [];
      });
  }

  function claimCleaner(onRemoved = () => {}, cleanLeading = false) {
    const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const words = facts.filter(fact => fact.kind === 'banned' && fact.value.trim())
      .map(fact => fact.value.trim()).sort((a, b) => b.length - a.length);
    if (!words.length) return text => text;
    const pattern = words.map(word =>
      (/^[\p{L}\p{N}]/u.test(word) ? '(?<![\\p{L}\\p{N}])' : '') +
      word.split(/\s+/).map(escape).join('\\s+') +
      (/[\p{L}\p{N}]$/u.test(word) ? '(?![\\p{L}\\p{N}])' : '')
    ).join('|');
    const claims = new RegExp(pattern, 'giu');
    if (!cleanLeading) return text => text.replace(claims, matched => { onRemoved(matched.replace(/\s+/g, ' ')); return ''; });
    return text => {
      const matches = [...text.matchAll(claims)];
      let cursor = 0, leading = true, result = '';
      for (const [i, match] of matches.entries()) {
        const gap = text.slice(cursor, match.index);
        const lines = gap.split(/[\r\n]/);
        leading = (leading || lines.length > 1) && /^[^\S\r\n]*$/.test(lines.at(-1));
        result += gap;
        onRemoved(match[0].replace(/\s+/g, ' '));
        cursor = match.index + match[0].length;
        if (leading) {
          const orphan = text.slice(cursor).match(/^[^\S\r\n]*[.!?,;:]+(?=\s|$)[^\S\r\n]*/)?.[0];
          if (orphan && cursor + orphan.length <= (matches[i + 1]?.index ?? text.length)) cursor += orphan.length;
        }
      }
      return result + text.slice(cursor);
    };
  }

  async function readText(files) {
    if (!files.length || files.reduce((total, file) => total + file.size, 0) > MAX_TEXT) throw new Error();
    return Promise.all(files.map(file => file.text()));
  }

  function prepareAssets(files) {
    const photos = files.filter(file => PHOTO_FILE.test(file.name));
    if (!photos.length) throw new Error();
    const clean = claimCleaner();
    const names = photos.map(file => clean(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')).trim())
      .filter(Boolean);
    const hooks = names.flatMap(name => [label('A closer look at {name}.').replace('{name}', () => name),
      label('In focus: {name}.').replace('{name}', () => name)]).map(clean);
    const copy = ['caption-and-hooks.txt', ...hooks, ...brandNotes(clean), '', label('Resize plan'),
      ...photos.flatMap(file => [file.name,
        'YouTube · 1280 × 720 · PNG / WebP',
        'Shorts / TikTok · 1080 × 1920 · PNG / WebP',
        'Instagram / Gumroad · 1080 × 1080 · PNG / WebP',
        `${label('Circular avatar')} · 512 × 512 · PNG`])].join('\n');
    return {title: 'Prepared assets: {n}', count: photos.length, copy};
  }

  async function fixDrafts(files) {
    const drafts = files.filter(file => DRAFT_FILE.test(file.name));
    const contents = await readText(drafts);
    if (!contents.some(text => text.trim())) throw new Error();
    const draftsAndDiffs = contents.map((text, i) => {
      const removed = new Map();
      const clean = claimCleaner(word => removed.set(word, (removed.get(word) ?? 0) + 1), true);
      const json = /\.json$/i.test(drafts[i].name);
      let fixed;
      if (json) {
        JSON.parse(text);
        fixed = text.replace(/("(?:[^"\\]|\\[\s\S])*")(?=\s*:)|"(?:[^"\\]|\\[\s\S])*"/g, (token, key) => {
          if (key) return token;
          const value = JSON.parse(token);
          const cleaned = clean(value);
          return cleaned === value ? token : JSON.stringify(cleaned);
        });
      } else fixed = clean(text).trim();
      const diff = removed.size
        ? [label('Removed wording'), ...Array.from(removed, ([word, count]) => `− “${word}” × ${count}`)]
        : [label(facts.some(fact => fact.kind === 'banned') ? 'No saved claims matched.' : 'No banned claims are saved.')];
      return [drafts[i].name, fixed, ...diff, ...brandNotes(claimCleaner())].join('\n');
    });
    return {title: 'Brand-safe files: {n}', count: drafts.length, copy: draftsAndDiffs.join('\n\n')};
  }

  function csvRows(text, separator) {
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    const endField = () => { row.push(field.trim()); field = ''; closed = false; };
    const endRow = () => { endField(); if (row.some(Boolean)) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (char === '"') { quoted = false; closed = true; }
        else field += char;
      } else if (char === separator) endField();
      else if (char === '\r' || char === '\n') {
        endRow();
        if (char === '\r' && text[i + 1] === '\n') i++;
      } else if (closed) {
        if (char !== ' ') throw new Error();
      } else if (char === '"' && !field.trim()) { field = ''; quoted = true; }
      else if (char === '"') throw new Error();
      else field += char;
    }
    if (quoted) throw new Error();
    endRow();
    return rows;
  }

  const columnKey = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function statementRows(text) {
    for (const separator of [',', ';', '\t']) {
      let rows;
      try { rows = csvRows(text.replace(/^\uFEFF/, ''), separator); } catch { continue; }
      const header = rows[0]?.map(columnKey) ?? [];
      const col = (...names) => names.map(name => header.indexOf(name)).find(i => i >= 0) ?? -1;
      const date = col('date', 'data', 'fecha', 'transactiondate', 'createddateutc', 'createdutc', 'saletimestamp', 'reportingstarts', 'day');
      const description = col('description', 'descricao', 'descripcion', 'merchant', 'memo', 'productname', 'campaignname');
      const spend = col('spend', 'amountspent', 'amountspendusd', 'amountspenteur', 'amountspentbrl', 'cost');
      const amount = spend >= 0 ? spend : col('amount', 'valor', 'importe', 'price', 'gross', 'total', 'net');
      const debit = col('debit', 'debito', 'cargo', 'withdrawal');
      const credit = col('credit', 'credito', 'abono', 'deposit');
      if (date < 0 || description < 0 || (amount < 0 && debit < 0 && credit < 0)) continue;
      const currency = col('currency', 'currencycode', 'moeda', 'moneda');
      const usage = col('use', 'category', 'categoria', 'classification');
      const reference = col('reference', 'referencia', 'id', 'chargeid', 'transactionid', 'saleid');
      const kind = col('direction', 'transactiontype', 'type');
      const feeColumn = amount >= 0 && !header[amount].startsWith('net') ? col('fee', 'fees', 'gumroadfee', 'stripefee', 'processingfee') : -1;
      return rows.slice(1).map(row => {
        const when = row[date], what = row[description];
        if (!when || !what || row.length !== header.length) throw new Error();
        const raw = row[amount] ?? [row[debit], row[credit]].filter(Boolean).join(' ');
        const inferred = header[spend]?.match(/(usd|eur|brl)$/)?.[1].toUpperCase();
        const code = row[currency]?.toUpperCase() || inferred || (raw.includes('€') ? 'EUR' : raw.includes('£') ? 'GBP' : '—');
        if (code !== '—' && !/^[A-Z]{3}$/.test(code)) throw new Error();
        let cents = amount >= 0 ? minorUnits(raw) : Math.abs(row[credit] ? minorUnits(row[credit]) : 0) - Math.abs(row[debit] ? minorUnits(row[debit]) : 0);
        if (!raw || !Number.isSafeInteger(cents)) throw new Error();
        if (amount >= 0 && (spend >= 0 || ['debit', 'expense', 'withdrawal', 'refund', 'chargeback', 'fee'].includes(columnKey(row[kind] ?? '')))) cents = -Math.abs(cents);
        const fee = row[feeColumn] ? Math.abs(minorUnits(row[feeColumn])) : 0;
        if (!Number.isSafeInteger(fee)) throw new Error();
        const category = columnKey(row[usage] ?? '');
        const group = ['personal', 'private', 'pessoal'].includes(category) ? 'Personal'
          : ['business', 'work', 'professional', 'profissional', 'empresa', 'negocio'].includes(category) ||
            spend >= 0 || col('saleid', 'chargeid', 'productname') >= 0 ? 'Business' : 'Needs review';
        const source = header.map((key, i) => [key, row[i]]).sort(([left], [right]) => left.localeCompare(right));
        return {when, what, code, cents, fee, group, ref: row[reference] ?? '', source};
      });
    }
    throw new Error();
  }

  function minorUnits(raw) {
    const text = raw.replace(/[\s€£$]/g, '').replace('−', '-').replace(/^\((.*)\)$/, '-$1');
    const negative = text.startsWith('-');
    const unsigned = text.replace(/^[+-]/, '');
    const decimal = unsigned.match(/[.,](\d{1,2})$/);
    const whole = decimal ? unsigned.slice(0, decimal.index) : unsigned;
    const digits = whole.replace(/[.,]/g, '');
    if (!/^\d+$/.test(digits) || (whole !== digits && !/^\d{1,3}(?:[.,]\d{3})+$/.test(whole))) return NaN;
    return (negative ? -1 : 1) * (Number(digits) * 100 + Number(decimal?.[1].padEnd(2, '0') ?? 0));
  }

  async function cleanStatements(files) {
    const inputs = await readText(files.filter(file => CSV_FILE.test(file.name)));
    const transactions = inputs.flatMap(statementRows);
    if (!transactions.length) throw new Error();
    const unique = new Map(), possible = new Map(), expenses = new Map(), totals = new Map();
    for (const row of transactions) {
      const key = JSON.stringify(row);
      if (unique.has(key)) unique.get(key).duplicates++;
      else unique.set(key, {...row, duplicates: 0});
    }
    const chargeKey = ({when, what, code, cents}) => JSON.stringify([when, what.toLowerCase(), code, cents]);
    for (const row of unique.values()) {
      const {group, code, cents, fee} = row;
      if (code !== '—') {
        const key = `${group}:${code}`;
        if (!totals.has(key)) totals.set(key, {group, code, revenue: 0, expense: 0});
        const total = totals.get(key);
        if (cents < 0) total.expense -= cents; else total.revenue += cents;
        total.expense += fee;
        if (![total.revenue, total.expense].every(Number.isSafeInteger)) throw new Error();
      }
      if (cents >= 0) continue;
      const key = chargeKey(row);
      possible.set(key, (possible.get(key) ?? 0) + 1);
      if (code !== '—') {
        if (!expenses.has(code)) expenses.set(code, []);
        expenses.get(code).push(Math.abs(cents));
      }
    }
    const money = new Intl.NumberFormat(typeof curLang === 'string' ? curLang : 'en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const format = cents => money.format(cents / 100);
    const percent = new Intl.NumberFormat(typeof curLang === 'string' ? curLang : 'en-US', {style: 'percent', maximumFractionDigits: 1});
    const medians = new Map(Array.from(expenses).filter(([, values]) => values.length >= 3)
      .map(([code, values]) => [code, values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]]));
    const copy = [`${label('Duplicates removed')}: ${transactions.length - unique.size}`];
    for (const {group, code, revenue, expense} of totals.values()) {
      const net = revenue - expense;
      copy.push(`${label(group)} · ${code}`,
        `${label('Revenue')}: ${format(revenue)} · ${label('Expenses')}: ${format(expense)} · ${label('Net')}: ${format(net)}`,
        `${label('Margin')}: ${revenue ? percent.format(net / revenue) : '—'} · ${label('Break-even revenue')}: ${format(expense)}`);
    }
    for (const row of unique.values()) {
      const flags = [];
      if (row.duplicates) flags.push(`${label('Duplicates removed')}: ${row.duplicates}`);
      if ((possible.get(chargeKey(row)) ?? 0) > 1) flags.push(label('Possible duplicate charge'));
      if (row.cents < -3 * (medians.get(row.code) ?? Infinity)) flags.push(label('Unusually large charge'));
      if (row.code === '—') flags.push(label('Unknown currency; excluded from totals'));
      copy.push([`${row.when} · ${row.what}`, `${format(row.cents)} ${row.code}`, label(row.group), ...flags].join(' · '));
    }
    return {title: 'Statement exports: {n}', count: inputs.length, copy: copy.join('\n')};
  }

  async function finishedPlan(files) {
    if (!files.length) throw new Error();
    const clean = claimCleaner();
    const drafts = files.filter(file => DRAFT_FILE.test(file.name) && file.size <= MAX_TEXT);
    const content = [];
    let bytes = 0;
    for (const file of drafts) {
      if (bytes + file.size > MAX_TEXT) break;
      bytes += file.size;
      const excerpt = clean((await file.text()).trim()).slice(0, 240).trim();
      if (excerpt) content.push(excerpt);
    }
    const copy = [label('Pack plan'), 'PDF · XLSX · PPTX · DOCX · PNG', ...brandNotes(clean), '',
      label('Files in this pack'), ...files.map(file => clean(file.name) || '—'), ...content].join('\n');
    return {title: 'Finished files: {n}', count: files.length, copy};
  }

  /* Browsers and phones cannot change picked files, so these jobs only prepare text. */
  function webAudio(files) {
    return files.filter(file => AUDIO_FILE.test(file.name) && !/(?:^|[\\/])(?:ableton live[\\/]|project[\\/]samples[\\/]|[^\\/]*\.reason[\\/])/i
      .test(file.webkitRelativePath || file.name));
  }

  function webOffers(files) {
    const offers = [];
    if (!files.length) return offers;
    if (webAudio(files).length) offers.push({action: 'ucs_organize', label: 'Plan UCS stems'},
      {action: 'release_pack', label: 'Plan release pack'});
    if (files.some(file => PHOTO_FILE.test(file.name))) offers.push({action: 'asset_prep', label: 'Prep images'});
    if (files.some(file => CSV_FILE.test(file.name) && file.size > 0)) offers.push({action: 'money_clean', label: 'Clean statements'});
    if (files.some(file => DRAFT_FILE.test(file.name) && file.size > 0)) offers.push({action: 'brand_fix', label: 'Fix brand copy'});
    offers.push({action: 'deliverables', label: 'Export pack'});
    if (files.some(file => TEXT_FILE.test(file.name) && file.size > 0)) offers.push({action: 'text', label: 'Gather the text'});
    offers.push({action: 'list', label: 'Make a file list'}, {action: 'sort', label: 'Plan the folders'});
    return offers.slice(0, 3);
  }

  async function webRun(files, action, header = ['File', 'Bytes']) {
    if (!files.length) throw new Error();
    if (action === 'ucs_organize' || action === 'release_pack') {
      const audio = webAudio(files);
      if (!audio.length) throw new Error();
      return {
        title: action === 'ucs_organize' ? 'UCS plan ready: {n}' : 'Release plan ready: {n}',
        count: audio.length,
        copy: [
          label('Run the audio export in the desktop app.'),
          action === 'ucs_organize' ? 'CatID_FXName_Pack.ext' : '−14 LUFS · −1.4…−1.0 dBTP · <120 Hz · 15 s / 30 s · 3000 × 3000',
          ...audio.map(file => file.name)
        ].join('\n')
      };
    }
    if (action === 'asset_prep') return prepareAssets(files);
    if (action === 'money_clean') return cleanStatements(files);
    if (action === 'brand_fix') return fixDrafts(files);
    if (action === 'deliverables') return finishedPlan(files);
    if (action === 'text') {
      let copy = '';
      for (const file of files.filter(file => TEXT_FILE.test(file.name))) {
        if (file.size + copy.length > MAX_TEXT) continue;
        copy += (copy ? '\n\n' : '') + (await file.text()).trim();
      }
      if (!copy.trim()) throw new Error();
      return {title: 'Your text is ready', copy};
    }
    if (action === 'list') return {title: 'Listed files: {n}', count: files.length,
      copy: [header.map(cell).join(','), ...files.map(file => `${cell(file.name)},${file.size}`)].join('\n')};
    if (action === 'sort') return {title: 'Planned files: {n}', count: files.length,
      copy: files.map(file => `${file.name} → ${folderFor(file.name)}/${file.name}`).join('\n')};
    throw new Error();
  }

  function button(label, action) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'icon-btn';
    element.dataset.actionLabel = label;
    element.textContent = ui(label);
    element.addEventListener('click', async () => {
      element.disabled = true;
      try { await action(element); }
      finally { element.disabled = false; }
    });
    return element;
  }

  function card(title, text, buttons, quiet = false, n, offers = false) {
    const editing = document.querySelector('[data-editor]');
    if (!editing && !quiet) document.getElementById('chatCard').dataset.view = 'chat';
    const element = addMsg('bot drop-card', '<strong></strong>');
    const heading = element.querySelector('strong');
    if (n == null) heading.textContent = title;
    else counted(heading, title, n);
    if (text) element.append(Object.assign(document.createElement('pre'), {textContent: text, tabIndex: 0}));
    element.querySelector('pre')?.setAttribute('data-source-text', '');
    if (offers) element.dataset.dropOffers = '';
    const row = document.createElement('div');
    row.className = 'drop-actions';
    row.append(...buttons);
    element.append(row);
    if (!offers) element.append(Object.assign(document.createElement('small'), {textContent: ui(BADGE)}));
    if (!editing && !quiet) element.scrollIntoView({block: 'start'});
    return element;
  }

  function say(element, message) {
    let status = element.querySelector('[role=status]');
    if (!status) {
      status = document.createElement('small');
      status.setAttribute('role', 'status');
      element.append(status);
    }
    status.textContent = ui(message);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const field = Object.assign(document.createElement('textarea'), {value: text});
      document.body.append(field);
      field.select();
      const copied = document.execCommand('copy');
      field.remove();
      return copied;
    }
  }

  function resultCard(result, undo, quiet) {
    const buttons = result.copy
      ? [button('Copy', async () => say(element, await copyText(result.copy) ? 'Copied.' : 'Select the text to copy it.'))] : [];
    if (result.job != null && !/Android|iPhone|iPad/i.test(navigator.userAgent)) {
      buttons.push(button('Open Folder', () => window.pocketBridge.open_job_folder({job: result.job})
        .catch(() => say(element, 'Could not open the folder.'))));
    }
    if (buttons.length < 2 && navigator.share && result.copy) buttons.push(button('Share', () => navigator.share({text: result.copy}).catch(() => {})));
    buttons.push(button('Undo', async () => {
      try {
        await undo();
        element.querySelector('pre')?.remove();
        element.querySelector('.drop-actions').remove();
        say(element, 'Undone. Your originals are as they were.');
      } catch { say(element, 'Could not undo. A file changed since this job ran.'); }
    }));
    const element = card(result.count == null && !result.folderName ? ui(result.title) : result.title,
      result.copy, buttons, quiet, result.count);
    if (result.job != null) element.dataset.job = result.job;
  }

  /* The undo log outlives the chat, so the latest job keeps its Undo after a restart or book switch. */
  async function restore() {
    if (!window.pocketBridge.available) return;
    const latest = await window.pocketBridge.job_latest().catch(() => null);
    if (!latest) return;
    const [job, folder] = latest;
    if (!document.querySelector(`.drop-card[data-job="${job}"]`))
      resultCard({job, title: baseName(folder), folderName: true, copy: ''}, () => window.pocketBridge.job_undo({job}), true);
  }

  function offerCard(names, offers, run) {
    if (!offers.length) return;
    const single = names.length === 1;
    const element = card(single ? names[0] : 'Files: {n}', single ? '' : names.join(' · '), offers.slice(0, 3).map(({action, label}) =>
      button(label, async () => {
        try {
          await run(action);
          element.remove();
        } catch { say(element, 'Could not finish. Your originals are unchanged.'); }
      })), false, single ? undefined : names.length, true);
  }

  const baseName = path => String(path).split(/[\\/]/).filter(Boolean).at(-1);

  async function offerPaths(paths, watched = false) {
    if (!paths.length) return;
    try {
      const plan = await window.pocketBridge.drop_plan({paths});
      const capture = async () => {
        const sources = await window.pocketBridge.ingest_paths({paths: plan.files.slice(0, 128)});
        await remember(sources.flatMap(({name, outcome}) => extractBrand(outcome.Extracted?.Text || '', name)));
      };
      offerCard(plan.files.map(baseName), plan.offers, async action => {
        if (watched) await capture();
        const result = await window.pocketBridge.job_run({paths: plan.files, action, columns: columns(), folder: plan.folder, locale: document.documentElement.lang});
        resultCard(result, () => window.pocketBridge.job_undo({job: result.job}));
      });
      if (!watched) await capture();
    } catch {
      document.getElementById('storageStatus').textContent = ui('Could not read those files. The originals were not changed.');
    }
  }

  async function offerFiles(list) {
    const files = [...list].filter(file => !file.name.startsWith('.'));
    if (!files.length) return;
    window.pocketPwa?.saveFiles?.(files).catch(() => {});
    const capture = Promise.all(files.slice(0, 128).map(async file => {
      try { return extractBrand(TEXT_FILE.test(file.name) && file.size <= MAX_TEXT ? await file.text() : '', file.name); }
      catch { return []; }
    })).then(sources => remember(sources.flat()));
    offerCard(files.map(file => file.name), webOffers(files), async action => {
      await capture;
      const result = await webRun(files, action, [ui('File'), ui('Bytes')]);
      resultCard(result, async () => {});
    });
    await capture;
  }

  async function rememberWav(file) {
    if (!/\.wav$/i.test(file.name) || file.size > 64 * 1024 * 1024) return;
    try { return {name: file.name, buffer: await file.arrayBuffer()}; } catch {}
  }

  function dictate() {
    const input = document.getElementById('chatInput');
    input.focus();
    const agent = navigator.userAgent;
    const hint = /Android|iPhone|iPad/i.test(agent) ? 'Tap the mic on your keyboard, then talk.'
      : /Mac/i.test(agent) ? 'Press your Mac’s Dictation key (F5, or Fn twice), then talk.'
      : /Windows/i.test(agent) ? 'Press Windows + H, then talk.' : 'Use your system dictation, then talk.';
    const status = document.getElementById('voiceStatus');
    status.removeAttribute('data-idle');
    status.textContent = ui(hint);
  }

  function start() {
    remember([]);
    restore();
    const bar = document.getElementById('dropBar');
    if (!bar || !bar.hidden) return;
    bar.hidden = false;
    const native = window.pocketBridge.available;
    const desktop = native && !/Android|iPhone|iPad/i.test(navigator.userAgent);
    const pick = id => {
      const input = document.getElementById(id);
      input.onchange = () => {
        const files = [...input.files];
        input.value = '';
        if (files.length) receiveChatDrop({pocketFiles: files, preventDefault() {}});
      };
      input.click();
    };
    bar.querySelector('[data-drop=folder]').onclick = async () => desktop
      ? offerPaths([await window.pocketBridge.pick_source_folder()].filter(Boolean))
      : pick('dropFolder');
    bar.querySelector('[data-drop=files]').onclick = async () => desktop
      ? offerPaths(await window.pocketBridge.pick_sources())
      : pick('dropFiles');
    const watch = bar.querySelector('[data-drop=watch]');
    const startWatching = () => window.pocketBridge.watch_folders().then(() => {
      localStorage.setItem(WATCH_KEY, '1');
      watch.textContent = ui('Watching Downloads + Desktop');
      watch.disabled = true;
    }).catch(() => { document.getElementById('storageStatus').textContent = ui('Could not watch those folders.'); });
    watch.hidden = !desktop;
    watch.onclick = startWatching;
    if (desktop && localStorage.getItem(WATCH_KEY)) startWatching();
  }

  const api = {extractBrand, applyMemory, remember, offerPaths, offerFiles, dictate, start, restore, localize, webOffers, webRun, rememberWav};
  if (typeof window !== 'undefined') window.pocketDrop = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
