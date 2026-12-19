import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultName, nameError, parseName } from './pet-name.js';

test('the default and custom Unicode pet names are valid', () => {
  assert.equal(parseName(defaultName), 'Mochi');
  assert.equal(parseName('  Estrelinha 🌟  '), 'Estrelinha 🌟');
  assert.equal(parseName('🌟'.repeat(24)), '🌟'.repeat(24));
});

test('blank and overlong names are not saved', () => {
  assert.equal(parseName('  '), null);
  assert.equal(parseName('🌟'.repeat(25)), null);
});

test('invalid names get distinct inline messages', () => {
  assert.equal(nameError('  '), 'Enter a name for your bot.');
  assert.equal(nameError('🌟'.repeat(25)), 'Names can be up to 24 characters.');
  assert.equal(nameError(' 🌟' + '🌟'.repeat(23) + ' '), '');
});
