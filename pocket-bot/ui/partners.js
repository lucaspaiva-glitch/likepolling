const demoPartners = [
  ['lucas', 'Lucas', '#b91c1c', 'Start with what matters.', 'Start with the one thing a buyer needs to understand. Skip the rest for now.'],
  ['walt', 'Walt', '#e85325', 'Make the next decision clear.', 'Pick the decision that unblocks the most work, then give it one owner.'],
  ['arnold', 'Arnold', '#4f6ef7', 'Check the evidence.', 'First write down what you can verify. Mark the gaps before acting on the total.'],
  ['alan', 'Alan', '#1f7a68', 'Listen, then change one thing.', 'Try one change on a copy, then compare it with the original before doing more.'],
  ['carlos', 'Carlos', '#8b5cf6', 'Give the buyer a reason to care.', 'Lead with the buyer’s problem, then test one promise you can actually prove.']
].map(([id, display_name, accent_color, tagline, partner]) =>
  ({id, display_name, accent_color, tagline, example_dialogues: [{partner}]}));

function partnerClient(api, storage = () => window.localStorage) {
  const memoryKey = 'pocket-bot-demo-partner-memory';
  const personaKey = 'pocket-bot-demo-persona';
  const list = () => JSON.parse(storage().getItem(memoryKey) || '[]')
    .sort((a, b) => b.updated_at - a.updated_at || a.id.localeCompare(b.id));
  const save = entries => storage().setItem(memoryKey, JSON.stringify(entries));
  return {
    cards: () => api.personas_list({}, () => demoPartners),
    get: () => api.persona_get({}, () => storage().getItem(personaKey) || 'lucas'),
    select: persona => api.persona_set({persona}, () => {
      if (!demoPartners.some(card => card.id === persona)) throw new Error('Unknown partner.');
      storage().setItem(personaKey, persona);
      return persona;
    }),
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
      local.removeItem(personaKey);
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

let currentPartner = demoPartners[0];
let partners;
let spokenEnabled = false;
let speaking = 0;
let resetDemoPartners;

function partnerOrbLabel(label) {
  const ready = label.replace(/^Pocket Bot · /, '');
  return currentPartner.display_name + ' · ' + ready;
}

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

function partnerReply(question, answer) {
  if (/^where should i start[?.!]*$/i.test(question)) {
    return currentPartner.example_dialogues[0].partner;
  }
  return currentPartner.tagline + ' ' + answer;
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

window.startPartners = async function () {
  if (partners) return;
  partners = partnerClient(pocketBridge);
  const el = id => document.getElementById(id);
  const picker = el('partnerPicker'), memoryButton = el('partnerMemoryButton');
  const drawer = el('partnerMemory'), list = el('partnerMemoryList');
  const form = el('partnerMemoryForm'), cancel = el('partnerMemoryCancel');
  const toggle = el('spokenVoice'), notice = el('partnerNotice');
  let editing;
  const announce = text => { notice.textContent = text; };
  const select = card => {
    currentPartner = card;
    el('auraStatus').style.setProperty('--partner-accent', card.accent_color);
    el('orbWrap').style.setProperty('--partner-accent', card.accent_color);
    for (const button of picker.children) button.setAttribute('aria-pressed', String(button.dataset.persona === card.id));
    el('statusText').textContent = partnerOrbLabel(ui(el('statusText').dataset.message || 'Pocket Bot · Ready'));
  };
  const button = (label, action) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'icon-btn';
    item.textContent = label;
    item.addEventListener('click', action);
    return item;
  };
  const renderVoiceToggle = () => {
    toggle.textContent = spokenEnabled ? 'Spoken voice · On' : 'Spoken voice · Off';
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
  resetDemoPartners = () => {
    if (pocketBridge.available) return;
    try { partners.reset(); }
    catch {
      announce('Could not clear partner data from browser storage.');
      return;
    }
    select(demoPartners[0]);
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
  try {
    const [cards, active] = await Promise.all([partners.cards(), partners.get()]);
    for (const card of cards) {
      const item = button(card.display_name, async () => {
        const choices = [...picker.children];
        choices.forEach(choice => { choice.disabled = true; });
        stopPartnerSpeech();
        try { await partners.select(card.id); select(card); announce(''); }
        catch { announce('Could not switch partners.'); }
        finally { choices.forEach(choice => { choice.disabled = false; }); }
      });
      item.dataset.persona = card.id;
      item.style.setProperty('--partner-accent', card.accent_color);
      item.title = card.role || card.display_name;
      picker.append(item);
    }
    select(cards.find(card => card.id === active) || cards[0]);
  } catch { announce('Could not open the partner picker.'); }
  try { spokenEnabled = (await partners.status()).enabled; }
  catch { spokenEnabled = false; }
  renderVoiceToggle();
};
