import { expect } from '@playwright/test';
import { test, login, ready } from './helpers';

test.describe('fluidité', () => {
  test('affiche le cadre de la page demandée sans attendre le serveur', async ({ page }) => {
    await page.goto('/jeux?vue=cartes');
    await ready(page);
    const card = page.locator('a.framed-card').first();
    const name = await card.locator('h3').innerText();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/__data.json*', async (route) => {
      await held;
      await route.continue();
    });
    await card.click();
    const skeleton = page.getByTestId('page-skeleton');
    await expect(skeleton).toBeVisible();
    await expect(skeleton).toContainText(name);
    await expect(page).toHaveURL(/\/jeux\?vue=cartes$/);
    answer();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
    await expect(skeleton).toHaveCount(0);
  });

  test('garde la page affichée quand seul un filtre change', async ({ page }) => {
    await page.goto('/jeux');
    await ready(page);
    await page.route('**/__data.json*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.continue();
    });
    await page.locator('main a[href*="/jeux?"]').first().click();
    await page.waitForTimeout(300);
    await expect(page.getByTestId('page-skeleton')).toHaveCount(0);
    await expect(page).toHaveURL(/\/jeux\?/);
  });

  test('dévoile les blocs en descendant et fait défiler les nombres', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await login(page);
    await ready(page);
    const pending = page.locator('[data-reveal="pending"]');
    await expect(pending.first()).toBeAttached();
    const stats = page.locator('dl .count-up');
    const total = (await stats.first().textContent()) ?? '';
    await stats.first().scrollIntoViewIfNeeded();
    await expect(stats.first()).toHaveText(total);
    await page.evaluate(async () => {
      for (let y = 0; y <= document.body.scrollHeight; y += 200) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
    });
    await expect(pending).toHaveCount(0);
    await expect(page.locator('[data-rolling]')).toHaveCount(0);
  });

  test('ne cache rien quand on préfère moins d’animations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await ready(page);
    await expect(page.locator('[data-reveal], [data-rolling]')).toHaveCount(0);
  });
});
