import { expect, type Page } from '@playwright/test';
import { closePops, login, ready, test } from './helpers';

const shelf = (page: Page) => page.getByTestId('game-shelf');
const box = (page: Page, name: string) =>
  shelf(page).locator('[data-box]', { hasText: name }).first();

test('l’étagère n’existe que pour la modération', async ({ page, context }) => {
  const paths = ['', '/suite', '/hasard'].map((path) => `/moderation/jeux${path}`);
  const check = async (who: string, status: number) => {
    for (const path of paths)
      expect((await context.request.get(path)).status(), `${who} ${path}`).toBe(status);
  };
  await check('visiteur', 404);
  await page.goto('/auth/dev?compte=lea');
  await check('membre', 404);
  // Sa page Jeux reste celle d'avant.
  await page.goto('/jeux');
  await expect(page.locator('main a.game-card').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Afficher en liste' })).toBeVisible();
  await login(page);
  await check('modération', 200);
});

test.describe('étagère des jeux', () => {
  test('sort une boîte au survol, l’ouvre, passe à la suivante et la range', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux');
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
    await expect(page).toHaveURL(/\/moderation\/jeux$/);

    await expect(open).toHaveClass(/\bopen\b/);
    // Un appui arrivé pendant l'ouverture n'est pas perdu : la boîte suivante arrive déjà ouverte.
    await page.keyboard.press('ArrowRight');
    await expect(open).not.toHaveAttribute('aria-label', 'Hades');
    await expect(open).toHaveClass(/\bopen\b/);
    await page.keyboard.press('ArrowLeft');
    await expect(open).toHaveAttribute('aria-label', 'Hades');
    await expect(open).toHaveClass(/\bopen\b/);
    await expect(open.locator('.lid')).toHaveCSS('transform', /matrix3d\(-0\.99/);

    // Tenue, la flèche défile jusqu'au bout et montre la lettre en grand.
    const letter = open.locator('.letter');
    await expect(letter).toHaveCSS('opacity', '0');
    // Le jeu de données est si court que le défilement tient entre deux lectures de la page.
    await open.evaluate((dialog: HTMLElement) =>
      new MutationObserver(() => {
        if (dialog.classList.contains('racing')) dialog.dataset.raced = '';
      }).observe(dialog, { attributeFilter: ['class'] }),
    );
    await page.keyboard.down('ArrowRight');
    await expect(open).toHaveAttribute('data-raced');
    await expect(letter).not.toHaveText('');
    await expect(open).not.toHaveClass(/\bracing\b/);
    await page.keyboard.up('ArrowRight');
    const last = await shelf(page).locator('[data-box]').last().locator('a').textContent();
    expect(last).toContain((await open.getAttribute('aria-label'))!);
    await expect(letter).toHaveCSS('opacity', '0');

    await expect
      .poll(async () => {
        await page.keyboard.press('Escape');
        return open.count();
      })
      .toBe(0);
    // Le clavier reprend là où il en était : sur la boîte qu'on vient de ranger.
    await expect(shelf(page).locator('a:focus')).toHaveCount(1);
  });

  test('range les jeux par étages selon le tri, sans répéter une étiquette', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux');
    const floors = shelf(page).locator('[data-floor]');
    await expect(
      floors.filter({ has: page.getByRole('heading', { name: 'H', exact: true }) }),
    ).toContainText('Hades');
    await page.goto('/moderation/jeux?tri=progression');
    await expect(floors.first()).toHaveAttribute('data-floor', '100 %');
    await expect(floors.first()).toContainText('Hades');
    for (const sort of ['nom', 'progression', 'recent', 'succes', 'rarete', 'note', 'difficulte'])
      for (const order of ['asc', 'desc']) {
        await page.goto(`/moderation/jeux?tri=${sort}&ordre=${order}`);
        const labels = await floors.evaluateAll((all) =>
          all.map((floor) => floor.getAttribute('data-floor')),
        );
        expect(labels.length).toBeGreaterThan(0);
        expect(new Set(labels).size, `${sort} ${order}`).toBe(labels.length);
      }
  });

  test('ne montre que les boîtes de la plateforme choisie', async ({ page }) => {
    await login(page);
    // Hades est fini sur Steam, PlayStation et Xbox.
    for (const [filter, brand] of [
      ['STEAM', 'steam'],
      ['XBOX', 'xbox'],
    ] as const) {
      await page.goto(`/moderation/jeux?plateforme=${filter}`);
      await expect(box(page, 'Hades')).toBeVisible();
      const brands = await shelf(page)
        .locator('.spine')
        .evaluateAll((all) => all.map((side) => side.getAttribute('data-brand')));
      expect([...new Set(brands)]).toEqual([brand]);
    }
  });

  test('tire un jeu à finir, en propose un autre et range tout', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux');
    await ready(page);
    await closePops(page);
    await page.getByRole('button', { name: 'Trouve un jeu à finir' }).click();
    const open = page.locator('dialog.open');
    await expect(open.getByRole('link', { name: 'Voir la fiche' })).toBeVisible({
      timeout: 12_000,
    });
    const first = await open.getAttribute('aria-label');
    expect(first).not.toBe('Hades');
    await expect
      .poll(async () => {
        const again = open.getByRole('button', { name: 'Un autre !' });
        if (await again.isVisible()) await again.click();
        return open.count();
      })
      .toBe(0);
    await expect(open).toBeVisible({ timeout: 12_000 });
    expect(await open.getAttribute('aria-label')).not.toBe(first);
    await expect
      .poll(async () => {
        await page.keyboard.press('Escape');
        return page.locator('dialog[open]').count();
      })
      .toBe(0);
  });

  test('dit quand les filtres ne laissent rien à finir', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux?q=hades');
    await ready(page);
    await closePops(page);
    await page.getByRole('button', { name: 'Trouve un jeu à finir' }).click();
    await expect(page.getByText('Rien à finir avec ces filtres.')).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('mène à la fiche depuis la boîte ouverte au clavier', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux?q=hades');
    await ready(page);
    const link = box(page, 'Hades').getByRole('link');
    await link.focus();
    await page.keyboard.press('Enter');
    await page.locator('dialog[open].open').getByRole('link', { name: 'Voir la fiche' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hades');
  });

  test('ouvre la fiche dans un nouvel onglet avec Ctrl', async ({ page, context }) => {
    await login(page);
    await page.goto('/moderation/jeux?q=hades');
    await ready(page);
    const tab = context.waitForEvent('page');
    await box(page, 'Hades').click({ modifiers: ['ControlOrMeta'] });
    await expect(await tab).toHaveURL(/\/jeux\/hades/);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('retourne la boîte ouverte pour montrer l’illustration en grand', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux?q=hades');
    await ready(page);
    await box(page, 'Hades').click();
    const open = page.locator('dialog[open].open');
    const flip = open.getByRole('button', { name: 'Retourner la boîte' });
    const back = open.getByRole('button', { name: 'Revenir à la notice' });
    const scene = open.locator('.scene');
    /** Un glissé horizontal sur la boîte, de `share` de la largeur de l'écran. */
    const swipe = async (share: number) => {
      const { width, height } = page.viewportSize()!;
      await page.mouse.move(width / 2, height / 2);
      await page.mouse.down();
      await page.mouse.move(width / 2 + width * share, height / 2 + 10, { steps: 12 });
      // Arrêtée avant d'être lâchée : seul l'angle compte, pas l'élan.
      await page.waitForTimeout(150);
      await page.mouse.up();
    };
    // La boîte finit d'abord de s'ouvrir : un geste trop tôt ne la retourne pas.
    await expect
      .poll(async () => {
        if (!(await back.count())) await swipe(0.4);
        return back.count();
      })
      .toBe(1);
    await expect(open.locator('.outside')).toBeVisible();
    // La notice, de l'autre côté, sort de la navigation au clavier.
    await expect(open.locator('.wide')).toHaveAttribute('inert');
    // Un petit geste l'incline, puis elle revient ; le clic qui le suit ne range pas la boîte.
    await expect(scene).not.toHaveAttribute('data-grabbed');
    await page.waitForTimeout(700);
    await swipe(0.05);
    await expect(back).toHaveCount(1);
    await page.waitForTimeout(700);
    await swipe(-0.4);
    await expect(flip).toHaveCount(1);
    await expect(open.locator('.outside')).toHaveCount(0);
    // Au clavier, le bouton reste là.
    await flip.focus();
    await page.keyboard.press('Enter');
    await expect(back).toHaveCount(1);
    await page.waitForTimeout(1000);
    await page.keyboard.press('Enter');
    await expect(open.locator('.outside')).toHaveCount(0);
    await expect(open.getByRole('link', { name: 'Voir la fiche' })).toBeVisible();
  });

  test('colorie les images selon l’avancement du joueur', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux?vue=cartes&filtre=restants');
    const cards = page.locator('a.framed-card');
    await expect(cards.first()).toBeVisible();
    await expect(cards.locator('.grey').first()).toBeVisible();
    await page.goto('/moderation/jeux?vue=cartes&filtre=termines');
    await expect(cards.first()).toBeVisible();
    await expect(page.locator('a.framed-card .grey')).toHaveCount(0);
  });

  test('donne à chaque carte le cadre de sa catégorie et lance son effet au survol', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/moderation/jeux?vue=cartes&q=hades');
    await ready(page);
    await closePops(page);
    const card = page.locator('a.framed-card').first();
    await expect(card).toHaveAttribute('data-theme', 'underworld');
    const effect = card.locator('.fx canvas').first();
    await expect(effect).toHaveJSProperty('width', 0);
    await card.hover();
    await expect(card).toHaveAttribute('data-fx-on');
    await expect.poll(() => effect.evaluate((node: HTMLCanvasElement) => node.width)).not.toBe(0);
    // L'effet s'éteint et rend sa mémoire une fois la carte quittée.
    await page.mouse.move(2, 2);
    await expect(card).not.toHaveAttribute('data-fx-on');
    await expect(effect).toHaveJSProperty('width', 0);
  });

  test('ne montre la crête du cadre qu’au survol, et jamais sur une carte Relief', async ({
    page,
  }) => {
    await page.goto('/dev/cadres-cartes');
    await ready(page);
    const cards = page.locator('[data-sample="underworld"] a.framed-card');
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0).locator('.ornament')).toHaveCount(0);
    await expect(cards.nth(1).locator('.ornament')).toHaveCount(1);
    // La Mythique a aussi son pendentif.
    await expect(cards.nth(2).locator('.ornament')).toHaveCount(2);
    for (const card of [cards.nth(1), cards.nth(2)]) {
      const piece = card.locator('.crest .piece').last();
      await expect(piece).toHaveCSS('opacity', '0');
      await card.hover();
      await expect(piece).toHaveCSS('opacity', '1');
      await page.mouse.move(2, 2);
      await expect(piece).toHaveCSS('opacity', '0');
    }
  });

  test('passe des boîtes aux cartes et revient', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux');
    await ready(page);
    await expect(page.getByRole('link', { name: 'Boîtes', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await page.getByRole('link', { name: 'Cartes', exact: true }).click();
    await expect(page.locator('a.framed-card').first()).toBeVisible();
    await expect(shelf(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Boîtes', exact: true }).click();
    await expect(shelf(page)).toBeVisible();
  });
});

test.describe('étagère au doigt', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('le premier appui sort la boîte, le second l’ouvre', async ({ page }) => {
    await login(page);
    await page.goto('/moderation/jeux');
    await ready(page);
    const first = shelf(page).locator('[data-box]').first();
    await first.tap();
    await expect(first).toHaveClass(/\bout\b/);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await first.tap();
    const open = page.locator('dialog[open]');
    await expect(open.locator('.sheet').getByRole('link')).toBeVisible();
    const name = (await open.getAttribute('aria-label'))!;
    await open.getByRole('button', { name: 'Boîte suivante' }).tap();
    await expect(open).not.toHaveAttribute('aria-label', name);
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
  await login(page);
  await page.goto('/moderation/jeux?q=hades');
  await box(page, 'Hades').getByRole('link').click();
  await expect(page).toHaveURL(/\/jeux\/hades/);
  await context.close();
});
