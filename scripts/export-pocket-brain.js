#!/usr/bin/env node
'use strict';

const { parseArgs } = require('node:util');
const { DEFAULT_PROJECT, fetchSnapshotsFromSupabase, buildBrainBundle, queryBrainOffline, countMepRows } = require('../lib/pocket-brain-export');

const usage = 'Usage: npm run export:brain -- [--out <path>] [--limit-per-table <n>] [--verify]';
const probes = {
  rankings: 'youtube rank',
  news: 'news',
  github_ai: 'github',
  gdelt: 'gdelt events',
  world_bank: 'world bank',
  sec: 'financial results',
};

async function main() {
  const { values } = parseArgs({ options: {
    out: { type: 'string', default: 'pocket-brain.sqlite' },
    'limit-per-table': { type: 'string' },
    verify: { type: 'boolean' },
    help: { type: 'boolean' },
  } });
  if (values.help) return console.log(usage);
  if (!values.out.trim()) throw new Error('--out must not be empty');
  const limit = values['limit-per-table'];
  const limitPerTable = limit == null ? null : Number(limit);
  if (limit != null && (!/^\d+$/.test(limit) || !Number.isSafeInteger(limitPerTable) || limitPerTable <= 0)) {
    throw new Error('--limit-per-table must be a positive integer');
  }

  const managementToken = process.env.SUPABASE_ACCESS_TOKEN;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  const sourceProject = managementToken || !supabaseUrl ? DEFAULT_PROJECT : new URL(supabaseUrl).hostname.split('.')[0];
  const snapshots = await fetchSnapshotsFromSupabase({ managementToken, supabaseUrl, supabaseKey, limitPerTable });
  const summary = buildBrainBundle({ outputPath: values.out, snapshots, sourceProject });
  if (values.verify) {
    summary.offlineQueries = Object.entries(probes).map(([domain, query]) => {
      const { results, elapsedMs } = queryBrainOffline(summary.outputPath, { domain, query });
      return { domain, query, hits: results.length, elapsedMs };
    });
    summary.mepRows = countMepRows(summary.outputPath);
  }
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => { console.error(`Pocket Brain export failed: ${err.message}`); process.exitCode = 1; });
