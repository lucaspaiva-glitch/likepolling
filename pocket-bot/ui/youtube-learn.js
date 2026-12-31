(() => {
  const endpoint = '/api/v1/pocket-bot/youtube';
  const linkPattern = /(?:^|[\s<([{="'“‘])((?:https?:\/\/)?(?:youtube\.com|www\.youtube\.com|m\.youtube\.com|youtu\.be)\/[^\s<>"'“”‘’\])}]+)/gi;
  const stopWords = new Set('about also and are can could detail details did does find for from give had has have how into know learned learn like me more most much not one please recall recent remember say says see show some tell than that the their them there these they think this those through use video videos want was watch were what when where which who why will with would you your youtube channel channels'.split(' '));
  const terms = text => [...new Set((String(text || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) || [])
    .filter(word => !stopWords.has(word)))];
  const genericRecall = new Set('about account answers author based caption captions count creator date description duration excerpt get going length link links long lookup many memory metadata name number people platform post posted public publication published release released run running runtime source stats subscriber subscribers summary takeaways times title topic topics transcript upload uploaded uploads viewer viewers view views watched'.split(' '));
  const specificTerms = text => terms(text).filter(word => !genericRecall.has(word) && /\p{L}/u.test(word));
  const phrase = text => (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []).join(' ');

  function extractLink(text) {
    text = String(text || '');
    for (const match of text.matchAll(linkPattern)) {
      const raw = match[1].replace(/[.!?,;:]+$/, '');
      const url = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
      try {
        const path = new URL(url);
        if (!/^\/(?:watch\/?$|playlist\/?$|(?:shorts|live|embed|channel|c|user)\/[^/]|@[^/])/i.test(path.pathname)
            && path.hostname !== 'youtu.be') continue;
        const start = match.index + match[0].indexOf(match[1]);
        return {url, question: (text.slice(0, start) + ' ' + text.slice(start + raw.length))
          .replace(/^[\s<([{="'“‘:,-]+|[\s>\])}"'”’:,.-]+$/g, '').trim()};
      } catch {}
    }
    // Bare @handles (never inside a link or an email address) open the channel directly.
    const handle = /(?:^|[\s<([{="'“‘])@([\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}_.-]{1,29})(?=[\s>\])}"'”’.,!?;:]|$)/u.exec(text);
    if (handle) {
      const stripped = handle[1].replace(/[.-]+$/, '');
      if (!stripped) return null;
      const start = handle.index + handle[0].indexOf('@');
      const end = start + stripped.length + 1;
      const question = (text.slice(0, start) + ' ' + text.slice(end))
        .replace(/^[\s<([{="'“‘:,-]+|[\s>\])}"'”’:,.-]+$/g, '').trim();
      return {url: 'https://www.youtube.com/@' + stripped, question};
    }
    return null;
  }

  const extractYouTubeUrl = text => extractLink(text)?.url || null;
  const short = (text, size) => {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    if (flat.length <= size) return flat;
    const boundary = flat.lastIndexOf(' ', size - 1);
    return flat.slice(0, boundary > size * 0.7 ? boundary : size - 1) + '…';
  };
  const list = values => Array.isArray(values) ? values : [];
  const recent = data => list(data.recentVideos).slice(0, 5);
  const byline = data => data.channelName ? `Channel: ${data.channelName}` : 'YouTube video';
  const name = data => data.kind === 'video' ? data.title : data.name;

  function answerFromSource(data, question) {
    if (!/[\p{L}\p{N}]/u.test(question || '') || !(/[?？]/u.test(question) || /^(?:who|what|when|where|why|how|can|could|is|are|did|does|do|tell|show|summari[sz]e)\b/i.test(question))) return '';
    const ask = question.toLowerCase();
    const video = data.kind === 'video';
    if (/\b(?:how many|count|number of)\b.*\bviews\b/.test(ask)) return Number.isFinite(data.viewCount)
      ? `YouTube reports ${data.viewCount.toLocaleString('en-US')} views.` : 'A view count wasn’t available.';
    if (/\b(?:subscribers|subscriber count)\b/.test(ask)) return data.subscriberText
      ? `YouTube lists ${data.subscriberText}.` : 'A subscriber count wasn’t available.';
    if (video && /\b(?:how long|runtime|run time|duration)\b/.test(ask)) return list(data.takeaways).find(point => point.startsWith('Runtime:'))
      || 'YouTube didn’t provide a runtime.';
    if (video && /\b(?:when|what date)\b.*\b(?:posted|published|uploaded|released|come out)\b/.test(ask)) return data.publishedAt
      ? `YouTube lists the publication date as ${data.publishedAt.slice(0, 10)}.` : 'A publication date wasn’t available.';
    if (video && /\b(?:who (?:made|posted|uploaded|published)|what channel)\b/.test(ask)) return data.channelName
      ? `YouTube lists ${data.channelName} as the channel.` : 'A channel name wasn’t available.';
    if (!video && /\b(?:latest|most recent|newest)\b.*\b(?:upload|video)s?\b/.test(ask)) {
      if (data.kind === 'playlist') return 'Playlist order is chosen by its creator, not sorted by date, so I can’t tell which video is the newest.';
      return recent(data)[0]
        ? `The latest public upload I found was “${recent(data)[0].title}.”` : 'I couldn’t find a recent public upload.';
    }
    if (/\b(?:what (?:is|are|does).*about|what.*(?:cover|topics|themes)|summari[sz]e)\b/.test(ask)) {
      if (!video && data.description) return `The channel describes itself this way: “${short(data.description, 220)}”`;
      if (!video && data.themes?.length) return `Recent uploads repeatedly mention ${data.themes.join(', ')}.`;
      if (video && data.description) return `The video description says: “${short(data.description, 220)}”`;
      if (video && data.keywords?.length) return `The creator lists these topics: ${data.keywords.slice(0, 5).join(', ')}.`;
    }
    const wanted = terms(ask);
    const sources = video
      ? [['available captions', data.transcriptExcerpt], ['video description', data.description]]
      : [['channel description', data.description], ...list(data.recentVideos).map(item => [item.title, item.description])];
    let best;
    for (const [label, text] of sources) {
      for (const passage of String(text || '').split(/(?<=[.!?])\s+|\n+/u)) {
        const words = terms(passage);
        const score = wanted.filter(word => words.includes(word)).length;
        if (score && (!best || score > best.score)) best = {label, passage, score};
      }
    }
    return best ? `Closest match (${best.label}): “${short(best.passage, 250)}”`
      : 'I couldn’t answer that from the YouTube information I could read.';
  }

  function formatYouTubeReply(data, question) {
    const reply = [name(data)];
    if (data.kind === 'video') {
      reply.push(byline(data));
      const points = list(data.takeaways);
      if (points.length) reply.push('Key takeaways:\n' + points.map(point => '• ' + point).join('\n'));
    } else {
      if (data.summary) reply.push(data.summary);
      const titles = recent(data);
      if (titles.length) reply.push('Recent uploads:\n' + titles.map(item => '• ' + item.title).join('\n'));
    }
    const answer = answerFromSource(data, question);
    if (answer) reply.splice(1, 0, answer);
    return reply.filter(Boolean).join('\n\n');
  }

  function memoryContent(data) {
    const title = 'YouTube ' + data.kind + ': ' + name(data);
    if (data.kind === 'video') return [title, byline(data), ...list(data.takeaways),
      data.publishedAt && !list(data.takeaways).some(point => point.startsWith('Published:')) && 'Published: ' + data.publishedAt.slice(0, 10),
      Number.isFinite(data.viewCount) && `Views at lookup: ${data.viewCount.toLocaleString('en-US')}`,
      data.transcriptExcerpt && !list(data.takeaways).some(point => point.startsWith('From the captions:')) &&
      'Caption excerpt: ' + short(data.transcriptExcerpt, 350)].filter(Boolean).join('\n');
    const titles = recent(data).map(item => short(item.title, 100));
    return [title, [data.handle, data.subscriberText].filter(Boolean).join(' · '), data.summary,
      titles.length && 'Recent uploads: ' + titles.join(' · ')].filter(Boolean).join('\n');
  }

  async function learnFromYouTube(text, {partners, fetchImpl = fetch, refreshMemory} = {}) {
    const link = extractLink(text);
    if (!link) return null;
    let data;
    const bridge = globalThis.window?.pocketBridge;
    if (bridge?.available && typeof bridge.net_fetch_v1 === 'function') {
      try {
        const result = await bridge.net_fetch_v1({endpoint: endpoint + '?url=' + encodeURIComponent(link.url)});
        if (result?.ok) data = result;
      } catch {}
    } else try {
      const response = await fetchImpl(endpoint, {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({url: link.url}), signal: AbortSignal.timeout(22000)});
      if (response.status === 400) return 'That link doesn’t look like a supported YouTube video, playlist or channel.';
      if (response.ok) data = await response.json();
    } catch {}
    if (!data?.ok || !['video', 'channel', 'playlist'].includes(data.kind) || !data.id || !name(data)) {
      return 'I couldn’t read that YouTube link. Lookups need an internet connection and public YouTube information. Nothing was saved.';
    }
    const reply = formatYouTubeReply(data, link.question);
    let updated = false;
    try {
      const id = 'yt-' + data.kind + '-' + data.id;
      const existing = (await partners.list()).find(entry => entry.id === id);
      if (existing) {
        const prevContent = String(existing.content || '');
        const hasCaptions = /(?:From the captions:|Caption excerpt:)/.test(prevContent);
        if (!data.transcriptExcerpt || hasCaptions) return reply + '\n\nAlready in Memory on this device.';
        updated = true;
        const cleaned = prevContent
          .split('\n')
          .filter(line => !/(?:YouTube would not release them|Only basic metadata was available|no public captions|blocked caption downloads|captions (?:were|are) (?:unavailable|blocked)|metadata only)/i.test(line))
          .join('\n')
          .trim();
        await partners.save({
          id,
          category: existing.category || 'context',
          content: (cleaned ? cleaned + '\n' : '') + 'Caption excerpt: ' + short(data.transcriptExcerpt, 350),
          confidence: existing.confidence ?? 0.9,
          updated_at: Math.floor(Date.now() / 1000),
        });
      } else {
        await partners.save({id, category: 'context',
          content: memoryContent(data), confidence: 0.9, updated_at: Math.floor(Date.now() / 1000)});
      }
    } catch {
      return reply + '\n\nI couldn’t save this to Memory.';
    }
    try { await refreshMemory?.(); } catch {}
    return reply + (updated ? '\n\nUpdated Memory on this device.' : '\n\nSaved to Memory on this device.');
  }

  async function recallYouTubeMemory(question, partners) {
    if (!question || !partners) return null;
    const wanted = specificTerms(question);
    const words = ' ' + phrase(question) + ' ';
    const tokens = new Set(question.match(/[\w-]+/g));
    const handles = new Set((question.toLowerCase().match(/@[\p{L}\p{M}\p{N}_.-]+/gu) || [])
      .map(handle => handle.replace(/[.-]+$/, '')));
    const askingForMemory = /\b(?:learn(?:ed)?|remember|memory|saved)\b/i.test(question);
    const askingForSubscribers = /\bsubscribers?\b/i.test(question);
    let entries;
    try { entries = await partners.list(); } catch { return null; }
    let best, highest = 0;
    for (const entry of entries) {
      const match = entry.id.match(/^yt-(video|channel|playlist)-([\w-]+)$/);
      if (!match) continue;
      const [, kind, id] = match;
      const lines = entry.content.split('\n');
      const title = lines[0].match(/^YouTube (?:video|channel|playlist):\s*(.+)$/i)?.[1];
      const creator = lines[1]?.match(/^Channel:\s*(.+)$/i)?.[1];
      const subjects = [[title, kind === 'channel'], [creator, true]];
      const handle = lines[1]?.match(/^@[\p{L}\p{M}\p{N}_.-]+/u)?.[0].toLowerCase();
      const exact = tokens.has(id) || (handle && handles.has(handle));
      const named = subjects.some(([subject, isCreator]) => {
        if (!subject || !specificTerms(subject).length) return false;
        const name = phrase(subject);
        return (name.includes(' ') || (isCreator ? name.length >= 4 : askingForMemory)) && words.includes(' ' + name + ' ');
      });
      const identity = specificTerms([title, creator].filter(Boolean).join(' '));
      const content = specificTerms(entry.content);
      const direct = wanted.filter(word => identity.includes(word)).length;
      const related = wanted.filter(word => content.includes(word)).length;
      if (!exact && !named && related < 2) continue;
      const score = (exact ? 1000 : 0) + (named ? 100 : 0) + direct * 3 + related + (askingForSubscribers && kind === 'channel' ? 1 : 0);
      if (score > highest) { highest = score; best = lines; }
    }
    if (!best) return null;
    const labels = /\bviews\b/i.test(question) ? /^Views at lookup:/
      : /\b(?:how long|runtime|duration)\b/i.test(question) ? /^Runtime:/
      : /\b(?:when|what date)\b/i.test(question) ? /^Published:/
      : /\b(?:recent|latest|uploads)\b/i.test(question) ? /^Recent uploads:/ : null;
    const answer = labels && best.slice(1).find(line => labels.test(line));
    return 'From your YouTube memory:\n\n' + (answer ? [best[0], answer] : best).join('\n');
  }

  const api = {extractLink, extractYouTubeUrl, learnFromYouTube, formatYouTubeReply, recallYouTubeMemory};
  if (typeof window !== 'undefined') window.pocketYouTube = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
