const {clientIp} = require('./public-api-rate-limit');
const ORIGIN = 'https://www.youtube.com';
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;
const CHANNEL_TABS = new Set(['featured', 'videos', 'shorts', 'streams', 'playlists', 'community', 'about', 'live', 'posts']);
const STOP_WORDS = new Set('about after also and are because been before being but can could did does for from get had has have here how into its just like make more most new not now one our out over see she should than that the their them then there these they this those through very video videos was were what when where which who why will with would you your youtube'.split(' '));

function parseYouTubeUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const raw = value.trim();
  let url, parts;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    parts = url.pathname.replace(/^\/|\/$/g, '').split('/').map(decodeURIComponent);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname) || url.username || url.password || url.port || /[\\\s]/u.test(raw)) return null;
  const [first, second] = parts;
  let videoId;
  if (url.hostname === 'youtu.be') videoId = parts.length === 1 ? first : '';
  else if (first === 'watch' && parts.length === 1) videoId = url.searchParams.get('v') || '';
  else if (['shorts', 'live', 'embed'].includes(first) && parts.length === 2) videoId = second;
  if (videoId !== undefined) return VIDEO_ID.test(videoId)
    ? {kind: 'video', id: videoId, url: ORIGIN + '/watch?v=' + videoId} : null;
  if (first === 'playlist' && parts.length === 1) {
    const list = url.searchParams.get('list') || '';
    return /^[\w-]{6,64}$/.test(list) ? {kind: 'playlist', id: list, url: ORIGIN + '/playlist?list=' + list} : null;
  }
  const handle = first.startsWith('@');
  const tab = parts[handle ? 1 : 2];
  if (parts.length > (handle ? 2 : 3) || (tab !== undefined && !CHANNEL_TABS.has(tab))) return null;
  const ref = handle ? first.slice(1) : second;
  if (!/^[\p{L}\p{M}\p{N}_.-]{1,100}$/u.test(ref || '') || ref === '.' || ref === '..') return null;
  if (handle) return {kind: 'channel', handle: first, url: ORIGIN + '/@' + encodeURIComponent(ref)};
  if (first === 'channel' && CHANNEL_ID.test(ref)) return {kind: 'channel', id: ref, url: ORIGIN + '/channel/' + ref};
  return ['c', 'user'].includes(first) ? {kind: 'channel', url: ORIGIN + '/' + first + '/' + encodeURIComponent(ref)} : null;
}

function readEmbeddedJson(html, name) {
  const pattern = new RegExp('\\b' + name + '\\s*=\\s*({)|"' + name + '"\\s*:\\s*({)', 'g');
  for (const match of html.matchAll(pattern)) {
    const start = match.index + match[0].length - 1;
    let depth = 0, inString = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (ch === '\\') i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return {};
}

function decodeEntities(value) {
  const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (original, key) => {
    key = key.toLowerCase();
    if (key[0] !== '#') return entities[key];
    const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : original;
  });
}

function compact(value, max = 300) {
  if (typeof value !== 'string') return '';
  const result = value.replace(/\s+/g, ' ').trim();
  if (result.length <= max) return result;
  const cut = result.lastIndexOf(' ', max - 1);
  return result.slice(0, cut > max * 0.7 ? cut : max - 1) + '…';
}

function firstNumber(...values) {
  for (const value of values) {
    if (!/^\d+$/.test(String(value))) continue;
    const number = Number(value);
    if (Number.isSafeInteger(number)) return number;
  }
}

const INNERTUBE_CLIENTS = [
  {
    name: 'ANDROID',
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip',
    context: {client: {clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, hl: 'en', gl: 'US'}},
  },
  {
    name: 'IOS',
    userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    context: {client: {clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', hl: 'en', gl: 'US'}},
  },
];
const GEMINI_VIDEO_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const GEMINI_VIDEO_TIMEOUT_MS = 8000;

function parsePlayerResponse(player) {
  const video = player?.videoDetails || {};
  const micro = player?.microformat?.playerMicroformatRenderer || {};
  const channelId = video.channelId || micro.externalChannelId;
  const owner = parseYouTubeUrl(micro.ownerProfileUrl);
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  return {
    title: compact(video.title || micro.title?.simpleText, 180),
    channelName: compact(video.author || micro.ownerChannelName, 120),
    channelId: CHANNEL_ID.test(channelId || '') ? channelId : undefined,
    channelUrl: owner?.kind === 'channel' ? owner.url : undefined,
    description: compact(video.shortDescription || micro.description?.simpleText, 1400),
    keywords: Array.isArray(video.keywords) ? video.keywords.map(word => compact(word, 80)).filter(Boolean).slice(0, 15) : [],
    durationSeconds: firstNumber(video.lengthSeconds, micro.lengthSeconds),
    viewCount: firstNumber(video.viewCount, micro.viewCount),
    publishedAt: compact(micro.publishDate || micro.uploadDate, 40) || undefined,
    captionTracks: Array.isArray(tracks) ? tracks : [],
  };
}

function parseVideoPage(html) {
  return parsePlayerResponse(readEmbeddedJson(html, 'ytInitialPlayerResponse'));
}

function fillVideoMetadata(video, fallback) {
  video.title ||= fallback.title;
  video.channelName ||= fallback.channelName;
  video.channelId ||= fallback.channelId;
  video.channelUrl ||= fallback.channelUrl;
  video.description ||= fallback.description;
  if (!video.keywords.length && fallback.keywords.length) video.keywords = fallback.keywords;
  video.durationSeconds ??= fallback.durationSeconds;
  video.viewCount ??= fallback.viewCount;
  video.publishedAt ||= fallback.publishedAt;
}

function xmlText(xml, tag) {
  const value = xml.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>'))?.[1] || '';
  return decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
}

function parseCaptionExcerpt(body) {
  let parts;
  try {
    const events = JSON.parse(body)?.events;
    parts = Array.isArray(events) ? events.flatMap(event =>
      Array.isArray(event?.segs) ? [event.segs.map(segment => segment?.utf8 || '').join('')] : []) : [];
  } catch {
    parts = [...body.matchAll(/<(text|p)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)]
      .map(([, , text]) => decodeEntities(text.replace(/<[^>]+>/g, '')));
  }
  return compact(parts.join(' '), 1500);
}

function parseChannelPage(html) {
  const initial = readEmbeddedJson(html, 'ytInitialData');
  const metadata = initial.metadata?.channelMetadataRenderer || {};
  const header = initial.header?.c4TabbedHeaderRenderer || {};
  const model = initial.header?.pageHeaderRenderer?.content?.pageHeaderViewModel || {};
  const metadataRows = model.metadata?.contentMetadataViewModel?.metadataRows || [];
  const metadataParts = Array.isArray(metadataRows) ? metadataRows.flatMap(row =>
    Array.isArray(row.metadataParts) ? row.metadataParts : []) : [];
  const headerTexts = metadataParts.map(part => part?.text?.content);
  const subscriberCount = [
    header.subscriberCountText?.simpleText, header.subscriberCountText?.runs?.map(run => run.text).join(''),
    ...headerTexts, ...metadataParts.map(part => part?.accessibilityLabel || part?.rendererContext?.accessibilityContext?.label),
    model.rendererContext?.accessibilityContext?.label,
  ].map(value => typeof value === 'string'
    ? value.match(/\b\d[\d.,]*(?:\s*(?:[KMB]|thousand|million|billion))?\s+subscribers?\b/i)?.[0] : undefined).find(Boolean);
  const id = [metadata.externalId, header.channelId, initial.microformat?.microformatDataRenderer?.urlCanonical?.split('/').pop(),
    html.match(/https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/)?.[1],
    html.match(/"(?:externalId|channelId|browseId)"\s*:\s*"(UC[\w-]{22})"/)?.[1]].find(value => CHANNEL_ID.test(value || ''));
  const handle = [metadata.vanityChannelUrl, header.canonicalBaseUrl, ...headerTexts].map(value => {
    if (typeof value !== 'string') return undefined;
    const ref = value.match(/^(?:https?:\/\/(?:www\.)?youtube\.com)?\/?(@[\p{L}\p{M}\p{N}_.-]+)\/?$/u)?.[1];
    return ref;
  }).find(Boolean);
  return {
    id,
    handle,
    name: compact(metadata.title || header.title || initial.header?.pageHeaderRenderer?.pageTitle, 180),
    description: compact(metadata.description || model.description?.descriptionPreviewViewModel?.description?.content, 1000),
    subscriberText: compact(subscriberCount, 80),
  };
}

function parseChannelFeed(xml) {
  const name = compact(xmlText(xml.split(/<entry(?:\s|>)/)[0], 'title'), 180);
  const videos = [];
  for (const [, entry] of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const videoId = xmlText(entry, 'yt:videoId').trim();
    const title = compact(xmlText(entry, 'title'), 180);
    if (!VIDEO_ID.test(videoId) || !title) continue;
    videos.push({videoId, title, url: ORIGIN + '/watch?v=' + videoId, publishedAt: xmlText(entry, 'published'),
      description: compact(xmlText(entry, 'media:description'), 480)});
    if (videos.length === 10) break;
  }
  return {name, videos};
}

function themesFrom(videos) {
  const byWord = new Map();
  for (const {title} of videos) {
    const words = new Set(title.toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) || []);
    for (const word of words) {
      if (!STOP_WORDS.has(word)) byWord.set(word, (byWord.get(word) || 0) + 1);
    }
  }
  const ranked = [...byWord].sort((a, b) => b[1] - a[1]);
  const recurring = ranked.filter(([, count]) => count > 1);
  return recurring.slice(0, 4).map(([word]) => word);
}

function descriptionPoint(value) {
  const part = value.split(/(?<=[.!?])\s+/u)[0];
  return compact(part, 220);
}

function videoTakeaways(video) {
  const points = [];
  if (video.transcriptStatus === 'blocked') {
    points.push('This video has captions, but YouTube would not release them to this server, so this read is based on the title, description and metadata only — not on what is said in the video.');
  }
  if (video.description) points.push('Video description: ' + descriptionPoint(video.description));
  if (video.transcriptExcerpt) {
    const label = video.transcriptSource === 'gemini_video' ? 'From the video: “' : 'From the captions: “';
    points.push(label + descriptionPoint(video.transcriptExcerpt) + '”');
  }
  if (video.keywords.length) points.push('Topics listed by the creator: ' + video.keywords.slice(0, 5).join(', ') + '.');
  if (video.durationSeconds > 0) {
    const minutes = Math.floor(video.durationSeconds / 60), seconds = video.durationSeconds % 60;
    points.push('Runtime: ' + (minutes ? minutes + ' min ' : '') + seconds + ' sec.');
  }
  if (video.publishedAt) points.push('Published: ' + video.publishedAt.slice(0, 10) + '.');
  if (!points.length && video.channelName) points.push('Published by ' + video.channelName + '.');
  if (!video.transcriptExcerpt && !video.description) points.push('Only basic metadata was available; I couldn’t read what was said in the video.');
  if (points.length === 1) points.push('I could only read part of the available YouTube information.');
  return points.slice(0, 4);
}

function captionUrl(track, format = 'json3') {
  try {
    const url = new URL(track.baseUrl);
    if (url.origin !== ORIGIN || url.pathname !== '/api/timedtext' || url.username || url.password) return null;
    if (format) url.searchParams.set('fmt', format);
    else url.searchParams.delete('fmt');
    return url.href;
  } catch { return null; }
}

function collectRenderers(node, key, out = []) {
  if (Array.isArray(node)) node.forEach(item => collectRenderers(item, key, out));
  else if (node && typeof node === 'object') {
    if (node[key] && typeof node[key] === 'object') out.push(node[key]);
    for (const value of Object.values(node)) if (value && typeof value === 'object') collectRenderers(value, key, out);
  }
  return out;
}

function textOf(runs) {
  return compact(runs?.simpleText || runs?.runs?.map(run => run.text).join('') || '', 180);
}

function parsePlaylistPage(html) {
  const initial = readEmbeddedJson(html, 'ytInitialData');
  const meta = initial.metadata?.playlistMetadataRenderer || {};
  const micro = initial.microformat?.microformatDataRenderer || {};
  const title = compact(meta.title || micro.title, 180);
  const owner = parseYouTubeUrl(micro.ownerProfileUrl || '');
  const videos = [];
  const seen = new Set();
  const push = (videoId, title, channelName) => {
    if (!VIDEO_ID.test(videoId) || seen.has(videoId) || !title) return;
    seen.add(videoId);
    videos.push({videoId, title, url: ORIGIN + '/watch?v=' + videoId, channelName: channelName || undefined, description: ''});
  };
  for (const renderer of collectRenderers(initial, 'playlistVideoRenderer')) {
    push(String(renderer.videoId || ''), textOf(renderer.title), textOf(renderer.shortBylineText));
    if (videos.length === 10) break;
  }
  if (videos.length < 10) {
    for (const renderer of collectRenderers(initial, 'playlistPanelVideoRenderer')) {
      push(String(renderer.videoId || ''), textOf(renderer.title), textOf(renderer.shortBylineText));
      if (videos.length === 10) break;
    }
  }
  if (videos.length < 10) {
    for (const lockup of collectRenderers(initial, 'lockupViewModel')) {
      const videoId = String(lockup.contentId || lockup.metadata?.lockupMetadataViewModel?.contentId || '');
      const title = compact(lockup.metadata?.lockupMetadataViewModel?.title?.content, 180);
      const channel = compact(lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows
        ?.flatMap(row => row.metadataParts || []).map(part => part.text?.content).find(Boolean), 120);
      push(videoId, title, channel);
      if (videos.length === 10) break;
    }
  }
  return {
    title,
    channelName: compact(initial.microformat?.microformatDataRenderer?.ownerChannelName, 120) || undefined,
    channelUrl: owner?.kind === 'channel' ? owner.url : undefined,
    videos: videos.filter(video => video.title),
  };
}

function createYouTubeHandler({fetchImpl = fetch, env = process.env, now = Date.now} = {}) {
  const geminiWindowMs = 10 * 60_000;
  const geminiMaxPerIp = 6;
  const geminiHits = new Map();
  let geminiBucket = -1;
  const geminiWindowBucket = () => Math.floor(now() / geminiWindowMs);
  const geminiHitsForIp = ip => geminiHits.get(ip || 'unknown') || 0;
  const hasGeminiFallbackQuota = ip => geminiWindowBucket() !== geminiBucket || geminiHitsForIp(ip) < geminiMaxPerIp;
  const allowGeminiFallback = ip => {
    const bucket = geminiWindowBucket();
    if (bucket !== geminiBucket) {
      geminiHits.clear();
      geminiBucket = bucket;
    }
    const count = geminiHitsForIp(ip);
    if (count >= geminiMaxPerIp) return false;
    geminiHits.set(ip || 'unknown', count + 1);
    return true;
  };
  const get = async (url, format = 'text', extraHeaders = {}, timeoutMs = 3000) => {
    const deadline = now() + timeoutMs;
    try {
      let target = url;
      for (let hops = 0; hops < 3; hops++) {
        const remaining = Math.max(0, deadline - now());
        if (remaining < 250) break;
        const response = await fetchImpl(target, {redirect: 'manual', signal: AbortSignal.timeout(remaining),
          headers: {'Accept-Language': 'en-US,en;q=0.9', ...extraHeaders}});
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers?.get?.('location');
          const next = location ? new URL(location, target) : null;
          // Legacy /c/ and /user/ links redirect inside youtube.com; never follow off-site.
          if (!next || !HOSTS.has(next.hostname) || next.username || next.password || next.port) break;
          target = next.href;
          continue;
        }
        if (response.ok) return await response[format]();
        break;
      }
    } catch {}
    return format === 'text' ? '' : {};
  };
  const fetchTrackExcerpt = async (rawTracks, headers = {}, budget = ms => ms) => {
    const tracks = (rawTracks || []).filter(track => track && captionUrl(track));
    const english = track => /^en(?:-|$)/i.test(track.languageCode || '');
    const track = tracks.find(track => english(track) && track.kind !== 'asr') || tracks.find(english) || tracks[0];
    if (!track) return {track: null, excerpt: ''};
    let excerpt = parseCaptionExcerpt(await get(captionUrl(track, 'json3'), 'text', headers, budget(2200)));
    if (!excerpt && captionUrl(track, '')) {
      excerpt = parseCaptionExcerpt(await get(captionUrl(track, ''), 'text', headers, budget(2200)));
    }
    return {track, excerpt};
  };
  const fetchInnerTubePlayer = async (videoId, budget) => {
    let fallback = null;
    let preferred = null;
    let firstTrack = null;
    for (const client of INNERTUBE_CLIENTS) {
      const timeoutMs = budget(2800);
      if (timeoutMs < 250) break;
      try {
        const response = await fetchImpl(ORIGIN + '/youtubei/v1/player?prettyPrint=false', {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': client.userAgent,
            'Accept-Language': 'en-US,en;q=0.9',
          },
          body: JSON.stringify({videoId, context: client.context}),
        });
        if (!response.ok) continue;
        const parsed = parsePlayerResponse(await response.json());
        const previous = preferred || fallback;
        if (parsed.title) fallback ||= parsed;
        if (!parsed.captionTracks.length) continue;
        preferred ||= parsed;
        const {track, excerpt} = await fetchTrackExcerpt(parsed.captionTracks, {'User-Agent': client.userAgent}, budget);
        if (excerpt) {
          if (previous) fillVideoMetadata(parsed, previous);
          return {player: parsed, track, excerpt};
        }
        firstTrack ||= track;
      } catch {}
    }
    return {player: preferred || fallback, track: firstTrack, excerpt: ''};
  };
  const fetchGeminiVideoExcerpt = async (videoUrl, ip, budget) => {
    const geminiKey = env?.GEMINI_API_KEY?.trim();
    if (!geminiKey || !allowGeminiFallback(ip)) return '';
    const warn = details => {
      if (env.VERCEL) console.warn('pocket_bot_youtube_gemini', details);
    };
    const baseRequest = {
      contents: [{
        role: 'user',
        parts: [
          {fileData: {fileUri: videoUrl}},
          {text: 'Summarize what is actually spoken or sung in this YouTube video in plain text (max 1200 characters). If you cannot access the speech or audio, respond with VIDEO_UNAVAILABLE only. Do not infer from the title, description, or visuals.'},
        ],
      }],
    };
    for (const model of GEMINI_VIDEO_MODELS) {
      const timeoutMs = budget(GEMINI_VIDEO_TIMEOUT_MS);
      if (timeoutMs < 500) {
        warn({model, reason: 'deadline_exceeded'});
        break;
      }
      const generationConfig = model.startsWith('gemini-3')
        ? {maxOutputTokens: 512, thinkingConfig: {thinkingLevel: 'MINIMAL'}}
        : {maxOutputTokens: 512};
      const body = JSON.stringify({...baseRequest, generationConfig});
      try {
        const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'x-goog-api-key': geminiKey},
          body,
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'error',
        });
        if (!response.ok) {
          const error = (await response.json().catch(() => null))?.error;
          const message = typeof error?.message === 'string'
            ? compact(error.message.replaceAll(geminiKey, '[redacted]'), 300) : undefined;
          warn({model, status: response.status, message});
          continue;
        }
        const result = await response.json();
        const candidate = result?.candidates?.[0];
        const text = candidate?.content?.parts
          ?.filter(part => !part.thought && typeof part.text === 'string')
          .map(part => part.text).join(' ').trim();
        const finishReason = candidate?.finishReason;
        const unavailable = text?.replace(/^[\s`*_"'()[\]{}]+|[\s`*_"'()[\]{}.,!?:;]+$/g, '')
          .toUpperCase() === 'VIDEO_UNAVAILABLE';
        const incomplete = finishReason && finishReason !== 'STOP';
        if (text && !unavailable && !incomplete) return compact(text, 1500);
        const reason = unavailable ? 'video_unavailable' : incomplete ? 'incomplete_output' : 'empty_output';
        warn({model, status: response.status, reason, finishReason, blockReason: result?.promptFeedback?.blockReason});
      } catch (error) {
        warn({model, reason: error?.name === 'TimeoutError' ? 'timeout' : 'request_failed'});
      }
    }
    return '';
  };
  const getVideo = async (ref, ip) => {
    const deadline = now() + 20000;
    const budget = (capMs, reserveMs = 0) => Math.max(0, Math.min(capMs, deadline - now() - reserveMs));
    const captionBudget = capMs => budget(capMs,
      env?.GEMINI_API_KEY?.trim() && hasGeminiFallbackQuota(ip) ? GEMINI_VIDEO_TIMEOUT_MS : 0);
    const [rawEmbed, html] = await Promise.all([
      get(ORIGIN + '/oembed?' + new URLSearchParams({url: ref.url, format: 'json'}), 'json', {}, budget(2800)),
      get(ref.url, 'text', {}, budget(2800)),
    ]);
    const embed = rawEmbed || {};
    const {captionTracks, ...video} = parseVideoPage(html);
    let {track, excerpt: transcriptExcerpt} = await fetchTrackExcerpt(captionTracks, {}, captionBudget);
    if (!transcriptExcerpt) {
      const {player: innerTube, track: innerTrack, excerpt} = await fetchInnerTubePlayer(ref.id, captionBudget);
      if (innerTube) {
        fillVideoMetadata(video, innerTube);
        track ||= innerTrack;
        transcriptExcerpt = excerpt;
      }
    }
    video.title ||= compact(embed.title, 180);
    video.channelName ||= compact(embed.author_name, 120);
    const author = parseYouTubeUrl(embed.author_url);
    video.channelUrl ||= author?.kind === 'channel' ? author.url : undefined;
    video.channelId ||= author?.kind === 'channel' ? author.id : undefined;
    if (!video.channelUrl && video.channelId) video.channelUrl = ORIGIN + '/channel/' + video.channelId;
    let transcriptSource = transcriptExcerpt ? 'captions' : undefined;
    if (!transcriptExcerpt) {
      transcriptExcerpt = await fetchGeminiVideoExcerpt(ref.url, ip, budget);
      if (transcriptExcerpt) transcriptSource = 'gemini_video';
    }
    if (!video.title && transcriptExcerpt) video.title = 'YouTube video (' + ref.id + ')';
    if (!video.title) return null;
    const transcriptStatus = transcriptExcerpt ? 'ok' : track ? 'blocked' : 'none';
    return {...ref, ...video, transcriptExcerpt, transcriptStatus, ...(transcriptSource && {transcriptSource}),
      takeaways: videoTakeaways({...video, transcriptExcerpt, transcriptStatus, transcriptSource})};
  };
  const getChannel = async ref => {
    const feed = id => get(ORIGIN + '/feeds/videos.xml?channel_id=' + id);
    const [html, directFeed] = await Promise.all([get(ref.url), ref.id ? feed(ref.id) : '']);
    const channel = parseChannelPage(html);
    const id = ref.id || channel.id;
    if (!id) return null;
    const {name: feedName, videos: recentVideos} = parseChannelFeed(ref.id ? directFeed : await feed(id));
    const name = channel.name || feedName;
    if (!name) return null;
    const themes = themesFrom(recentVideos);
    const recent = recentVideos.length ? `Based on the ${recentVideos.length === 1 ? 'latest public upload' : recentVideos.length + ' latest public uploads'}`
      + (themes.length ? `, recurring topics include ${themes.join(', ')}.` : ', see the recent titles below.')
      : 'No recent uploads were available to review.';
    const description = channel.description && descriptionPoint(channel.description);
    return {...ref, ...channel, id, name, handle: channel.handle || ref.handle, recentVideos, themes,
      summary: (description ? description + ' ' : '') + recent};
  };
  const getPlaylist = async ref => {
    const html = await get(ref.url);
    const playlist = parsePlaylistPage(html);
    if (!playlist.title) return null;
    const uploads = playlist.videos;
    const summary = uploads.length
      ? 'A public playlist with at least ' + uploads.length + (uploads.length === 10 ? '+' : '') + ' videos, including “' + uploads[0].title + '”.'
      : 'A public playlist; its videos could not be listed.';
    return {...ref, name: playlist.title, channelName: playlist.channelName, channelUrl: playlist.channelUrl,
      recentVideos: uploads, summary};
  };
  return async function youtube(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ok: false, error: 'method_not_allowed'});
    }
    let value = req.query?.url;
    if (req.method === 'POST') {
      try {
        const body = typeof req.body === 'string' && req.body.length <= 4096 ? JSON.parse(req.body) : req.body;
        value = body?.url;
      } catch { value = undefined; }
    }
    const ref = parseYouTubeUrl(value);
    if (!ref) return res.status(400).json({ok: false, error: 'invalid_youtube_url'});
    const ip = clientIp(req, env);
    const data = ref.kind === 'video' ? await getVideo(ref, ip) : ref.kind === 'playlist' ? await getPlaylist(ref) : await getChannel(ref);
    return data ? res.status(200).json({ok: true, ...data}) : res.status(502).json({ok: false, error: 'youtube_unavailable'});
  };
}

module.exports = {parseYouTubeUrl, parseVideoPage, parseChannelPage, parseChannelFeed, parseCaptionExcerpt, parsePlaylistPage, createYouTubeHandler};
