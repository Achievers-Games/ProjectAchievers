import { expect, type Page } from '@playwright/test';
import { closePops, login, ready, test } from './helpers';

const shelf = (page: Page) => page.getByTestId('game-shelf');
const box = (page: Page, name: string) =>
  shelf(page).locator('[data-box]', { hasText: name }).first();

test.describe('étagère des jeux', () => {
  test('sort une boîte au survol, l’ouvre, passe à la suivante et la range', async ({ page }) => {
    await login(page);
    await page.goto('/jeux');
    await ready(page);
    await closePops(page);
    const hades = box(page, 'Hades');
    await hades.hover();
    await expect(hades).toHaveClass(/\bout\b/);
    await hades.click();
    const open = page.locator('dialog[open]');
    await expect(open.getByRole('heading', { name: 'Hades' })).toBeVisible();
    await expect(open.getByRole('link', { name: 'Voir la fiche' })).toHaveAttribute(
      'href',
      /\/jeux\/hades/,
    );
    await expect(page).toHaveURL(/\/jeux$/);

    await expect(open).toHaveClass(/\bopen\b/);
    await expect
      .poll(async () => {
        await page.keyboard.press('ArrowRight');
        return open.getAttribute('aria-label');
      })
      .not.toBe('Hades');

    await expect
      .poll(async () => {
        await page.keyboard.press('Escape');
        return open.count();
      })
      .toBe(0);
    // Le clavier reprend là où il en était : sur la boîte qu'on vient de ranger.
    await expect(shelf(page).locator('a:focus')).toHaveCount(1);
  });

  test('mène à la fiche depuis la boîte ouverte au clavier', async ({ page }) => {
    await page.goto('/jeux?q=hades');
    await ready(page);
    const link = box(page, 'Hades').getByRole('link');
    await link.focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog[open].open').getByRole('link', { name: 'Voir la fiche' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hades');
  });

  test('ouvre la fiche dans un nouvel onglet avec Ctrl', async ({ page, context }) => {
    await page.goto('/jeux?q=hades');
    await ready(page);
    const tab = context.waitForEvent('page');
    await box(page, 'Hades').click({ modifiers: ['ControlOrMeta'] });
    await expect(await tab).toHaveURL(/\/jeux\/hades/);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('propose l’étagère, la grille et la liste', async ({ page }) => {
    await page.goto('/jeux');
    await ready(page);
    await expect(page.getByRole('link', { name: 'Afficher en étagère' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await page.getByRole('link', { name: 'Afficher en grille' }).click();
    await expect(page.locator('a.game-card').first()).toBeVisible();
    await expect(shelf(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Afficher en étagère' }).click();
    await expect(shelf(page)).toBeVisible();
  });
});

test.describe('étagère au doigt', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('le premier appui sort la boîte, le second l’ouvre', async ({ page }) => {
    await page.goto('/jeux');
    await ready(page);
    const first = shelf(page).locator('[data-box]').first();
    await first.tap();
    await expect(first).toHaveClass(/\bout\b/);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await first.tap();
    await expect(page.locator('dialog[open] .sheet').getByRole('link')).toBeVisible();
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});

test('sans JavaScript, chaque boîte mène à sa fiche', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/jeux?q=hades');
  await box(page, 'Hades').getByRole('link').click();
  await expect(page).toHaveURL(/\/jeux\/hades/);
  await context.close();
});
