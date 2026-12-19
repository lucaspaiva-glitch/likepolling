import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { defaultName, nameError, parseName } from './pet-name.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const levels = ['Blank', 'Curious', 'Learning', 'Growing', 'Well-read'];
const nameKey = 'learning-bot-name';
let petName = parseName(localStorage.getItem(nameKey) || '') || defaultName;
let snapshot;
let busy = false;
let tab = 'ask';
let pinned = false;
const draftsByFormat = new Map();
let reactionTimer;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, click, className) {
  const node = element('button', text, className);
  node.type = 'button';
  node.onclick = click;
  return node;
}

function notice(text = '') {
  $('notice').textContent = text;
  $('notice').hidden = !text;
  if (text) $('notice').scrollIntoView({ block: 'nearest' });
}

function controls() {
  const ready = snapshot?.ready;
  $('pin').disabled = busy;
  $('write-kind').disabled = busy;
  $('download').disabled = busy || !snapshot;
  $('import').disabled = busy || !ready;
  $('save').disabled = busy || !ready || !$('notes').value.trim();
  document.querySelectorAll('#sources button, #reset, #ask-form button, #write-form button, #export-draft button')
    .forEach((node) => { node.disabled = busy || !snapshot; });
}

async function run(message, action, thinking = false) {
  if (busy) return;
  busy = true;
  $('shell').classList.toggle('thinking', thinking);
  controls();
  notice(message);
  try {
    const result = await action();
    notice(typeof result === 'string' ? result : '');
  } catch (error) {
    notice(String(error));
  } finally {
    busy = false;
    $('shell').classList.remove('thinking');
    controls();
  }
}

function render(data) {
  const oldLevel = snapshot?.library.level;
  snapshot = data;
  const { level, sources } = data.library;
  const look = Math.min(level, levels.length);
  $('shell').dataset.level = look;
  $('level').textContent = `LEVEL ${level} · ${levels[look - 1].toUpperCase()}${level > look ? ' ✦' : ''}`;
  $('source-count').textContent = `${sources.length} ${sources.length === 1 ? 'source' : 'sources'} taught`;
  $('brain').hidden = data.ready;
  $('ask-form').hidden = sources.length === 0;
  $('teach-first').hidden = sources.length !== 0;
  $('ask-hint').textContent = sources.length
    ? 'Ask me anything about what you taught me.'
    : 'Give me a PDF, some notes, or a recording. Then I can help answer questions about it.';
  renderTab();
  $('reset').hidden = sources.length === 0;
  $('empty').hidden = sources.length !== 0;
  $('sources').replaceChildren(...sources.map((source) => {
    const item = element('li');
    const actions = element('div', null, 'row');
    const remove = button('Remove', () => {
      remove.hidden = true;
      confirmation.hidden = false;
      keep.focus();
    }, 'quiet danger');
    const confirmation = element('div');
    confirmation.hidden = true;
    const choices = element('div', null, 'row');
    const keep = button('Keep it', () => {
      confirmation.hidden = true;
      remove.hidden = false;
      remove.focus();
    });
    choices.append(button('Yes', () => {
      run('Removing source…', async () => {
        render(await invoke('delete_source', { id: source.id }));
        $('chat').replaceChildren();
        clearDrafts();
        return 'Source removed.';
      });
    }, 'danger'), keep);
    confirmation.append(element('p', `Forget “${source.title}”?`), choices);
    actions.append(remove, confirmation);
    item.append(element('strong', source.title), actions);
    return item;
  }));
  controls();
  if (oldLevel != null && level > oldLevel) {
    react('level-up', `I leveled up! I’m Level ${level} now.`);
  }
}

function react(effect, text = '') {
  const pet = $('shell');
  pet.classList.remove('gulp', 'level-up');
  void pet.offsetWidth;
  pet.classList.add(effect);
  $('pet-reaction').textContent = text;
  $('pet-reaction').hidden = !text;
  clearTimeout(reactionTimer);
  reactionTimer = setTimeout(() => {
    pet.classList.remove(effect);
    $('pet-reaction').hidden = true;
  }, 2600);
}

function showTab(next) {
  if (busy || !snapshot?.ready) return;
  tab = next;
  renderTab();
  document.querySelector('.workspace').scrollTop = 0;
  notice();
}

function renderTab() {
  document.querySelectorAll('[data-tab]').forEach((node) => {
    node.disabled = !snapshot?.ready;
    if (node.dataset.tab === tab) node.setAttribute('aria-current', 'page');
    else node.removeAttribute('aria-current');
  });
  document.querySelectorAll('.panel').forEach((node) => { node.hidden = !snapshot?.ready || node.id !== tab; });
}

function setName(name) {
  petName = name;
  $('pet-name').textContent = petName;
  document.querySelectorAll('.bot-byline').forEach((node) => { node.textContent = petName; });
}

setName(petName);
function nameDialog() {
  $('name').value = petName;
  showNameError();
  $('name-dialog').showModal();
  $('name').select();
}
$('settings').onclick = nameDialog;
$('cancel-name').onclick = () => $('name-dialog').close();
function showNameError(message = '') {
  $('name-error').textContent = message;
  $('name-error').hidden = !message;
  $('name').setAttribute('aria-invalid', Boolean(message));
}
$('name').oninput = () => showNameError();
$('name-form').onsubmit = (event) => {
  event.preventDefault();
  const name = parseName($('name').value);
  if (!name) {
    showNameError(nameError($('name').value));
    $('name').focus();
    return;
  }
  localStorage.setItem(nameKey, name);
  setName(name);
  $('name-dialog').close();
};
if (!localStorage.getItem(nameKey)) nameDialog();

document.querySelectorAll('[data-tab]').forEach((node) => { node.onclick = () => showTab(node.dataset.tab); });
$('teach-first').onclick = () => showTab('teach');
$('notes').oninput = controls;
$('pin').onclick = () => run('', async () => {
  await getCurrentWindow().setAlwaysOnTop(!pinned);
  pinned = !pinned;
  $('pin').setAttribute('aria-pressed', pinned);
  $('pin').textContent = pinned ? 'Pinned' : 'Pin';
});

async function withFileDialog(action) {
  if (!pinned) return action();
  const window = getCurrentWindow();
  await window.setAlwaysOnTop(false);
  try {
    return await action();
  } finally {
    await window.setAlwaysOnTop(true);
  }
}
$('hide').onclick = () => getCurrentWindow().hide().catch((error) => notice(String(error)));
$('download').onclick = () => run('Starting the download…', async () => {
  render(await invoke('download_brain'));
  return 'I’m ready! Teach me something to get started.';
});
$('teach-form').onsubmit = (event) => {
  event.preventDefault();
  run('Reading your notes…', async () => {
    const notes = $('notes').value.trim();
    if (!notes) return 'Paste some notes or pick a file.';
    react('gulp');
    render(await invoke('teach', { notes, title: $('title').value, link: $('link').value }));
    $('teach-form').reset();
    return 'I’ve learned your notes. Try asking me a question!';
  });
};
async function teachFiles(paths) {
  if (!paths.length) return;
  react('gulp');
  const errors = [];
  const details = [];
  let taught = 0;
  for (const [index, path] of paths.entries()) {
    const name = path.split(/[/\\]/).pop();
    notice(`Reading ${index + 1} of ${paths.length}: ${name}`);
    try {
      const data = await invoke('teach', { path, link: paths.length === 1 ? $('link').value : '' });
      render(data);
      if (data.message) details.push(paths.length === 1 ? data.message : `${name}: ${data.message}`);
      taught++;
    } catch (error) {
      errors.push(`${name}: ${error}`);
    }
  }
  if (taught && paths.length === 1) $('link').value = '';
  return [taught && (paths.length > 1 || !details.length) && `I’ve learned from ${taught} ${taught === 1 ? 'file' : 'files'}.`, ...details, ...errors].filter(Boolean).join('\n');
}

$('import').onclick = () => run('', async () => teachFiles(await withFileDialog(() => open({ multiple: true })) || []));
$('reset').onclick = () => {
  if (!confirm('Reset your library? This removes everything you taught the bot. Your original files are not touched.')) return;
  run('Resetting library…', async () => {
    render(await invoke('reset_library'));
    $('chat').replaceChildren();
    clearDrafts();
    return 'Library reset.';
  });
};
$('ask-form').onsubmit = (event) => {
  event.preventDefault();
  run(`${petName} is looking through your sources…`, async () => {
    const question = $('question').value.trim();
    if (!question) return 'Enter a question first.';
    const answer = await invoke('ask', { question });
    const turn = element('article', null, 'turn');
    turn.append(element('strong', 'You'), element('p', question), element('strong', petName, 'bot-byline'), element('p', answer.text));
    if (!answer.citations.length) {
      turn.append(element('p', 'Teach me something that covers it, then try again.', 'muted'));
    }
    for (const c of answer.citations) {
      const details = element('details');
      details.append(element('summary', `[${c.label}] ${c.title} · ${c.location}`), element('p', c.excerpt, 'excerpt'));
      if (c.link) details.append(element('p', c.link, 'muted'));
      turn.append(details);
    }
    $('chat').prepend(turn);
    $('question').value = '';
  }, true);
};

function showDrafts(next) {
  $('drafts').hidden = $('export-draft').hidden = !next.length;
  $('drafts').replaceChildren(...next.map(({ field, answer }, i) => {
    const item = element('div', null, 'turn');
    const label = element('label', field || 'Your draft');
    const input = element('textarea', answer.text);
    input.id = `draft-${i}`;
    input.rows = field ? 2 : 8;
    label.htmlFor = input.id;
    input.oninput = () => { answer.text = input.value; };
    item.append(label, input);
    if (answer.citations.length) {
      const sources = element('details');
      sources.append(element('summary', 'Sources'));
      for (const source of answer.citations) {
        sources.append(element('p', `[${source.label}] ${source.title} · ${source.location}`), element('p', source.excerpt, 'excerpt'));
      }
      item.append(sources);
    }
    return item;
  }));
}

function clearDrafts() {
  draftsByFormat.clear();
  showDrafts([]);
}

function saveDrafts(format, drafts) {
  draftsByFormat.set(format, drafts);
  showDrafts(drafts);
}

function draftText() {
  const drafts = draftsByFormat.get($('write-kind').value) || [];
  return drafts.map(({ field, answer }) => [
    field, answer.text, answer.citations.length ? 'Sources' : '',
    ...answer.citations.map((source) => `[${source.label}] ${source.title} · ${source.location}${source.link ? ' · ' + source.link : ''}`),
  ].filter(Boolean).join('\n')).join('\n\n');
}

$('write-kind').onchange = () => {
  const form = $('write-kind').value === 'form';
  $('pick-form').hidden = !form;
  $('write-label').textContent = form ? 'Fields or questions, one per line' : 'Topic or instructions';
  showDrafts(draftsByFormat.get($('write-kind').value) || []);
};
async function readForm(path) {
  $('write-input').value = await invoke('read_form', { path });
  return 'Check the fields, then choose Make a draft.';
}
$('pick-form').onclick = () => run('', async () => {
  const path = await withFileDialog(() => open({ multiple: false }));
  if (path) return readForm(path);
});
$('write-form').onsubmit = (event) => {
  event.preventDefault();
  run(`${petName} is putting together a draft…`, async () => {
    const request = $('write-input').value.trim();
    const format = $('write-kind').value;
    if (!request) return 'Enter a topic or paste your form questions.';
    if (format === 'form') {
      saveDrafts(format, await invoke('fill_form', { fields: request }));
      return 'Check and edit the answers before using them. A question mark means I couldn’t find an answer.';
    }
    const answer = await invoke('draft', { request, format });
    if (!answer.citations.length) return 'I couldn’t find information on that topic in your sources. Teach me something about it and try again.';
    saveDrafts(format, [{ answer }]);
    return 'Your draft is ready to review and edit.';
  }, true);
};
$('copy-draft').onclick = () => run('', async () => {
  await navigator.clipboard.writeText(draftText());
  return 'Draft copied.';
});
for (const format of ['docx', 'txt']) {
  $(`save-${format}`).onclick = () => run('', () => withFileDialog(() => invoke('save_writing', { text: draftText(), format })));
}

await run('Opening your library…', async () => {
  await listen('brain-progress', ({ payload }) => notice(payload));
  await listen('quit-busy', () => notice('Finish the current job before quitting.'));
  render(await invoke('status'));
});
await getCurrentWebview().onDragDropEvent(({ payload }) => {
  $('shell').classList.toggle('receiving-files', payload.type === 'enter' || payload.type === 'over');
  if (payload.type !== 'drop') return;
  if (busy) return notice('I’m still working. Drop those files again in a moment.');
  if (!snapshot?.ready) return notice('Choose Get my brain before adding files.');
  if (tab === 'write' && $('write-kind').value === 'form') {
    if (payload.paths.length !== 1) return notice('Drop one form at a time.');
    return run('Reading the form…', () => readForm(payload.paths[0]));
  }
  showTab('teach');
  run('', () => teachFiles(payload.paths));
});
