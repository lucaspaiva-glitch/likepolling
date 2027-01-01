#!/usr/bin/env node
// Saves World Bank numbers for our tracked countries in public.country_indicators, so search pages have them
// even when the World Bank API is down (it often answers 502). Free, no key. Runs weekly.
//   node scripts/worldbank-routine.js        Env: SUPABASE_URL, SUPABASE_KEY (secret)
'use strict';
const { MAIN: COUNTRIES } = require('../lib/countries');
const { WB } = require('../lib/key-stats');

async function batchedRows(fetchImpl, countries, id, pause) {
  const url = `https://api.worldbank.org/v2/country/${countries.join(';')}/indicator/${id}?format=json&per_page=${countries.length * 11}&mrv=11`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetchImpl(url, { headers: { 'User-Agent': 'LikePolling/1.0 (https://www.likepolling.com; lucaspaiva@likepolling.com)', Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    const json = response?.ok ? await response.json().catch(() => null) : null;
    if (json && Array.isArray(json[1])) {
      return json[1].filter((r) => r.value != null).map((r) => ({
        country_code: r.country?.id,
        year: Number(r.date),
        value: r.value,
      })).filter((r) => r.country_code && Number.isFinite(r.year));
    }
    if (!attempt) await pause(500);
  }
  return [];
}

async function run(env = process.env, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const log = deps.log || console.log;
  const pause = deps.pause || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const base = `${env.SUPABASE_URL.trim().replace(/\/$/, '')}/rest/v1`;
  const key = env.SUPABASE_KEY.trim();
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const savedAt = new Date((deps.now || Date.now)()).toISOString();
  const countries = deps.countries || COUNTRIES;
  const rowsByCountry = new Map(countries.map((cc) => [cc, []]));
  for (const [id] of WB) {
    for (const row of await batchedRows(fetchImpl, countries, id, pause)) {
      rowsByCountry.get(row.country_code)?.push({ ...row, indicator: id, saved_at: savedAt });
    }
  }
  const done = [];
  const failed = [];
  for (const [cc, rows] of rowsByCountry) {
    if (!rows.length) {
      failed.push(cc);
      log(`${cc}: not refreshed (no observations returned)`);
      continue;
    }
    const signal = AbortSignal.timeout(8000);
    try {
      const save = await fetchImpl(`${base}/country_indicators?on_conflict=country_code,indicator,year`, { method: 'POST', headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows), signal });
      if (save.ok) {
        done.push(cc);
        log(`${cc}: saved_at=${savedAt}; newest observation year=${Math.max(...rows.map(({ year }) => year))}; rows=${rows.length}`);
        continue;
      }
      log(`${cc}: save failed (${save.status})`);
    } catch {
      log(`${cc}: save failed (${signal.aborted ? 'timeout' : 'request error'})`);
    }
    failed.push(cc);
  }
  log(`World Bank numbers saved for ${done.length} countries; failed: ${failed.join(', ') || 'none'}.`);
  // Saved rows stay until the next good run, so the job fails only when nothing at all was saved.
  if (!done.length) throw new Error('World Bank answered for no country.');
  return { done, failed };
}

if (require.main === module) run().catch((err) => { console.error(err.message); process.exit(1); });

module.exports = { run };
