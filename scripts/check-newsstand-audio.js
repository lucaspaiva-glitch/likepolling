// With Playwright and its browsers installed, start npm run dev, then:
// node scripts/check-newsstand-audio.js [base URL]
// SCREENSHOT_DIR optionally saves the phone and desktop captures while Lucas is speaking.
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, devices, firefox, webkit } = require('playwright');

const base = new URL(process.argv[2] || 'http://localhost:3000');
const screenshots = process.env.SCREENSHOT_DIR;
const bots = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];
const desktop = { viewport: { width: 1350, height: 900 } };
const profiles = [
  ['iPhone-WebKit-390', webkit, devices['iPhone 13'], 'newsstand-phone-390.png'],
  ['Android-Chromium-412', chromium, { ...devices['Pixel 7'], viewport: { width: 412, height: 839 } }],
  ['desktop-WebKit-1350', webkit, desktop],
  ['desktop-Chromium-1350', chromium, desktop, 'newsstand-desktop-1350.png'],
  ['desktop-Firefox-1350', firefox, desktop],
];

async function verify(name, engine, contextOptions, screenshot) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage(contextOptions);
    page.setDefaultTimeout(10000);
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
      return route.continue();
    });
    await page.addInitScript(() => {
      window.newsstandClips = [];
      let tapEvent;
      document.addEventListener('click', (event) => {
        if (event.isTrusted && event.target.closest('#ns-tap')) tapEvent = event;
      }, true);
      const { play } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        if (/\/intro_\w+\.mp3$/.test(this.src)) {
          const item = { clip: this, synchronous: Boolean(tapEvent?.eventPhase), advanced: false, ended: false };
          window.newsstandClips.push(item);
          this.addEventListener('timeupdate', () => { if (this.currentTime > 0) item.advanced = true; });
          this.addEventListener('ended', () => { item.ended = true; });
        }
        return play.call(this);
      };
    });
    await page.goto(base.href, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.evaluate(() => innerWidth), contextOptions.viewport.width);
    const tap = page.locator('#ns-tap');
    const press = (button) => contextOptions.hasTouch ? button.tap() : button.click();
    const pick = (bot) => page.locator(`[data-figure-pick="${bot}"]`);
    const checkState = async (playing) => {
      assert.equal(await tap.getAttribute('aria-pressed'), String(playing));
      assert.equal(await tap.locator('.featured:not([hidden]).thinking').count(), Number(playing));
    };
    const start = async (index) => {
      await press(tap);
      await page.waitForFunction((i) => window.newsstandClips[i]?.advanced, index);
      await checkState(true);
    };
    const checkStopped = async (index) => {
      await page.waitForFunction((i) => {
        const { clip } = window.newsstandClips[i];
        return clip.paused && clip.currentTime === 0 && !clip.seeking;
      }, index);
      assert.equal(await tap.getAttribute('aria-pressed'), 'false');
    };
    const durations = [];

    for (const [index, bot] of bots.entries()) {
      await press(pick(bot));
      assert.equal(await page.locator(`[data-figure="${bot}"].featured`).isVisible(), true);
      await start(index);
      const details = await page.evaluate((i) => {
        const { clip, synchronous } = window.newsstandClips[i];
        return {
          attributes: [clip instanceof HTMLAudioElement, new URL(clip.currentSrc).pathname, clip.preload, clip.hasAttribute('playsinline')],
          synchronous, duration: clip.duration,
        };
      }, index);
      assert.deepEqual(details.attributes, [true, `/assets/audio/intro_${bot}.mp3`, 'auto', true]);
      assert.equal(details.synchronous, true, `${bot} play() must be called during the trusted tap`);
      assert.ok(Number.isFinite(details.duration) && details.duration > 3, `${bot} intro must be longer than 3 seconds`);
      durations.push(`${bot} ${details.duration.toFixed(2)}s`);
      if (screenshots && screenshot && index === 0) {
        await page.locator('#newsstand').screenshot({ path: join(screenshots, screenshot) });
        await checkState(true);
      }
      await page.waitForFunction((i) => window.newsstandClips[i]?.ended, index, { timeout: 45000 });
      await checkStopped(index);
      await checkState(false);
    }

    await start(bots.length);
    await press(tap);
    await checkStopped(bots.length);
    await checkState(false);

    await start(bots.length + 1);
    await press(pick(bots[0]));
    await checkStopped(bots.length + 1);
    assert.equal(await tap.locator('[data-figure="carlos"].thinking').count(), 0);
    assert.equal(await page.evaluate(() => window.newsstandClips.every(({ clip }) => clip.paused)), true);
    return `${name}: ${durations.join(', ')}; synchronous tap, toggle, switch, rewind and ended verified`;
  } finally {
    await browser.close();
  }
}

(async () => {
  if (screenshots) mkdirSync(screenshots, { recursive: true });
  const results = await Promise.allSettled(profiles.map((profile) => verify(...profile)));
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') console.log(result.value);
    else {
      console.error(`${profiles[index][0]}:`, result.reason);
      process.exitCode = 1;
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
