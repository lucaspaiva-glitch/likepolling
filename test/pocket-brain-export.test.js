'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readdirSync, rmSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  BRAIN_SOURCES, initBrainDb, normalizeRowToDocument, buildBrainBundle, queryBrainOffline,
  fetchSnapshotsFromSupabase, readBrainSnapshots, encodeFloat32Embedding, decodeFloat32Embedding, createVecVirtualTableSql,
} = require('../lib/pocket-brain-export');

const sqlite = process.getBuiltinModule?.('node:sqlite');
const sqliteOnly = { skip: !sqlite && 'node:sqlite is not available on this Node.js version' };
const day = '2026-12-12';
const month = '2026-12-01';
const exportedAt = '2026-12-24T00:00:00.000Z';
const article = { title: 'São Paulo technology news', link: 'https://news.example/tech', published_at: `${day}T08:00:00Z` };
const video = { country_code: 'BR', rank: 1, video_id: 'abcdefghijk', title: 'Music in São Paulo', channel_title: 'Studio Azul', fetched_at: day };
const repo = { full_name: 'test/pocket-bot', description: 'An offline assistant', url: 'https://github.com/test/pocket-bot', stars: 35 };
const rows = {
  entities: { id: 'studio-azul', name: 'Studio Azul', category: 'music', handles: { youtube: '@azul', wiki_title: 'Nested Secret' } },
  entity_metrics: { id: 1, entity_id: 'studio-azul', platform: 'youtube', metric_date: day, primary_volume: 400 },
  politics_trending: { country_code: 'BR', rank: 1, name: 'Wikipedia Canonical Person', wiki_title: 'Wikipedia Canonical Person (politician)', role: 'Brazilian Senator', headlines: 7, day },
  youtube_trending: video,
  youtube_music_chart: { ...video, genre: 'Jazz' },
  education_videos: { ...video, subject: 'Music theory' },
  fashion_videos: video,
  food_videos: video,
  marketing_videos: video,
  surfing_videos: video,
  news_world: { ...article, country_code: 'BR', title_tr: { fr: 'Actualités technologiques' } },
  news_wire: { ...article, lang: 'en', category: 'creators' },
  news_shorts: { ...video, lang: 'pt', published_at: day },
  news_archive: { ...article, section: 'world', country_code: 'BR', summary_en: 'Researchers launched a mobile laboratory' },
  news_coverage_monthly: { country_code: 'BR', month, share: 0.25 },
  brand_coverage_monthly: { brand: 'Azul', month, share: 0.12 },
  github_ai_repos_top: { ...repo, day, period: 'year' },
  github_ai_repos_weekly: { ...repo, day },
  github_ai_builders_monthly: { ...repo, country_code: 'BR', month },
  github_new_devs_weekly: { country_code: 'BR', day, accounts: 57 },
  gdelt_country_daily: { country_code: 'BR', day, root_code: '01', events: 15, articles: 23 },
  gdelt_pairs_daily: { actor1_cc: 'BR', actor2_cc: 'US', day, events: 5, articles: 10 },
  country_indicators: { country_code: 'BR', indicator: 'SP.POP.TOTL', year: 2025, value: 212500000 },
  company_financials: { cik: 101, year: 2025, name: 'Example Corp', period_end: '2025-12-31', revenue: 999000, profit: 100000 },
};
const snapshots = Object.fromEntries(Object.entries(rows).map(([table, row]) => [table, [row]]));

function outputFile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pocket-brain-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'brain.sqlite');
}

test('compact exports preserve real structured rows and FTS while limiting only archived news and skipping vectors', sqliteOnly, (t) => {
  const source = outputFile(t), outputPath = outputFile(t);
  const archive = Array.from({ length: 1002 }, (_, index) => ({
    ...rows.news_archive, link: `https://news.example/${index}`,
    published_at: new Date(Date.UTC(2024, 0, index + 1)).toISOString(),
  }));
  buildBrainBundle({ outputPath: source, snapshots: { ...snapshots, news_archive: archive }, exportedAt });
  const summary = buildBrainBundle({ outputPath, ...readBrainSnapshots(source), compact: true });
  assert.equal(summary.tableCounts.news_archive, 1000);
  for (const [table, count] of Object.entries(summary.tableCounts)) {
    if (table !== 'news_archive') assert.equal(count, 1, table);
  }
  const { results, meta } = queryBrainOffline(outputPath, { domain: 'rankings', query: 'music' });
  assert.ok(results.some(result => result.url === 'https://www.youtube.com/watch?v=abcdefghijk'));
  assert.equal(meta.exported_at, exportedAt);
  assert.equal(meta.sqlite_vec_ready, 'false');
  const db = new sqlite.DatabaseSync(outputPath, { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) AS count FROM document_embeddings').get().count, 0);
    assert.equal(db.prepare('SELECT min(ref_date) AS day FROM snap_news_archive').get().day, '2024-01-03');
  } finally {
    db.close();
  }
});

test('normalizes all allowlisted tables with stable primary-key identities', () => {
  assert.deepEqual(Object.keys(BRAIN_SOURCES), ['rankings', 'news', 'github_ai', 'gdelt', 'world_bank', 'sec']);
  const keys = new Set();
  for (const [domain, tables] of Object.entries(BRAIN_SOURCES)) {
    for (const table of tables) {
      const doc = normalizeRowToDocument(table, rows[table]);
      assert.equal(doc.domain, domain);
      assert.equal(doc.source_table, table);
      assert.equal(doc.doc_key, normalizeRowToDocument(table, { ...rows[table], ignored: 'extra column' }).doc_key);
      assert.ok(doc.title && doc.body);
      keys.add(doc.doc_key);
    }
  }
  assert.equal(keys.size, 24);
  assert.notEqual(normalizeRowToDocument('github_ai_repos_top', rows.github_ai_repos_top).doc_key,
    normalizeRowToDocument('github_ai_repos_top', { ...rows.github_ai_repos_top, period: 'month' }).doc_key);
  assert.equal(normalizeRowToDocument('country_indicators', rows.country_indicators).ref_date, '2025');
  assert.equal(normalizeRowToDocument('news_world', rows.news_world).ref_date, day);
  assert.equal(normalizeRowToDocument('youtube_trending', video).url, 'https://www.youtube.com/watch?v=abcdefghijk');
  for (const table of ['wiki_top_daily', 'Wiki_other']) {
    assert.throws(() => normalizeRowToDocument(table, {}), /Wikipedia source excluded/);
    assert.throws(() => buildBrainBundle({ snapshots: { [table]: [] } }), /Wikipedia source excluded/);
  }
  assert.throws(() => normalizeRowToDocument('unlisted', {}), /Unsupported snapshot source/);
  assert.throws(() => normalizeRowToDocument('news_world', null), /Invalid row/);
  assert.throws(() => normalizeRowToDocument('news_world', { country_code: 'BR' }), /Invalid|invalid primary key news_world.link/);
  assert.doesNotMatch(JSON.stringify(normalizeRowToDocument('politics_trending', rows.politics_trending)), /Wikipedia|wiki_title/);
});

test('compact archive ranks fractional timestamps after the start of the same second', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const story = (id, published_at, first_seen) => ({
    ...rows.news_archive, link: `https://news.example/${id}`, published_at, first_seen,
  });
  const archive = [
    story('whole', '2026-12-27T12:00:00Z'),
    story('fraction', '2026-12-27T12:00:00.500Z'),
    story('fallback', null, '2026-12-27T12:00:00.500Z'),
    story('undated', 'invalid'),
    ...Array.from({ length: 999 }, (_, index) => story(index, '2026-12-27T12:00:01Z')),
  ];
  const summary = buildBrainBundle({ outputPath, snapshots: { news_archive: archive }, compact: true });
  assert.equal(summary.tableCounts.news_archive, 1000);
  const kept = new Set(readBrainSnapshots(outputPath).snapshots.news_archive.map(row => row.link));
  assert.equal(kept.has('https://news.example/fraction'), true);
  for (const id of ['whole', 'fallback', 'undated']) assert.equal(kept.has(`https://news.example/${id}`), false);
});

test('exports exactly one compact DB and reopens it for searches and exact queries without any network', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No network allowed'); });
  const summary = buildBrainBundle({ outputPath, snapshots, sourceProject: 'sample', exportedAt });
  assert.equal(summary.totalRows, 24);
  assert.equal(summary.documentCount, 24);
  assert.deepEqual(summary.tableCounts, Object.fromEntries(Object.keys(rows).map((table) => [table, 1])));
  assert.ok(summary.sizeBytes > 0);
  if (process.platform !== 'win32') assert.equal(statSync(outputPath).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(join(outputPath, '..')), ['brain.sqlite']);
  const { results, elapsedMs, meta } = queryBrainOffline(outputPath, { query: 'sao paulo', domain: 'news', countryCode: 'br', limit: 1 });
  assert.equal(results.length, 1);
  assert.equal(results[0].domain, 'news');
  assert.equal(results[0].country_code, 'BR');
  assert.ok(elapsedMs >= 0);
  assert.deepEqual(meta, {
    schema_version: '1', exported_at: exportedAt, source_project: 'sample', total_rows: '24', document_count: '24',
    table_counts_json: JSON.stringify(summary.tableCounts), wikipedia_excluded: 'true', cloud_inference_cost_usd: '0', sqlite_vec_ready: 'true',
  });
  const queries = [
    ['rankings', 'jazz', 'youtube_music_chart'],
    ['news', 'mobile laboratory', 'news_archive'],
    ['news', 'actualites technologiques', 'news_world'],
    ['github_ai', 'offline assistant', 'github_ai_repos_top'],
    ['gdelt', 'gdelt events', 'gdelt_pairs_daily', 'US'],
    ['world_bank', 'brazil population', 'country_indicators'],
    ['sec', 'example financial results', 'company_financials'],
  ];
  for (const [domain, query, table, countryCode] of queries) {
    assert.ok(queryBrainOffline(outputPath, { domain, query, countryCode }).results.some((r) => r.source_table === table), table);
  }
  for (const query of ['', '"*()-', 'Wikipedia Canonical Person']) assert.deepEqual(queryBrainOffline(outputPath, { query }).results, []);
  assert.deepEqual(queryBrainOffline(outputPath, { query: 'sao paulo', countryCode: 'US' }).results, []);
  assert.throws(() => queryBrainOffline(outputPath, { query: 'sao', limit: 0 }), /positive integer/);
  const db = new sqlite.DatabaseSync(outputPath, { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
    assert.equal(db.prepare('PRAGMA page_size').get().page_size, 4096);
    assert.equal(db.prepare('SELECT count(*) AS count FROM document_embeddings').get().count, 8);
    assert.equal(db.prepare("SELECT json_extract(row_json, '$.value') AS value FROM snap_country_indicators WHERE country_code = 'BR' AND ref_date = '2025'").get().value, 212500000);
    const politics = JSON.parse(db.prepare('SELECT row_json FROM snap_politics_trending').get().row_json);
    assert.deepEqual(politics, { country_code: 'BR', rank: 1, role: 'Brazilian Senator', headlines: 7, day });
    const entity = JSON.parse(db.prepare('SELECT row_json FROM snap_entities').get().row_json);
    assert.deepEqual(entity.handles, { youtube: '@azul' });
  } finally {
    db.close();
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('video charts index tiny source-backed ranking, topic, hook and momentum records with local vectors', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const gaming = {
    ...video, title: 'I Built a Lunar Base — Official Trailer', category_id: '20',
    view_count: 2400, like_count: 120, published_at: day, fetched_at: `${day}T02:00:00Z`,
    raw_video: Buffer.from('not an exportable field'), thumbnail_url: Buffer.from('not a URL'),
  };
  buildBrainBundle({ outputPath, exportedAt, snapshots: {
    youtube_trending: [gaming],
    education_videos: [{ ...rows.education_videos, views_per_hour: 120 }],
  } });
  const [doc] = queryBrainOffline(outputPath, { query: 'gaming lunar base momentum rank 1 Brazil', countryCode: 'BR' }).results;
  assert.equal(doc.title, gaming.title);
  assert.deepEqual(JSON.parse(doc.metadata_json), {
    country_code: 'BR', rank: 1, video_id: 'abcdefghijk', category_id: '20', category: 'Gaming',
    channel_title: 'Studio Azul', topics: ['Gaming', 'I Built a Lunar Base'], hook: 'I Built a Lunar Base',
    momentum: 'View momentum', views_per_hour: 1200, views_per_day: 28800, like_rate: 0.05, fetched_at: gaming.fetched_at,
  });
  assert.equal(queryBrainOffline(outputPath, { query: 'education music theory' }).results.length, 1);
  assert.equal(JSON.parse(normalizeRowToDocument('youtube_trending', video).metadata_json).views_per_hour, null);
  assert.deepEqual(readdirSync(join(outputPath, '..')), ['brain.sqlite']);
  const db = new sqlite.DatabaseSync(outputPath, { readOnly: true });
  try {
    const row = db.prepare('SELECT row_json FROM snap_youtube_trending').get();
    assert.doesNotMatch(row.row_json, /raw_video|not an exportable field|not a URL/);
    const vector = db.prepare('SELECT dims, model, embedding FROM document_embeddings WHERE doc_id = ?').get(doc.id);
    assert.equal(vector.model, 'video-token-hash-v1');
    assert.equal(vector.dims, 128);
    assert.ok(Math.abs(Math.hypot(...decodeFloat32Embedding(vector.embedding)) - 1) < 1e-6);
  } finally {
    db.close();
  }
});

test('video momentum uses the same measurement window for hourly and daily views', () => {
  const row = { ...video, view_count: 2400, published_at: day, fetched_at: `${day}T02:00:00Z` };
  const rates = (r) => {
    const { views_per_hour, views_per_day } = JSON.parse(normalizeRowToDocument('education_videos', r).metadata_json);
    return [views_per_hour, views_per_day];
  };
  assert.deepEqual(rates({ ...row, views_per_hour: 75.5 }), [75.5, 1812]);
  assert.deepEqual(rates({ ...row, views_per_hour: 0 }), [0, 0]);
  assert.deepEqual(rates(row), [1200, 28800]);
});

test('news preserves the observation time separately from the publication date', () => {
  const fetchedAt = `${day}T12:00:00Z`;
  for (const table of ['news_world', 'news_wire', 'news_shorts', 'news_archive']) {
    const observation = table === 'news_archive' ? { last_seen: fetchedAt } : { fetched_at: fetchedAt };
    const doc = normalizeRowToDocument(table, { ...rows[table], published_at: '2026-12-11', ...observation });
    assert.equal(doc.ref_date, '2026-12-11');
    assert.equal(JSON.parse(doc.metadata_json).fetched_at, fetchedAt);
  }
  assert.equal(JSON.parse(normalizeRowToDocument('news_world', rows.news_world).metadata_json).fetched_at, undefined);
});

test('offline search indexes localized summaries in title_tr.sum', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const snapshots = {
    news_world: [
      { ...rows.news_world, title_tr: { fr: 'Actualités', sum: { fr: 'Une nouvelle bibliothèque', pt: 'Um novo observatório' } } },
      { ...rows.news_world, link: 'https://news.example/other', title_tr: { fr: 'Autres actualités', sum: '' } },
    ],
  };
  buildBrainBundle({ outputPath, snapshots });
  for (const query of ['bibliotheque', 'observatorio']) {
    const { results } = queryBrainOffline(outputPath, { query, domain: 'news' });
    assert.deepEqual(results.map((r) => r.url), [rows.news_world.link]);
  }
});

test('empty export is queryable and a failed rebuild preserves it', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  assert.equal(buildBrainBundle({ outputPath, snapshots: {} }).totalRows, 0);
  assert.throws(() => buildBrainBundle({ outputPath, snapshots: { entities: [rows.entities, rows.entities] } }), /UNIQUE constraint/);
  assert.deepEqual(readdirSync(join(outputPath, '..')), ['brain.sqlite']);
  const { results, meta } = queryBrainOffline(outputPath, { query: 'news' });
  assert.deepEqual(results, []);
  assert.equal(meta.total_rows, '0');
});

test('Float32 vectors round-trip as little-endian BLOBs and vec0 DDL checks dimensions', () => {
  const vector = Float32Array.of(10, -0.125, 0.3);
  const bytes = encodeFloat32Embedding(vector);
  assert.equal(bytes.readFloatLE(0), 10);
  assert.deepEqual(decodeFloat32Embedding(Buffer.concat([Buffer.of(1), bytes]).subarray(1)), vector);
  assert.equal(createVecVirtualTableSql(3),
    'CREATE VIRTUAL TABLE IF NOT EXISTS document_embeddings_vec USING vec0(doc_id INTEGER PRIMARY KEY, embedding float[3]);');
  assert.throws(() => createVecVirtualTableSql('3]); DROP TABLE documents;'), /positive integer/);
  assert.throws(() => encodeFloat32Embedding([1]), /Float32Array/);
  assert.throws(() => decodeFloat32Embedding(Buffer.of(1)), /Float32 BLOB/);
});

test('FTS follows inserts, updates and deletes; document deletion cascades embeddings', sqliteOnly, () => {
  const db = new sqlite.DatabaseSync(':memory:');
  try {
    initBrainDb(db);
    initBrainDb(db);
    db.exec("INSERT INTO documents(doc_key, domain, source_table, title, body) VALUES ('x', 'news', 'news_world', 'old', 'old title');");
    const match = db.prepare('SELECT count(*) AS count FROM documents_fts WHERE documents_fts MATCH ?');
    assert.equal(match.get('old').count, 1);
    db.exec("UPDATE documents SET title = 'new', body = 'changed' WHERE id = 1;");
    assert.equal(match.get('old').count, 0);
    assert.equal(match.get('new').count, 1);
    const embedding = Float32Array.of(1, 2, 3);
    db.prepare('INSERT INTO document_embeddings VALUES (?, ?, ?, ?, ?)').run(1, 'offline', 3, encodeFloat32Embedding(embedding), exportedAt);
    assert.deepEqual(decodeFloat32Embedding(db.prepare('SELECT embedding FROM document_embeddings').get().embedding), embedding);
    db.exec('DELETE FROM documents WHERE id = 1;');
    assert.equal(match.get('new').count, 0);
    assert.equal(db.prepare('SELECT count(*) AS count FROM document_embeddings').get().count, 0);
  } finally {
    db.close();
  }
});

test('Management API pages only read-only allowlisted columns and stops at the requested size', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.supabase.com/v1/projects/example/database/query');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer fake');
    const { query, read_only } = JSON.parse(init.body);
    assert.equal(read_only, true);
    assert.doesNotMatch(query, /wiki_|select \*/i);
    const [, table, order, count, offset] = query.match(/^SELECT .+ FROM public\.(\w+) ORDER BY (.+) LIMIT (\d+) OFFSET (\d+)$/);
    requests.push({ table, order, count: Number(count), offset: Number(offset) });
    if (table === 'entities') {
      return Response.json(Array.from({ length: Number(count) }, (_, index) => ({ id: String(Number(offset) + index) })));
    }
    if (table === 'politics_trending') assert.doesNotMatch(query.split(' FROM ')[0], /\bname\b/);
    return Response.json([]);
  });
  const snapshots = await fetchSnapshotsFromSupabase({ managementToken: 'fake', projectRef: 'example', pageSize: 2, limitPerTable: 3 });
  assert.deepEqual(snapshots.entities, [{ id: '0' }, { id: '1' }, { id: '2' }]);
  assert.deepEqual(requests.filter((r) => r.table === 'entities'), [
    { table: 'entities', order: 'id', count: 2, offset: 0 },
    { table: 'entities', order: 'id', count: 1, offset: 2 },
  ]);
  assert.equal(Object.keys(snapshots).length, 24);
  assert.deepEqual(snapshots.news_world, []);
});

test('Supabase client uses GET and does not stop early if PostgREST caps a page', async (t) => {
  const offsets = [];
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    const url = new URL(target);
    assert.equal(url.origin, 'https://example.supabase.co');
    assert.equal(init.method, 'GET');
    assert.doesNotMatch(url.searchParams.get('select'), /wiki_/i);
    if (url.pathname.endsWith('/entities')) {
      assert.equal(url.searchParams.get('order'), 'id.asc');
      const offset = Number(url.searchParams.get('offset'));
      offsets.push(offset);
      return Response.json(offset < 2 ? [{ id: String(offset) }] : []);
    }
    return Response.json([]);
  });
  const snapshots = await fetchSnapshotsFromSupabase({ supabaseUrl: 'https://example.supabase.co', supabaseKey: 'fake', pageSize: 2 });
  assert.deepEqual(offsets, [0, 1, 2]);
  assert.deepEqual(snapshots.entities, [{ id: '0' }, { id: '1' }]);
  assert.deepEqual(snapshots.politics_trending, []);
});

test('an anonymous Supabase export warns and continues when access to news_archive is denied', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (target) => {
    const table = new URL(target).pathname.split('/').pop();
    if (table === 'news_archive') {
      return Response.json({ code: '42501', message: 'permission denied for table news_archive' }, { status: 401 });
    }
    return Response.json(table === 'company_financials' ? [rows.company_financials] : []);
  });
  const snapshots = await fetchSnapshotsFromSupabase({
    supabaseUrl: 'https://example.supabase.co', supabaseKey: 'anon', limitPerTable: 1,
  });
  assert.deepEqual(snapshots.news_archive, []);
  assert.deepEqual(snapshots.company_financials, [rows.company_financials]);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /Skipping news_archive.*denied access/);
});

test('failed reads stop the export rather than silently losing a table', async (t) => {
  await assert.rejects(fetchSnapshotsFromSupabase(), /Set SUPABASE_ACCESS_TOKEN/);
  await assert.rejects(fetchSnapshotsFromSupabase({ managementToken: 'fake', limitPerTable: 0 }), /positive integer/);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('forbidden', { status: 403 }));
  await assert.rejects(fetchSnapshotsFromSupabase({ managementToken: 'fake' }), /Supabase entities at offset 0: HTTP 403/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('CLI describes usage and rejects an invalid sample size without contacting Supabase', () => {
  const script = join(__dirname, '../scripts/export-pocket-brain.js');
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /npm run export:brain --/);
  const invalid = spawnSync(process.execPath, [script, '--limit-per-table', '0'], { encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /--limit-per-table must be a positive integer/);
});

test('MEP templates and stage-gate verdicts ship in every bundle once', sqliteOnly, () => {
  const db = new sqlite.DatabaseSync(':memory:');
  try {
    initBrainDb(db);
    initBrainDb(db);
    const fields = db.prepare('SELECT template_id, count(*) AS n FROM mep_templates GROUP BY template_id').all();
    assert.deepEqual(Object.fromEntries(fields.map((r) => [r.template_id, r.n])),
      { branded_content_brief: 5, creative_brief: 7, innovation_concept_card: 4, vbb: 7 });
    const sg3 = db.prepare("SELECT verdict FROM stage_gate_scorecards WHERE gate = 'SG3' AND ? BETWEEN min_passed AND max_passed");
    assert.deepEqual([0, 1, 2, 3].map((n) => sg3.get(n).verdict), ['REDESIGN', 'REDESIGN', 'OPTIMIZE', 'GO']);
    const sg4 = db.prepare("SELECT label, verdict FROM stage_gate_scorecards WHERE gate = 'SG4' AND trial_level = ? AND repeat_level = ?");
    assert.deepEqual([['HIGH', 'HIGH'], ['HIGH', 'LOW'], ['LOW', 'HIGH'], ['LOW', 'LOW']].map((levels) => Object.values(sg4.get(...levels))), [
      ['Launch As Is', 'GO'], ['Optimize Product', 'OPTIMIZE'], ['Optimize Comms', 'OPTIMIZE'], ['Revisit Plan', 'REDESIGN'],
    ]);
    assert.deepEqual(db.prepare("SELECT gate FROM stage_gate_scorecards WHERE verdict = 'GO' ORDER BY gate").all().map((r) => r.gate),
      ['SG1', 'SG2', 'SG3', 'SG4']);
  } finally {
    db.close();
  }
});

test('entity volume change compares days, using the last save of each day', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const metric = (id, metric_date, primary_volume) => ({ ...rows.entity_metrics, id, metric_date, primary_volume });
  buildBrainBundle({ outputPath, snapshots: {
    entities: [rows.entities],
    entity_metrics: [metric(1, '2026-12-10', 100), metric(2, day, 250), metric(3, day, 300)],
  } });
  const db = new sqlite.DatabaseSync(outputPath, { readOnly: true });
  try {
    assert.deepEqual(db.prepare('SELECT metric_date, volume, previous_date, volume_change FROM v_category_tracker_entities').all().map((r) => ({ ...r })),
      [{ metric_date: day, volume: 300, previous_date: '2026-12-10', volume_change: 200 }]);
  } finally {
    db.close();
  }
});

test('engagement rate only uses videos with both views and an engagement count', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const counts = [[100, 8, 2], [100, null, 10], [50, 0, 0], [1000, null, null], [null, 500, 500]];
  buildBrainBundle({ outputPath, snapshots: {
    youtube_trending: counts.map(([view_count, like_count, comment_count], i) =>
      ({ ...video, rank: i + 1, category_id: '10', view_count, like_count, comment_count })),
  } });
  const db = new sqlite.DatabaseSync(outputPath, { readOnly: true });
  try {
    const { videos, views, engagement_rate } = db.prepare('SELECT * FROM v_opportunity_youtube_categories').get();
    assert.deepEqual([videos, views, engagement_rate], [5, 1250, 20 / 250]);
  } finally {
    db.close();
  }
});

test('signal views compare periods deterministically and tolerate missing data', sqliteOnly, (t) => {
  const outputPath = outputFile(t);
  const earlier = '2026-11-01';
  buildBrainBundle({ outputPath, snapshots: {
    brand_coverage_monthly: [rows.brand_coverage_monthly, { brand: 'Azul', month: earlier, share: '0.10' }],
    entities: [rows.entities, { id: 'other', name: 'Other', category: 'music' }],
    entity_metrics: [
      { ...rows.entity_metrics, id: 2, primary_volume: 300 },
      { ...rows.entity_metrics, metric_date: earlier, primary_volume: 100 },
      { ...rows.entity_metrics, id: 3, entity_id: 'other', primary_volume: 100 },
    ],
    youtube_trending: [
      { ...video, category_id: '10', view_count: 75, like_count: 5, comment_count: null },
      { ...video, rank: 2, category_id: '20', view_count: 25 },
    ],
    news_coverage_monthly: [rows.news_coverage_monthly, { country_code: 'BR', month: earlier, share: 0.2 }],
    github_new_devs_weekly: [rows.github_new_devs_weekly],
    country_indicators: [rows.country_indicators, { country_code: 'US', indicator: 'NY.GDP.PCAP.CD', year: 2025, value: '80000' }],
  } });
  const db = new sqlite.DatabaseSync(outputPath, { readOnly: true });
  const all = (view) => db.prepare(`SELECT * FROM ${view}`).all().map((r) => ({ ...r }));
  try {
    const brands = all('v_category_tracker_brands');
    assert.deepEqual(brands.map((r) => [r.month, r.previous_month]), [[earlier, null], [month, earlier]]);
    assert.ok(Math.abs(brands[1].share_change - 0.02) < 1e-9);
    assert.deepEqual(all('v_category_tracker_entities').map((r) => [r.entity_id, r.volume, r.category_share, r.volume_change]),
      [['studio-azul', 300, 0.75, 200], ['other', 100, 0.25, null]]);
    assert.deepEqual(all('v_opportunity_youtube_categories').map((r) => [r.category_id, r.view_share, r.engagement_rate]),
      [['10', 0.75, 5 / 75], ['20', 0.25, null]]);
    const [br, us] = all('v_opportunity_countries');
    assert.deepEqual([br.country_code, br.news_month, br.new_developers, br.population, br.gdp_per_person],
      ['BR', month, 57, 212500000, null]);
    assert.ok(Math.abs(br.news_share_change - 0.05) < 1e-9);
    assert.deepEqual([us.country_code, us.news_share, us.gdp_per_person], ['US', null, 80000]);
  } finally {
    db.close();
  }
});
