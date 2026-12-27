window.pocketOffice = (() => {
  let cueTimer;
  const thinking = new Set();
  function pulse(kind, text = '') {
    const card = document.getElementById('chatCard');
    if (!card || card.hidden) return;
    clearTimeout(cueTimer);
    card.removeAttribute('data-office-cue');
    void card.offsetWidth;
    card.dataset.officeCue = kind;
    if (kind === 'drop' || kind === 'reply') card.dataset.officeFocus = kind;
    if (kind === 'reply') {
      const verdict = text.match(/(?:^|\n)\s*(?:verdict:\s*)?(ship it|tweak hook|rethink)[.!]?\s*$/i)?.[1].toLowerCase();
      if (verdict) card.dataset.officeVerdict = verdict.split(' ')[0];
      else delete card.dataset.officeVerdict;
    }
    cueTimer = setTimeout(() => card.removeAttribute('data-office-cue'), 700);
  }

  function updateCounts(drafts, activeBook, isPersonal) {
    const active = drafts[activeBook];
    const counts = {
      files: active?.items.filter(item => item.kind === 'file' && item.signature && !item.sample).length ?? 0,
      vault: Object.entries(drafts).filter(([goal, draft]) => isPersonal(goal) && draft.built).length,
      checks: active?.thread?.filter(message => message.role === 'bot').length ?? 0
    };
    for (const cell of document.querySelectorAll('[data-office-count]')) {
      cell.textContent = String(counts[cell.dataset.officeCount]);
    }
  }

  function reset() {
    const card = document.getElementById('chatCard');
    clearTimeout(cueTimer);
    for (const state of ['cue', 'focus', 'verdict']) card.removeAttribute('data-office-' + state);
    card.style.setProperty('--office-clock-phase', `-${new Date().getSeconds()}s`);
  }

  function setThinking(source, active) {
    if (active) thinking.add(source);
    else thinking.delete(source);
    document.getElementById('chatCard')?.toggleAttribute('data-office-thinking', thinking.size > 0);
  }

  return {pulse, updateCounts, reset, setThinking};
})();
