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
    addEventListener() {},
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

test('preview captions normalize font size and retry without forcing a language track', () => {
  const source = asset('video-thumbs.js').replace('  function start(', '  window.previewCaptions = previewCaptions;\n  function start(');
  const window = {};
  const pending = new Set();
  const messages = [];
  vm.runInNewContext(source, {
    window, addEventListener() {},
    document: { createElement: () => ({}), head: { appendChild() {} } },
    matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    setTimeout: (callback) => (pending.add(callback), callback),
    clearTimeout: (callback) => pending.delete(callback),
  });
  let bounds = { width: 300, height: 533 };
  const f = {
    classList: { toggle() {} },
    getBoundingClientRect: () => bounds,
    contentWindow: { postMessage: (msg) => messages.push(JSON.parse(msg)) },
  };
  const caption = window.previewCaptions(f, { setAttribute() {} });
  const font = () => messages.filter((m) => m.args[1] === 'fontSize').at(-1).args[2];
  caption.toggle(true);
  assert.equal(messages[0].func, 'loadModule');
  assert.ok(font() > 0, 'small landscape content needs a larger font');
  caption.update({ videoContentRect: { width: 300, height: 533 } });
  assert.ok(font() < 4, 'portrait content uses a larger default');
  bounds = { width: 686, height: 386 };
  caption.size();
  assert.ok(font() < 0, 'large desktop cards need a smaller font');
  assert.ok(pending.size > 0);
  [...pending][0]();
  assert.equal(messages.filter((m) => m.func === 'loadModule').length, 2);
  assert.ok(!messages.some((m) => m.args[1] === 'track'));
  caption.toggle(false);
  assert.equal(messages.at(-1).func, 'unloadModule');
  assert.equal(pending.size, 0);
});
