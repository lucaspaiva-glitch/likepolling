function partnerClient(api, storage = () => window.localStorage) {
  const preview = api.available ? undefined : window.previewEdition;
  const memoryKey = window.pocketPwa && preview ? 'pocket-bot-pwa-memory-' + preview.id : 'pocket-bot-demo-partner-memory';
  let editionCard;
  const lockedCard = () => editionCard ??= api.personas_list({}, () => preview ? [preview] : []).then(cards => {
    if (cards.length !== 1) throw new Error('Could not load the locked Pocket Bot edition.');
    return cards[0];
  });
  const list = () => JSON.parse(storage().getItem(memoryKey) || '[]')
    .sort((a, b) => b.updated_at - a.updated_at || a.id.localeCompare(b.id));
  const save = entries => storage().setItem(memoryKey, JSON.stringify(entries));
  return {
    cards: async () => [await lockedCard()],
    get: () => api.persona_get({}, () => lockedCard().then(card => card.id)),
    select: async persona => {
      const locked = await lockedCard();
      if (persona !== locked.id) throw new Error('This Pocket Bot edition is locked to ' + locked.display_name + '.');
      return api.persona_set({persona}, () => locked.id);
    },
    list: () => api.partner_memory_list({}, list),
    save: entry => api.partner_memory_upsert({entry}, () => {
      if (!entry.id.trim() || !entry.content.trim() || !Number.isFinite(entry.confidence) ||
          !['taste', 'workflow', 'rule', 'context'].includes(entry.category)) throw new Error('Invalid memory.');
      const item = {...entry, content: entry.content.trim(), confidence: Math.min(1, Math.max(0, entry.confidence))};
      save([...list().filter(old => old.id !== item.id), item]);
      return item;
    }),
    remove: id => api.partner_memory_delete({id}, () => {
      const previous = list(), next = previous.filter(entry => entry.id !== id);
      save(next);
      return previous.length !== next.length;
    }),
    reset: () => {
      if (api.available) return;
      const local = storage();
      local.removeItem('pocket-bot-demo-persona');
      local.removeItem(memoryKey);
    },
    status: () => api.tts_status({}, () => ({available: false, enabled: false})),
    enable: enabled => api.tts_set_enabled({enabled}, () => {
      throw new Error('Offline spoken voice needs the native app.');
    }),
    speak: text => api.tts_speak({text}),
    stop: () => api.tts_stop()
  };
}

let currentPartner = window.previewEdition;
let partners;
let pocketRoom;
let partnerControlsStarted = false;
let spokenEnabled = false;
let speaking = 0;
let resetDemoPartners;
const businessNotePrefix = 'pocket-bot-business-note:';

function businessNotes(api, client, storage = () => window.localStorage) {
  const read = key => {
    try { return (storage().getItem(key) || '').slice(0, 4000); }
    catch { return ''; }
  };
  const writeNative = (id, content) => client.save({
    id, category: 'context', content, confidence: 1, updated_at: Math.floor(Date.now() / 1000),
  });
  let pending = Promise.resolve();
  const queue = fn => {
    const result = pending.then(fn);
    pending = result.catch(() => {});
    return result;
  };
  return {
    load: edition => queue(async () => {
      const key = businessNotePrefix + edition;
      if (!api.available) return read(key);
      const stored = (await client.list()).find(entry => entry.id === key);
      const legacy = read(key).trim();
      if (legacy && !stored) await writeNative(key, legacy);
      if (legacy) storage().removeItem(key);
      return stored?.content.slice(0, 4000) ?? legacy;
    }),
    save: (edition, value) => queue(async () => {
      const key = businessNotePrefix + edition;
      const content = value.trim().slice(0, 4000);
      if (api.available) {
        if (content) await writeNative(key, content);
        else await client.remove(key);
        if (read(key)) storage().removeItem(key);
      } else if (content) storage().setItem(key, content);
      else storage().removeItem(key);
      return content;
    }),
  };
}

let notesStore;
const businessNote = edition => (notesStore ??= businessNotes(window.pocketBridge, partners)).load(edition);

function localizeBusinessNotes() {
  const el = id => document.getElementById(id);
  const note = el('partnerMemoryNote');
  if (!note) return;
  const examples = {
    arnold: 'Tell Arnold what you sell, your currency, or how you like answers',
    carlos: 'Tell Carlos about your brand, audience, or vibe',
    alan: 'Tell Alan what you make, which music app you use, or how you want to sound',
  };
  const label = ui('About my business');
  el('partnerMemoryButton').textContent = label;
  el('partnerMemoryTitle').textContent = label;
  el('partnerMemoryPrivacy').textContent = ui('Saved on this device');
  el('partnerMemorySave').textContent = ui('Save');
  el('partnerMemoryClose').setAttribute('aria-label', ui('Close'));
  const status = el('partnerMemoryStatus');
  status.textContent = status.dataset.label ? ui(status.dataset.label) : '';
  note.placeholder = ui(examples[currentPartner?.id] || examples.carlos);
}

function isPartnerRecallQuestion(question) {
  return /^what (?:do you remember|have you saved) about me[?.!]*$/i.test(String(question || '').trim());
}

async function partnerRecallReply() {
  const drawer = 'Open “About my business” to tell me what matters to you.';
  try {
    const note = await businessNote(currentPartner?.id || 'carlos');
    if (note) return note;
    const entries = (await partners.list()).filter(entry => !entry.id.startsWith(businessNotePrefix));
    if (!entries.length) return 'I have no saved memories. ' + drawer;
    const categories = [...new Set(entries.map(note => note.category))].sort().join(', ');
    const count = entries.length === 1 ? '1 saved memory' : entries.length + ' saved memories';
    return `I have ${count} (${categories}). ${drawer}`;
  } catch {
    return 'I couldn’t check saved memories. ' + drawer;
  }
}

function stopPartnerSpeech() {
  if (!partners || !speaking) return;
  speaking = 0;
  document.getElementById('spokenStop').hidden = true;
  partners.stop().catch(() => {});
}

let nextSpeech = 0;
async function speakPartnerReply(text) {
  if (!spokenEnabled || speaking) return;
  const token = ++nextSpeech;
  speaking = token;
  const stop = document.getElementById('spokenStop');
  stop.hidden = false;
  try {
    await partners.speak(text);
  } catch {
    if (speaking === token) document.getElementById('partnerNotice').textContent = 'Could not play that reply.';
  } finally {
    if (speaking === token) {
      speaking = 0;
      stop.hidden = true;
    }
  }
}

function renderBrandManagerCue() {
  const cue = document.getElementById('roomBrandManager');
  if (!cue || typeof offlineBrain === 'undefined') return;
  cue.hidden = !currentPartner;
  if (currentPartner) {
    const role = offlineBrain.editionRole(currentPartner.id);
    cue.textContent = typeof ui === 'function' ? ui(role) : role;
  }
}

function renderPocketRoom(card) {
  const el = id => document.getElementById(id);
  const { edition } = card;
  currentPartner = card;
  document.documentElement.dataset.edition = card.id;
  document.documentElement.style.setProperty('--edition-accent', card.accent_color);
  window.pocketOffice?.mount(card.id);
  document.title = edition.window_title;
  el('licenseEditionTitle').textContent = card.display_name;
  el('roomName').textContent = card.display_name;
  renderBrandManagerCue();
  const figure = `figures/${card.id}-body.webp`;
  for (const id of ['roomEmblem', 'licenseEmblem']) {
    el(id).src = figure;
    el(id).parentElement.hidden = false;
  }
  const prop = el('roomProp');
  startRoomPack(card, pack => {
    prop.dataset.prop = pack.prop;
    prop.title = [pack.rail, pack.badge].filter(Boolean).join(' · ');
    prop.hidden = pack.prop === 'none';
    window.setPocketRoomSound?.(pack.room_sound);
  });
}

window.startPocketRoom = function () {
  partners ??= partnerClient(pocketBridge);
  return pocketRoom ??= partners.cards()
    .then(([card]) => renderPocketRoom(card))
    .catch(() => { document.getElementById('partnerNotice').textContent = 'Could not load this Pocket Bot edition.'; });
};

window.startPartners = async function () {
  if (partnerControlsStarted) return;
  partnerControlsStarted = true;
  const ready = window.startPocketRoom();
  const el = id => document.getElementById(id);
  const memoryButton = el('partnerMemoryButton');
  const drawer = el('partnerMemory'), note = el('partnerMemoryNote');
  const form = el('partnerMemoryForm'), status = el('partnerMemoryStatus');
  const saveButton = el('partnerMemorySave'), memories = el('partnerSavedMemories');
  const toggle = el('spokenVoice'), notice = el('partnerNotice');
  const announce = text => { notice.textContent = text; };
  const renderVoiceToggle = () => {
    const key = spokenEnabled ? 'Spoken voice · On' : 'Spoken voice · Off';
    toggle.textContent = key;
    toggle.dataset.uiLabel = key;
    const label = typeof ui === 'function' ? ui(key) : key;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
    if (typeof localizeWorkspace === 'function') localizeWorkspace(toggle);
    toggle.setAttribute('aria-pressed', String(spokenEnabled));
  };
  const edition = () => currentPartner?.id || 'carlos';
  const notify = label => {
    status.dataset.label = label;
    status.textContent = label ? ui(label) : '';
  };
  const renderMemories = async () => {
    const entries = (await partners.list()).filter(entry => !entry.id.startsWith(businessNotePrefix));
    memories.replaceChildren(...entries.map(entry => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = entry.content.split('\n')[0];
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', ui('Remove') + ': ' + label.textContent);
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        try { await partners.remove(entry.id); await renderMemories(); }
        catch { notify('Could not save on this device'); remove.disabled = false; }
      });
      row.append(label, remove);
      return row;
    }));
    memories.hidden = !entries.length;
  };
  let savedMessage;
  let loadedNote = '';
  resetDemoPartners = () => {
    if (pocketBridge.available) return;
    try {
      partners.reset();
      window.localStorage.removeItem(businessNotePrefix + edition());
    } catch { announce('Could not clear partner data from browser storage.'); return; }
    if (drawer.open) drawer.close();
    note.value = '';
    notify('');
    announce('');
  };
  memoryButton.addEventListener('click', async () => {
    note.value = '';
    memories.hidden = true;
    memories.replaceChildren();
    saveButton.disabled = note.readOnly = true;
    notify('');
    localizeBusinessNotes();
    drawer.showModal();
    try {
      note.value = loadedNote = await businessNote(edition());
      saveButton.disabled = note.readOnly = false;
      if (drawer.open) note.focus();
      await renderMemories();
    } catch { notify('Could not load saved memories'); }
  });
  el('partnerMemoryClose').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', event => { if (event.target === drawer) drawer.close(); });
  drawer.addEventListener('close', () => {
    clearTimeout(savedMessage);
    document.querySelector('.head-settings > summary')?.focus();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saveButton.disabled) return;
    saveButton.disabled = true;
    clearTimeout(savedMessage);
    try {
      const content = await notesStore.save(edition(), note.value);
      if (content !== loadedNote && typeof businessNoteChanged === 'function') businessNoteChanged(edition(), loadedNote);
      loadedNote = content;
      notify('Saved');
      savedMessage = setTimeout(() => notify(''), 2200);
    } catch { notify('Could not save on this device'); }
    finally { saveButton.disabled = false; }
  });
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    announce('');
    if (spokenEnabled) stopPartnerSpeech();
    try {
      spokenEnabled = (await partners.enable(!spokenEnabled)).enabled;
      renderVoiceToggle();
    } catch (error) { announce(typeof error === 'string' ? error : error.message); }
    finally { toggle.disabled = false; }
  });
  el('spokenStop').addEventListener('click', stopPartnerSpeech);
  await ready;
  try { spokenEnabled = (await partners.status()).enabled; }
  catch { spokenEnabled = false; }
  renderVoiceToggle();
};
