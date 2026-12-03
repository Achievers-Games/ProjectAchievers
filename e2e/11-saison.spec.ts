import { expect } from '@playwright/test';
import { test, ready } from './helpers';
import { SEASON, SEASON_ANNOUNCEMENT_ID } from '../src/lib/season';

test.use({ seasonOpening: true });
test.skip(
  Date.now() < SEASON.startsAt.getTime() || Date.now() >= SEASON.endsAt.getTime(),
  'Annonce limitée à la saison active',
);

test('annonce les récompenses et reste fermée après consultation de la saison', async ({
  page,
}) => {
  await page.goto('/');
  const popup = page.getByRole('dialog', { name: 'Finish Them est ouverte !' });
  await expect(popup).toBeVisible();
  const rewards = popup.locator('ol > li');
  await expect(rewards).toHaveCount(3);
  await expect(rewards.nth(0)).toContainText('Premier sang');
  await expect(rewards.nth(2)).not.toContainText('un titre');
  await expect(popup.locator('.coop-reward')).toContainText('Bannière animée Finish Them');
  await popup.getByRole('link', { name: 'Découvrir la saison' }).click();
  await expect(page).toHaveURL('/saison');
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key),
      `season-opening:${SEASON_ANNOUNCEMENT_ID}:guest`,
    ),
  ).toBe('seen');
  await page.reload();
  await ready(page);
  await expect(popup).not.toBeVisible();
});

test('le titre et les aperçus tiennent dans la popup mobile et Échap mémorise sa fermeture', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/saison');
  const popup = page.getByRole('dialog', { name: 'Finish Them est ouverte !' });
  await expect(popup).toBeVisible();
  const fits = await popup.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.height <= innerHeight;
  });
  expect(fits).toBe(true);
  await page.keyboard.press('Escape');
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key),
      `season-opening:${SEASON_ANNOUNCEMENT_ID}:guest`,
    ),
  ).toBe('seen');
  await page.reload();
  await ready(page);
  await expect(popup).not.toBeVisible();
});
