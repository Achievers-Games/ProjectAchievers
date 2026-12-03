import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'output/avatar-integration');
await mkdir(out, { recursive: true });
const base = 'http://127.0.0.1:3108';
const browser = await chromium.launch();
const records = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 1,
    locale: 'fr-FR',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  async function ready(url) {
    const response = await page.goto(base + url, { waitUntil: 'domcontentloaded' });
    if (!response?.ok()) throw new Error(`${url}: HTTP ${response?.status()}`);
    await page.locator('.scorpion-avatar canvas').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.scorpion-avatar canvas')].every((c) => c.width > 0),
    );
    // SSR canvases have a positive default width before hydration. Wait for actual painted pixels.
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector('.scorpion-avatar canvas');
        if (!(canvas instanceof HTMLCanvasElement)) return false;
        const context = canvas.getContext('2d');
        return (
          context &&
          context.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1)
            .data[3] > 0
        );
      },
      undefined,
      { timeout: 30000 },
    );
  }
  async function geometry(label) {
    const data = await page.locator('.scorpion-avatar').evaluateAll((elements) =>
      elements.map((el) => {
        const box = el.getBoundingClientRect(),
          clip = el.querySelector('.scorpion-viewport').getBoundingClientRect(),
          canvas = el.querySelector('canvas').getBoundingClientRect(),
          allocation = el.parentElement.getBoundingClientRect();
        const rect = (r) => ({
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          right: r.right,
          bottom: r.bottom,
        });
        return {
          avatar: rect(box),
          clip: rect(clip),
          canvas: rect(canvas),
          allocation: rect(allocation),
          overflow: getComputedStyle(el.querySelector('.scorpion-viewport')).overflow,
        };
      }),
    );
    if (!data.length) throw new Error(`${label}: no animated avatars rendered`);
    for (const entry of data) {
      if (Math.abs(entry.clip.width / entry.avatar.width - 1.22) > 0.015)
        throw new Error(`${label}: wrong crop ratio`);
      if (entry.overflow !== 'hidden') throw new Error(`${label}: viewport not clipped`);
      if (
        Math.abs(entry.clip.width - entry.canvas.width) > 0.5 ||
        Math.abs(entry.clip.height - entry.canvas.height) > 0.5
      )
        throw new Error(`${label}: canvas escapes viewport`);
      if (
        entry.clip.x < entry.allocation.x - 0.6 ||
        entry.clip.y < entry.allocation.y - 0.6 ||
        entry.clip.right > entry.allocation.right + 0.6 ||
        entry.clip.bottom > entry.allocation.bottom + 0.6
      )
        throw new Error(`${label}: effect escapes its allocated layout slot`);
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`${label}: horizontal page overflow`);
    records.push({ label, avatars: data });
  }
  async function neighbors(label) {
    const collisions = await page.evaluate(() => {
      const effects = [...document.querySelectorAll('.scorpion-viewport')].map((el) =>
        el.getBoundingClientRect(),
      );
      return [
        ...document.querySelectorAll(
          '[data-neighbor],.podium-link > span.truncate,.profile-banner h1',
        ),
      ].flatMap((el) => {
        const r = el.getBoundingClientRect();
        return effects.some(
          (e) =>
            Math.min(r.right, e.right) - Math.max(r.left, e.left) > 0.5 &&
            Math.min(r.bottom, e.bottom) - Math.max(r.top, e.top) > 0.5,
        )
          ? [el.textContent?.trim()]
          : [];
      });
    });
    if (collisions.length)
      throw new Error(`${label}: overlaps neighboring text: ${collisions.join(', ')}`);
  }
  for (const [label, width, height] of [
    ['desktop', 1440, 1100],
    ['mobile', 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await ready('/dev/cadres-avatar');
    await page.waitForTimeout(2300);
    await geometry(`integration-${label}`);
    await neighbors(`integration-${label}`);
    if (label === 'mobile') {
      const avatars = page.locator('.scorpion-avatar');
      for (let i = 0; i < (await avatars.count()); i++) {
        await avatars.nth(i).scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
      }
      await page.waitForTimeout(2200);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);
    }
    await page.screenshot({ path: path.join(out, `${label}.png`), fullPage: true });
    if (label === 'desktop') {
      const rects = await page.locator('[data-neighbor]').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
        }),
      );
      await writeFile(path.join(out, 'neighbors.json'), JSON.stringify(rects, null, 2));
      await page.screenshot({ path: path.join(out, 'baseline.png'), fullPage: true });
      await page.getByRole('button', { name: 'Rejouer les captures' }).click();
      const delays = [120, 180, 220, 220, 320];
      for (let i = 0; i < delays.length; i++) {
        await page.waitForTimeout(delays[i]);
        await geometry(`capture-${i}`);
        await neighbors(`capture-${i}`);
        await page.screenshot({ path: path.join(out, `capture-${i}.png`), fullPage: true });
      }
    }
    await page.getByRole('button', { name: 'Fixe', exact: true }).click();
    if (await page.locator('.scorpion-avatar').count())
      throw new Error('Static selection still animates');
    await page.getByRole('button', { name: 'Sans cadre', exact: true }).click();
    await page.getByRole('button', { name: 'Animé', exact: true }).click();
    await page.locator('.scorpion-avatar').first().waitFor();
    await geometry(`switch-${label}`);
  }
  for (const [label, url, selector] of [
    ['profile', '/u/demo', '.profile-banner'],
    ['ranking', '/classement', '.podium'],
  ]) {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await ready(url);
    await page.waitForTimeout(2200);
    await geometry(`real-${label}`);
    await neighbors(`real-${label}`);
    await page.screenshot({ path: path.join(out, `real-${label}.png`) });
    await page.locator(selector).screenshot({ path: path.join(out, `real-${label}-detail.png`) });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.locator('.scorpion-avatar').first().waitFor();
    await page.waitForTimeout(900);
    await geometry(`real-${label}-mobile`);
    await neighbors(`real-${label}-mobile`);
    await page.screenshot({ path: path.join(out, `real-${label}-mobile.png`) });
  }
  await page.context().addCookies([{ name: 'pa_theme', value: 'light', url: base }]);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await ready('/dev/cadres-avatar');
  await page.waitForTimeout(2100);
  await geometry('light-theme');
  await neighbors('light-theme');
  await page.screenshot({ path: path.join(out, 'light.png'), fullPage: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready('/dev/cadres-avatar');
  await page.waitForTimeout(300);
  const canvas = page.locator('.scorpion-avatar canvas').first();
  const first = await canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(200);
  const last = await canvas.evaluate((c) => c.toDataURL());
  if (first !== last) throw new Error('Reduced motion still animates');
  if (errors.length) throw new Error(errors.join('\n'));
  await writeFile(path.join(out, 'geometry.json'), JSON.stringify(records, null, 2));
  console.log(
    'Verified actual site: profile, ranking/podium, 28/32/36/112 px, desktop/mobile, light/dark, no overlap, reserved margins, replay and reduced motion.',
  );
} finally {
  await browser.close();
}
