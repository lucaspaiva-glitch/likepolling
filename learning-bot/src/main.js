import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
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
  $('download').disabled = busy || !snapshot;
  $('import').disabled = busy || !ready;
  $('save').disabled = busy || !ready || !$('notes').value.trim();
  document.querySelectorAll('#sources button, #reset, #ask-form button')
    .forEach((node) => { node.disabled = busy || !snapshot; });
}

async function run(message, action) {
  if (busy) return;
  busy = true;
  controls();
  notice(message);
  try {
    const result = await action();
    notice(typeof result === 'string' ? result : '');
  } catch (error) {
    notice(String(error));
  } finally {
    busy = false;
    controls();
  }
}

function render(data) {
  snapshot = data;
  const { level, sources } = data.library;
  $('shell').dataset.level = level;
  $('level').textContent = `LEVEL ${level} · ${levels[level - 1].toUpperCase()}`;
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
    actions.append(
      button('Remove', () => {
        if (!confirm(`Remove “${source.title}” from this bot?`)) return;
        run('Removing source…', async () => {
          render(await invoke('delete_source', { id: source.id }));
          $('chat').replaceChildren();
          return 'Source removed.';
        });
      }, 'quiet danger'),
    );
    item.append(element('strong', source.title), actions);
    return item;
  }));
  controls();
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
$('pin').onclick = async () => {
  try {
    await getCurrentWindow().setAlwaysOnTop(!pinned);
    pinned = !pinned;
    $('pin').setAttribute('aria-pressed', pinned);
    $('pin').textContent = pinned ? 'Pinned' : 'Pin';
  } catch (error) { notice(String(error)); }
};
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
    render(await invoke('teach', { notes, title: $('title').value, link: $('link').value }));
    $('teach-form').reset();
    return 'I’ve learned your notes. Try asking me a question!';
  });
};
$('import').onclick = () => run('', async () => {
  const path = await open({
    multiple: false,
    filters: [{ name: 'Files I can read', extensions: ['pdf', 'txt', 'md', 'srt', 'vtt', 'wav', 'mp3', 'flac', 'ogg', 'opus'] }],
  });
  if (!path) return;
  notice('Reading your file. Recordings can take a few minutes…');
  render(await invoke('teach', { path, link: $('link').value }));
  $('link').value = '';
  return 'I’ve learned from that file. Try asking me a question!';
});
$('reset').onclick = () => {
  if (!confirm('Reset your library? This removes everything you taught the bot. Your original files are not touched.')) return;
  run('Resetting library…', async () => {
    render(await invoke('reset_library'));
    $('chat').replaceChildren();
    return 'Library reset.';
  });
};
$('ask-form').onsubmit = (event) => {
  event.preventDefault();
  run('Looking through your sources…', async () => {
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
  });
};

await run('Opening your library…', async () => {
  await listen('brain-progress', ({ payload }) => notice(payload));
  await listen('quit-busy', () => notice('Finish the current job before quitting.'));
  render(await invoke('status'));
});
