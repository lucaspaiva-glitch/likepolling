(function () {
  'use strict';
  const cta = document.getElementById('ns-cta');
  const buyUrl = window.LP_POCKET_BOT_URL;
  if (buyUrl) {
    document.querySelectorAll('[data-pb-buy]').forEach((link) => {
      link.href = `${buyUrl}${buyUrl.includes('?') ? '&' : '?'}utm_source=lp_${link.dataset.pbBuy}`;
    });
  }

  const sound = document.getElementById('ns-sound');
  const tap = document.getElementById('ns-tap');
  const figures = [...document.querySelectorAll('#ns-tap .featured')];
  const picks = document.querySelectorAll('[data-figure-pick]');
  const thinkingTimers = new WeakMap();
  const pills = [...document.querySelectorAll('[data-persona]')];
  const flows = [...document.querySelectorAll('[data-flow]')];
  const CUE_GAIN = { absorb: 0.35, done: 0.5 };
  const buffers = {};
  let intro;
  let audio;
  let master;
  let soundOn = false;
  let absorbedAt = 0;

  function stopThinking(figure) {
    clearTimeout(thinkingTimers.get(figure));
    thinkingTimers.delete(figure);
    figure.classList.remove('thinking');
  }

  function think(figure) {
    stopThinking(figure);
    figure.classList.add('thinking');
    thinkingTimers.set(figure, setTimeout(() => stopThinking(figure), 2400));
  }

  function stopIntro() {
    if (!intro) return;
    const { clip, figure } = intro;
    intro = null;
    clip.pause();
    clip.currentTime = 0;
    stopThinking(figure);
    tap.setAttribute('aria-pressed', 'false');
  }

  function playIntro(figure) {
    const clip = new Audio();
    clip.playsInline = true;
    clip.setAttribute('playsinline', '');
    clip.preload = 'auto';
    const finish = () => { if (intro?.clip === clip) stopIntro(); };
    clip.addEventListener('ended', finish);
    clip.addEventListener('error', finish);
    clip.src = `/assets/audio/intro_${figure.dataset.figure}.mp3`;
    intro = { clip, figure };
    stopThinking(figure);
    figure.classList.add('thinking');
    tap.setAttribute('aria-pressed', 'true');
    try {
      clip.play().catch(finish);
    } catch { finish(); }
  }

  try { soundOn = localStorage.getItem('lp:sound') === '1'; } catch { /* private mode */ }

  function buffer(name) {
    buffers[name] ||= fetch(`/assets/audio/bubble_${name}.mp3`)
      .then((response) => response.arrayBuffer())
      .then((data) => audio.decodeAudioData(data));
    return buffers[name];
  }

  // Only call from a click: browsers unlock audio on a user gesture.
  async function playCue(name) {
    try {
      if (!audio) {
        const Context = window.AudioContext || window.webkitAudioContext;
        audio = new Context();
        master = audio.createGain();
        master.gain.value = 0.55;
        master.connect(audio.destination);
      }
      const resumed = audio.resume();
      const data = await buffer(name);
      await resumed;
      const source = audio.createBufferSource();
      const gain = audio.createGain();
      gain.gain.value = CUE_GAIN[name];
      source.buffer = data;
      source.connect(gain);
      gain.connect(master);
      source.start();
    } catch { delete buffers[name]; }
  }

  sound.setAttribute('aria-pressed', String(soundOn));
  sound.addEventListener('click', () => {
    soundOn = !soundOn;
    sound.setAttribute('aria-pressed', String(soundOn));
    try { localStorage.setItem('lp:sound', soundOn ? '1' : '0'); } catch { /* private mode */ }
  });
  tap.addEventListener('click', () => {
    const figure = figures.find((item) => !item.hidden);
    const wasPlaying = intro?.figure === figure;
    stopIntro();
    if (figure && !wasPlaying) playIntro(figure);
  });
  picks.forEach((pick) => pick.addEventListener('click', () => {
    const selected = figures.find((figure) => figure.dataset.figure === pick.dataset.figurePick);
    if (!selected) return;
    if (intro && intro.figure !== selected) stopIntro();
    figures.forEach((figure) => { figure.hidden = figure !== selected; });
    picks.forEach((button) => button.setAttribute('aria-pressed', String(button === pick)));
    if (!intro) think(selected);
  }));
  document.querySelectorAll('.search-zone .peek').forEach((peek) => {
    peek.addEventListener('click', () => think(peek));
  });
  pills.forEach((pill) => pill.addEventListener('click', () => {
    pills.forEach((other) => other.setAttribute('aria-pressed', String(other === pill)));
    flows.forEach((flow) => { flow.hidden = flow.dataset.flow !== pill.dataset.persona; });
    if (soundOn && Date.now() - absorbedAt >= 200) {
      absorbedAt = Date.now();
      playCue('absorb');
    }
  }));
  cta.addEventListener('click', () => { if (soundOn) playCue('done'); });

  // Community vote for the next Pocket Bot: one vote per device, counted in Supabase when reachable.
  const voteRoot = document.getElementById('ns-vote');
  if (voteRoot) {
    const voteButtons = [...voteRoot.querySelectorAll('[data-vote]')];
    const voteInput = document.getElementById('ns-vote-input');
    const voteSuggest = document.getElementById('ns-vote-suggest');
    const voteNote = document.getElementById('ns-vote-note');
    const supaSection = document.querySelector('[data-supabase-url][data-supabase-key]');
    const base = supaSection?.dataset.supabaseUrl;
    const key = supaSection?.dataset.supabaseKey;
    const headers = key ? { apikey: key, Authorization: `Bearer ${key}` } : {};
    let myVote = null;
    try { myVote = localStorage.getItem('lp:pb-vote'); } catch { /* private mode */ }

    function renderCounts(counts, remote) {
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
      for (const button of voteButtons) {
        const n = counts[button.dataset.vote] || 0;
        const badge = button.querySelector('b');
        badge.hidden = !total;
        badge.textContent = total ? `${n} ${n === 1 ? 'vote' : 'votes'}` : '';
        button.style.setProperty('--share', total ? `${(n / total) * 100}%` : '0%');
        button.setAttribute('aria-pressed', String(myVote === button.dataset.vote));
      }
      voteNote.textContent = remote
        ? (total ? `${total} votes so far. One vote per device.` : 'Be the first to vote. One vote per device.')
        : 'Votes are counted on this device only right now.';
    }

    async function postVote(choice) {
      const res = await fetch(`${base}/rest/v1/pocket_bot_votes`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ choice }),
      });
      return res.ok;
    }

    async function loadVotes() {
      const counts = new Map();
      if (base && key) {
        try {
          // A vote cast while the backend was unreachable is synced once, so early voters are not stranded.
          let synced = null;
          try { synced = localStorage.getItem('lp:pb-vote-synced'); } catch { /* private mode */ }
          if (myVote && synced !== '1') {
            if (await postVote(myVote)) {
              try { localStorage.setItem('lp:pb-vote-synced', '1'); } catch { /* private mode */ }
            }
          }
          // Page through every ballot: PostgREST caps one response, so a single fetch would undercount.
          const pageSize = 1000;
          for (let offset = 0; ; offset += pageSize) {
            const res = await fetch(`${base}/rest/v1/pocket_bot_votes?select=choice&offset=${offset}&limit=${pageSize}`, { headers });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const rows = await res.json();
            for (const row of rows) counts.set(row.choice, (counts.get(row.choice) || 0) + 1);
            if (rows.length < pageSize) break;
          }
          renderCounts(Object.fromEntries(counts), true);
          return;
        } catch { /* fall through to local */ }
      }
      try {
        const local = JSON.parse(localStorage.getItem('lp:pb-vote-counts') || '{}');
        renderCounts(local, false);
      } catch { renderCounts({}, false); }
    }

    async function castVote(choice) {
      if (myVote) { voteNote.textContent = `You already voted for ${myVote}. One vote per device.`; return; }
      myVote = choice;
      try { localStorage.setItem('lp:pb-vote', choice); } catch { /* private mode */ }
      let remote = false;
      if (base && key) {
        try {
          remote = await postVote(choice);
          if (remote) {
            try { localStorage.setItem('lp:pb-vote-synced', '1'); } catch { /* private mode */ }
          }
        } catch { /* local fallback */ }
      }
      if (!remote) {
        try {
          const local = JSON.parse(localStorage.getItem('lp:pb-vote-counts') || '{}');
          local[choice] = (local[choice] || 0) + 1;
          localStorage.setItem('lp:pb-vote-counts', JSON.stringify(local));
        } catch { /* private mode */ }
      }
      loadVotes();
    }

    voteButtons.forEach((button) => button.addEventListener('click', () => castVote(button.dataset.vote)));
    voteSuggest.addEventListener('click', () => {
      const idea = voteInput.value.trim().replace(/\s+/g, ' ');
      if (!idea) return;
      voteInput.value = '';
      castVote(idea.slice(0, 60));
    });
    loadVotes();
  }
})();
