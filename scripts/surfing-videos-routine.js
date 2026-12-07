#!/usr/bin/env node
'use strict';

const fashion = require('./fashion-videos-routine');
const { onlyMain } = require('../lib/countries.js');
const CHANNELS = onlyMain(require('./surfing-channels.json'));

const run = (env = process.env, deps = {}) =>
  fashion.run(env, { channels: CHANNELS, follows: {}, rpc: 'replace_surfing_videos', label: 'surfing', ...deps });

module.exports = { run, CHANNELS };

if (require.main === module) {
  run().catch((err) => {
    console.error(`Surfing videos routine failed: ${err.message}`);
    process.exit(1);
  });
}
