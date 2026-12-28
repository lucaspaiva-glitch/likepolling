'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '../finance-dashboard/lib/master-key.ts'), 'utf8');

test('Vault master key lists every Like Polling account with its handover fields', async () => {
  const { masterKeyAccounts } = await import('../finance-dashboard/lib/master-key.ts');
  const services = masterKeyAccounts.map((a) => a.service);
  for (const name of ['GitHub', 'Vercel', 'Supabase', 'Gumroad', 'Pocket Bot release signing', 'Google Cloud / Gemini', 'Devin', 'Domain registrar', 'Company email']) {
    assert.ok(services.includes(name), `${name} missing`);
  }
  assert.equal(new Set(services).size, services.length);
  for (const a of masterKeyAccounts) {
    assert.ok(['company', 'personal', 'unknown'].includes(a.owner), a.service);
    assert.ok(['Team', 'Personal', 'Not verified', 'Asset'].includes(a.type), a.service);
    assert.ok(['Ready', 'Needs doc'].includes(a.handover), a.service);
    assert.ok(a.recovery && a.recovery.length < 40, `${a.service}: recovery must be a short location label`);
    assert.ok(a.vaultVendor || a.costNote, `${a.service}: needs a Vault vendor or a cost note`);
  }
});

test('Vault master key holds no secrets, codes or email addresses', () => {
  assert.doesNotMatch(source, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, 'full email address');
  assert.doesNotMatch(source, /\b[A-Za-z0-9_\-]{24,}\b/, 'token-like string');
  assert.doesNotMatch(source, /\b(sk|pk|ghp|gho|github_pat|xox[abp]|AIza|eyJ)[A-Za-z0-9_\-]{6,}/, 'API key prefix');
  assert.doesNotMatch(source, /\b\d{6,}\b|\b[a-z0-9]{4,5}-[a-z0-9]{4,5}\b/i, 'code-like value');
});
