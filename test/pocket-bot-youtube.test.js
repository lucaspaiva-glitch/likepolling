const assert = require('node:assert/strict');
const test = require('node:test');
const {createHandler} = require('../api/v1');
const {parseYouTubeUrl, parseCaptionExcerpt, parseChannelPage, createYouTubeHandler} = require('../lib/pocket-bot-youtube');
const {rewrites} = require('../vercel.json');

const origin = 'https://www.youtube.com';
const videoId = 'dQw4w9WgXcQ';
const channelId = 'UCHnyfMqiRRG1u-2MsSQLbXA';
const videoUrl = origin + '/watch?v=' + videoId;
const route = new URL(rewrites.find(rule => rule.source === '/api/v1/pocket-bot/youtube').destination, origin).searchParams.get('route');
const embed = {title: 'The upload title', author_name: 'Creator', author_url: origin + '/channel/' + channelId};
const page = response => '<script>var ytInitialPlayerResponse = ' + JSON.stringify(response) + ';</script>';
const channelPage = data => '<script>var ytInitialData = ' + JSON.stringify(data) + ';</script>';

async function send(handler, method, value, request = {}) {
  const res = {headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, json(value) { this.body = value; }};
  await handler({method, query: {route, url: method === 'GET' ? value : undefined},
    body: value, headers: {}, ...request}, res);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  return res;
}

test('canonicalizes supported video and channel links without forwarding tracking parameters', () => {
  for (const link of ['http://youtube.com/watch?v=' + videoId, 'youtu.be/' + videoId + '?si=abc',
    ...['shorts', 'live', 'embed'].map(part => 'https://m.youtube.com/' + part + '/' + videoId + '?t=1')]) {
    assert.deepEqual(parseYouTubeUrl(link), {kind: 'video', id: videoId, url: videoUrl});
  }
  for (const path of ['/@creator', '/@creator/videos', '/c/creator', '/user/creator', '/channel/' + channelId]) {
    const ref = parseYouTubeUrl(origin + path);
    assert.equal(ref.kind, 'channel', path);
    assert.equal(ref.url, origin + path.replace(/\/videos$/, ''));
  }
  assert.equal(parseYouTubeUrl(origin + '/%40caf%C3%A9').handle, '@café');
});

test('rejects unsupported methods and URL forms without making any outbound requests', async () => {
  let calls = 0;
  const handler = createHandler({env: {}, fetch: async () => { calls++; }});
  for (const value of [undefined, [], 'https://127.0.0.1/watch?v=' + videoId, 'https://youtube.com.evil.test/watch?v=' + videoId,
    `https://youtube.com@evil.test/watch?v=${videoId}`, `https://evil@www.youtube.com/watch?v=${videoId}`,
    `https://www.youtube.com:445/watch?v=${videoId}`, 'https://www.youtube.com\\@evil.test/watch?v=' + videoId,
    'https://www.youtube.com/attribution_link?u=/watch?v=' + videoId, 'https://www.youtube.com/playlist?list=1',
    'https://youtu.be/' + videoId + '/extra', 'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/channel/' + channelId + '/extra', 'https://www.youtube.com/@foo%2Fbar',
    'https://www.youtube.com/@%ZZ', 'file://www.youtube.com/watch?v=' + videoId]) {
    const res = await send(handler, 'GET', value);
    assert.equal(res.code, 400, value);
    assert.deepEqual(res.body, {ok: false, error: 'invalid_youtube_url'});
  }
  assert.equal((await send(handler, 'POST', '{')).code, 400);
  const unsupported = await send(handler, 'PUT');
  assert.equal(unsupported.code, 405);
  assert.equal(unsupported.headers.Allow, 'GET, POST');
  assert.equal(calls, 0);
});

test('versioned route reads watch metadata, uses safe caption tracks, and returns takeaways without database settings', async () => {
  const calls = [];
  const html = page({
    videoDetails: {title: 'How to build a pond', channelId, author: 'Creator', keywords: ['ponds', 'gardens'],
      shortDescription: 'Build a garden pond. Materials include {rocks and gravel}.', lengthSeconds: '123', viewCount: '4567'},
    microformat: {playerMicroformatRenderer: {publishDate: '2025-01-02', ownerProfileUrl: origin + '/@creator'}},
    captions: {playerCaptionsTracklistRenderer: {captionTracks: [
      {baseUrl: 'https://evil.test/api/timedtext', languageCode: 'en'},
      {baseUrl: origin + '/api/timedtext?lang=en', languageCode: 'en'},
    ]}},
  });
  const handler = createHandler({env: {}, fetch: async (url, opts) => {
    calls.push(url);
    assert.equal(opts.redirect, 'manual');
    if (url === videoUrl) return new Response(html);
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url === origin + '/api/timedtext?lang=en&fmt=json3') return Response.json({events: [{segs: [{utf8: 'Plan the depth first.'}]}]});
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'POST', JSON.stringify({url: 'https://youtu.be/' + videoId}));
  assert.equal(code, 200);
  assert.equal(calls.length, 3);
  assert.equal(new URL(calls[0]).searchParams.get('url'), videoUrl);
  assert.equal(body.kind, 'video');
  assert.equal(body.id, videoId);
  assert.equal(body.title, 'How to build a pond');
  assert.equal(body.channelName, 'Creator');
  assert.equal(body.channelId, channelId);
  assert.equal(body.channelUrl, origin + '/@creator');
  assert.match(body.description, /materials include \{rocks and gravel\}/i);
  assert.deepEqual(body.keywords, ['ponds', 'gardens']);
  assert.equal(body.durationSeconds, 123);
  assert.equal(body.viewCount, 4567);
  assert.equal(body.publishedAt, '2025-01-02');
  assert.equal(body.transcriptExcerpt, 'Plan the depth first.');
  assert.equal(body.takeaways.length, 4);
  assert.ok(body.takeaways.some(point => point.includes('Plan the depth first.')));
  assert.equal(parseCaptionExcerpt('<transcript><text>Soil &amp; Water</text></transcript>'), 'Soil & Water');
  assert.ok(parseCaptionExcerpt('<p>' + 'long '.repeat(500) + '</p>').length <= 1500);
});

test('uses partial oEmbed metadata, but reports unavailable when neither video source has a title', async () => {
  const handler = createHandler({env: {}, fetch: async url => {
    if (url === videoUrl) throw new Error('watch page failed');
    return Response.json(embed);
  }});
  const partial = await send(handler, 'GET', videoUrl);
  assert.equal(partial.code, 200);
  assert.equal(partial.body.title, embed.title);
  assert.equal(partial.body.channelId, channelId);
  assert.equal(partial.body.transcriptExcerpt, '');
  assert.match(partial.body.takeaways.join(' '), /Only basic metadata/);
  const unavailable = createHandler({env: {}, fetch: async () => new Response('', {status: 429})});
  for (const link of [videoUrl, origin + '/@creator']) {
    const {code, body} = await send(unavailable, 'GET', link);
    assert.equal(code, 502);
    assert.deepEqual(body, {ok: false, error: 'youtube_unavailable'});
  }
});

test('versioned YouTube GET and POST requests share the public rate limit before fetching upstream', async t => {
  t.mock.method(Date, 'now', () => 60000);
  const warn = t.mock.method(console, 'warn', () => {});
  let calls = 0;
  const handler = createHandler({env: {VERCEL: '1', PUBLIC_API_RATE_LIMIT_ENFORCE: '1'},
    fetch: async () => { calls++; return Response.json(embed); }});
  const request = {headers: {'x-vercel-forwarded-for': '192.0.2.1'}};
  for (let i = 0; i < 120; i++) {
    const get = i % 2 === 0;
    assert.equal((await send(handler, get ? 'GET' : 'POST', get ? videoUrl : {url: videoUrl}, request)).code, 200);
  }
  const blocked = await send(handler, 'POST', {url: videoUrl}, request);
  assert.equal(blocked.code, 429);
  assert.equal(blocked.headers['Retry-After'], '60');
  assert.equal(calls, 480);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal((await send(handler, 'GET', videoUrl, {headers: {'x-vercel-forwarded-for': '192.0.2.2'}})).code, 200);
});

test('resolves a handle and combines channel profile with up to ten recent uploads', async () => {
  const html = channelPage({
    metadata: {channelMetadataRenderer: {externalId: channelId, title: 'The Garden Lab', description: 'Practical garden builds.'}},
    header: {pageHeaderRenderer: {content: {pageHeaderViewModel: {metadata: {contentMetadataViewModel: {
      metadataRows: [{metadataParts: [{text: {content: '@gardenlab'}}, {text: {content: '45K subscribers'}}]}],
    }}}}}},
  });
  const xml = '<feed><title>Garden Lab Feed</title>' + Array.from({length: 12}, (_, index) =>
    '<entry><yt:videoId>000000000' + String(index).padStart(2, '0') + '</yt:videoId>' +
    `<title>Compost &amp; soil ${index}</title><published>2025-02-03</published><media:description>Tips &#38; projects</media:description></entry>`).join('') + '</feed>';
  const calls = [];
  const handler = createHandler({env: {}, fetch: async url => {
    calls.push(url);
    return new Response(url === origin + '/@gardenlab' ? html : xml);
  }});
  const feedUrl = origin + '/feeds/videos.xml?channel_id=' + channelId;
  const {code, body} = await send(handler, 'GET', origin + '/@gardenlab/videos');
  assert.equal(code, 200);
  assert.deepEqual(calls, [origin + '/@gardenlab', feedUrl]);
  assert.equal(body.id, channelId);
  assert.equal(body.name, 'The Garden Lab');
  assert.equal(body.handle, '@gardenlab');
  assert.equal(body.subscriberText, '45K subscribers');
  assert.deepEqual(body.recentVideos[0], {videoId: '00000000000', title: 'Compost & soil 0', url: origin + '/watch?v=00000000000',
    publishedAt: '2025-02-03', description: 'Tips & projects'});
  assert.equal(body.recentVideos.length, 10);
  assert.deepEqual(body.themes, ['compost', 'soil']);
  assert.match(body.summary, /^Practical garden builds\. Based on the 10 latest public uploads/);
  assert.equal(parseChannelPage(`<script>{"browseId":"${channelId}"}</script>`).id, channelId);
  assert.equal(parseChannelPage(`<link rel="alternate" type="application/rss+xml" href="${feedUrl}">`).id, channelId);
});

test('keeps channel profile information on an empty feed and uses the feed alone for a direct channel ID', async () => {
  const url = origin + '/channel/' + channelId;
  const handler = createHandler({env: {}, fetch: async path => new Response(path === url
    ? channelPage({header: {c4TabbedHeaderRenderer: {title: 'Creator', channelId}}}) : '<feed></feed>')});
  const empty = await send(handler, 'GET', url);
  assert.equal(empty.code, 200);
  assert.deepEqual(empty.body.recentVideos, []);
  assert.deepEqual(empty.body.themes, []);
  assert.match(empty.body.summary, /No recent uploads/);
  const feedOnly = createHandler({env: {}, fetch: async path => path === url
    ? new Response('', {status: 404}) : new Response('<feed><title>Feed Creator</title></feed>')});
  assert.equal((await send(feedOnly, 'GET', url)).body.name, 'Feed Creator');
});

test('reads visible and accessible subscriber counts only from the requested channel header', () => {
  const contents = {otherCreator: {subtitle: {content: '99M subscribers'}}};
  for (const [part, expected] of [
    [{text: {content: '16.8M560'}, accessibilityLabel: '16.8 million subscribers, 560 videos'}, '16.8 million subscribers'],
    [{text: {content: '16.8M subscribers · 560 videos'}}, '16.8M subscribers'],
    [{text: {content: '400'}, rendererContext: {accessibilityContext: {label: '400 subscribers'}}}, '400 subscribers'],
    [{text: {content: 'Subscribers only'}, accessibilityLabel: '560 videos'}, ''],
  ]) {
    const metadata = {contentMetadataViewModel: {metadataRows: [{metadataParts: [part]}]}};
    const header = {pageHeaderRenderer: {content: {pageHeaderViewModel: {metadata}}}};
    assert.equal(parseChannelPage(channelPage({header, contents})).subscriberText, expected);
  }
});

test('legacy /c/ channel links follow redirects that stay on youtube.com only', async () => {
  const {parseYouTubeUrl} = require('../lib/pocket-bot-youtube.js');
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/c/MrBeast6000'),
    {kind: 'channel', url: 'https://www.youtube.com/c/MrBeast6000'});
  const requests = [];
  const handler = createHandler({env: {}, fetch: async url => {
    requests.push(url);
    if (url === 'https://www.youtube.com/c/MrBeast6000') {
      return new Response('', {status: 301, headers: {location: 'https://www.youtube.com/@MrBeast6000'}});
    }
    if (url === 'https://www.youtube.com/@MrBeast6000') {
      return new Response('<html>ytInitialData = {"metadata":{"channelMetadataRenderer":{"title":"MrBeast","externalId":"UCX6OQ3DkcsbYNE6H8uQQuVA"}}};</html>');
    }
    if (url.includes('feeds/videos.xml')) {
      return new Response('<feed><title>MrBeast</title></feed>');
    }
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', 'https://www.youtube.com/c/MrBeast6000');
  assert.equal(code, 200);
  assert.equal(body.name, 'MrBeast');
  assert.ok(requests.includes('https://www.youtube.com/@MrBeast6000'));
});

test('redirects to non-YouTube hosts are never followed', async () => {
  const handler = createHandler({env: {}, fetch: async url => {
    if (url === 'https://www.youtube.com/c/MrBeast6000') {
      return new Response('', {status: 301, headers: {location: 'https://evil.test/phish'}});
    }
    return new Response('', {status: 404});
  }});
  const {code} = await send(handler, 'GET', 'https://www.youtube.com/c/MrBeast6000');
  assert.equal(code, 502);
});

test('redirect hops share one deadline and stop below the minimum remaining time', async t => {
  let time = 0;
  const timeouts = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    timeouts.push(ms);
    return new AbortController().signal;
  });
  const urls = [];
  const handler = createYouTubeHandler({now: () => time, env: {}, fetchImpl: async url => {
    urls.push(url);
    time += urls.length === 1 ? 2100 : 700;
    return new Response(null, {status: 301, headers: {location: '/@Hop' + urls.length}});
  }});
  const {code} = await send(handler, 'GET', origin + '/c/Creator');
  assert.equal(code, 502);
  assert.deepEqual(urls, [origin + '/c/Creator', origin + '/@Hop1']);
  assert.deepEqual(timeouts, [3000, 900]);
});

test('blocked captions are surfaced instead of silent metadata-only reads', async () => {
  const html = page({
    videoDetails: {title: 'A video', channelId, author: 'Creator', shortDescription: 'About things.'},
    microformat: {playerMicroformatRenderer: {}},
    captions: {playerCaptionsTracklistRenderer: {captionTracks: [{baseUrl: origin + '/api/timedtext?lang=en', languageCode: 'en'}]}},
  });
  const handler = createHandler({env: {}, fetch: async url => {
    if (url === videoUrl) return new Response(html);
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('timedtext')) return new Response('rate limited', {status: 429});
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(body.transcriptExcerpt, '');
  assert.equal(body.transcriptStatus, 'blocked');
  assert.ok(body.takeaways.some(point => /would not release them|title, description and metadata only/i.test(point)),
    'takeaways must say the read is metadata-only when captions fail');
});

test('playlist URLs parse and list their videos', async () => {
  const {parseYouTubeUrl, parsePlaylistPage} = require('../lib/pocket-bot-youtube.js');
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'),
    {kind: 'playlist', id: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf', url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'});
  const initial = {metadata: {playlistMetadataRenderer: {title: 'My Mix'}},
    contents: {a: [{b: {playlistVideoRenderer: {videoId, title: {runs: [{text: 'First video'}]}, shortBylineText: {runs: [{text: 'Creator'}]}}}}]}};
  const parsed = parsePlaylistPage('<html>ytInitialData = ' + JSON.stringify(initial) + ';</html>');
  assert.equal(parsed.title, 'My Mix');
  assert.equal(parsed.videos.length, 1);
  assert.equal(parsed.videos[0].title, 'First video');
  const handler = createHandler({env: {}, fetch: async url => {
    if (url.includes('/playlist?list=')) return new Response('<html>ytInitialData = ' + JSON.stringify(initial) + ';</html>');
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
  assert.equal(code, 200);
  assert.equal(body.kind, 'playlist');
  assert.equal(body.name, 'My Mix');
  assert.equal(body.recentVideos.length, 1);
});

test('falls back to InnerTube player and Gemini native YouTube fileData when watch captions are stripped or 429-blocked', async () => {
  const seen = [];
  const handler = createHandler({env: {GEMINI_API_KEY: 'gemini-test'}, fetch: async (url, opts) => {
    seen.push(url);
    if (url === videoUrl) return new Response('<!doctype html><html><body>no captions here</body></html>');
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('/youtubei/v1/player')) {
      const payload = JSON.parse(opts.body);
      if (payload.context.client.clientName === 'IOS') return Response.json({});
      assert.equal(payload.videoId, videoId);
      assert.equal(payload.context.client.clientName, 'ANDROID');
      return Response.json({
        videoDetails: {title: 'InnerTube Title', author: 'Creator', lengthSeconds: '212'},
        captions: {playerCaptionsTracklistRenderer: {captionTracks: [{baseUrl: origin + '/api/timedtext?lang=en', languageCode: 'en'}]}},
      });
    }
    if (url.includes('/api/timedtext')) return new Response('rate limited', {status: 429});
    if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/')) {
      assert.equal(opts.headers['x-goog-api-key'], 'gemini-test');
      const payload = JSON.parse(opts.body);
      assert.deepEqual(payload.contents[0].parts[0], {fileData: {fileUri: videoUrl}});
      return Response.json({candidates: [{content: {parts: [{text: 'Spoken summary from Gemini native video read.'}]}}]});
    }
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(body.title, 'InnerTube Title');
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'gemini_video');
  assert.equal(body.transcriptExcerpt, 'Spoken summary from Gemini native video read.');
  assert.ok(seen.some(u => u.includes('/youtubei/v1/player')));
  assert.ok(seen.some(u => u.includes('generativelanguage.googleapis.com')));
});

test('retries InnerTube player captions when desktop watch captionTracks return 429', async () => {
  const seen = [];
  const desktopHtml = page({
    videoDetails: {title: 'Test Video', author: 'Creator', lengthSeconds: '212'},
    captions: {playerCaptionsTracklistRenderer: {captionTracks: [{baseUrl: origin + '/api/timedtext?v=dQw4w9WgXcQ&lang=en', languageCode: 'en'}]}},
  });
  const handler = createHandler({env: {}, fetch: async (url, opts) => {
    seen.push(url);
    if (url === videoUrl) return new Response(desktopHtml);
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('/api/timedtext?v=dQw4w9WgXcQ&lang=en') && !url.includes('source=innertube')) {
      return new Response('rate limited', {status: 429});
    }
    if (url.includes('/youtubei/v1/player')) {
      return Response.json({
        videoDetails: {title: 'Test Video', author: 'Creator', lengthSeconds: '212'},
        captions: {playerCaptionsTracklistRenderer: {captionTracks: [{baseUrl: origin + '/api/timedtext?v=dQw4w9WgXcQ&lang=en&source=innertube', languageCode: 'en'}]}},
      });
    }
    if (url.includes('source=innertube')) {
      assert.match(opts.headers['User-Agent'] || '', /com\.google\.android\.youtube/);
      return Response.json({events: [{segs: [{utf8: 'InnerTube rescued caption line after desktop 429.'}]}]});
    }
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'captions');
  assert.equal(body.transcriptExcerpt, 'InnerTube rescued caption line after desktop 429.');
  assert.ok(seen.some(u => u.includes('/youtubei/v1/player')));
});

test('still tries InnerTube when desktop watch returns 429 and oEmbed returns 200', async () => {
  const handler = createHandler({env: {}, fetch: async url => {
    if (url === videoUrl) return new Response('rate limited', {status: 429});
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('/youtubei/v1/player')) {
      return Response.json({
        videoDetails: {title: 'Rescued After Watch 429', author: 'Creator', lengthSeconds: '90'},
        captions: {playerCaptionsTracklistRenderer: {captionTracks: [{baseUrl: origin + '/api/timedtext?v=dQw4w9WgXcQ&lang=en&from=it', languageCode: 'en'}]}},
      });
    }
    if (url.includes('from=it')) return Response.json({events: [{segs: [{utf8: 'InnerTube worked after watch 429.'}]}]});
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'captions');
  assert.equal(body.transcriptExcerpt, 'InnerTube worked after watch 429.');
});

test('tries InnerTube and Gemini even when both desktop watch and oEmbed return 429', async () => {
  const handler = createHandler({env: {GEMINI_API_KEY: 'test-key'}, fetch: async url => {
    if (url === videoUrl || url.startsWith(origin + '/oembed?')) return new Response('rate limited', {status: 429});
    if (url.includes('/youtubei/v1/player')) return new Response('rate limited', {status: 429});
    if (url.includes('generativelanguage.googleapis.com')) {
      return Response.json({candidates: [{content: {parts: [{text: 'Spoken summary directly from Gemini video.'}]}}]});
    }
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'gemini_video');
  assert.equal(body.transcriptExcerpt, 'Spoken summary directly from Gemini video.');
  assert.ok(body.takeaways.some(line => line.startsWith('From the video: “')));
  assert.ok(!body.takeaways.some(line => line.startsWith('From the captions:')));
});

test('tries IOS InnerTube client when ANDROID returns a title without captions', async () => {
  const clients = [];
  const handler = createHandler({env: {}, fetch: async (url, opts) => {
    if (url === videoUrl) return new Response('rate limited', {status: 429});
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('/youtubei/v1/player')) {
      const payload = JSON.parse(opts.body);
      clients.push(payload.context.client.clientName);
      if (payload.context.client.clientName === 'ANDROID') {
        return Response.json({videoDetails: {title: 'Android No Captions', author: 'Creator'}});
      }
      return Response.json({
        videoDetails: {title: 'IOS With Captions', author: 'Creator'},
        captions: {playerCaptionsTracklistRenderer: {captionTracks: [{baseUrl: origin + '/api/timedtext?v=dQw4w9WgXcQ&lang=en&from=ios', languageCode: 'en'}]}},
      });
    }
    if (url.includes('from=ios')) return Response.json({events: [{segs: [{utf8: 'IOS client delivered captions.'}]}]});
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.deepEqual(clients, ['ANDROID', 'IOS']);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptExcerpt, 'IOS client delivered captions.');
});

test('continues to next Gemini video model when first returns 400', async () => {
  const models = [];
  const handler = createHandler({env: {GEMINI_API_KEY: 'test-key'}, fetch: async url => {
    if (url === videoUrl) return new Response('<html></html>');
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('/youtubei/v1/player')) return new Response('', {status: 429});
    if (url.includes('generativelanguage.googleapis.com')) {
      models.push(url);
      if (models.length === 1) return new Response('bad request', {status: 400});
      return Response.json({candidates: [{content: {parts: [{text: 'Fallback Gemini model read the video.'}]}}]});
    }
    return new Response('', {status: 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(models.length, 2);
  assert.equal(body.transcriptSource, 'gemini_video');
  assert.equal(body.transcriptExcerpt, 'Fallback Gemini model read the video.');
});

test('tries iOS caption bodies when Android advertises tracks but timedtext is empty or blocked', async () => {
  const clients = [];
  const handler = createYouTubeHandler({env: {}, fetchImpl: async (url, opts) => {
    if (url === videoUrl) return new Response('<html></html>');
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.includes('/youtubei/v1/player')) {
      const name = JSON.parse(opts.body).context.client.clientName;
      clients.push(name);
      return Response.json({captions: {playerCaptionsTracklistRenderer: {captionTracks: [
        {baseUrl: origin + '/api/timedtext?client=' + name, languageCode: 'en'},
      ]}}});
    }
    if (url.includes('client=ANDROID')) {
      return url.includes('fmt=json3') ? Response.json({events: []}) : new Response(null, {status: 429});
    }
    if (url.includes('client=IOS')) {
      return Response.json({events: [{segs: [{utf8: 'Actual speech from the iOS caption track.'}]}]});
    }
    return new Response(null, {status: 404});
  }});
  const {body} = await send(handler, 'GET', videoUrl);
  assert.deepEqual(clients, ['ANDROID', 'IOS']);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'captions');
  assert.equal(body.transcriptExcerpt, 'Actual speech from the iOS caption track.');
});

test('fills missing iOS metadata from Android when only iOS captions work', async () => {
  const channelUrl = origin + '/@Creator';
  const handler = createYouTubeHandler({env: {}, fetchImpl: async (url, opts) => {
    if (url.includes('/youtubei/v1/player')) {
      const client = JSON.parse(opts.body).context.client.clientName;
      const player = client === 'ANDROID' ? {
        videoDetails: {title: 'Android title', author: 'Creator', channelId, shortDescription: 'Android description.',
          keywords: ['Android keyword'], lengthSeconds: '212', viewCount: '753'},
        microformat: {playerMicroformatRenderer: {ownerProfileUrl: channelUrl, publishDate: '2026-06-10'}},
      } : {videoDetails: {title: 'iOS title'}};
      return Response.json({...player, captions: {playerCaptionsTracklistRenderer: {captionTracks: [
        {baseUrl: origin + '/api/timedtext?client=' + client, languageCode: 'en'},
      ]}}});
    }
    if (url.includes('client=IOS')) return Response.json({events: [{segs: [{utf8: 'Real iOS caption line.'}]}]});
    return new Response(null, {status: url.includes('client=ANDROID') ? 429 : 404});
  }});
  const {code, body} = await send(handler, 'GET', videoUrl);
  assert.equal(code, 200);
  assert.equal(body.title, 'iOS title');
  assert.equal(body.channelName, 'Creator');
  assert.equal(body.channelId, channelId);
  assert.equal(body.channelUrl, channelUrl);
  assert.equal(body.description, 'Android description.');
  assert.deepEqual(body.keywords, ['Android keyword']);
  assert.equal(body.durationSeconds, 212);
  assert.equal(body.viewCount, 753);
  assert.equal(body.publishedAt, '2026-06-10');
  assert.equal(body.transcriptSource, 'captions');
  assert.equal(body.transcriptExcerpt, 'Real iOS caption line.');
});

test('keeps metadata-only status for inaccessible video and logs Gemini errors without the key', async t => {
  const warning = t.mock.method(console, 'warn', () => {});
  const models = [];
  const handler = createYouTubeHandler({env: {VERCEL: '1', GEMINI_API_KEY: 'test-key'}, fetchImpl: async (url, opts) => {
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (!url.startsWith('https://generativelanguage.googleapis.com/')) return new Response(null, {status: 429});
    models.push(new URL(url).pathname.split('/').pop());
    const config = JSON.parse(opts.body).generationConfig;
    assert.deepEqual(config, models.length === 1
      ? {maxOutputTokens: 512, thinkingConfig: {thinkingLevel: 'MINIMAL'}}
      : {maxOutputTokens: 512});
    if (models.length === 1) return Response.json({error: {message: 'Rejected test-key'}}, {status: 403});
    if (models.length === 2) return Response.json({candidates: [{content: {parts: [{text: 'VIDEO_UNAVAILABLE'}]}}]});
    return Response.json({candidates: []});
  }});
  const {body} = await send(handler, 'GET', videoUrl);
  assert.deepEqual(models, [
    'gemini-3.1-flash-lite:generateContent', 'gemini-2.5-flash:generateContent', 'gemini-2.5-flash-lite:generateContent',
  ]);
  assert.equal(body.transcriptStatus, 'none');
  assert.equal(body.transcriptExcerpt, '');
  assert.equal(body.transcriptSource, undefined);
  assert.deepEqual(warning.mock.calls[0].arguments, ['pocket_bot_youtube_gemini', {
    model: 'gemini-3.1-flash-lite', status: 403, message: 'Rejected [redacted]',
  }]);
  assert.equal(warning.mock.calls[1].arguments[1].reason, 'video_unavailable');
  assert.equal(warning.mock.calls[2].arguments[1].reason, 'empty_output');
});

for (const [text, finishReason, reason] of [
  ['VIDEO_UNAVAILABLE.', 'STOP', 'video_unavailable'],
  ['video_unavailable!', 'STOP', 'video_unavailable'],
  ['**VIDEO_UNAVAILABLE.**', 'STOP', 'video_unavailable'],
  ['`VIDEO_UNAVAILABLE`', 'STOP', 'video_unavailable'],
  ['The speaker begins by explaining', 'MAX_TOKENS', 'incomplete_output'],
]) {
  test(`does not return Gemini output "${text}" with finish reason ${finishReason} as a transcript`, async t => {
    const warning = t.mock.method(console, 'warn', () => {});
    const handler = createYouTubeHandler({env: {VERCEL: '1', GEMINI_API_KEY: 'test-key'}, fetchImpl: async url => {
      if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
      if (!url.startsWith('https://generativelanguage.googleapis.com/')) return new Response(null, {status: 429});
      return Response.json({candidates: [{finishReason, content: {parts: [{text}]}}]});
    }});
    const {body} = await send(handler, 'GET', videoUrl);
    assert.equal(body.transcriptStatus, 'none');
    assert.equal(body.transcriptSource, undefined);
    assert.equal(body.transcriptExcerpt, '');
    assert.equal(warning.mock.callCount(), 3);
    for (const {arguments: [event, details]} of warning.mock.calls) {
      assert.equal(event, 'pocket_bot_youtube_gemini');
      assert.equal(details.reason, reason);
      assert.equal(details.finishReason, finishReason);
    }
  });
}

test('keeps a complete Gemini summary that begins with the unavailable sentinel', async () => {
  const text = 'VIDEO_UNAVAILABLE is the error message the presenter explains how to fix.';
  const handler = createYouTubeHandler({env: {GEMINI_API_KEY: 'test-key'}, fetchImpl: async url => {
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (!url.startsWith('https://generativelanguage.googleapis.com/')) return new Response(null, {status: 429});
    return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text}]}}]});
  }});
  const {body} = await send(handler, 'GET', videoUrl);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'gemini_video');
  assert.equal(body.transcriptExcerpt, text);
});

test('uses the full caption budget when the requesting IP has exhausted Gemini quota', async t => {
  let time = 0;
  let geminiCalls = 0;
  let iosStartedAt;
  let slow = false;
  const timeouts = new WeakMap();
  t.mock.method(AbortSignal, 'timeout', ms => {
    const signal = new AbortController().signal;
    timeouts.set(signal, ms);
    return signal;
  });
  const player = client => ({captionTracks: [
    {baseUrl: origin + '/api/timedtext?client=' + client, languageCode: 'en'},
  ]});
  const handler = createYouTubeHandler({env: {GEMINI_API_KEY: 'test-key'}, now: () => time, fetchImpl: async (url, opts) => {
    if (url.startsWith(origin + '/oembed?')) return Response.json(embed);
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiCalls++;
      return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: 'Gemini excerpt.'}]}}]});
    }
    if (!slow) return new Response(null, {status: 404});
    const spend = ms => {
      const timeout = timeouts.get(opts.signal);
      time += Math.min(ms, timeout);
      if (ms >= timeout) throw new DOMException('timed out', 'TimeoutError');
    };
    if (url === videoUrl) {
      spend(2700);
      return new Response(page({captions: {playerCaptionsTracklistRenderer: player('WEB')}}));
    }
    if (url.includes('/youtubei/v1/player')) {
      const client = JSON.parse(opts.body).context.client.clientName;
      if (client === 'IOS') iosStartedAt = time;
      spend(client === 'IOS' ? 300 : 2700);
      return Response.json({captions: {playerCaptionsTracklistRenderer: player(client)}});
    }
    if (url.includes('client=IOS')) {
      spend(300);
      return Response.json({events: [{segs: [{utf8: 'iOS captions after twelve seconds.'}]}]});
    }
    spend(2100);
    return new Response(null, {status: 429});
  }});
  const request = {socket: {remoteAddress: '192.0.2.1'}};
  for (let i = 0; i < 6; i++) {
    assert.equal((await send(handler, 'GET', videoUrl, request)).body.transcriptSource, 'gemini_video');
  }
  slow = true;
  const {body} = await send(handler, 'GET', videoUrl, request);
  assert.equal(geminiCalls, 6);
  assert.equal(iosStartedAt, 13800);
  assert.equal(time, 14400);
  assert.equal(body.transcriptStatus, 'ok');
  assert.equal(body.transcriptSource, 'captions');
  assert.equal(body.transcriptExcerpt, 'iOS captions after twelve seconds.');
});
