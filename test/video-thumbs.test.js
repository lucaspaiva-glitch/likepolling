const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const asset = (name) => fs.readFileSync(path.join(__dirname, '../assets', name), 'utf8');

test('caption mode fits the player to the frame without the crop used for silent previews', () => {
  const style = {};
  vm.runInNewContext(asset('video-thumbs.js'), {
    window: {},
    document: { createElement: () => style, head: { appendChild() {} } },
    matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
  });
  const rules = style.textContent.match(/\.lp-prev\.cc\s*\{([^}]+)\}/)[1];
  const scale = Number(rules.match(/transform:\s*scale\(([^)]+)\)/)[1]);
  for (const [offset, size] of [['left', 'width'], ['top', 'height']]) {
    assert.equal(parseFloat(rules.match(new RegExp(`\\b${offset}:\\s*([^;]+)`))[1]), 0);
    assert.equal(parseFloat(rules.match(new RegExp(`\\b${size}:\\s*([^;]+)%`))[1]) * scale, 100);
  }
  for (const name of ['swipe.css', 'trending-widget.css', 'education-widget.css']) {
    for (const match of asset(name).matchAll(/([^{}]+)\{[^{}]+\}/g)) {
      for (const selector of match[1].split(',').filter((s) => s.includes('.lp-prev'))) {
        assert.match(selector, /\.lp-prev:not\(\.cc\)/, name);
      }
    }
  }
});
