import test from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_SECTIONS, mountSections, sanitizeStructuredJson } from './sections.js';

test('strips prohibited YouTube-derived metrics recursively', () => {
  const dirty = {
    source: 'likepolling.com',
    items: [
      {
        title: 'Live Track',
        views: 1200,
        views_per_hour: 50,
        views_per_day: 1200,
        like_rate: 0.12,
        earnings_usd: 99,
        avg_views_per_video: 400,
        formulas: { bad: true },
      },
    ],
  };
  const clean = sanitizeStructuredJson(dirty);
  assert.equal(clean.items[0].title, 'Live Track');
  assert.equal(clean.items[0].views, 1200);
  assert.equal('views_per_hour' in clean.items[0], false);
  assert.equal('views_per_day' in clean.items[0], false);
  assert.equal('like_rate' in clean.items[0], false);
  assert.equal('earnings_usd' in clean.items[0], false);
  assert.equal('avg_views_per_video' in clean.items[0], false);
  assert.equal('formulas' in clean.items[0], false);
});

test('includes open 12-month projections and structured Like Polling sections without /api/metrics', () => {
  const ids = LIVE_SECTIONS.map((s) => s.id);
  assert.ok(ids.includes('projections'));
  assert.ok(ids.includes('share-bars'));
  assert.ok(ids.includes('worldwide'));
  assert.ok(ids.includes('gaming'));
  assert.ok(!ids.includes('metrics'));
});

test('mountSections queries live_section and renders projection table & backtest KPIs', async (t) => {
  const makeNode = (tag) => {
    const n = {
      tag,
      className: '',
      textContent: '',
      value: '',
      children: [],
      listeners: {},
      get childElementCount() { return this.children.length; },
      append(...els) { this.children.push(...els); },
      appendChild(el) { this.children.push(el); return el; },
      remove() {},
      addEventListener(ev, fn) { this.listeners[ev] = fn; },
    };
    return n;
  };
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: makeNode },
  });
  t.after(() => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete globalThis.document;
  });

  const picker = makeNode('select');
  const content = makeNode('div');
  const calls = [];
  const ctrl = mountSections({
    picker,
    content,
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      return {
        country: 'Brazil',
        history_months: 36,
        method: 'Same-month 3-year seasonal average with empirical min/max band.',
        forecast: [
          { month: '2027-01', projected: 1450, band_min: 1200, band_max: 1700, sample_years: 3 },
        ],
        backtest: { months_tested: 12, mae: 95.4, in_band_count: 10, in_band_pct: 83.3 },
      };
    },
  });
  picker.value = 'projections';
  ctrl.ensureLoaded();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls, [['live_section', { section: 'projections', query: 'Brazil' }]]);
  assert.ok(content.children.length > 0);
});
