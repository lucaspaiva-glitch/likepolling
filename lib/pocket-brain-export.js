'use strict';

const { chmodSync, closeSync, mkdtempSync, openSync, renameSync, rmSync, statSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { performance } = require('node:perf_hooks');
const { MEP_VIEWS, initMepSchema } = require('./pocket-brain-mep');
const { CATEGORIES } = require('./share-bars');

const videoCategories = {
  youtube_trending: 'Trending', youtube_music_chart: 'Music', news_shorts: 'News Shorts',
  education_videos: 'Education', fashion_videos: 'Fashion', food_videos: 'Food',
  marketing_videos: 'Marketing', surfing_videos: 'Surfing',
};

const BRAIN_SOURCES = Object.freeze({
  rankings: Object.freeze(['entities', 'entity_metrics', 'politics_trending', 'youtube_trending', 'youtube_music_chart',
    'education_videos', 'fashion_videos', 'food_videos', 'marketing_videos', 'surfing_videos']),
  news: Object.freeze(['news_world', 'news_wire', 'news_shorts', 'news_archive', 'news_coverage_monthly', 'brand_coverage_monthly']),
  github_ai: Object.freeze(['github_ai_repos_top', 'github_ai_repos_weekly', 'github_ai_builders_monthly', 'github_new_devs_weekly']),
  gdelt: Object.freeze(['gdelt_country_daily', 'gdelt_pairs_daily']),
  world_bank: Object.freeze(['country_indicators']),
  sec: Object.freeze(['company_financials']),
});
const DEFAULT_PROJECT = 'iyhaoagslsrwtkcrxylp';
const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const indicators = {
  'NY.GDP.MKTP.CD': 'Economy size (GDP)',
  'NY.GDP.MKTP.KD.ZG': 'Economic growth (GDP growth)',
  'NY.GDP.PCAP.CD': 'GDP per person',
  'FP.CPI.TOTL.ZG': 'Inflation',
  'SL.UEM.TOTL.ZS': 'Unemployment',
  'SP.POP.TOTL': 'Population',
};
const country = (code) => /^[a-z]{2}$/i.test(code || '') ? regions.of(code.toUpperCase()) : code;
const videoUrl = (r) => r.video_id ? `https://www.youtube.com/watch?v=${encodeURIComponent(r.video_id)}` : null;
const videoColumns = 'country_code rank video_id title channel_id channel_title category_id thumbnail_url view_count like_count comment_count published_at fetched_at';
const nicheColumns = 'country_code rank video_id title channel_id channel_title thumbnail_url view_count like_count published_at fetched_at views_per_hour';
const nicheChart = (extra) => ['country_code rank', `${nicheColumns} ${extra}`, 'country_code', 'fetched_at', videoDocument];
const newsBody = (r) => {
  const translations = r.title_tr || {};
  const summaries = translations.sum && typeof translations.sum === 'object' ? Object.values(translations.sum) : [];
  return [r.title_en, r.summary_en, ...Object.values(translations), ...summaries, r.source, r.category, r.section];
};
const repoBody = (r) => [r.description, r.plain?.en?.t, r.plain?.en?.d, r.language, r.location, r.period, 'GitHub AI repositories'];
const tokens = (text) => text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || [];
const number = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null;
const videoText = (v, length = 200) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, length) : null;

function videoDocument(r, table) {
  const title = videoText(r.title);
  const hook = title?.split(/\s+[|–—-]\s+/u, 1)[0].slice(0, 100) || null;
  const category = CATEGORIES[r.category_id] || videoCategories[table];
  const topics = [...new Set([videoText(r.subject), videoText(r.genre), category, hook].filter(Boolean))];
  const views = number(r.view_count);
  const likes = number(r.like_count);
  const elapsed = (Date.parse(r.fetched_at) - Date.parse(r.published_at)) / 3600000;
  const storedHourly = number(r.views_per_hour);
  const hourly = storedHourly ?? (views != null && elapsed > 0 ? Math.round(views / Math.max(1, elapsed)) : null);
  const daily = storedHourly != null ? Math.round(storedHourly * 24)
    : views != null && elapsed > 0 ? Math.round(views * 24 / Math.max(1, elapsed)) : null;
  const likeRate = views > 0 && likes != null ? likes / views : null;
  const momentum = hourly == null ? null : 'View momentum';
  const channel = videoText(r.channel_title);
  return [title, [
    'YouTube', videoCategories[table], channel, r.lang && `Language: ${r.lang}`, `Rank ${r.rank}`,
    `Topics: ${topics.join('; ')}`, hook && `Title hook: ${hook}`,
    momentum && `${momentum}: ${hourly} views per hour; ${daily} views per day`,
    likeRate != null && `Like rate: ${(likeRate * 100).toFixed(2)}%`,
  ], videoUrl(r), {
    video_id: r.video_id, rank: r.rank, country_code: r.country_code, category_id: r.category_id, category,
    channel_title: channel, topics, hook, momentum, views_per_hour: hourly, views_per_day: daily, like_rate: likeRate,
    fetched_at: r.fetched_at,
  }];
}

const sources = {
  entities: ['id', 'id name category handles', null, null,
    (r) => [r.name, [r.id, r.category, r.handles?.youtube]]],
  entity_metrics: ['id', 'id entity_id platform metric_date primary_volume comment_volume created_at sentiment_score intelligence_note details',
    null, 'metric_date', (r) => [`${r.entity_id} ${r.platform} metrics`, [r.details?.profile?.description, r.intelligence_note, 'Audience views and comments']]],
  // The politics collector replaces name with the canonical Wikipedia title. Export the news-based metrics, not the name.
  politics_trending: ['country_code rank', 'country_code rank role headlines day saved_at', 'country_code', 'day',
    (r) => [`Trending politics in ${country(r.country_code)}: ${r.role || `rank ${r.rank}`}`, [r.role, `${r.headlines} news headlines`]]],
  youtube_trending: ['country_code rank', videoColumns, 'country_code', 'fetched_at', videoDocument],
  youtube_music_chart: ['country_code rank', `${videoColumns} genre`, 'country_code', 'fetched_at', videoDocument],
  education_videos: nicheChart('subject'),
  fashion_videos: nicheChart('channel_country'),
  food_videos: nicheChart('channel_country'),
  marketing_videos: nicheChart('channel_country'),
  surfing_videos: nicheChart('channel_country'),
  news_world: ['country_code link', 'country_code link rank title source published_at image_url fetched_at title_tr',
    'country_code', 'published_at fetched_at', (r) => [r.title, newsBody(r), r.link]],
  news_wire: ['lang link', 'lang link category title source published_at fetched_at image_url',
    null, 'published_at', (r) => [r.title, newsBody(r), r.link]],
  news_shorts: ['lang video_id', 'lang video_id rank title channel_id channel_title duration_s view_count published_at fetched_at',
    null, 'published_at', videoDocument],
  news_archive: ['section country_code link', 'section country_code link title title_en summary_en title_tr source published_at first_seen last_seen best_rank',
    'country_code', 'published_at first_seen', (r) => [r.title, newsBody(r), r.link]],
  news_coverage_monthly: ['country_code month', 'country_code month share saved_at', 'country_code', 'month',
    (r) => [`News coverage for ${country(r.country_code)}`, [`Monthly news coverage share: ${r.share}`]]],
  brand_coverage_monthly: ['brand month', 'brand month share saved_at', null, 'month',
    (r) => [`${r.brand} news coverage`, [`Monthly brand coverage share: ${r.share}`]]],
  github_ai_repos_top: ['day period full_name', 'day period rank full_name description stars language url plain', null, 'day',
    (r) => [r.full_name, repoBody(r), r.url]],
  github_ai_repos_weekly: ['day full_name', 'day rank full_name description stars language url plain', null, 'day',
    (r) => [r.full_name, repoBody(r), r.url]],
  github_ai_builders_monthly: ['month full_name', 'month rank full_name description stars url location country_code plain', 'country_code', 'month',
    (r) => [r.full_name, repoBody(r), r.url]],
  github_new_devs_weekly: ['day country_code', 'day country_code accounts', 'country_code', 'day',
    (r) => [`New GitHub developers in ${country(r.country_code)}`, [`${r.accounts} new GitHub accounts`]]],
  gdelt_country_daily: ['day country_code root_code', 'day country_code root_code events articles', 'country_code', 'day',
    (r) => [`GDELT events in ${country(r.country_code)}`, [`Event code ${r.root_code}; ${r.events} events and ${r.articles} articles`]]],
  gdelt_pairs_daily: ['day actor1_cc actor2_cc', 'day actor1_cc actor2_cc events articles', 'actor1_cc', 'day',
    (r) => [`GDELT events between ${country(r.actor1_cc)} and ${country(r.actor2_cc)}`, [`${r.events} events and ${r.articles} articles`]]],
  country_indicators: ['country_code indicator year', 'country_code indicator year value saved_at', 'country_code', 'year',
    (r) => [`${country(r.country_code)}: ${indicators[r.indicator] || r.indicator}`, [`World Bank indicator ${r.indicator}: ${r.value}`],
      r.indicator ? `https://data.worldbank.org/indicator/${encodeURIComponent(r.indicator)}` : null]],
  company_financials: ['cik year', 'cik year name period_end revenue profit updated_at', null, 'period_end',
    (r) => [`${r.name} financial results ${r.year}`, ['SEC filings', r.revenue != null && `Revenue: ${r.revenue}`, r.profit != null && `Profit: ${r.profit}`],
      `https://www.sec.gov/edgar/browse/?CIK=${encodeURIComponent(r.cik)}`]],
};

const sourceSpecs = new Map(Object.entries(BRAIN_SOURCES).flatMap(([domain, tables]) => tables.map((table) => {
  const [key, select, countryField, dateFields, toText] = sources[table];
  return [table, { domain, key: key.split(' '), columns: select.split(' '), countryField, dateFields: dateFields?.split(' '), toText }];
})));

function getSource(table) {
  if (/^wiki_/i.test(table)) throw new Error(`Wikipedia source excluded: ${table}`);
  const spec = sourceSpecs.get(table);
  if (!spec) throw new Error(`Unsupported snapshot source: ${table}`);
  return spec;
}

const wikiUrl = /^https?:\/\/(?:[^/]+\.)?(?:wikipedia|wikidata)\.org(?:[/:?#]|$)/i;

function cleanValue(value) {
  if (typeof value === 'string' && wikiUrl.test(value.trim())) return null;
  if (Array.isArray(value)) return value.map(cleanValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !/^wiki_/i.test(key))
      .map(([key, v]) => [key, cleanValue(v)]));
  }
  return value;
}

function normalizeSnapshot(table, row) {
  const spec = getSource(table);
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new TypeError(`Invalid row for ${table}`);
  const data = Object.fromEntries(spec.columns.filter((c) => Object.hasOwn(row, c)).map((c) => {
    const value = cleanValue(row[c]);
    return [c, Object.hasOwn(videoCategories, table)
      ? typeof value === 'string' ? videoText(value, 500) : typeof value === 'number' ? number(value) : null
      : value];
  }));
  return { spec, data };
}

function toDocument(table, spec, data) {
  const key = spec.key.map((col) => {
    const value = data[col];
    if (typeof value !== 'number' && (typeof value !== 'string' || !value)) {
      throw new Error(`Missing or invalid primary key ${table}.${col}`);
    }
    return value;
  });
  const countryCode = data[spec.countryField]?.trim().toUpperCase() || null;
  const date = spec.dateFields?.map((c) => data[c]).find((value) => value != null && value !== '');
  const refDate = date == null ? null : String(date).slice(0, 10);
  const [title, parts, url, extra] = spec.toText(data, table);
  const fetchedAt = spec.domain === 'news' ? data.fetched_at ?? data.last_seen : undefined;
  const label = table.replaceAll('_', ' ');
  const terms = [label, ...parts, country(countryCode), refDate]
    .filter((part) => typeof part === 'string' && part.trim()).map((part) => part.trim().replace(/\s+/g, ' '));
  return {
    doc_key: `${table}:${JSON.stringify(key)}`,
    domain: spec.domain,
    source_table: table,
    country_code: countryCode,
    ref_date: refDate,
    title: title?.trim().replace(/\s+/g, ' ') || label,
    body: [...new Set(terms)].join('\n'),
    url: url || null,
    metadata_json: JSON.stringify({
      ...Object.fromEntries(spec.key.map((c, i) => [c, key[i]])), ...extra,
      ...(fetchedAt != null && { fetched_at: fetchedAt }),
    }),
  };
}

function normalizeRowToDocument(sourceTable, row) {
  const { spec, data } = normalizeSnapshot(sourceTable, row);
  return toDocument(sourceTable, spec, data);
}

function initBrainDb(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS brain_meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_key TEXT UNIQUE NOT NULL,
      domain TEXT NOT NULL,
      source_table TEXT NOT NULL,
      country_code TEXT,
      ref_date TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      url TEXT,
      metadata_json TEXT
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
      title, body, domain, source_table, country_code,
      content='documents', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
      INSERT INTO documents_fts(rowid, title, body, domain, source_table, country_code)
      VALUES (new.id, new.title, new.body, new.domain, new.source_table, new.country_code);
    END;
    CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
      INSERT INTO documents_fts(documents_fts, rowid, title, body, domain, source_table, country_code)
      VALUES ('delete', old.id, old.title, old.body, old.domain, old.source_table, old.country_code);
    END;
    CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE ON documents BEGIN
      INSERT INTO documents_fts(documents_fts, rowid, title, body, domain, source_table, country_code)
      VALUES ('delete', old.id, old.title, old.body, old.domain, old.source_table, old.country_code);
      INSERT INTO documents_fts(rowid, title, body, domain, source_table, country_code)
      VALUES (new.id, new.title, new.body, new.domain, new.source_table, new.country_code);
    END;
    CREATE TABLE IF NOT EXISTS document_embeddings (
      doc_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
      model TEXT NOT NULL, dims INTEGER NOT NULL, embedding BLOB NOT NULL, updated_at TEXT NOT NULL
    );
  `);
  for (const [table, { countryField, dateFields }] of sourceSpecs) {
    db.exec(`CREATE TABLE IF NOT EXISTS snap_${table} (
      doc_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
      country_code TEXT,
      ref_date TEXT,
      row_json TEXT NOT NULL CHECK (json_valid(row_json))
    );`);
    if (countryField) db.exec(`CREATE INDEX IF NOT EXISTS snap_${table}_country ON snap_${table}(country_code${dateFields ? ', ref_date' : ''});`);
    if (dateFields) db.exec(`CREATE INDEX IF NOT EXISTS snap_${table}_date ON snap_${table}(ref_date);`);
  }
  initMepSchema(db);
}

function encodeFloat32Embedding(vec) {
  if (!(vec instanceof Float32Array) || !vec.length) throw new TypeError('Expected a non-empty Float32Array');
  const buf = Buffer.alloc(vec.byteLength);
  for (let i = 0; i < vec.length; i++) buf.writeFloatLE(vec[i], i * 4);
  return buf;
}

function decodeFloat32Embedding(buf) {
  if (!(buf instanceof Uint8Array) || !buf.length || buf.length % 4) throw new TypeError('Expected a non-empty Float32 BLOB');
  const bytes = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return Float32Array.from({ length: buf.length / 4 }, (_, i) => bytes.getFloat32(i * 4, true));
}

function positiveInteger(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${name} must be a positive integer`);
}

function createVecVirtualTableSql(dims) {
  positiveInteger(dims, 'dims');
  return `CREATE VIRTUAL TABLE IF NOT EXISTS document_embeddings_vec USING vec0(doc_id INTEGER PRIMARY KEY, embedding float[${dims}]);`;
}

function videoEmbedding(doc) {
  const vector = new Float32Array(128);
  for (const token of tokens(`${doc.title} ${doc.body}`.normalize('NFKC'))) {
    let hash = 2166136261;
    for (const ch of token) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
    vector[hash & 127] += hash >>> 31 ? -1 : 1;
  }
  const norm = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, (value) => value / norm);
}

const mobileArchiveLimit = 1000;

function buildBrainBundle({ outputPath, snapshots, exportedAt = new Date().toISOString(), sourceProject = DEFAULT_PROJECT, compact = false }) {
  const started = performance.now();
  if (!snapshots || typeof snapshots !== 'object' || Array.isArray(snapshots)) throw new TypeError('Expected snapshots by table');
  for (const [table, rows] of Object.entries(snapshots)) {
    getSource(table);
    if (!Array.isArray(rows)) throw new TypeError(`Expected an array of rows for ${table}`);
  }
  const { DatabaseSync } = require('node:sqlite');
  const output = resolve(outputPath);
  const tempDir = mkdtempSync(join(dirname(output), '.pocket-brain-'));
  const tempFile = join(tempDir, 'brain.sqlite');
  const tableCounts = {};
  let totalRows = 0;
  try {
    closeSync(openSync(tempFile, 'wx', 0o600));
    chmodSync(tempFile, 0o600);
    const db = new DatabaseSync(tempFile);
    try {
      db.exec('PRAGMA journal_mode = DELETE; PRAGMA page_size = 4096; PRAGMA foreign_keys = ON; BEGIN;');
      initBrainDb(db);
      const insertDoc = db.prepare(`INSERT INTO documents
        (doc_key, domain, source_table, country_code, ref_date, title, body, url, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const insertEmbedding = db.prepare('INSERT INTO document_embeddings VALUES (?, ?, ?, ?, ?)');
      for (const table of sourceSpecs.keys()) {
        let rows = snapshots[table] || [];
        if (compact && table === 'news_archive' && rows.length > mobileArchiveLimit) {
          rows = rows.map((row, index) => {
            const published = Date.parse(row.published_at);
            const observed = Date.parse(row.first_seen);
            const time = Number.isFinite(published) ? published : Number.isFinite(observed) ? observed : -Infinity;
            return { row, index, time };
          }).sort((a, b) => (b.time - a.time) || (a.index - b.index))
            .slice(0, mobileArchiveLimit).map(({ row }) => row);
        }
        const insertRow = db.prepare(`INSERT INTO snap_${table}(doc_id, country_code, ref_date, row_json) VALUES (?, ?, ?, ?)`);
        for (const row of rows) {
          const { spec, data } = normalizeSnapshot(table, row);
          const d = toDocument(table, spec, data);
          const { lastInsertRowid } = insertDoc.run(d.doc_key, d.domain, d.source_table, d.country_code, d.ref_date, d.title, d.body, d.url, d.metadata_json);
          insertRow.run(lastInsertRowid, d.country_code, d.ref_date, JSON.stringify(data));
          if (!compact && Object.hasOwn(videoCategories, table)) {
            const vector = videoEmbedding(d);
            insertEmbedding.run(lastInsertRowid, 'video-token-hash-v1', vector.length, encodeFloat32Embedding(vector), String(exportedAt));
          }
        }
        tableCounts[table] = rows.length;
        totalRows += rows.length;
      }
      const meta = {
        schema_version: '1', exported_at: String(exportedAt), source_project: sourceProject,
        total_rows: String(totalRows), document_count: String(totalRows), table_counts_json: JSON.stringify(tableCounts),
        wikipedia_excluded: 'true', cloud_inference_cost_usd: '0', sqlite_vec_ready: String(!compact),
      };
      const insertMeta = db.prepare('INSERT INTO brain_meta(key, value) VALUES (?, ?)');
      for (const [key, value] of Object.entries(meta)) insertMeta.run(key, value);
      db.exec("INSERT INTO documents_fts(documents_fts) VALUES('optimize'); COMMIT; VACUUM;");
    } finally {
      db.close();
    }
    renameSync(tempFile, output);
    chmodSync(output, 0o600);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  return { outputPath: output, sizeBytes: statSync(output).size, totalRows, documentCount: totalRows, tableCounts, elapsedMs: performance.now() - started };
}

function readBrainSnapshots(path) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM brain_meta').all().map(row => [row.key, row.value]));
    if (meta.schema_version !== '1') throw new Error('Unsupported source brain schema');
    const snapshots = Object.fromEntries([...sourceSpecs.keys()].map(table => [
      table, db.prepare(`SELECT row_json FROM snap_${table} ORDER BY doc_id`).all().map(row => JSON.parse(row.row_json)),
    ]));
    return { snapshots, sourceProject: meta.source_project, exportedAt: meta.exported_at };
  } finally {
    db.close();
  }
}

function queryBrainOffline(dbPath, { query, domain, countryCode, limit = 10 } = {}) {
  positiveInteger(limit, 'limit');
  if (query != null && typeof query !== 'string') throw new TypeError('query must be text');
  const started = performance.now();
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM brain_meta').all().map((row) => [row.key, row.value]));
    const terms = query?.match(/[\p{L}\p{N}\p{M}]+/gu) || [];
    const args = [terms.map((term) => `"${term}"`).join(' ')];
    const filters = [];
    if (domain) { filters.push('d.domain = ?'); args.push(domain); }
    if (countryCode) {
      filters.push("(d.country_code = ? OR (d.source_table = 'gdelt_pairs_daily' AND json_extract(d.metadata_json, '$.actor2_cc') = ?))");
      args.push(countryCode.toUpperCase(), countryCode.toUpperCase());
    }
    const results = terms.length ? db.prepare(`
      SELECT d.*, bm25(documents_fts, 4, 1) AS score
      FROM documents_fts JOIN documents d ON d.id = documents_fts.rowid
      WHERE documents_fts MATCH ? ${filters.length ? 'AND ' + filters.join(' AND ') : ''}
      ORDER BY score, d.id LIMIT ?
    `).all(...args, limit).map((row) => ({ ...row })) : [];
    return { results, elapsedMs: performance.now() - started, meta };
  } finally {
    db.close();
  }
}

function countMepRows(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return Object.fromEntries(['mep_templates', 'stage_gate_scorecards', ...MEP_VIEWS]
      .map((name) => [name, db.prepare(`SELECT count(*) AS count FROM ${name}`).get().count]));
  } finally {
    db.close();
  }
}

async function fetchSnapshotsFromSupabase({
  supabaseUrl, supabaseKey, managementToken, projectRef = DEFAULT_PROJECT, pageSize = 1000, limitPerTable = null,
} = {}) {
  positiveInteger(pageSize, 'pageSize');
  if (limitPerTable != null) positiveInteger(limitPerTable, 'limitPerTable');
  if (!managementToken && !(supabaseUrl && supabaseKey)) {
    throw new Error('Set SUPABASE_ACCESS_TOKEN or SUPABASE_URL and a Supabase key');
  }
  if (managementToken && !/^[a-z0-9]+$/.test(projectRef)) throw new Error('Invalid Supabase project ref');
  const db = managementToken ? null : require('@supabase/supabase-js').createClient(supabaseUrl, supabaseKey,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const snapshots = {};
  for (const [table, { key, columns }] of sourceSpecs) {
    const rows = snapshots[table] = [];
    while (limitPerTable == null || rows.length < limitPerTable) {
      const count = Math.min(pageSize, (limitPerTable ?? Infinity) - rows.length);
      let page;
      if (managementToken) {
        const query = `SELECT ${columns.join(', ')} FROM public.${table} ORDER BY ${key.join(', ')} LIMIT ${count} OFFSET ${rows.length}`;
        const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, read_only: true }),
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(`Supabase ${table} at offset ${rows.length}: HTTP ${response.status}`);
        page = await response.json();
      } else {
        let request = db.from(table).select(columns.join(','));
        for (const column of key) request = request.order(column);
        const { data, error, status } = await request.range(rows.length, rows.length + count - 1).abortSignal(AbortSignal.timeout(30000));
        if (table === 'news_archive' && (error?.code === '42501' || /^permission denied\b/i.test(error?.message || ''))) {
          console.warn('Skipping news_archive: Supabase denied access. Use a service role key or Management API token to include it.');
          rows.length = 0;
          break;
        }
        if (error) throw new Error(`Supabase ${table} at offset ${rows.length}: HTTP ${status}${error.code ? ' (' + error.code + ')' : ''}`);
        page = data;
      }
      if (!Array.isArray(page) || page.length > count) throw new Error(`Invalid Supabase page for ${table}`);
      if (!page.length) break;
      for (const row of page) rows.push(row);
    }
  }
  return snapshots;
}

module.exports = {
  BRAIN_SOURCES, DEFAULT_PROJECT, initBrainDb, normalizeRowToDocument, buildBrainBundle, queryBrainOffline, countMepRows,
  fetchSnapshotsFromSupabase, readBrainSnapshots, encodeFloat32Embedding, decodeFloat32Embedding, createVecVirtualTableSql,
};
