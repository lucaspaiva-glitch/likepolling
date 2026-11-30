#!/usr/bin/env node
// Food Index, run twice a day by .github/workflows/food-videos.yml:
//   node scripts/food-videos-routine.js
// Same ranking as the Fashion Index (scripts/fashion-videos-routine.js), for the cooking
// and recipe channels in food-channels.json: uploads of the last 30 days ranked by views
// per hour, at most 2 per channel, top 10 per country. About 1 YouTube unit per channel
// plus 1 per 50 videos. Writes through the service-role RPC replace_food_videos.
// Env: YOUTUBE_API_KEY, SUPABASE_URL, SUPABASE_KEY.
'use strict';

const fashion = require('./fashion-videos-routine');
const { onlyMain } = require('../lib/countries.js');
const CHANNELS = onlyMain(require('./food-channels.json'));

const run = (env = process.env, deps = {}) =>
  fashion.run(env, { channels: CHANNELS, follows: {}, rpc: 'replace_food_videos', label: 'food', ...deps });

module.exports = { run, CHANNELS };

if (require.main === module) {
  run().catch((err) => {
    console.error(`Food videos routine failed: ${err.message}`);
    process.exit(1);
  });
}
