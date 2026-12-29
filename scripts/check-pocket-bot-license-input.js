// With Playwright, Chromium and WebKit installed, start npm run dev, then:
// node scripts/check-pocket-bot-license-input.js [base URL]
// SCREENSHOT_DIR optionally saves the activation screens before pasting.
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, devices, webkit } = require('playwright');

const app = new URL('/pocket-bot/app?bot=walt', process.argv[2] || 'http://localhost:3000');
const typedKey = 'ABCD1234-EF567890-ABCD1234-EF567890';
const pastedKey = '1234ABCD-567890EF-1234ABCD-567890EF';
const iphone = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } };
const profiles = [
  ['iphone', iphone, 'ios_pwa'],
  ['iphone-home-screen', iphone, 'ios_pwa', true],
  ['android', { ...devices['Pixel 7'], viewport: { width: 412, height: 915 } }, 'android'],
  ['desktop', { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } }, 'windows'],
];

async function verify(browser, name, profile, platform, installed) {
  const context = await browser.newContext({ ...profile, locale: 'en-US', serviceWorkers: 'block' });
  try {
    if (installed) await context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true });
      Object.defineProperty(window, 'indexedDB', { value: { open: () => ({}) } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const requests = [];
    await page.route('**/api/v1/pocket-bot/activate', route => {
      const request = route.request().postDataJSON();
      requests.push(request);
      if (requests.length === 1) return route.fulfill({ status: 400, json: { ok: false, error: 'invalid' } });
      return route.fulfill({ json: { ok: true, edition: request.edition, platform: request.platform, copy_number: 1 } });
    });
    assert.equal((await page.goto(app.href, { waitUntil: 'domcontentloaded' })).status(), 200);
    const key = page.locator('#licenseKey');
    const submit = page.locator('#licenseSubmit');
    const press = control => profile.hasTouch ? control.tap() : control.click();
    await press(key);
    assert.equal(await key.evaluate(input => document.activeElement === input), true);
    assert.equal(await key.inputValue(), '');
    assert.equal(await submit.isEnabled(), true);

    await page.keyboard.type(typedKey);
    assert.equal(await key.inputValue(), typedKey);
    if (process.env.SCREENSHOT_DIR && !installed) {
      await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, `pocket-bot-${name}.png`) });
    }

    await page.evaluate(value => {
      const source = document.createElement('textarea');
      source.value = value;
      source.id = 'test-clipboard-source';
      source.style.position = 'fixed';
      document.body.append(source);
      source.select();
    }, pastedKey);
    await page.keyboard.press('ControlOrMeta+c');
    await page.locator('#test-clipboard-source').evaluate(source => source.remove());
    await press(key);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+v');
    assert.equal(await key.inputValue(), pastedKey);

    await press(submit);
    await page.waitForFunction(() => /key is invalid/.test(document.querySelector('#licenseError').textContent));
    assert.equal(await key.isEditable(), true);
    assert.equal(await submit.isEnabled(), true);
    assert.equal(await key.inputValue(), pastedKey);
    await press(submit);
    await page.locator('#licenseGate').waitFor({ state: 'hidden' });
    await page.locator('#pocketWorkspace').waitFor();
    assert.equal(requests.length, 2);
    for (const request of requests) {
      assert.equal(request.license_key, pastedKey);
      assert.equal(request.platform, platform);
    }
    console.log(`${browser.browserType().name()} ${name} ${profile.viewport.width}x${profile.viewport.height}: typing, pasting and activation OK${installed ? ' (stalled IndexedDB)' : ''}`);
  } finally {
    await context.close();
  }
}

(async () => {
  const hasWebKit = existsSync(webkit.executablePath());
  if (!hasWebKit) console.log('WebKit not installed; using Chromium for the iPhone profiles');
  for (const [index, profile] of profiles.entries()) {
    const engine = index < 2 && hasWebKit ? webkit : chromium;
    const browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROME_PATH } : {});
    try { await verify(browser, ...profile); }
    finally { await browser.close(); }
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
