// With Playwright and Chromium installed, start npm run dev, then:
// node scripts/check-pocket-bot-license-input.js [base URL]
// SCREENSHOT_DIR optionally saves the activation screens before pasting.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { chromium, devices } = require('playwright');

const app = new URL('/pocket-bot/app?bot=walt', process.argv[2] || 'http://localhost:3000');
const typedKey = 'ABCD1234-EF567890-ABCD1234-EF567890';
const pastedKey = '1234ABCD-567890EF-1234ABCD-567890EF';
const iphone = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } };
const profiles = [
  ['iphone', iphone, false],
  ['android', { ...devices['Pixel 7'], viewport: { width: 412, height: 915 } }, false],
  ['desktop', { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } }, false],
  ['iphone-home-screen', iphone, true],
];

async function verify(browser, name, profile, installed) {
  const context = await browser.newContext({
    ...profile, locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block',
  });
  try {
    if (installed) await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const requests = [];
    await page.route('**/api/v1/pocket-bot/activate', route => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ status: 400, json: { ok: false, error: 'invalid' } });
    });
    assert.equal((await page.goto(app.href, { waitUntil: 'domcontentloaded' })).status(), 200);
    const key = page.locator('#licenseKey');
    const submit = page.locator('#licenseSubmit');
    await page.waitForFunction(() => !document.querySelector('#licenseGate').hidden &&
      !document.querySelector('#licenseKey').readOnly);
    if (profile.hasTouch) await key.tap();
    else await key.click();
    assert.equal(await key.evaluate(input => document.activeElement === input), true);
    assert.equal(await key.inputValue(), '');
    assert.equal(await submit.isEnabled(), installed);

    await page.keyboard.type(typedKey);
    assert.equal(await key.inputValue(), typedKey);
    if (process.env.SCREENSHOT_DIR && !installed) {
      await page.screenshot({ path: join(process.env.SCREENSHOT_DIR, `pocket-bot-${name}.png`) });
    }

    await page.evaluate(value => navigator.clipboard.writeText(value), pastedKey);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+v');
    assert.equal(await key.inputValue(), pastedKey);

    if (installed) {
      await submit.click();
      await page.locator('#licenseError').waitFor();
      assert.match(await page.locator('#licenseError').textContent(), /key is invalid/);
      assert.equal(await key.isEditable(), true);
      assert.equal(await key.inputValue(), pastedKey);
      assert.equal(requests.length, 1);
      assert.equal(requests[0].license_key, pastedKey);
      assert.equal(requests[0].platform, 'ios_pwa');
    } else {
      await page.keyboard.press('Enter');
      assert.equal(await submit.isDisabled(), true);
      assert.equal(requests.length, 0);
    }
    console.log(`${name} ${profile.viewport.width}x${profile.viewport.height}: typing and pasting OK; activation ${installed ? 'enabled' : 'blocked'}`);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    for (const profile of profiles) await verify(browser, ...profile);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
