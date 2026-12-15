import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import { defaultName, parseName } from './pet-name.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const levels = ['Blank', 'Curious', 'Learning', 'Growing', 'Well-read'];
const nameKey = 'learning-bot-name';
let petName = parseName(localStorage.getItem(nameKey) || '') || defaultName;
let snapshot;
let busy = false;
let tab = 'teach';
let pinned = false;
let currentCard;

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
  $('import').disabled = $('save').disabled = busy || !ready;
  document.querySelectorAll('#sources button, #reset, #ask-form button, #review button')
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
  const { level, sources, due } = data.library;
  $('shell').dataset.level = level;
  $('level').textContent = `LEVEL ${level} · ${levels[level - 1].toUpperCase()}`;
  $('source-count').textContent = `${sources.length} ${sources.length === 1 ? 'source' : 'sources'} taught`;
  $('due').textContent = `${due} ${due === 1 ? 'card' : 'cards'} due`;
  $('brain').hidden = data.ready;
  $('reset').hidden = sources.length === 0;
  $('empty').hidden = sources.length !== 0;
  $('sources').replaceChildren(...sources.map((source) => {
    const item = element('li');
    const actions = element('div', null, 'row');
    actions.append(
      button('Make cards', () => run('Making cards on this device…', async () => {
        const [count, data] = await invoke('make_cards', { id: source.id });
        render(data);
        return count ? `Added ${count} ${count === 1 ? 'card' : 'cards'}. Open Study to review.` : 'No new cards were added.';
      })),
      button('Remove', () => {
        if (!confirm(`Remove “${source.title}” and its cards from this bot?`)) return;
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
  if (busy) return;
  tab = next;
  document.querySelectorAll('[data-tab]').forEach((node) => {
    if (node.dataset.tab === next) node.setAttribute('aria-current', 'page');
    else node.removeAttribute('aria-current');
  });
  document.querySelectorAll('.panel').forEach((node) => { node.hidden = node.id !== next; });
  document.querySelector('.workspace').scrollTop = 0;
  notice();
  if (next === 'study') {
    run('', async () => { renderCard(await invoke('next_card')); });
  }
}

function renderCard(card) {
  currentCard = card;
  $('review').replaceChildren();
  if (!card) {
    $('review').append(element('p', 'No cards are due. Make cards from a source in Teach, or come back later.', 'card muted'));
    return;
  }
  const wrapper = element('article', null, 'card');
  wrapper.append(element('p', card.question));
  const reveal = button('Show answer', () => {
    reveal.remove();
    wrapper.append(element('p', card.answer), element('small', `${card.title} · ${card.location}`));
    const rating = element('div', null, 'row rating');
    ['Again', 'Hard', 'Good', 'Easy'].forEach((label, i) => rating.append(button(label, () => {
      run('Scheduling review…', async () => {
        const [data, next] = await invoke('rate_card', { id: card.id, rating: i + 1 });
        render(data);
        renderCard(next);
      });
    })));
    wrapper.append(rating);
  }, 'primary');
  wrapper.append(reveal);
  $('review').append(wrapper);
}

function setName(name) {
  petName = name;
  $('pet-name').textContent = petName;
  document.querySelectorAll('.bot-byline').forEach((node) => { node.textContent = petName; });
}

setName(petName);
function nameDialog() {
  $('name').value = petName;
  $('name').setCustomValidity('');
  $('name-dialog').showModal();
  $('name').select();
}
$('settings').onclick = nameDialog;
$('cancel-name').onclick = () => $('name-dialog').close();
$('name').oninput = () => $('name').setCustomValidity('');
$('name-form').onsubmit = (event) => {
  event.preventDefault();
  const name = parseName($('name').value);
  if (!name) {
    $('name').setCustomValidity('Use a name with 1 to 24 characters.');
    $('name').reportValidity();
    return;
  }
  localStorage.setItem(nameKey, name);
  setName(name);
  $('name-dialog').close();
};
if (!localStorage.getItem(nameKey)) nameDialog();

document.querySelectorAll('[data-tab]').forEach((node) => { node.onclick = () => showTab(node.dataset.tab); });
$('due').onclick = () => showTab('study');
$('pin').onclick = async () => {
  try {
    await getCurrentWindow().setAlwaysOnTop(!pinned);
    pinned = !pinned;
    $('pin').setAttribute('aria-pressed', pinned);
    $('pin').textContent = pinned ? 'Pinned' : 'Pin';
  } catch (error) { notice(String(error)); }
};
$('hide').onclick = () => getCurrentWindow().hide().catch((error) => notice(String(error)));
$('download').onclick = () => run('Connecting to the model downloads…', async () => {
  render(await invoke('download_brain'));
  return 'Brain ready. Add something you want to study.';
});
$('teach-form').onsubmit = (event) => {
  event.preventDefault();
  run('Reading and indexing your notes…', async () => {
    const notes = $('notes').value.trim();
    if (!notes) return 'Paste some notes or pick a file.';
    render(await invoke('teach', { notes, title: $('title').value, link: $('link').value }));
    $('teach-form').reset();
    return 'Source taught.';
  });
};
$('import').onclick = () => run('', async () => {
  const path = await open({
    multiple: false,
    filters: [{ name: 'Study sources', extensions: ['pdf', 'txt', 'md', 'srt', 'vtt', 'wav', 'mp3', 'flac', 'ogg'] }],
  });
  if (!path) return;
  notice('Reading and indexing your file. Audio can take a few minutes…');
  render(await invoke('teach', { path, link: $('link').value }));
  $('link').value = '';
  return 'Source taught.';
});
$('reset').onclick = () => {
  if (!confirm('Reset your library? This removes all sources and cards from the bot. Your original files are not touched.')) return;
  run('Resetting library…', async () => {
    render(await invoke('reset_library'));
    $('chat').replaceChildren();
    renderCard(null);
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
setInterval(async () => {
  if (busy || !snapshot) return;
  try {
    const updated = await invoke('status');
    if (!busy && updated.library.due !== snapshot.library.due) {
      render(updated);
      if (tab === 'study' && !currentCard) {
        const card = await invoke('next_card');
        if (!busy && tab === 'study' && !currentCard) renderCard(card);
      }
    }
  } catch {
    // The next refresh will retry if a local job is running.
  }
}, 30_000);
