import { expect, type Page } from '@playwright/test';
import { closePops, login, ready, test } from './helpers';

test.describe('mobile', () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test('garde une navigation basse et aucun débordement', async ({ page }) => {
    await login(page);
    for (const path of [
      '/',
      '/jeux',
      '/communaute',
      '/jeux/hades',
      '/u/lea',
      '/compte',
      '/comparer?a=demo&b=lea',
      '/messages',
      '/amis',
      '/clan',
      '/clans',
      '/jeux/hades?avec=lea',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('navigation', { name: 'Navigation mobile' })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `débordement horizontal sur ${path}`).toBe(false);
    }
  });
});

test('les effets des cartes encadrées ne débordent pas sur téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page);
  await page.goto('/moderation/jeux?vue=cartes');
  await expect(page.locator('.framed-card canvas').first()).toBeAttached();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test.describe('relief au doigt', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  const look = (page: Page) =>
    page
      .locator('[data-card-motion]')
      .first()
      .evaluate((card) => Number(getComputedStyle(card).getPropertyValue('--look-x')));
  /** Un vrai doigt : le navigateur décide lui-même de défiler ou non. */
  async function finger(page: Page) {
    const client = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: y! }],
      });
    const slide = async (from: [number, number], to: [number, number]) => {
      for (let step = 1; step <= 8; step++)
        await send(
          'touchMove',
          from[0] + ((to[0] - from[0]) * step) / 8,
          from[1] + ((to[1] - from[1]) * step) / 8,
        );
    };
    return { send, slide };
  }

  test('maintenu, il incline la carte ; glissé, il fait défiler ; posé, il ouvre', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/moderation/jeux?vue=cartes');
    await ready(page);
    await closePops(page);
    const card = page.locator('[data-card-motion]').first();
    const box = (await card.boundingBox())!;
    const left: [number, number] = [box.x + box.width * 0.2, box.y + box.height / 2];
    const right: [number, number] = [box.x + box.width * 0.95, box.y + box.height / 2];
    const { send, slide } = await finger(page);

    await send('touchStart', ...left);
    await expect.poll(() => look(page)).toBeLessThan(-0.3);
    await slide(left, right);
    await expect.poll(() => look(page)).toBeGreaterThan(0.5);
    // Le relief tient la page en place, même si le doigt monte.
    await slide(right, [right[0], right[1] - 150]);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await send('touchEnd');
    await expect.poll(() => look(page)).toBe(0);
    await expect(page).toHaveURL(/\/moderation\/jeux\?vue=cartes/);

    await send('touchStart', ...right);
    await slide(right, [right[0], right[1] - 150]);
    await send('touchEnd');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50);
    expect(await look(page)).toBe(0);

    await card.tap();
    await expect(page).toHaveURL(/\/jeux\/[^?]+/);
  });

  test('incline la carte d’un booster sans passer à la suivante', async ({ page }) => {
    await page.goto('/dev/boosters');
    await ready(page);
    await closePops(page);
    await page.getByRole('button', { name: 'Hades', exact: true }).click();
    await page.getByRole('button', { name: 'Cinq Relief', exact: true }).click();
    const { send, slide } = await finger(page);
    const gauge = (await page
      .getByRole('button', { name: 'Maintiens pour ouvrir' })
      .boundingBox())!;
    await send('touchStart', gauge.x + gauge.width / 2, gauge.y + gauge.height / 2);
    await expect(page.locator('dialog.booster-dialog')).toHaveAttribute('data-stage', 'rising', {
      timeout: 10_000,
    });
    await send('touchEnd');
    const next = page.getByText('Touche l’écran pour la suite');
    await expect(next).toBeVisible({ timeout: 15_000 });
    const box = (await page.locator('dialog [data-card-motion]').first().boundingBox())!;
    const y = box.y + box.height / 2;
    await send('touchStart', box.x + box.width * 0.2, y);
    await page.waitForTimeout(250);
    await slide([box.x + box.width * 0.2, y], [box.x + box.width * 0.95, y]);
    await expect
      .poll(() =>
        page
          .locator('dialog [data-card-motion]')
          .first()
          .evaluate((card) => Number(getComputedStyle(card).getPropertyValue('--look-x'))),
      )
      .toBeGreaterThan(0.5);
    await send('touchEnd');
    await page.waitForTimeout(400);
    await expect(next).toBeVisible();
    await page.touchscreen.tap(box.x + box.width / 2, y);
    await expect(next).toHaveCount(0);
  });
});
