import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultName, parseName } from './pet-name.js';

test('the default and custom Unicode pet names are valid', () => {
  assert.equal(parseName(defaultName), 'Mochi');
  assert.equal(parseName('  Estrelinha 🌟  '), 'Estrelinha 🌟');
  assert.equal(parseName('🌟'.repeat(24)), '🌟'.repeat(24));
});

test('blank and overlong names are not saved', () => {
  assert.equal(parseName('  '), null);
  assert.equal(parseName('🌟'.repeat(25)), null);
});
