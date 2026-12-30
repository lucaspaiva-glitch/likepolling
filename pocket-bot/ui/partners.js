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
let renderPartnerMemory;

function isPartnerRecallQuestion(question) {
  return /^what (?:do you remember|have you saved) about me[?.!]*$/i.test(String(question || '').trim());
}

async function partnerRecallReply() {
  const drawer = 'Open Memory to see “What I remember about you.”';
  try {
    const entries = await partners.list();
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
  if (currentPartner) cue.textContent = offlineBrain.brandManagerCue(document.documentElement.lang);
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
  const drawer = el('partnerMemory'), list = el('partnerMemoryList');
  const form = el('partnerMemoryForm'), cancel = el('partnerMemoryCancel');
  const toggle = el('spokenVoice'), notice = el('partnerNotice');
  let editing;
  const announce = text => { notice.textContent = text; };
  const button = (label, action) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'icon-btn';
    item.textContent = label;
    item.addEventListener('click', action);
    return item;
  };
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
  const resetEdit = () => { editing = undefined; form.reset(); cancel.hidden = true; };
  const renderMemory = entries => {
    list.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.textContent = 'Nothing saved yet.';
      list.append(empty);
    }
    for (const entry of entries) {
      const row = document.createElement('li'), badge = document.createElement('span');
      const text = document.createElement('p'), actions = document.createElement('div');
      badge.className = 'memory-badge';
      badge.textContent = entry.category;
      text.textContent = entry.content;
      actions.className = 'partner-actions';
      actions.append(button('Edit', () => {
        editing = entry;
        cancel.hidden = false;
        form.elements.category.value = entry.category;
        form.elements.content.value = entry.content;
        form.elements.content.focus();
      }), button('Delete', async () => {
        try {
          await partners.remove(entry.id);
          if (editing?.id === entry.id) resetEdit();
          await refreshMemory();
          announce('Memory deleted.');
        } catch { announce('Could not delete that memory.'); }
      }));
      row.append(badge, text, actions);
      list.append(row);
    }
  };
  const refreshMemory = async () => renderMemory(await partners.list());
  renderPartnerMemory = refreshMemory;
  resetDemoPartners = () => {
    if (pocketBridge.available) return;
    try { partners.reset(); }
    catch {
      announce('Could not clear partner data from browser storage.');
      return;
    }
    resetEdit();
    renderMemory([]);
    drawer.hidden = true;
    memoryButton.setAttribute('aria-expanded', 'false');
    announce('');
  };
  if (!pocketBridge.available) el('partnerMemoryPrivacy').textContent = 'Browser preview · stored unencrypted in this browser only.';
  memoryButton.addEventListener('click', async () => {
    drawer.hidden = !drawer.hidden;
    memoryButton.setAttribute('aria-expanded', String(!drawer.hidden));
    announce('');
    if (!drawer.hidden) {
      try { await refreshMemory(); }
      catch { announce('Could not open partner memory.'); }
    }
  });
  cancel.addEventListener('click', resetEdit);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const content = form.elements.content.value.trim();
    if (!content) return announce('Enter a memory first.');
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await partners.save({id: editing?.id || crypto.randomUUID(), category: form.elements.category.value,
        content, confidence: editing?.confidence ?? 1, updated_at: Math.floor(Date.now() / 1000)});
      resetEdit();
      await refreshMemory();
      announce('Memory saved on this device.');
    } catch { announce('Could not save that memory.'); }
    finally { submit.disabled = false; }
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
