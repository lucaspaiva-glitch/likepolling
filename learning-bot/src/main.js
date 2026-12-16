import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { currentMonitor, getCurrentWindow, LogicalSize, PhysicalPosition } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { defaultName, nameError, parseName } from './pet-name.js';
import { describeBot, dropSummary, introduction } from './orb-text.js';
import { voice, gulp } from './voice.js';
import { mountSections } from './sections.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const shell = $('shell');
const orb = $('orb');
const menu = $('menu');
const answer = $('answer');
const orbWindowSize = 176;
const panelWidth = 310;
const idle = 'Tap to talk · Drop files to teach me';
const nameKey = 'learning-bot-name';
const introKey = 'pocket-bot-introduced';
let petName = parseName(localStorage.getItem(nameKey) || '') || defaultName;
let snapshot;
let busy = false;
let pinned = true;
let reactionTimer;
let menuTimer;
let dragStart;
let dragged = false;
let windowLayout = Promise.resolve();
let offset = { x: 0, y: 0 };
let syncWindowShape = () => {};
let introduced = false;
const drops = [];

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function button(text, click) {
  const node = element('button', text);
  node.type = 'button';
  node.onclick = click;
  return node;
}

function notice(text = idle) {
  $('notice').textContent = text;
}

function setState(state) {
  shell.dataset.state = state;
  const active = ['listening', 'speaking', 'starting'].includes(state);
  $('orb').setAttribute('aria-pressed', active);
  $('orb').setAttribute('aria-label', active ? 'Stop voice' : 'Tap to talk');
  syncWindowShape();
}

const speech = voice(invoke, setState, (level) => shell.style.setProperty('--meter', level));

function render(data) {
  snapshot = data;
  $('level').textContent = `LEVEL ${data.library.level}`;
  $('download').hidden = data.ready;
  $('sources').replaceChildren(...data.library.sources.map((source) => {
    const item = element('li');
    const confirmation = element('div');
    confirmation.hidden = true;
    const remove = button('Remove', () => {
      remove.hidden = true;
      confirmation.hidden = false;
      keep.focus();
    });
    const keep = button('Keep it', () => {
      confirmation.hidden = true;
      remove.hidden = false;
      remove.focus();
    });
    confirmation.append(element('p', `Forget “${source.title}”?`), button('Yes', () => run(async () => {
      render(await invoke('delete_source', { id: source.id }));
      showPanel(answer, false);
      notice('Source removed.');
    })), keep);
    item.append(element('strong', source.title), remove, confirmation);
    return item;
  }));
}

async function run(action) {
  if (busy) return;
  busy = true;
  try {
    await action();
  } catch {
    notice('I couldn’t finish that. Please try again.');
  } finally {
    busy = false;
    if (shell.dataset.state === 'thinking') setState('idle');
    drainDrops();
  }
}

function setName(name) {
  petName = name;
  $('pet-name').textContent = petName;
  $('name').value = petName;
}

function fitWindow() {
  if (!isTauri()) return;
  windowLayout = windowLayout.then(async () => {
    const window = getCurrentWindow();
    const expanded = !menu.hidden || !answer.hidden;
    const [position, monitor] = await Promise.all([window.innerPosition(), currentMonitor()]);
    const scale = monitor?.scaleFactor ?? 1;
    const anchor = { x: position.x + offset.x, y: position.y + offset.y };
    const area = monitor?.workArea;
    let width = expanded ? orbWindowSize + panelWidth : orbWindowSize;
    let height = expanded ? 424 : orbWindowSize;
    let x = anchor.x;
    let y = anchor.y;
    let panelX = orbWindowSize;
    let panelY = 0;
    let menuWidth = panelWidth;
    let panelHeight = height;
    if (expanded && area) {
      const { x: minX, y: minY } = area.position;
      const right = minX + area.size.width;
      const bottom = minY + area.size.height;
      const orbPixels = Math.round(orbWindowSize * scale);
      const panelPixels = Math.round(panelWidth * scale);
      if (anchor.x + width * scale <= right || anchor.x - panelPixels >= minX) {
        if (anchor.x + width * scale > right) {
          x -= panelPixels;
          panelX = 0;
        }
        height = Math.min(height, Math.floor(area.size.height / scale));
        panelHeight = height;
        y = Math.max(minY, Math.min(anchor.y, bottom - Math.ceil(height * scale)));
      } else {
        const above = anchor.y - minY;
        const below = bottom - anchor.y - orbPixels;
        const useAbove = below < 424 * scale && above > below;
        panelHeight = Math.max(0, Math.min(424, Math.floor((useAbove ? above : below) / scale)));
        menuWidth = Math.min(panelWidth, Math.floor(area.size.width / scale));
        width = Math.max(orbWindowSize, menuWidth);
        height = orbWindowSize + panelHeight;
        x = Math.max(minX, Math.min(anchor.x, right - Math.ceil(width * scale)));
        panelX = 0;
        panelY = useAbove ? 0 : orbWindowSize;
        if (useAbove) y -= Math.round(panelHeight * scale);
      }
    }
    const next = {
      x: Math.round(anchor.x - x),
      y: Math.round(anchor.y - y),
    };
    shell.classList.toggle('panels-bottom', panelY === 0 && next.y / scale > 0 && height === panelHeight);
    for (const [key, value] of Object.entries({
      'orb-left': next.x / scale, 'orb-top': next.y / scale,
      'panel-left': panelX, 'panel-top': panelY, 'panel-width': menuWidth, 'panel-height': panelHeight,
    })) shell.style.setProperty(`--${key}`, `${value}px`);
    if (next.x !== offset.x || next.y !== offset.y) {
      await window.setPosition(new PhysicalPosition(anchor.x - next.x, anchor.y - next.y));
      offset = next;
    }
    await window.setSize(new LogicalSize(width, height));
    syncWindowShape();
  }).catch(() => {});
}

function showPanel(panel, open) {
  if (panel.hidden === !open) return;
  panel.hidden = !open;
  if (panel === menu) orb.setAttribute('aria-expanded', open);
  fitWindow();
}

function cancelMenuClose() {
  clearTimeout(menuTimer);
}

function scheduleMenuClose() {
  cancelMenuClose();
  if (!menu.hidden) menuTimer = setTimeout(() => {
    if (!menu.contains(document.activeElement)) showPanel(menu, false);
  }, 220);
}

setName(petName);
orb.onpointerenter = () => {
  cancelMenuClose();
  if (!dragStart) showPanel(menu, true);
};
orb.onpointerleave = menu.onpointerleave = scheduleMenuClose;
menu.onpointerenter = cancelMenuClose;
menu.onfocusin = cancelMenuClose;
menu.onfocusout = (event) => {
  if (!menu.contains(event.relatedTarget) && !menu.matches(':hover') && !orb.matches(':hover')) scheduleMenuClose();
};
function dismissMenuOnBlur() {
  cancelMenuClose();
  showPanel(menu, false);
}
window.addEventListener('blur', dismissMenuOnBlur);
orb.onkeydown = (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    cancelMenuClose();
    showPanel(menu, true);
    $('question').focus();
  }
};
menu.onkeydown = (event) => {
  if (event.key === 'Escape') {
    showPanel(menu, false);
    orb.focus();
  }
};
orb.onpointerdown = (event) => {
  if (event.button !== 0 || !isTauri()) return;
  dragged = false;
  dragStart = { x: event.screenX, y: event.screenY };
  orb.setPointerCapture(event.pointerId);
};
orb.onpointerup = orb.onpointercancel = () => { dragStart = undefined; };
orb.onpointermove = (event) => {
  if (!dragStart || !event.buttons || Math.hypot(event.screenX - dragStart.x, event.screenY - dragStart.y) < 5) return;
  dragStart = undefined;
  dragged = true;
  showPanel(menu, false);
  orb.releasePointerCapture(event.pointerId);
  getCurrentWindow().startDragging().catch(() => {});
};
$('close-bubble').onclick = () => showPanel(answer, false);
$('name').oninput = () => { $('name-error').hidden = true; };
$('name-form').onsubmit = (event) => {
  event.preventDefault();
  const name = parseName($('name').value);
  if (!name) {
    $('name-error').textContent = nameError($('name').value);
    $('name-error').hidden = false;
    return;
  }
  localStorage.setItem(nameKey, name);
  setName(name);
};
$('pin').onclick = () => run(async () => {
  await getCurrentWindow().setAlwaysOnTop(!pinned);
  pinned = !pinned;
  $('pin').setAttribute('aria-pressed', pinned);
  $('pin').textContent = pinned ? 'Pinned' : 'Pin';
});
$('hide').onclick = () => {
  speech.stop();
  showPanel(menu, false);
  if (isTauri()) getCurrentWindow().hide().catch(() => {});
};

async function prepareBrain() {
  if (snapshot?.ready) return;
  notice('Getting my offline brain · about 1.3 GB, just once');
  render(await invoke('download_brain'));
}

$('download').onclick = () => run(async () => {
  await prepareBrain();
  notice();
});

function react() {
  shell.classList.remove('gulp');
  void shell.offsetWidth;
  shell.classList.add('gulp');
  syncWindowShape();
  clearTimeout(reactionTimer);
  reactionTimer = setTimeout(() => {
    shell.classList.remove('gulp');
    syncWindowShape();
  }, 950);
  gulp();
}

function drainDrops() {
  if (!busy && drops.length) {
    void run(async () => {
      const paths = drops.shift();
      speech.stop();
      react();
      notice(`Reading ${paths.length} ${paths.length === 1 ? 'file' : 'files'}…`);
      await prepareBrain();
      const results = [];
      for (const path of paths) {
        const name = path.split(/[/\\]/).pop();
        try {
          const data = await invoke('teach', { path });
          render(data);
          results.push({ name, read: true, preview: data.preview });
        } catch {
          results.push({ name, read: false });
        }
      }
      const summary = dropSummary(results);
      notice(summary);
      showReply(summary);
      await say(summary);
    });
  }
}

function enqueue(paths) {
  if (!paths?.length) return;
  drops.push(paths);
  if (busy) notice('Files received. I’ll read them as soon as I’m free.');
  drainDrops();
}

$('import').onclick = () => run(async () => {
  const window = getCurrentWindow();
  if (pinned) await window.setAlwaysOnTop(false);
  try {
    enqueue(await open({ multiple: true, defaultPath: await invoke('picker_directory') }));
  } finally {
    if (pinned) await window.setAlwaysOnTop(true);
  }
});

async function say(text) {
  try {
    await speech.say(text);
  } catch {
    notice(`${text} · Voice is unavailable; you can still type quietly.`);
  }
}

function showReply(text, citations = []) {
  $('answer-text').textContent = text;
  $('citations').replaceChildren(...citations.map((citation) => {
    const details = element('details');
    details.append(element('summary', `[${citation.label}] ${citation.title} · ${citation.location}`),
      element('p', citation.excerpt));
    if (citation.link) details.append(element('p', citation.link));
    return details;
  }));
  showPanel(answer, true);
}

async function introduce(aloud) {
  introduced = true;
  localStorage.setItem(introKey, 'yes');
  const text = introduction(petName);
  showReply(text);
  const status = 'Getting voice ready · about 150 MB on first use';
  notice(aloud ? status : 'Here’s how to get started');
  if (aloud) {
    await say(text);
    if ($('notice').textContent === status) notice('Here’s how to get started');
  }
}

function ask(question, aloud) {
  return run(async () => {
    const intent = question.toLowerCase().replace(/[.!?]+$/, '').trim();
    if (/^(help|what can you do)$/.test(intent)) {
      await introduce(aloud);
      return;
    }
    if (/^(who are you|what do you know)$/.test(intent)) {
      const text = describeBot(petName, snapshot?.library);
      showReply(text);
      notice('Here’s what I know');
      if (aloud) await say(text);
      return;
    }
    if (!snapshot?.library.sources.length) {
      const message = 'Drop a file first, then ask me about it.';
      notice(message);
      showReply(message);
      if (aloud) await say(message);
      return;
    }
    setState('thinking');
    notice('Looking through your files…');
    const answer = await invoke('ask', { question });
    showReply(answer.text, answer.citations);
    notice('Answer ready');
    if (aloud) await say(answer.text);
  });
}

$('ask-form').onsubmit = (event) => {
  event.preventDefault();
  const question = $('question').value.trim();
  if (!question || busy) return;
  if (new TextEncoder().encode(question).length > 650) {
    notice('Try a shorter question.');
    return;
  }
  speech.stop();
  $('question').value = '';
  return ask(question, false);
};
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('answer-text').textContent);
    notice('Answer copied.');
  } catch {
    notice('Select the answer text to copy it.');
  }
};
orb.onclick = async (event) => {
  if (dragged && event?.detail) {
    dragged = false;
    return;
  }
  if (speech.active) {
    speech.finishOrStop();
    notice();
    return;
  }
  if (busy) return;
  if (!introduced && snapshot && !snapshot.library.sources.length) {
    await introduce(true);
    return;
  }
  try {
    notice('Getting ready to listen · first use downloads about 150 MB');
    const question = await speech.listen(() => notice('Listening · Tap to stop'));
    if (question) await ask(question, true);
    else if ($('notice').textContent.startsWith('Listening')) notice('I didn’t catch that. Tap to try again.');
  } catch {
    notice('Voice isn’t ready right now. You can type quietly.');
    showPanel(menu, true);
    $('question').focus();
  }
};

mountSections($('section-picker'), $('section-content'), invoke, isTauri());

if (isTauri()) {
  if (typeof ResizeObserver !== 'undefined') {
    let frame;
    syncWindowShape = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = (element) => {
          const { left, top, right, bottom } = element.getBoundingClientRect();
          return [Math.floor(left), Math.floor(top), Math.ceil(right), Math.ceil(bottom)];
        };
        const effect = shell.classList.contains('receiving') || shell.classList.contains('gulp') || shell.dataset.state !== 'idle';
        invoke('shape_orb_window', {
          orb: bounds(effect ? orb.parentElement : orb),
          panels: [menu, answer].filter(panel => !panel.hidden).map(bounds),
        }).catch(() => {});
      });
    };
    const observer = new ResizeObserver(syncWindowShape);
    [menu, answer].forEach(panel => observer.observe(panel));
    syncWindowShape();
  }
  try {
    await getCurrentWebview().onDragDropEvent(({ payload }) => {
      shell.classList.toggle('receiving', payload.type === 'enter' || payload.type === 'over');
      syncWindowShape();
      if (payload.type === 'drop') enqueue(payload.paths);
    });
  } catch {
    notice('Drag and drop isn’t available. Use + to pick files.');
  }
  await run(async () => {
    await listen('pocket-hide', () => {
      speech.stop();
      showPanel(menu, false);
    });
    render(await invoke('status'));
    await listen('brain-progress', ({ payload }) => notice(payload));
    await listen('quit-busy', () => notice('Let me finish this job before quitting.'));
  });
  if (snapshot && !busy && localStorage.getItem(introKey) !== 'yes') void introduce(true);
}
