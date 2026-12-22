import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dropSummary, followUp } from './orb-text.js';
import { exportPathLabel, formatExportSize } from './export-preview.js';

const mainSource = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('./style.css', import.meta.url), 'utf8');

test('dropSummary ends with exact Prototype 4 follow-up prompt', () => {
  const out = dropSummary([{ name: 'brazil-report.pdf', read: true, preview: 'GDP grew 2.1%.' }]);
  assert.ok(out.includes('brazil report'));
  assert.ok(out.endsWith(followUp));
  assert.equal(followUp, 'What do you wanna know about these files?');
});

test('frontend wires all 6 text-first Prototype 4 stages with zero OpenAI branding', () => {
  for (const cmd of [
    'teach',
    'scan_drop',
    'ask',
    'preview_disk_plan',
    'apply_disk_plan',
    'undo_disk_export',
    'create_output',
    'open_output',
  ]) {
    assert.ok(mainSource.includes(`'${cmd}'`), `missing invoke('${cmd}') in main.js`);
  }
  assert.ok(mainSource.includes('onDragDropEvent'));
  assert.ok(mainSource.includes('setIgnoreCursorEvents'));
  assert.ok(!mainSource.includes('shape_orb_window'));
  assert.ok(mainSource.includes('playDropSound'));
  assert.ok(!htmlSource.toLowerCase().includes('openai'));
  assert.ok(!cssSource.toLowerCase().includes('openai'));
  assert.ok(htmlSource.includes('value="pptx"'));
  assert.ok(htmlSource.includes('value="docx"'));
  assert.ok(htmlSource.includes('value="txt"'));
  assert.ok(htmlSource.includes('data-tab="live"'));
  assert.ok(cssSource.includes('pointer-events:none'));
});

test('export preview displays the actual collision-safe filename and readable total sizes', () => {
  assert.equal(exportPathLabel({
    folder: 'Audio/WAV & Stems', dest_name: 'studio-loop (2).wav', collision_renamed: true,
  }), 'Audio/WAV & Stems/studio-loop (2).wav (collision-safe)');
  assert.equal(formatExportSize(0), '0 KB');
  assert.equal(formatExportSize(1536), '1.5 KB');
  assert.equal(formatExportSize(2 * 1024 ** 2), '2 MB');
  assert.equal(formatExportSize(3 * 1024 ** 3), '3 GB');
});
