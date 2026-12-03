import { expect } from '@playwright/test';
import { test, login, ready, closePops } from './helpers';

test('les flèches restent accessibles après le défilement des rails', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/cartes', (route) =>
    route.fulfill({ contentType: 'text/event-stream', body: '' }),
  );
  await login(page);
  await ready(page);
  await closePops(page);
  const rails = page.locator('.live-rail');
  expect(await rails.count()).toBeGreaterThanOrEqual(2);
  for (const rail of await rails.all()) {
    // Assez de cartes, quelle que soit la largeur ou le contenu de la seed.
    await rail.evaluate((element) => {
      const first = element.querySelector('li');
      if (!first) throw new Error('Rail sans carte');
      for (let i = 0; i < 8; i++) element.append(first.cloneNode(true));
    });
    const container = rail.locator('..');
    const next = container.getByRole('button', { name: 'Suivant', exact: true });
    const previous = container.getByRole('button', { name: 'Précédent', exact: true });
    await next.scrollIntoViewIfNeeded();
    const before = await next.boundingBox();
    await next.click();
    await expect.poll(() => rail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    const after = await next.boundingBox();
    expect(Math.abs(after!.x - before!.x)).toBeLessThan(1);
    await expect(next).toBeInViewport();
    await previous.click();
    await expect.poll(() => rail.evaluate((element) => element.scrollLeft)).toBeLessThan(2);
  }
});
