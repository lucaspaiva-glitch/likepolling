import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
import { open as pickFiles } from '@tauri-apps/plugin-dialog';
import { dropSummary, followUp } from './orb-text.js';
import { defaultName, nameError, parseName } from './pet-name.js';
import { mountSections } from './sections.js';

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

let state = { ready: false, local_brain: true, library: { sources: [], folders: [], chunks: 0, level: 1, latest_export: null } };
let busy = false;
let menuOpen = false;
let dropOpen = false;
let side = 'right';
let orbAnchor = null;
let dragStart = null;
let dragMoved = false;
let audioCtx = null;

// Funny Web Audio drop boing + sparkle chime (no external audio files needed)
export function playDropSound() {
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
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.03);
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
    cg.gain.exponentialRampToValueAtTime(0.1, now + 0.2);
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

async function syncWindowShape() {
  const showPanel = menuOpen || dropOpen;
  shell.dataset.open = showPanel ? 'true' : 'false';
  const targetW = showPanel ? ORB_BOX + PANEL_W + PANEL_GAP : ORB_BOX;
  let targetH = ORB_BOX;
  if (showPanel) {
    const panels = $('panels');
    const h = Math.ceil(panels.getBoundingClientRect().height + 28);
    targetH = Math.min(MAX_H, Math.max(ORB_BOX, h));
  }
  try {
    const mon = await currentMonitor();
    const scale = mon?.scaleFactor || 1;
    const screenW = mon ? mon.size.width / scale : 1280;
    const screenH = mon ? mon.size.height / scale : 800;

    if (!showPanel && orbAnchor) {
      await appWindow.setSize(new LogicalSize(ORB_BOX, ORB_BOX));
      await appWindow.setPosition(new LogicalPosition(Math.round(orbAnchor.x), Math.round(orbAnchor.y)));
    } else if (showPanel) {
      if (!orbAnchor) {
        const pos = await appWindow.innerPosition();
        orbAnchor = { x: pos.x / scale, y: pos.y / scale };
      }
      const desiredX = side === 'left' ? orbAnchor.x - (PANEL_W + PANEL_GAP) : orbAnchor.x;
      const clampedX = Math.max(12, Math.min(desiredX, screenW - targetW - 12));
      const clampedY = Math.max(12, Math.min(orbAnchor.y, screenH - targetH - 52));
      await appWindow.setPosition(new LogicalPosition(Math.round(clampedX), Math.round(clampedY)));
      await appWindow.setSize(new LogicalSize(targetW, targetH));
    } else {
      await appWindow.setSize(new LogicalSize(targetW, targetH));
    }

    await new Promise((r) => requestAnimationFrame(r));
    const orbRect = orb.getBoundingClientRect();
    const orbBox = [
      Math.max(0, Math.floor(orbRect.left - 8)),
      Math.max(0, Math.floor(orbRect.top - 8)),
      Math.ceil(orbRect.right + 8),
      Math.ceil(orbRect.bottom + 8),
    ];
    const panelBoxes = [];
    for (const el of [menu, dropBubble]) {
      if (!el.hidden) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          panelBoxes.push([
            Math.floor(r.left - 2),
            Math.floor(r.top - 2),
            Math.ceil(r.right + 2),
            Math.ceil(r.bottom + 2),
          ]);
        }
      }
    }
    await invoke('shape_orb_window', { orb: orbBox, panels: panelBoxes });
  } catch {
    // Browser preview / non-Tauri fallback
  }
}

async function chooseSide() {
  try {
    const mon = await currentMonitor();
    const scale = mon?.scaleFactor || 1;
    if (!orbAnchor) {
      const pos = await appWindow.innerPosition();
      orbAnchor = { x: pos.x / scale, y: pos.y / scale };
    }
    if (mon) {
      const rightSpace = mon.size.width / scale - (orbAnchor.x + ORB_BOX);
      side = rightSpace < PANEL_W + 40 ? 'left' : 'right';
      shell.dataset.side = side;
    }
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

function showDropBubble(title, text) {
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
  const lib = snap.library || { sources: [], folders: [], chunks: 0, level: 1, latest_export: null };
  const fileCount = lib.sources?.length ?? 0;
  $('level').textContent = `PROTOTYPE 4 · ${plural(fileCount, 'file').toUpperCase()}`;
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
  const lastExport = lib.last_export || lib.latest_export;
  undoDiskBtn.hidden = !lastExport;
  if (lastExport) {
    undoDiskBtn.dataset.exportId = String(lastExport.id);
    undoDiskBtn.textContent = `Undo export (${lastExport.file_count})`;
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
    sub.textContent = `${s.folder_path || s.category || 'General'} · ${s.chunks} chunks`;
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
  setBusy(true, `Reading ${plural(paths.length, 'file')}…`);
  const results = [];
  const errors = [];
  for (const p of paths) {
    const name = p.split(/[\\/]/).pop() || p;
    try {
      const snap = await invoke('teach', { path: p });
      renderSnapshot(snap);
      results.push({ name, read: true, preview: snap.preview || '' });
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
    setNotice(`${plural(learned.length, 'file')} added. ${followUp}`);
    showDropBubble(`Added ${plural(learned.length, 'file')}`, summary);
  }
  if (errors.length) {
    setNotice(errors[0]);
  }
}

// Live Like Polling Brain (Stage 6)
const liveSections = mountSections({
  picker: $('section-picker'),
  content: $('section-content'),
  invoke,
  onResize: () => requestAnimationFrame(() => syncWindowShape()),
  onNotice: setNotice,
});

// Orb click vs drag
orb.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragStart = { x: e.screenX, y: e.screenY };
  dragMoved = false;
});
orb.addEventListener('pointermove', async (e) => {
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
        ? `Answered with ${plural(ans.citations.length, 'citation')}`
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

// Stage 2: SQLite Organizer
async function runOrganize(instruction) {
  if (busy) return;
  setBusy(true, 'Organizing files in local brain…');
  try {
    const res = await invoke('organize_library', { instruction: instruction || null });
    const snap = await invoke('status');
    renderSnapshot(snap);
    setNotice(res.note || `Organized into ${plural(res.folders.length, 'folder')}`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
  }
}

$('org-form').addEventListener('submit', (e) => {
  e.preventDefault();
  runOrganize($('org-instruction').value);
});
for (const btn of document.querySelectorAll('.org-preset')) {
  btn.addEventListener('click', () => {
    $('org-instruction').value = btn.dataset.rule;
    runOrganize(btn.dataset.rule);
  });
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

$('preview-disk').addEventListener('click', async () => {
  const targetDir = exportDirInput.value.trim();
  if (!targetDir) {
    setNotice('Choose a destination folder first.');
    return;
  }
  setBusy(true, 'Building safe folder preview…');
  try {
    const plan = await invoke('preview_disk_plan', {
      targetDir,
      instruction: $('org-instruction').value.trim() || null,
    });
    diskPreviewEl.hidden = false;
    diskPreviewEl.textContent = '';
    const head = document.createElement('strong');
    head.textContent = `Preview: ${plural(plan.total_files, 'file')} → ${plural(plan.folders.length, 'folder')} in ${plan.target_root || targetDir}`;
    const note = document.createElement('p');
    note.className = 'method-note';
    note.textContent = plan.note;
    const ul = document.createElement('ul');
    ul.className = 'plan-list';
    for (const it of plan.items) {
      const li = document.createElement('li');
      li.textContent = `${it.folder}\\${it.file_name || it.planned_name || it.source_title}${it.collision_renamed ? ' (collision safe)' : ''}`;
      ul.appendChild(li);
    }
    diskPreviewEl.append(head, note, ul);
    setNotice(`Preview ready: ${plural(plan.total_files, 'file')}. Originals stay untouched.`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
});

$('apply-disk').addEventListener('click', async () => {
  const targetDir = exportDirInput.value.trim();
  if (!targetDir) {
    setNotice('Choose a destination folder first.');
    return;
  }
  setBusy(true, 'Writing organized folders to your PC…');
  try {
    const res = await invoke('apply_disk_plan', {
      targetDir,
      instruction: $('org-instruction').value.trim() || null,
    });
    const snap = await invoke('status');
    renderSnapshot(snap);
    const written = res.files_copied ?? res.files_written ?? 0;
    const destRoot = res.target_root || res.target_dir || targetDir;
    diskPreviewEl.hidden = false;
    diskPreviewEl.textContent = '';
    const head = document.createElement('strong');
    head.textContent = `Exported ${plural(written, 'file')} into ${plural(res.folders_created, 'folder')}`;
    const pathP = document.createElement('p');
    pathP.className = 'method-note';
    pathP.textContent = destRoot;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'mini-btn';
    openBtn.textContent = 'Open folder in Explorer';
    openBtn.addEventListener('click', () => invoke('open_folder', { path: destRoot }));
    diskPreviewEl.append(head, pathP, openBtn);
    setNotice(`Saved ${plural(written, 'file')} to disk. You can undo anytime.`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
});

undoDiskBtn.addEventListener('click', async () => {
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
    p.textContent = `Undo complete: removed ${plural(res.files_removed, 'copied file')} and ${plural(res.folders_removed, 'empty folder')}. Originals were never touched.`;
    diskPreviewEl.appendChild(p);
    setNotice(`Undid export (${plural(res.files_removed, 'file')} removed)`);
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
    requestAnimationFrame(() => syncWindowShape());
  }
});

// Stage 5: Create .txt / .docx / .pptx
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
    head.textContent = `Saved ${res.format.toUpperCase()}: ${res.title}${res.slide_count ? ` (${res.slide_count} slides)` : ''}`;
    const pathP = document.createElement('p');
    pathP.className = 'method-note';
    pathP.textContent = res.path;
    const prevP = document.createElement('p');
    prevP.style.margin = '6px 0';
    prevP.style.fontSize = '12px';
    prevP.textContent = res.preview;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'mini-btn';
    openBtn.textContent = 'Open output folder';
    const folderPath = res.path.replace(/[\\/][^\\/]+$/, '');
    openBtn.addEventListener('click', () => invoke('open_folder', { path: folderPath }));
    createResultEl.append(head, pathP, prevP, openBtn);
    setNotice(`Created ${res.format.toUpperCase()} directly on disk`);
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
  setBusy(true, 'Downloading optional offline GGUF model…');
  try {
    const snap = await invoke('download_brain');
    renderSnapshot(snap);
    setNotice('Optional GGUF model ready');
  } catch (err) {
    setNotice(String(err));
  } finally {
    setBusy(false);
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
      syncWindowShape();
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
      const scale = mon.scaleFactor || 1;
      const x = Math.max(24, Math.round(mon.size.width / scale - ORB_BOX - 44));
      const y = Math.max(24, Math.round(mon.size.height / scale - ORB_BOX - 72));
      await appWindow.setPosition(new LogicalPosition(x, y));
    }
  } catch {
    // ignore
  }
  document.querySelector('details.settings')?.addEventListener('toggle', () => {
    requestAnimationFrame(() => syncWindowShape());
  });
  await syncWindowShape();
}

boot();
