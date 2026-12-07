#!/usr/bin/env node
'use strict';

const fashion = require('./fashion-videos-routine');
const { onlyMain } = require('../lib/countries.js');
const CHANNELS = onlyMain(require('./surfing-channels.json'));

const SURF = /\b(?:surf(?:s|ed|ing|ers?|boards?|e|ar|ando|istas?|ear|eando)?|bodyboard(?:ing)?)\b|サーフ(?:ィン|ァー|ボード)|波乗り/iu;
const WAVE = /\b(?:waves?|barrels?|olas?|ondas?)\b/iu;
const WATER_CONTEXT = /\b(?:wave pools?|big waves?|reef breaks?|shorebreak|point breaks?|beach breaks?|swells?|marejadas?|playas?|praias?|tubos?|(?:waves?|olas?|ondas?) (?:that )?never ends?|endless waves?)\b/iu;

function includeVideo(channel, snippet) {
  if (channel.filter !== 'surf') return true;
  const { title, description, tags = [] } = snippet || {};
  return [title, description, ...tags].some((field) => {
    const text = (field || '').normalize('NFKC').replace(/https?:\/\/\S+/giu, '');
    return SURF.test(text) || (WAVE.test(text) && WATER_CONTEXT.test(text));
  });
}

const run = (env = process.env, deps = {}) =>
  fashion.run(env, { channels: CHANNELS, follows: {}, rpc: 'replace_surfing_videos', label: 'surfing', includeVideo, ...deps });

module.exports = { run, CHANNELS };

if (require.main === module) {
  run().catch((err) => {
    console.error(`Surfing videos routine failed: ${err.message}`);
    process.exit(1);
  });
}
