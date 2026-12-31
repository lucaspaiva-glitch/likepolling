const assert = require('node:assert/strict');
const test = require('node:test');
const { blankBands } = require('../scripts/check-layout.js');

test('normal section spacing and overlapping rows do not count as oversized gaps', () => {
  assert.deepEqual(blankBands(0, 650, [[420, 610], [70, 460], [15, 100]], 96), []);
});

test('measures top, interior and trailing whitespace independently', () => {
  assert.deepEqual(blankBands(0, 725, [[450, 610], [110, 320]], 96), [110, 130, 115]);
});

test('a tall section with no content is a blank band', () => {
  assert.deepEqual(blankBands(20, 520, [], 96), [500]);
});
