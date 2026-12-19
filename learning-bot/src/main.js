import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { currentMonitor, cursorPosition, getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
import { open as pickFiles } from '@tauri-apps/plugin-dialog';
import { dropSummary } from './orb-text.js';
import { exportPathLabel, formatExportSize } from './export-preview.js';
import { defaultName, nameError, parseName } from './pet-name.js';
import { mountRankings, rankingAdvice } from './rankings.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const $ = (id) => document.getElementById(id);
const appWindow = getCurrentWindow();
const shell = $('shell');
const orb = $('orb');
const menu = $('menu');
const dropBubble = $('answer');
const dropTitle = $('drop-title');
const dropText = $('drop-text');
const notice = $('notice');
const answerWrap = $('inline-answer');
const answerText = $('answer-text');
const citationsEl = $('citations');
const folderTreeEl = $('folder-tree');
const diskPreviewEl = $('disk-preview');
const createResultEl = $('create-result');
const sourcesEl = $('sources');
const exportDirInput = $('export-dir');
const outputDirInput = $('output-dir');
const undoDiskBtn = $('undo-disk');

const ORB_BOX = 176;
const PANEL_W = 438;
const PANEL_GAP = 14;
const MAX_H = 700;
const SCREEN_GAP = 12;
const ORB_INSET = 26;
const CORNER_CONTROL_CLEARANCE = 54;

let state = { library: { sources: [], folders: [], last_export: null } };
let busy = false;
let menuOpen = false;
let dropOpen = false;
let side = 'right';
let orbAnchor = null;
let dragStart = null;
let dragMoved = false;
let audioCtx = null;
let muted = false;
let shownPlan = null;
let shapeQueue = Promise.resolve();
let ignoreCursor = false;
let checkingCursor = false;

async function syncCursorTarget() {
  if (checkingCursor || dragStart) return;
  checkingCursor = true;
  try {
    const [cursor, origin] = await Promise.all([cursorPosition(), appWindow.innerPosition()]);
    const x = (cursor.x - origin.x) / window.devicePixelRatio;
    const y = (cursor.y - origin.y) / window.devicePixelRatio;
    const within = x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;
    const hit = within && document.elementFromPoint(x, y)?.closest('#orb, .glass:not([hidden])');
    const ignore = within && !hit && !shell.classList.contains('receiving');
    if (ignore !== ignoreCursor) {
      await appWindow.setIgnoreCursorEvents(ignore);
      ignoreCursor = ignore;
    }
  } catch {
    // Non-Tauri browser preview.
  } finally {
    checkingCursor = false;
  }
}

// Funny Web Audio drop boing + sparkle chime (no external audio files needed)
export function playDropSound() {
  if (muted) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;

    // Playful boing sweep
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(590, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.2);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.3);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.35);

    // Sparkle chime
    const chime = audioCtx.createOscillator();
    const cg = audioCtx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1046.5, now + 0.16);
    chime.frequency.exponentialRampToValueAtTime(1567.98, now + 0.36);
    cg.gain.setValueAtTime(0.001, now + 0.16);
    cg.gain.exponentialRampToValueAtTime(0.022, now + 0.2);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    chime.connect(cg).connect(audioCtx.destination);
    chime.start(now + 0.16);
    chime.stop(now + 0.45);
  } catch {
    // Ignore audio errors on headless machines
  }
}

function triggerSparkle() {
  shell.classList.remove('sparkle');
  void shell.offsetWidth;
  shell.classList.add('sparkle');
  setTimeout(() => shell.classList.remove('sparkle'), 900);
}

function setNotice(text) {
  notice.textContent = text;
}

function setBusy(on, label) {
  busy = on;
  shell.dataset.state = on ? 'thinking' : 'idle';
  if (label) setNotice(label);
}

function workBounds(mon) {
  const scale = mon?.scaleFactor || 1;
  const area = mon?.workArea || mon;
  const x = (area?.position.x ?? 0) / scale;
  const y = (area?.position.y ?? 0) / scale;
  return { x, y, right: x + (area?.size.width ?? 1280) / scale, bottom: y + (area?.size.height ?? 800) / scale, scale };
}

function syncWindowShape() {
  shapeQueue = shapeQueue.then(updateWindowShape);
  return shapeQueue;
}

async function updateWindowShape() {
  const showPanel = menuOpen || dropOpen;
  shell.dataset.open = showPanel ? 'true' : 'false';
  const targetW = showPanel ? ORB_BOX + PANEL_W + PANEL_GAP : ORB_BOX;
  try {
    const { x, y, right, bottom, scale } = workBounds(await currentMonitor());
    const maxH = Math.min(MAX_H, bottom - y - SCREEN_GAP * 2);
    const panels = $('panels');
    panels.style.setProperty('--panel-height', `${maxH - 24}px`);

    if (!showPanel && orbAnchor) {
      await appWindow.setSize(new LogicalSize(ORB_BOX, ORB_BOX));
      await appWindow.setPosition(new LogicalPosition(Math.round(orbAnchor.x), Math.round(orbAnchor.y)));
    } else if (showPanel) {
      const targetH = Math.max(ORB_BOX, Math.ceil(panels.getBoundingClientRect().height + 24));
      if (!orbAnchor) {
        const pos = await appWindow.innerPosition();
        orbAnchor = { x: pos.x / scale, y: pos.y / scale };
      }
      const desiredX = side === 'left' ? orbAnchor.x - (PANEL_W + PANEL_GAP) : orbAnchor.x;
      const clampedX = Math.max(x + SCREEN_GAP, Math.min(desiredX, right - targetW - SCREEN_GAP));
      const clampedY = Math.max(y + SCREEN_GAP, Math.min(orbAnchor.y, bottom - targetH - SCREEN_GAP));
      await appWindow.setPosition(new LogicalPosition(Math.round(clampedX), Math.round(clampedY)));
      await appWindow.setSize(new LogicalSize(targetW, targetH));
    } else {
      await appWindow.setSize(new LogicalSize(targetW, ORB_BOX));
    }

    await syncCursorTarget();
  } catch {
    // Browser preview / non-Tauri fallback
  }
}

async function chooseSide() {
  try {
    const { scale, right } = workBounds(await currentMonitor());
    if (!orbAnchor) {
      const pos = await appWindow.innerPosition();
      orbAnchor = { x: pos.x / scale, y: pos.y / scale };
    }
    const rightSpace = right - (orbAnchor.x + ORB_BOX);
    side = rightSpace < PANEL_W + 40 ? 'left' : 'right';
    shell.dataset.side = side;
  } catch {
    // ignore
  }
}

async function setMenuOpen(open) {
  if (open && !menuOpen) await chooseSide();
  menuOpen = open;
  menu.hidden = !open;
  orb.setAttribute('aria-expanded', String(open));
  orb.setAttribute('aria-pressed', String(open));
  requestAnimationFrame(() => syncWindowShape());
}

async function showDropBubble(title, text) {
  if (!menuOpen && !dropOpen) await chooseSide();
  dropOpen = true;
  dropTitle.textContent = title;
  dropText.textContent = text;
  dropBubble.hidden = false;
  requestAnimationFrame(() => syncWindowShape());
}

function hideDropBubble() {
  dropOpen = false;
  dropBubble.hidden = true;
  requestAnimationFrame(() => syncWindowShape());
}

function switchTab(tabId) {
  hideDropBubble();
  for (const btn of document.querySelectorAll('.tab')) {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.hidden = panel.id !== `tab-${tabId}`;
  }
  if (tabId === 'live') {
    liveSections.ensureLoaded();
  }
  requestAnimationFrame(() => syncWindowShape());
}

function renderSnapshot(snap) {
  state = snap;
  const lib = snap.library;
  const fileCount = lib.sources?.length ?? 0;
  $('level').textContent = plural(fileCount, 'file');
  $('source-count-badge').textContent = fileCount ? `(${fileCount})` : '';
  $('download').hidden = !!snap.ready || !snap.runtimes_bundled;

  // Render folder tree (Stage 2)
  folderTreeEl.textContent = '';
  if (!lib.folders || !lib.folders.length) {
    const p = document.createElement('p');
    p.className = 'empty-hint';
    p.textContent = 'Drop files first, then organize them into clean folders here.';
    folderTreeEl.appendChild(p);
  } else {
    for (const f of lib.folders) {
      const card = document.createElement('div');
      card.className = 'folder-card';
      const head = document.createElement('div');
      head.className = 'folder-card-head';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = f.folder;
      const countSpan = document.createElement('span');
      countSpan.textContent = plural(f.count, 'file');
      head.append(nameSpan, countSpan);
      const files = document.createElement('div');
      files.className = 'folder-card-files';
      files.textContent = f.files.join(' · ');
      card.append(head, files);
      folderTreeEl.appendChild(card);
    }
  }

  // Undo button visibility (Stage 3)
  const lastExport = lib.last_export;
  undoDiskBtn.hidden = !lastExport;
  if (lastExport) {
    undoDiskBtn.dataset.exportId = String(lastExport.id);
  } else {
    delete undoDiskBtn.dataset.exportId;
  }

  // Source list in settings
  sourcesEl.textContent = '';
  for (const s of lib.sources || []) {
    const li = document.createElement('li');
    const meta = document.createElement('div');
    meta.className = 'src-meta';
    const title = document.createElement('span');
    title.textContent = s.title;
    const sub = document.createElement('small');
    sub.textContent = s.folder_path || s.category || 'General';
    meta.append(title, sub);
    const del = document.createElement('button');
    del.type = 'button';
    del.title = `Remove ${s.title}`;
    del.textContent = '×';
    del.addEventListener('click', async () => {
      try {
        const next = await invoke('delete_source', { id: s.id });
        renderSnapshot(next);
        setNotice(`Removed ${s.title}`);
      } catch (e) {
        setNotice(String(e));
      }
    });
    li.append(meta, del);
    sourcesEl.appendChild(li);
  }
  requestAnimationFrame(() => syncWindowShape());
}

function renderAnswer(ans) {
  hideDropBubble();
  answerWrap.hidden = false;
  answerText.textContent = ans.text;
  const details = $('citation-details');
  details.open = false;
  details.hidden = !ans.citations?.length;
  citationsEl.textContent = '';
  for (const c of ans.citations || []) {
    const card = document.createElement('div');
    card.className = 'cite-card';
    const title = document.createElement('strong');
    title.textContent = `[${c.label ?? c.index ?? c.number ?? 1}] ${c.title} · ${c.location}`;
    const excerpt = document.createElement('span');
    excerpt.textContent = c.excerpt;
    card.append(title, excerpt);
    citationsEl.appendChild(card);
  }
  requestAnimationFrame(() => syncWindowShape());
}

// Stage 1: Universal file intake queue
async function ingestPaths(paths) {
  if (!paths || !paths.length || busy) return;
  setBusy(true, 'Looking for files…');
  let scan;
  try {
    scan = await invoke('scan_drop', { paths });
  } catch (err) {
    setBusy(false);
    setNotice(String(err));
    return;
  }
  setNotice(`Reading ${plural(scan.paths.length, 'file')}…`);
  const results = [];
  const errors = [];
  for (const p of scan.paths) {
    const name = p.split(/[\\/]/).pop() || p;
    try {
      const snap = await invoke('teach', { path: p });
      renderSnapshot(snap);
      results.push({ name, read: true, preview: snap.preview || '', audio: !!snap.message && snap.preview === snap.message });
    } catch (err) {
      results.push({ name, read: false, preview: '' });
      errors.push(`${name}: ${typeof err === 'string' ? err : err?.message || err}`);
    }
  }
  setBusy(false);
  const learned = results.filter((r) => r.read);
  if (learned.length) {
    playDropSound();
    triggerSparkle();
    const summary = dropSummary(results);
    const folder = scan.folders.length === 1 ? ` from ${scan.folders[0]}` : scan.folders.length ? ' from your folders' : '';
    const heading = `Added ${plural(learned.length, 'file')}${folder}`;
    const skipped = [errors.length ? `Skipped ${plural(errors.length, 'file')}.` : '', scan.limited ? 'Folder scan limit reached.' : ''].filter(Boolean).join(' ');
    setNotice([heading, skipped].filter(Boolean).join(' · '));
    showDropBubble(heading, skipped ? `${summary}\n${skipped}` : summary);
  } else {
    setNotice(errors[0] || (scan.limited ? 'No supported files found before the folder scan limit.' : 'No supported files found.'));
  }
}

async function saveRanking(snapshot) {
  try {
    const next = await invoke('teach', { title: snapshot.title.slice(0, 100), notes: snapshot.text, link: 'https://www.likepolling.com/' });
    renderSnapshot(next);
  } catch (err) {
    if (String(err) !== 'You already taught me this source.') throw err;
  }
}

async function getRankingFileEvidence(question) {
  if (!state.library.sources.some(({ title }) => !title.startsWith('Like Polling: '))) {
    return { text: '', citations: [] };
  }
  const answer = await invoke('ask', { question, fileEvidence: true });
  return answer.citations?.length ? answer : { text: '', citations: [] };
}

const liveSections = mountRankings({
  category: $('ranking-category'),
  compare: $('compare-ranking'),
  form: $('ranking-form'),
  first: $('compare-first'),
  second: $('compare-second'),
  content: $('section-content'),
  problemForm: $('ranking-problem'),
  problem: $('problem-input'),
  advice: $('ranking-advice'),
  askButton: $('ask-ranking'),
  createButton: $('create-ranking'),
  invoke,
  onResize: () => requestAnimationFrame(() => syncWindowShape()),
  onNotice: setNotice,
  fileEvidence: async (goal) => (await getRankingFileEvidence(goal)).text.replace(/ \[\d+\]/g, '').slice(0, 500),
  onAsk: async (snapshot, goal) => {
    await saveRanking(snapshot);
    const question = goal || `What should I do with this ${snapshot.title.replace('Like Polling: ', '')} ranking?`;
    const evidence = await getRankingFileEvidence(question).catch(() => ({ text: '', citations: [] }));
    const label = evidence.citations.length + 1;
    const text = rankingAdvice(snapshot, question, evidence.text);
    $('question').value = question;
    switchTab('ask');
    renderAnswer({
      text: `${text}\n\nLive ranking snapshot [${label}]`,
      citations: [...evidence.citations, { label, title: snapshot.title, location: 'Live Like Polling ranking', excerpt: snapshot.text }],
    });
    setNotice('Live ranking saved to your library.');
  },
  onCreate: async (snapshot, goal) => {
    await saveRanking(snapshot);
    $('create-topic').value = `Write a decision brief using ${snapshot.title}${goal ? ` to ${goal}` : ''}.`;
    switchTab('create');
    setNotice('Live ranking added. Choose a format or tap Create & Save.');
  },
});

// Orb click vs drag
orb.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragStart = { x: e.screenX, y: e.screenY };
  dragMoved = false;
});
orb.addEventListener('pointermove', async (e) => {
  const rect = orb.getBoundingClientRect();
  orb.style.setProperty('--tilt-x', `${((e.clientX - rect.left) / rect.width - 0.5) * 14}px`);
  orb.style.setProperty('--tilt-y', `${((e.clientY - rect.top) / rect.height - 0.5) * 14}px`);
  if (!dragStart) return;
  if (Math.hypot(e.screenX - dragStart.x, e.screenY - dragStart.y) > 6) {
    dragStart = null;
    dragMoved = true;
    try {
      orbAnchor = null;
      await appWindow.startDragging();
    } catch {
      // ignore
    }
  }
});
orb.addEventListener('pointerleave', () => {
  orb.style.removeProperty('--tilt-x');
  orb.style.removeProperty('--tilt-y');
});
orb.addEventListener('pointerup', () => {
  if (!dragMoved) {
    hideDropBubble();
    setMenuOpen(!menuOpen);
  }
  dragStart = null;
  dragMoved = false;
});
orb.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    setMenuOpen(!menuOpen);
  }
});

// Tabs
for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
}

// Hide & Pin
$('hide').addEventListener('click', async () => {
  await setMenuOpen(false);
  hideDropBubble();
  try {
    await appWindow.hide();
  } catch {
    // ignore
  }
});
$('close-bubble').addEventListener('click', hideDropBubble);
$('pin').addEventListener('click', async (e) => {
  const next = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(next));
  e.currentTarget.textContent = next ? 'Pinned' : 'Unpinned';
  try {
    await appWindow.setAlwaysOnTop(next);
  } catch {
    // ignore
  }
});

// Stage 1: Desktop-default file picker
$('import').addEventListener('click', async () => {
  try {
    const defaultPath = await invoke('picker_directory').catch(() => undefined);
    const picked = await pickFiles({
      multiple: true,
      defaultPath,
      title: 'Add files to Like Polling + Pocket Bot',
    });
    if (!picked) return;
    const list = Array.isArray(picked) ? picked : [picked];
    await ingestPaths(list);
  } catch (err) {
    setNotice(String(err));
  }
});

// Stage 4: Local Brain Q&A with citations
async function runAsk(q) {
  const trimmed = q.trim();
  if (!trimmed || busy) return;
  setBusy(true, 'Searching your local files…');
  try {
    const ans = await invoke('ask', { question: trimmed });
    renderAnswer(ans);
    setNotice(
      ans.citations?.length
        ? `Answered from ${plural(new Set(ans.citations.map((c) => c.title)).size, 'source')}`
        : 'Checked your local library',
    );
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
  }
}

$('ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  runAsk($('question').value);
});
for (const chip of document.querySelectorAll('.chip[data-q]')) {
  chip.addEventListener('click', () => {
    $('question').value = chip.dataset.q;
    runAsk(chip.dataset.q);
  });
}
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(answerText.textContent || '');
    setNotice('Answer copied to clipboard');
  } catch {
    setNotice('Couldn’t copy to clipboard');
  }
});

async function organizeAndPreview() {
  if (busy) return;
  const instruction = $('org-instruction').value.trim() || null;
  setBusy(true, 'Sorting your library…');
  try {
    const res = await invoke('organize_library', { instruction });
    const snap = await invoke('status');
    renderSnapshot(snap);
    setNotice(res.note || 'Library sorted.');
  } catch (err) {
    setNotice(String(err));
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
    return;
  }
  setBusy(false);
  if (exportDirInput.value.trim()) {
    await previewDisk();
  } else {
    requestAnimationFrame(() => syncWindowShape());
  }
}

$('org-form').addEventListener('submit', (e) => {
  e.preventDefault();
  organizeAndPreview();
});
for (const btn of document.querySelectorAll('.org-preset')) {
  btn.addEventListener('click', () => {
    $('org-instruction').value = btn.dataset.rule;
    organizeAndPreview();
  });
}

function exportPlanKey() {
  return JSON.stringify([
    exportDirInput.value.trim(), $('org-instruction').value.trim(),
    state.library.sources.map(({ id, folder_path }) => [id, folder_path]),
  ]);
}

// Stage 3: Safe Windows Computer Organizer (Preview + Write + Undo)
$('pick-export-dir').addEventListener('click', async () => {
  try {
    const picked = await pickFiles({ directory: true, defaultPath: exportDirInput.value || undefined });
    if (typeof picked === 'string' && picked) exportDirInput.value = picked;
  } catch (err) {
    setNotice(String(err));
  }
});

async function previewDisk() {
  if (busy) return;
  const targetDir = exportDirInput.value.trim();
  if (!targetDir) {
    setNotice('Choose a destination folder first.');
    return;
  }
  setBusy(true, 'Building safe folder preview…');
  shownPlan = null;
  const key = exportPlanKey();
  try {
    const plan = await invoke('preview_disk_plan', {
      targetDir,
      instruction: $('org-instruction').value.trim() || null,
    });
    diskPreviewEl.hidden = false;
    diskPreviewEl.textContent = '';
    const head = document.createElement('strong');
    head.textContent = `${plural(plan.total_files, 'file')} · ${formatExportSize(plan.total_size_bytes)}`;
    const note = document.createElement('p');
    note.className = 'method-note';
    note.textContent = `Before: ${plural(plan.original_folder_count, 'folder')} → After: ${plural(plan.folders.length, 'folder')}`;
    const ul = document.createElement('ul');
    ul.className = 'plan-list';
    for (const it of plan.items) {
      const li = document.createElement('li');
      li.textContent = exportPathLabel(it);
      ul.appendChild(li);
    }
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'See files and folders';
    details.append(summary, ul);
    diskPreviewEl.append(head, note, details);
    shownPlan = key;
    setNotice(`Preview ready: ${plural(plan.total_files, 'file')}. Originals stay untouched.`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
}

$('apply-disk').addEventListener('click', async () => {
  if (busy) return;
  const targetDir = exportDirInput.value.trim();
  if (!targetDir) {
    setNotice('Choose a destination folder first.');
    return;
  }
  if (shownPlan !== exportPlanKey()) {
    await previewDisk();
    if (shownPlan === exportPlanKey()) setNotice('Check the preview, then tap Save folders to copy.');
    return;
  }
  shownPlan = null;
  setBusy(true, 'Writing organized folders to your PC…');
  try {
    const res = await invoke('apply_disk_plan', {
      targetDir,
      instruction: $('org-instruction').value.trim() || null,
    });
    undoDiskBtn.dataset.exportId = String(res.export_id);
    undoDiskBtn.hidden = false;
    const destRoot = res.target_root;
    diskPreviewEl.hidden = false;
    diskPreviewEl.textContent = '';
    const head = document.createElement('strong');
    head.textContent = `Exported ${plural(res.written_count, 'file')} · ${plural(res.verified_count, 'file')} verified on disk`;
    const pathP = document.createElement('p');
    pathP.className = 'method-note';
    pathP.textContent = destRoot;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'mini-btn';
    openBtn.textContent = 'Open folder in Explorer';
    openBtn.addEventListener('click', () => invoke('open_folder', { path: destRoot }));
    diskPreviewEl.append(head, pathP, openBtn);
    setNotice(`${plural(res.verified_count, 'file')} verified on disk. Originals were not changed.`);
    const snap = await invoke('status');
    renderSnapshot(snap);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
});

undoDiskBtn.addEventListener('click', async () => {
  if (busy) return;
  const id = Number(undoDiskBtn.dataset.exportId || 0) || null;
  setBusy(true, 'Undoing last folder export…');
  try {
    const res = await invoke('undo_disk_export', { exportId: id });
    const snap = await invoke('status');
    renderSnapshot(snap);
    diskPreviewEl.hidden = false;
    diskPreviewEl.textContent = '';
    const p = document.createElement('p');
    p.className = 'method-note';
    shownPlan = null;
    p.textContent = `Undo complete: removed ${plural(res.removed_files, 'copied file')} and ${plural(res.removed_dirs, 'empty folder')}. Originals were never touched.`;
    diskPreviewEl.appendChild(p);
    setNotice(`Undid export (${plural(res.removed_files, 'file')} removed)`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
});

// Stage 5: Create .txt / .docx / .pptx
for (const chip of document.querySelectorAll('[data-create]')) {
  chip.addEventListener('click', () => {
    $('create-topic').value = chip.dataset.create;
    $('create-form').requestSubmit();
  });
}
$('pick-output-dir').addEventListener('click', async () => {
  try {
    const picked = await pickFiles({ directory: true, defaultPath: outputDirInput.value || undefined });
    if (typeof picked === 'string' && picked) outputDirInput.value = picked;
  } catch (err) {
    setNotice(String(err));
  }
});

$('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  const topic = $('create-topic').value.trim();
  const format = document.querySelector('input[name="fmt"]:checked')?.value || 'pptx';
  const outputDir = outputDirInput.value.trim() || null;
  if (!topic) return;
  setBusy(true, `Creating .${format} from your files…`);
  try {
    const res = await invoke('create_output', { topic, format, outputDir });
    createResultEl.hidden = false;
    createResultEl.textContent = '';
    const head = document.createElement('strong');
    const saved = res.format === 'pptx' ? 'Saved presentation' : 'Saved document';
    const slides = res.format === 'pptx' && res.slide_count ? ` (${plural(res.slide_count, 'slide')})` : '';
    head.textContent = `${saved}: ${res.title}${slides}`;
    const pathP = document.createElement('p');
    pathP.className = 'method-note';
    pathP.textContent = res.path;
    const prevP = document.createElement('p');
    prevP.className = 'create-preview';
    prevP.textContent = res.preview;
    const sources = document.createElement('p');
    sources.className = 'method-note';
    sources.textContent = `Based on: ${(res.citations || []).map(({ title }) => title).join(' · ')}`;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'mini-btn';
    openBtn.textContent = 'Open file';
    openBtn.addEventListener('click', () => invoke('open_output', { path: res.path }).catch((err) => setNotice(String(err))));
    const verified = document.createElement('p');
    verified.className = 'method-note';
    verified.textContent = `${plural(res.verified_count, 'file')} verified on disk`;
    createResultEl.append(head, verified, openBtn, sources, prevP, pathP);
    setNotice(`${saved} · ${verified.textContent}`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
});

// Bot name & optional GGUF model download
const savedName = (() => {
  try {
    return parseName(localStorage.getItem('pocket-bot-name') || '') || defaultName;
  } catch {
    return defaultName;
  }
})();
$('pet-name').textContent = savedName;
$('name').value = savedName;
$('name-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('name').value;
  const err = nameError(raw);
  const errEl = $('name-error');
  if (err) {
    errEl.hidden = false;
    errEl.textContent = err;
    return;
  }
  const clean = parseName(raw);
  try {
    localStorage.setItem('pocket-bot-name', clean);
  } catch {
    // ignore
  }
  errEl.hidden = true;
  $('pet-name').textContent = clean;
  setNotice(`Renamed to ${clean}`);
});

$('download').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true, 'Downloading optional offline assistant…');
  try {
    const snap = await invoke('download_brain');
    renderSnapshot(snap);
    setNotice('Offline assistant ready');
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
  }
});

const soundButton = $('drop-sound');
try {
  muted = localStorage.getItem('pocket-bot-drop-muted') === 'true';
} catch {
  // Storage can be unavailable in a restricted browser.
}
function renderSoundSetting() {
  soundButton.textContent = `Drop chime: ${muted ? 'Muted' : 'Sound'}`;
  soundButton.setAttribute('aria-pressed', String(!muted));
}
renderSoundSetting();
soundButton.addEventListener('click', () => {
  muted = !muted;
  renderSoundSetting();
  try {
    localStorage.setItem('pocket-bot-drop-muted', String(muted));
  } catch {
    // The toggle still applies for this session.
  }
});

// Boot
async function boot() {
  try {
    const [snap, defaultExport, pickerDir] = await Promise.all([
      invoke('status'),
      invoke('default_export_directory').catch(() => ''),
      invoke('picker_directory').catch(() => ''),
    ]);
    if (defaultExport) exportDirInput.value = defaultExport;
    if (pickerDir) outputDirInput.value = pickerDir;
    renderSnapshot(snap);
  } catch (err) {
    setNotice(String(err));
  }

  try {
    await getCurrentWebview().onDragDropEvent(({ payload }) => {
      shell.classList.toggle('receiving', payload.type === 'enter' || payload.type === 'over');
      if (payload.type === 'drop' && payload.paths?.length) {
        ingestPaths(payload.paths);
      }
    });
    await listen('brain-progress', ({ payload }) => {
      if (payload?.message) setNotice(payload.message);
    });
    await listen('pocket-hide', () => {
      menuOpen = false;
      dropOpen = false;
      menu.hidden = true;
      dropBubble.hidden = true;
    });
  } catch {
    // Non-Tauri test/browser fallback
  }

  try {
    const mon = await currentMonitor();
    if (mon) {
      const { x, y, right, bottom } = workBounds(mon);
      const offset = ORB_BOX + 24 - ORB_INSET;
      orbAnchor = {
        x: Math.max(x, Math.round(right - offset)),
        y: Math.max(y, Math.round(bottom - offset - CORNER_CONTROL_CLEARANCE)),
      };
      await appWindow.setPosition(new LogicalPosition(orbAnchor.x, orbAnchor.y));
    }
  } catch {
    // ignore
  }
  document.addEventListener('toggle', (event) => {
    if (event.target.tagName !== 'DETAILS') return;
    requestAnimationFrame(() => syncWindowShape());
  }, true);
  setInterval(syncCursorTarget, 40);
  await syncWindowShape();
}

boot();
