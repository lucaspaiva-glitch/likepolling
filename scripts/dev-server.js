// Local stand-in for Vercel: serves the pages and mounts /api/metrics, /api/v1, /api/llms and /api/report.
const http = require('http');
const fs = require('fs');
const path = require('path');
const metrics = require('../api/metrics');
const youtubeActive = require('../api/youtube-active');
const shareBars = require('../api/share-bars');
const v1 = require('../api/v1');
const llms = require('../api/llms');
const searchCount = require('../api/search-count');
const report = require('../api/report');
const visit = require('../api/visit');
const complaint = require('../api/complaint');
const pocketBotActivate = require('../api/pocket-bot-activate');
const pocketBotChat = require('../api/pocket-bot-chat');
const servicesData = require('../api/services-data');

const root = path.join(__dirname, '..');
const port = Number(process.env.PORT || 3000);
const pocketBotRoutes = new Set(['/pocket-bot/app', '/pocket-bot/ios', '/pocket-bot/go']);
const pocketBotRedirects = new Map([['/pocket-bot/app/', '/pocket-bot/app'], ['/pocket-bot/ios/', '/pocket-bot/ios'], ['/pocket-bot/go/', '/pocket-bot/go']]);
const pocketBotUiAsset = /^\/pocket-bot\/([a-z-]+\.(?:css|js)|(?:rooms|figures)\/[a-z-]+\.(?:webp|png))$/;
const pocketBotHeaders = require('../vercel.json').headers.find(route => route.source === '/pocket-bot/:entry(app|ios|go)').headers;

function serveMp3(req, res, file, size) {
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Accept-Ranges', 'bytes');
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  } else {
    res.setHeader('Content-Length', size);
  }
  if (req.method === 'HEAD' || !size) return res.end();
  return fs.createReadStream(file, { start, end }).pipe(res);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const v1Route = url.pathname.match(/^\/api\/v1\/(\w+|pocket-bot\/(?:issue-report|youtube))$/);
  if (v1Route) url.searchParams.set('route', v1Route[1]);
  const api = v1Route ? v1 : { '/api/metrics': metrics, '/api/metrics/youtube-active': youtubeActive, '/api/share-bars': shareBars, '/api/llms': llms, '/api/search-count': searchCount, '/api/report': report, '/api/visit': visit, '/api/complaint': complaint, '/api/v1/pocket-bot/activate': pocketBotActivate, '/api/v1/pocket-bot/chat': pocketBotChat, '/api/services-data': servicesData }[url.pathname];
  if (process.env.DEV_COUNTRY) req.headers['x-vercel-ip-country'] = process.env.DEV_COUNTRY; // try local prices, e.g. DEV_COUNTRY=BR
  if (api) {
    req.query = Object.fromEntries(url.searchParams);
    if (req.method === 'POST') { let b = ''; for await (const c of req) b += c; req.body = b; }
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); return res; };
    return api(req, res);
  }
  const redirect = pocketBotRedirects.get(url.pathname);
  if (redirect) {
    res.writeHead(308, { Location: redirect + url.search });
    return res.end();
  }
  const pocketBotApp = pocketBotRoutes.has(url.pathname);
  const page = pocketBotApp ? 'pocket-bot/ui/index.html' : { '/': 'index.html', '/index.html': 'index.html', '/privacy': 'privacy.html', '/extension': 'extension.html', '/services': 'services.html', '/support': 'support.html', '/support.html': 'support.html', '/report': 'report.html', '/terms': 'terms.html' }[url.pathname];
  if (page) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (pocketBotApp) for (const { key, value } of pocketBotHeaders) res.setHeader(key, value);
    return fs.createReadStream(path.join(root, page)).pipe(res);
  }
  const types = { '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.wav': 'audio/wav' };
  const worker = url.pathname === '/pocket-bot-sw.js';
  const uiAsset = url.pathname.match(pocketBotUiAsset);
  const appIcon = url.pathname.match(/^\/assets\/pocket-bot\/app-icons\/(carlos|arnold|alan)\.png$/);
  const file = path.join(root, uiAsset ? 'pocket-bot/ui/' + uiAsset[1] :
    appIcon ? `pocket-bot/editions/${appIcon[1]}/icon.png` : path.normalize(url.pathname));
  const assetRoot = path.join(root, uiAsset ? 'pocket-bot/ui' : appIcon ? 'pocket-bot/editions' : 'assets');
  const stat = (worker || (uiAsset || url.pathname.startsWith('/assets/')) && file.startsWith(assetRoot + path.sep)) &&
    fs.statSync(file, { throwIfNoEntry: false });
  if (stat && stat.isFile()) {
    if (path.extname(file) === '.mp3') return serveMp3(req, res, file, stat.size);
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    if (worker || url.pathname === '/pocket-bot/sw.js') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/pocket-bot/');
    }
    return fs.createReadStream(file).pipe(res);
  }
  res.statusCode = 404;
  res.end('Not found');
}).listen(port, () => console.log(`likepolling dev server on http://localhost:${port}`));
