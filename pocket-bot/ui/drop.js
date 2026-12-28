(() => {
  const BADGE = 'Originals untouched · 1-Click Undo';
  const MEMORY_KEY = 'pocket-brand-memory';
  const WATCH_KEY = 'pocket-watch-folders';
  const TEXT_FILE = /\.(txt|md|markdown|csv|json)$/i;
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
  }

  const columns = () => ['File', 'Folder', 'Bytes'].map(key => ui(key));
  const folderFor = name => /\.(pdf|docx|txt|md|markdown|json|csv)$/i.test(name) ? 'Documents'
    : /\.(png|jpe?g|svg|webp|gif)$/i.test(name) ? 'Assets'
    : /\.(wav|aiff?|mp3|flac|ogg|opus|m4a)$/i.test(name) ? 'Audio' : 'Review';
  const cell = value => `"${/^[=+\-@]/.test(value) ? "'" : ''}${value.replace(/"/g, '""')}"`;

  /* Browsers and phones cannot change picked files, so these jobs only prepare text. */
  function webOffers(files) {
    const offers = [];
    if (files.some(file => TEXT_FILE.test(file.name))) offers.push({action: 'text', label: 'Gather the text'});
    offers.push({action: 'list', label: 'Make a file list'}, {action: 'sort', label: 'Plan the folders'});
    return offers;
  }

  async function webRun(files, action, header = ['File', 'Bytes']) {
    if (action === 'text') {
      let copy = '';
      for (const file of files.filter(file => TEXT_FILE.test(file.name))) {
        if (file.size + copy.length > MAX_TEXT) continue;
        copy += (copy ? '\n\n' : '') + (await file.text()).trim();
      }
      return {title: 'Your text is ready', copy};
    }
    if (action === 'list') return {title: 'Listed files: {n}', count: files.length,
      copy: [header.map(cell).join(','), ...files.map(file => `${cell(file.name)},${file.size}`)].join('\n')};
    return {title: 'Planned files: {n}', count: files.length,
      copy: files.map(file => `${file.name} → ${folderFor(file.name)}/${file.name}`).join('\n')};
  }

  function button(label, action) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'icon-btn';
    element.textContent = ui(label);
    element.addEventListener('click', async () => {
      element.disabled = true;
      try { await action(element); }
      finally { element.disabled = false; }
    });
    return element;
  }

  function card(title, text, buttons, quiet = false, n) {
    const editing = document.querySelector('[data-editor]');
    if (!editing && !quiet) document.getElementById('chatCard').dataset.view = 'chat';
    const element = addMsg('bot drop-card', '<strong></strong>');
    const heading = element.querySelector('strong');
    if (n == null) heading.textContent = title;
    else counted(heading, title, n);
    if (text) element.append(Object.assign(document.createElement('pre'), {textContent: text, tabIndex: 0}));
    element.querySelector('pre')?.setAttribute('data-source-text', '');
    element.append(Object.assign(document.createElement('small'), {textContent: ui(BADGE)}));
    const row = document.createElement('div');
    row.className = 'drop-actions';
    row.append(...buttons);
    element.append(row);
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
    if (navigator.share && result.copy) buttons.push(button('Share', () => navigator.share({text: result.copy}).catch(() => {})));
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
    const element = card(single ? names[0] : 'Files: {n}', single ? '' : names.join('\n'), offers.map(({action, label}) =>
      button(label, async () => {
        try {
          await run(action);
          element.remove();
        } catch { say(element, 'Could not finish. Your originals are unchanged.'); }
      })), false, single ? undefined : names.length);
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
        const result = await window.pocketBridge.job_run({paths: plan.files, action, columns: columns(), folder: plan.folder});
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
    offerCard(files.map(file => file.name), webOffers(files), async action => {
      const result = await webRun(files, action, [ui('File'), ui('Bytes')]);
      resultCard(result, async () => {});
    });
    const sources = await Promise.all(files.slice(0, 128).map(async file => extractBrand(
      TEXT_FILE.test(file.name) && file.size <= MAX_TEXT ? await file.text() : '', file.name)));
    await remember(sources.flat());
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

  const api = {extractBrand, applyMemory, remember, offerPaths, offerFiles, dictate, start, restore, localize, webOffers, webRun};
  if (typeof window !== 'undefined') window.pocketDrop = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
