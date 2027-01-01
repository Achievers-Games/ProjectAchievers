import { expect, type Page } from '@playwright/test';
import { closePops, ready, test } from './helpers';

const scene = (page: Page) => page.locator('dialog.booster-dialog');
const recap = (page: Page) => page.getByTestId('booster-recap');

async function start(page: Page, scenario: string) {
  await page.goto('/dev/boosters');
  await ready(page);
  await closePops(page);
  await page.getByRole('button', { name: 'Hades', exact: true }).click();
  await page.getByRole('button', { name: scenario, exact: true }).click();
  await expect(scene(page)).toHaveAttribute('data-stage', 'waiting');
}

test.describe('ouverture d’un booster', () => {
  test('s’ouvre d’un coup, puis chaque carte s’inspecte', async ({ page }) => {
    await start(page, 'Une Mythique');
    await page.getByRole('button', { name: 'Ouvrir d’un coup' }).click();
    await expect(recap(page).getByRole('listitem')).toHaveCount(5);
    // La meilleure carte passe en tête.
    const first = recap(page).getByRole('listitem').first();
    await expect(first).toContainText('Mythique');
    await first.getByRole('button').click();
    const inspection = page.locator('.inspection-dialog');
    await expect(inspection).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inspection).toHaveCount(0);
    await expect(recap(page)).toBeVisible();
    await page.getByRole('button', { name: 'Fermer' }).click();
    await expect(scene(page)).toHaveCount(0);
  });

  test('se maintient au clavier, montre une carte, puis tout le reste', async ({ page }) => {
    await start(page, 'Cinq Relief');
    await expect(page.getByRole('button', { name: 'Maintiens pour ouvrir' })).toBeFocused();
    await page.keyboard.down(' ');
    await expect(scene(page)).toHaveAttribute('data-stage', 'rising', { timeout: 10_000 });
    await page.keyboard.up(' ');
    await expect(scene(page).getByText('Touche l’écran pour la suite')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Tout ouvrir' }).click();
    await expect(recap(page).getByRole('listitem')).toHaveCount(5);
  });

  test('en mouvement réduit, arrive aussi au bout', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await start(page, 'Une Vivante');
    await page.getByRole('button', { name: 'Maintiens pour ouvrir' }).click();
    await expect
      .poll(
        async () => {
          await page.keyboard.press('Enter');
          return scene(page).getAttribute('data-stage');
        },
        { timeout: 20_000 },
      )
      .toBe('recap');
  });
});
