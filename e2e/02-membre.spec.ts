import pg from 'pg';
import { expect } from '@playwright/test';
import { SEASON, seasonState } from '../src/lib/season';
import { test, closePops, login, ready, dismissedSeason } from './helpers';

test.describe('membre', () => {
  test('voit son tableau de bord', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Bonjour');
    await expect(page.getByRole('tab', { name: 'Presque terminés' })).toBeVisible();
  });

  test('ne voit que ses jeux, et voit une carte arriver en direct', async ({ page }) => {
    await login(page);
    await page.goto('/jeux');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes jeux');
    await expect(page.getByText('9 jeux')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tous', exact: true })).toHaveCount(0);

    const drop = {
      user: { handle: 'lea', displayName: 'Léa', avatarUrl: null },
      game: { name: 'Celeste', slug: 'celeste', headerUrl: null, tier: 5 },
      copies: 3,
      unlockedAt: new Date().toISOString(),
    };
    await page.route('**/api/cartes', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify(drop)}\n\n`,
      }),
    );
    await page.goto('/');
    const live = page.getByRole('region', { name: /En direct/ });
    await expect(live.getByRole('link', { name: /Hades/ }).first()).toBeVisible();
    // Le même jeu fini porte le même niveau dans le direct et dans « Derniers succès ».
    const tier = await live
      .locator('a.drop-tile', { hasText: 'Hades' })
      .first()
      .getAttribute('data-tier');
    expect(Number(tier)).toBeGreaterThan(1);
    await ready(page);
    await page.getByRole('tab', { name: 'Derniers succès' }).click();
    await expect(
      page.locator('section[aria-labelledby="derniers"] a.game-card', { hasText: 'Hades' }).first(),
    ).toHaveAttribute('data-tier', tier!);
    // La carte arrive avec son niveau et ses exemplaires, effets compris.
    const celeste = live.locator('a.drop-tile', { hasText: 'Celeste' });
    await expect(celeste).toHaveAttribute('data-tier', '5');
    await expect(celeste).toHaveAttribute('data-copies', '3');
    await expect(celeste.getByText('Prismatique')).toBeVisible();
    await expect(celeste.getByText('×3')).toBeVisible();
    await expect(celeste.locator('.fx-aurora')).toHaveCount(1);
  });

  test('fête un succès Steam débloqué sans recharger la page', async ({ page }) => {
    await login(page);
    const icon = `data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`;
    const event = {
      provider: 'STEAM',
      status: 'COMPLETED',
      processed: 1,
      total: 1,
      achievements: 1,
      quiet: true,
      unlocks: [
        {
          id: 'steam-1',
          title: 'Je refuse qu’on m’enferme',
          icon,
          game: 'Baldur’s Gate 3',
          slug: 'baldurs-gate-3',
        },
      ],
    };
    await page.route('**/api/sync/events', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify(event)}\n\n`,
      }),
    );
    await page.goto('/');

    const pop = page.locator('.pop-zone .pop').first();
    await expect(pop.locator('.title')).toHaveText('Je refuse qu’on m’enferme');
    await expect(pop.locator('.game')).toHaveText('Baldur’s Gate 3');
    // La vignette de la plateforme remplace le badge du site.
    await expect(pop.locator('img.art')).toHaveAttribute('src', icon);
    // Un clic sur la carte mène au succès lui-même.
    await expect(pop).toHaveAttribute('href', '/succes/steam-1');
  });

  test('réunit les succès d’un même jeu en une annonce, que la croix fait passer', async ({
    page,
  }) => {
    await login(page);
    const unlock = (id: string, title: string) => ({
      id,
      title,
      icon: null,
      game: 'Baldur’s Gate 3',
      slug: 'baldurs-gate-3',
    });
    const event = {
      provider: 'STEAM',
      status: 'COMPLETED',
      processed: 1,
      total: 1,
      achievements: 2,
      quiet: true,
      unlocks: [unlock('steam-a', 'Premier'), unlock('steam-b', 'Second')],
    };
    await page.route('**/api/sync/events', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify(event)}\n\n`,
      }),
    );
    await page.goto('/');
    await ready(page);

    const pop = page.locator('.pop-zone .pop').first();
    await expect(pop.locator('.heading')).toHaveText('2 succès débloqués !');
    await expect(pop.locator('.title')).toHaveText('Baldur’s Gate 3');
    await expect(pop).toHaveAttribute('href', '/jeux/baldurs-gate-3');
    await page.locator('.pop-zone .pop-skip').click();
    await expect(page.locator('.pop-zone .pop')).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });

  test('ouvre la page des succès sur la carte annoncée', async ({ page }) => {
    await login(page);
    await page.goto('/u/demo/succes#succes-cards_1');
    await ready(page);
    const card = page.locator('li[data-codes~="cards_1"]');
    await expect(card).toHaveAttribute('data-focus', '');
    await expect(card).toBeInViewport();
  });

  test('fait glisser le fil en direct à la souris sans ouvrir une carte', async ({ page }) => {
    await login(page);
    // Douze cartes : le rail déborde de l'écran et peut se faire glisser.
    const drops = Array.from({ length: 12 }, (_, index) => ({
      user: { handle: 'lea', displayName: 'Léa', avatarUrl: null },
      game: { name: `Direct ${index}`, slug: `direct-${index}`, headerUrl: null, tier: 1 },
      unlockedAt: new Date().toISOString(),
    }));
    await page.route('**/api/cartes', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: drops.map((drop) => `data: ${JSON.stringify(drop)}\n\n`).join(''),
      }),
    );
    await page.goto('/');
    const rail = page.locator('section[aria-labelledby="direct"] .live-rail');
    await expect(rail.locator('a.drop-tile')).toHaveCount(12);

    expect(await rail.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

    // Les succès récents du compte de test se fêtent en bas de l'écran, quand ils arrivent : le
    // rail se tient en haut, là où aucune annonce ne peut le recouvrir.
    await rail.evaluate((el) => {
      el.scrollIntoView({ block: 'start', behavior: 'instant' });
      window.scrollBy({ top: -120, behavior: 'instant' });
    });
    const box = (await rail.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 160, y, { steps: 8 });
    // Pendant le geste, le rail suit le pointeur au lieu de se recaler.
    await expect(rail).toHaveAttribute('data-dragging', 'true');
    await page.mouse.up();
    await expect(rail).not.toHaveAttribute('data-dragging', 'true');
    await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // Le geste ne vaut pas un clic : on ne quitte pas l'accueil.
    await expect(page).toHaveURL(/\/$/);
  });

  test('ouvre la page d’un jeu d’un simple clic sur une carte du fil', async ({ page }) => {
    await login(page);
    const drop = {
      user: { handle: 'lea', displayName: 'Léa', avatarUrl: null },
      game: { name: 'Hades', slug: 'hades-psn', headerUrl: null, tier: 3 },
      unlockedAt: new Date().toISOString(),
    };
    await page.route('**/api/cartes', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify(drop)}\n\n`,
      }),
    );
    await page.goto('/');
    const tile = page.locator('.live-rail a.drop-tile').first();
    await expect(tile).toHaveAttribute('href', '/jeux/hades-psn');

    // Le rail suit le pointeur dès l'appui : il ne doit pas avaler le clic pour autant.
    await tile.click();
    await expect(page).toHaveURL(/\/jeux\/hades-psn$/);
  });

  test('voit ses cartes rares et une révélation après une synchronisation', async ({ page }) => {
    await login(page);
    await page.goto('/u/demo');
    const showcase = page.getByRole('region', { name: 'Vitrine' });
    // Hades, fini sur trois plateformes, forme une seule carte en trois exemplaires.
    await expect(showcase.locator('a[data-tier]')).toHaveCount(2);
    await expect(showcase.locator('a[data-copies="3"]')).toHaveCount(1);
    await expect(showcase.getByText('Prismatique')).toBeVisible();
    await expect(showcase.locator('a[data-copies="3"] .fx-aurora')).toHaveCount(1);

    const cards = Array.from({ length: 12 }, (_, index) => ({
      game: {
        name: `Jeu ${index}`,
        slug: `jeu-${index}`,
        platform: 'STEAM',
        headerUrl: null,
        totalAchievements: 10,
      },
      progress: { unlockedCount: 10, completion: 100, platinum: false },
      unlockedAt: null,
    }));
    const event = {
      provider: 'STEAM',
      status: 'COMPLETED',
      processed: 1,
      total: 1,
      achievements: 3,
      rewards: cards.slice(0, 10),
      moreRewards: 2,
    };
    await page.route('**/api/sync/events', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify(event)}\n\n`,
      }),
    );
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: 'Nouvelles cartes' });
    await expect(dialog.getByText('10 cartes 100 % obtenues !')).toBeVisible();
    await expect(dialog.getByText('+ 2 autres déblocages')).toBeVisible();
    await page.unroute('**/api/sync/events');

    // Les cartes se retournent une à une.
    const flipped = dialog.locator('.reward-flip.revealed');
    await expect.poll(() => flipped.count()).toBeGreaterThan(0);
    expect(await flipped.count()).toBeLessThan(10);

    // Un rechargement ne perd rien.
    await page.reload();
    await expect(dialog.getByText('10 cartes 100 % obtenues !')).toBeVisible();

    // Premier clic : tout est retourné. Deuxième clic : fermé.
    await dialog.click({ position: { x: 10, y: 10 } });
    await expect(flipped).toHaveCount(10);
    await expect(dialog.getByRole('button', { name: 'Fermer' })).toBeVisible();
    await dialog.click({ position: { x: 10, y: 10 } });
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(dialog).toBeHidden();
  });

  test('rejoue la révélation depuis la page de test', async ({ page }) => {
    await login(page);
    await page.goto('/dev/revelation');
    await ready(page);
    await page
      .getByRole('button', { name: /^Ouvrir [0-9]+ cartes$/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Nouvelles cartes' });
    await page.keyboard.press('Enter');
    await expect(dialog.locator('.reward-flip.revealed')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('masque les jeux adultes sauf si le compte les demande', async ({ page }) => {
    await page.goto('/auth/dev?compte=lea');
    await page.goto('/jeux');
    const adult = page.getByRole('link', { name: /Jeu réservé aux adultes/ });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes jeux');
    await expect(adult).toHaveCount(0);
    expect((await page.request.get('/jeux/jeu-reserve-aux-adultes')).status()).toBe(404);

    await page.goto('/compte');
    await ready(page);
    const saved = () => page.waitForResponse((r) => r.url().includes('adult'));
    let response = saved();
    await page.getByLabel(/Afficher les jeux pour adultes/).check();
    await response;

    await page.goto('/jeux');
    await expect(adult).toBeVisible();
    expect((await page.request.get('/jeux/jeu-reserve-aux-adultes')).status()).toBe(200);

    await page.goto('/compte');
    await ready(page);
    response = saved();
    await page.getByLabel(/Afficher les jeux pour adultes/).uncheck();
    await response;
  });

  test('cache un jeu de sa bibliothèque et le retrouve', async ({ page }) => {
    await page.goto('/auth/dev?compte=marco');
    await page.goto('/jeux/portal-2');
    await ready(page);
    await page.getByRole('button', { name: 'Cacher ce jeu' }).click();
    await expect(page.getByRole('button', { name: 'Remettre dans ma bibliothèque' })).toBeVisible();

    await page.goto('/jeux');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mes jeux');
    const main = page.locator('main');
    await expect(main.getByRole('link', { name: /Portal 2/ })).toHaveCount(0);

    await page.getByRole('link', { name: 'Cachés' }).click();
    await expect(main.getByRole('link', { name: /Portal 2/ })).toBeVisible();

    // Un autre compte ne voit pas ce jeu sur le profil.
    const visitor = await page.context().browser()?.newContext();
    if (visitor) await dismissedSeason(visitor);
    const other = await visitor?.newPage();
    await other?.goto(new URL('/u/marco', page.url()).href);
    if (other)
      await expect(other.locator('main').getByRole('heading', { level: 1 })).toHaveText('Marco');
    expect(await other?.locator('main a[href="/jeux/portal-2"]').count()).toBe(0);
    await visitor?.close();

    await page.goto('/jeux/portal-2');
    await ready(page);
    await page.getByRole('button', { name: 'Remettre dans ma bibliothèque' }).click();
    await expect(page.getByRole('button', { name: 'Cacher ce jeu' })).toBeVisible();
  });

  test('montre l’avancement vers l’exemplaire suivant', async ({ page }) => {
    await login(page);
    await page.goto('/jeux?vue=cartes&q=astro');
    const card = page.locator('main a[data-tier][data-next="2"]');
    await expect(card).toBeVisible();
    await expect(card.getByText('×2 : Steam 40 %')).toBeVisible();
    await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  });

  test('marque les paliers de progression', async ({ page }) => {
    await login(page);
    await page.goto('/jeux?vue=cartes&tri=progression');
    await expect(page.locator('main a[data-step]').first()).toBeVisible();
    await expect(page.locator('main a[data-tier] .step-badge')).toHaveCount(0);
  });

  test('voit ses comptes et son export', async ({ page }) => {
    await login(page);
    await page.goto('/compte');
    for (const name of ['Steam', 'PlayStation', 'Xbox', 'RetroAchievements', 'Discord', 'Google']) {
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
    await expect(page.getByLabel('Pseudo RetroAchievements')).toBeVisible();
    await expect(page.locator('[data-provider="EPIC"]')).toContainText('En cours de développement');
    const response = await page.request.get('/compte/export');
    expect(response.status()).toBe(200);
    expect(await response.text()).not.toContain('accessTokenEnc');
  });

  test('comprend comment monter de niveau', async ({ page }) => {
    await login(page);
    await ready(page);
    await page.goto('/jeux?filtre=platine');
    // Les liens existent déjà dans le HTML serveur ; les imports doivent finir avant de repartir.
    await ready(page);
    await expect(page.getByRole('link', { name: 'Diamant', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );
    // Les deux groupes se combinent : « Non 100 % » garde le niveau choisi.
    await page.goto('/jeux?filtre=restants&niveau=diamant');
    await ready(page);
    for (const name of ['Diamant', 'Non 100 %']) {
      await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute(
        'aria-current',
        'true',
      );
    }
    // « Tout effacer » remet chaque groupe à zéro.
    await page.getByRole('link', { name: 'Tout effacer' }).click();
    await expect(page).toHaveURL(/\/jeux$/);
    await expect(page.getByRole('link', { name: 'Tous mes jeux', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const legend = page.getByTestId('tier-legend');
    await legend.getByText('Comment monter de niveau ?').click();
    await expect(legend.getByText(/moins de 0,3/)).toBeVisible();
  });

  test('ne peut pas prendre un nom grossier et choisit son filtre', async ({ page }) => {
    await login(page);
    await page.goto('/compte');
    await ready(page);
    await page.getByLabel(/Nom affiché/).fill('Gros connard');
    await page.getByRole('button', { name: 'Enregistrer' }).first().click();
    await expect(page.getByText('Ce nom contient une grossièreté.').first()).toBeVisible();

    await page.getByLabel(/Retirer le filtre de grossièretés/).check();
    await expect(page.getByText('Filtre de grossièretés retiré.').first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(/Retirer le filtre de grossièretés/)).toBeChecked();
    await ready(page);
    await page.getByLabel(/Retirer le filtre de grossièretés/).uncheck();
    await expect(page.getByText('Filtre de grossièretés activé.').first()).toBeVisible();
  });

  test('est invité à lier une plateforme absente', async ({ page }) => {
    // Marco a déjà un compte lié : l'accueil montre seulement ce qui lui manque.
    await page.goto('/auth/dev?compte=marco');
    const missing = page.getByTestId('missing-platforms');
    await expect(missing.getByRole('link', { name: 'RetroAchievements' })).toBeVisible();

    await page.goto('/jeux?plateforme=RETRO');
    await expect(page.getByText('Aucun compte RetroAchievements lié')).toBeVisible();
    await page.getByRole('link', { name: 'Lier un compte' }).click();
    await expect(page).toHaveURL(/\/compte#retro$/);
    await expect(page.getByLabel('Pseudo RetroAchievements')).toBeVisible();
  });

  test('change son nom affiché et voit les erreurs', async ({ page }) => {
    await login(page);
    await page.goto('/compte');
    await ready(page);
    const name = page.getByLabel('Nom affiché');
    const original = await name.inputValue();
    const save = page.getByRole('button', { name: 'Enregistrer' }).first();

    await name.fill('Nouveau nom');
    await save.click();
    await expect(page.getByText('Profil enregistré.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Nom affiché')).toHaveValue('Nouveau nom');

    await ready(page);
    await page.getByLabel('Identifiant', { exact: true }).fill('a_b');
    await save.click();
    await expect(page.getByText('Ton identifiant doit faire')).toBeVisible();

    await page.reload();
    await ready(page);
    await page.getByLabel('Nom affiché').fill(original);
    await save.click();
    await expect(page.getByText('Profil enregistré.')).toBeVisible();
  });

  test('change de thème sans rechargement', async ({ page }) => {
    await login(page);
    await page.goto('/compte');
    await ready(page);
    const saved = page.waitForResponse((response) => response.url().includes('theme'));
    await page.getByRole('button', { name: 'Clair' }).click();
    await saved;
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await ready(page);
    await page.getByRole('button', { name: 'Sombre' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // « Système » suit la machine, y compris quand elle change de réglage.
    const background = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('button', { name: 'Système' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
    await expect.poll(background).toBe('rgb(247, 245, 253)');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(background).toBe('rgb(12, 11, 22)');
  });

  test('publie un commentaire assaini', async ({ page }) => {
    await login(page);
    await page.goto('/jeux/hades');
    await page
      .getByRole('link', { name: /étape 1$|étape 1 / })
      .first()
      .click();
    await expect(page).toHaveURL(/\/succes\//);

    const marker = `Astuce ${Date.now()}`;
    await page
      .getByRole('textbox', { name: 'Ton commentaire' })
      .fill(`${marker} <img src=x onerror=alert(1)>`);
    await page.getByRole('button', { name: 'Publier' }).click();

    const comment = page.getByRole('article').filter({ hasText: marker });
    await expect(comment).toBeVisible();
    await expect(comment.locator('.prose-user img')).toHaveCount(0);

    await comment.getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('article').filter({ hasText: marker })).toHaveCount(0);
  });

  test('traduit le commentaire d’une autre personne, et revient à l’original', async ({
    page,
    browser,
  }) => {
    await login(page);
    await page.goto('/jeux/hades');
    await page
      .getByRole('link', { name: /étape 1$|étape 1 / })
      .first()
      .click();
    await expect(page).toHaveURL(/\/succes\//);

    const marker = `À traduire ${Date.now()}`;
    await page.getByRole('textbox', { name: 'Ton commentaire' }).fill(marker);
    await page.getByRole('button', { name: 'Publier' }).click();
    const mine = page.getByRole('article').filter({ hasText: marker });
    await expect(mine.getByRole('button', { name: 'Traduire' })).toHaveCount(0);

    const visitor = await browser.newPage({ locale: 'fr-FR' });
    await dismissedSeason(visitor.context());
    // Les commentaires se traduisent par leur propre action, translateComment.
    await visitor.route('**/*translateComment', (route) =>
      route.fulfill({
        json: { type: 'success', status: 200, data: '[{"html":1},"<p>Translated tip</p>"]' },
      }),
    );
    await visitor.goto(page.url());
    await ready(visitor);
    const other = visitor.getByRole('article').filter({ hasText: marker });
    await other.getByRole('button', { name: 'Traduire' }).click();
    await expect(visitor.getByText('Translated tip')).toBeVisible();

    await visitor.getByRole('button', { name: /Voir l'original/ }).click();
    await expect(other).toContainText(marker);
    await visitor.close();

    await mine.getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('article').filter({ hasText: marker })).toHaveCount(0);
  });

  test('traduit d’office un texte écrit dans une autre langue', async ({ page, browser }) => {
    await login(page);
    await page.goto('/jeux/hades');
    await page
      .getByRole('link', { name: /étape 1$|étape 1 / })
      .first()
      .click();
    await expect(page).toHaveURL(/\/succes\//);

    const marker = `Automatique ${Date.now()}`;
    await page.getByRole('textbox', { name: 'Ton commentaire' }).fill(marker);
    await page.getByRole('button', { name: 'Publier' }).click();
    const mine = page.getByRole('article').filter({ hasText: marker });
    await expect(mine).toBeVisible();

    // La traduction d'office est réservée aux membres : un robot anonyme épuisait le quota.
    const readerContext = await browser.newContext({ locale: 'en-US' });
    await dismissedSeason(readerContext);
    const reader = await readerContext.newPage();
    await reader.goto('/auth/dev?compte=marco');
    await reader.route('**/*translateComment', (route) =>
      route.fulfill({
        json: { type: 'success', status: 200, data: '[{"html":1},"<p>Automatic tip</p>"]' },
      }),
    );
    await reader.goto(page.url());
    await expect(reader.getByText('Automatic tip').first()).toBeVisible();
    await expect(reader.getByRole('button', { name: /See original/ }).first()).toBeVisible();
    await readerContext.close();

    await mine.getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByRole('article').filter({ hasText: marker })).toHaveCount(0);
  });

  test('équipe un cadre obtenu depuis son profil, jamais un cadre manquant', async ({ page }) => {
    await login(page);
    await page.goto('/u/demo');
    await ready(page);
    await closePops(page);
    // « Personnaliser » ouvre le panneau et ses onglets ; la page reste cliquable à côté.
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    const panel = page.getByRole('dialog', { name: 'Personnaliser' });
    await expect(panel.getByRole('tab', { name: 'Avatar' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await panel.getByRole('tab', { name: 'Cadre' }).click();
    await expect(panel.getByRole('button', { name: /Collectionneur/ })).toBeDisabled();

    // Un choix ne change que l'aperçu ; tout s'enregistre d'un coup à « Valider ».
    const header = page.locator('header.profile-banner');
    const actions = page.getByRole('toolbar', { name: 'Personnaliser' });
    await panel.getByRole('button', { name: 'Place 1' }).click();
    await expect(panel.getByRole('button', { name: 'Place 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(header.locator('.avatar-frame[data-frame="podium-1"]')).toBeVisible();
    await closePops(page);

    await actions.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Apparence enregistrée.')).toBeVisible();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('button', { name: 'Personnaliser' })).toBeVisible();
    await page.goto('/classement');
    await expect(page.locator('.avatar-frame[data-frame="podium-1"]').first()).toBeVisible();

    // « Réinitialiser » oublie les essais et rend le profil tel qu'il était.
    await page.goto('/u/demo?personnaliser=cadre');
    await ready(page);
    await closePops(page);
    const again = page.getByRole('dialog', { name: 'Personnaliser' });
    await again.getByRole('button', { name: 'Aucun', exact: true }).click();
    await expect(header.locator('.avatar-frame[data-frame="podium-1"]')).toHaveCount(0);
    await closePops(page);

    await actions.getByRole('button', { name: 'Réinitialiser' }).click();
    await expect(again).toBeHidden();
    await expect(header.locator('.avatar-frame[data-frame="podium-1"]')).toBeVisible();

    // Un clic sur l'avatar ouvre son onglet ; le cadre est l'onglet voisin.
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    await again.getByRole('button', { name: 'Fermer le panneau' }).click();
    await page.getByRole('button', { name: 'Changer : Avatar et cadre' }).click();
    await expect(again.getByRole('tab', { name: 'Avatar' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await again.getByRole('tab', { name: 'Cadre' }).click();
    await again.getByRole('button', { name: 'Aucun', exact: true }).click();
    await closePops(page);

    await actions.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Apparence enregistrée.')).toBeVisible();
    await expect(header.locator('.avatar-frame[data-frame="podium-1"]')).toHaveCount(0);
  });

  test('choisit les cartes de sa vitrine, puis revient aux meilleures', async ({ page }) => {
    await login(page);
    await page.goto('/compte/vitrine');
    await ready(page);
    await page.getByRole('button', { name: 'Personnalisée' }).click();

    const add = page.getByRole('button', { name: 'Ajouter' });
    await add.first().click();
    await expect(page.getByRole('heading', { name: /Dans ma vitrine \(1\/8\)/ })).toBeVisible();

    await page.goto('/u/demo');
    await expect(page.getByRole('region', { name: 'Vitrine' }).locator('a[data-tier]')).toHaveCount(
      1,
    );
    await page.getByRole('link', { name: 'Modifier ma vitrine' }).click();
    await ready(page);

    await page.getByRole('button', { name: 'Retirer' }).click();
    await expect(page.getByRole('heading', { name: /Dans ma vitrine \(0\/8\)/ })).toBeVisible();
    await page.getByRole('button', { name: 'Les meilleures' }).click();
    await expect(page.getByRole('button', { name: 'Les meilleures' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('règle sa bannière depuis son profil, puis passe au fond', async ({ page }) => {
    await login(page);
    await page.goto('/u/demo?personnaliser=banniere');
    await ready(page);
    await closePops(page);

    const header = page.locator('header.profile-banner');
    const actions = page.getByRole('toolbar', { name: 'Personnaliser' });
    const banner = page.getByRole('dialog', { name: 'Personnaliser' });
    const choose = banner.getByRole('button', { name: 'Mettre Hollow Knight en bannière' });
    const before = (await header.getAttribute('style')) ?? '';
    await choose.click();
    await expect(choose).toHaveAttribute('aria-pressed', 'true');
    // Le profil suit le choix derrière le panneau, sans rien enregistrer encore.
    await expect(header).not.toHaveAttribute('style', before);

    // Le fond a son propre onglet, qui n'a pas bougé ; un clic sur le côté de la page, hors de
    // tout bloc, y passe sans changer de panneau.
    await page.mouse.click(8, 500);
    await expect(banner.getByRole('tab', { name: 'Fond' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(
      banner.getByRole('button', { name: 'Mettre Hollow Knight en fond' }),
    ).toHaveAttribute('aria-pressed', 'false');

    await closePops(page);

    await actions.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Apparence enregistrée.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Hollow Knight', exact: true })).toBeAttached();

    // Retour à la vitrine, pour laisser le profil comme les autres tests l'attendent. La
    // bannière s'ouvre d'un clic sur son étiquette, qui laisse le clic à la bannière.
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    const chip = await header.locator('.edit-chip').first().boundingBox();
    const frame = await header.boundingBox();
    if (!chip || !frame) throw new Error('bannière introuvable');
    await header.click({
      position: { x: chip.x - frame.x + chip.width / 2, y: chip.y - frame.y + chip.height / 2 },
    });
    await expect(banner.getByRole('tab', { name: 'Bannière' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await banner.getByRole('button', { name: /^Auto/ }).click();
    await expect(banner.getByRole('button', { name: /^Auto/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await closePops(page);

    await actions.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Apparence enregistrée.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Hollow Knight', exact: true })).toHaveCount(0);
  });

  test('ouvre son profil public et va le modifier', async ({ page }) => {
    await login(page);
    await page.goto('/');
    await page.getByRole('link', { name: 'Profil' }).first().click();
    await expect(page).toHaveURL(/\/u\/demo/);

    // La carte de joueur s'enregistre en image ou en PDF, sous un nom de fichier lisible.
    await ready(page);
    await closePops(page);
    for (const [item, file] of [
      ['Télécharger l’image (PNG)', 'achievers-demo.png'],
      ['Télécharger la carte (PDF)', 'achievers-demo.pdf'],
    ]) {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Carte de joueur' }).click();
      await page.getByRole('menuitem', { name: item }).click();
      expect((await download).suggestedFilename()).toBe(file);
      await expect(page.getByRole('button', { name: 'Carte de joueur' })).toBeEnabled();
    }

    await page.getByRole('link', { name: 'Modifier', exact: true }).click();
    await expect(page).toHaveURL(/\/compte$/);
  });

  test('repère les jeux qui comptent pour la saison', async ({ page }) => {
    // Le site de test a une saison en cours, commencée il y a deux semaines (`e2e/vite.config.ts`).
    // Les succès de la seed sont plus récents : on en recule un d'un mois, le temps du test.
    const database = new URL(process.env.DATABASE_URL!);
    database.pathname = '/achievers_test';
    const client = new pg.Client({ connectionString: database.href });
    await client.connect();
    const moved = await client.query<{ userId: string; achievementId: string; unlockedAt: Date }>(`
      WITH oldest AS (
        SELECT ua."userId", ua."achievementId", ua."unlockedAt"
        FROM "UserAchievement" ua
        JOIN "Achievement" a ON a.id = ua."achievementId"
        JOIN "UserGame" ug ON ug."userId" = ua."userId" AND ug."gameId" = a."gameId"
        WHERE ua."userId" = (SELECT id FROM "User" WHERE handle = 'demo')
          AND ug.completion > 0 AND ug.completion < 100 AND NOT ug.hidden
        ORDER BY ua."unlockedAt" LIMIT 1
      )
      UPDATE "UserAchievement" ua SET "unlockedAt" = now() - interval '30 days'
      FROM oldest o WHERE ua."userId" = o."userId" AND ua."achievementId" = o."achievementId"
      RETURNING o."userId", o."achievementId", o."unlockedAt"`);
    try {
      await login(page);
      // Saison finie : plus aucun jeu ne compte, et rien ne doit le laisser croire.
      if (seasonState(SEASON) === 'ended') {
        await page.goto('/jeux?vue=cartes');
        await expect(page.locator('.framed-card').first()).toBeVisible();
        await expect(page.locator('.season-badge')).toHaveCount(0);
        return;
      }
      await page.goto('/jeux?vue=cartes&filtre=saison&tri=progression');
      await expect(page.locator('.season-badge').first()).toBeVisible();
      await page.locator('.framed-card').first().click();
      await expect(page.getByText('Ce jeu compte pour la saison.')).toBeVisible();
    } finally {
      for (const row of moved.rows)
        await client.query(
          'UPDATE "UserAchievement" SET "unlockedAt" = $1 WHERE "userId" = $2 AND "achievementId" = $3',
          [row.unlockedAt, row.userId, row.achievementId],
        );
      await client.end();
    }
  });

  test('explique les règles de la saison', async ({ page }) => {
    await login(page);
    await page.goto('/saison');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Achève-les.');
    await expect(page.getByText('Les succès débloqués en rafale ne rapportent rien')).toBeVisible();
  });

  test('publie un guide riche et garde ses cases cochées', async ({ page }) => {
    const title = `Étapes ${Date.now()}`;
    await login(page);
    await page.goto('/jeux/portal-2');
    await page
      .getByRole('link', { name: /étape 3$/ })
      .first()
      .click();
    await ready(page);
    await page.getByRole('button', { name: 'Écrire un guide' }).click();
    await page.locator('#guide-content').fill(`## ${title}\n\n- [ ] Trouver la clé\n- [ ] Ouvrir`);
    await page.getByRole('button', { name: 'Publier' }).first().click();

    const heading = page.getByRole('heading', { level: 2, name: title });
    await expect(heading).toBeVisible();
    const box = heading.locator('..').getByRole('checkbox').first();
    const saved = page.waitForResponse((r) => r.url().includes('check'));
    await box.check();
    await saved;

    await page.reload();
    await ready(page);
    await expect(
      page
        .getByRole('heading', { level: 2, name: title })
        .locator('..')
        .getByRole('checkbox')
        .first(),
    ).toBeChecked();
  });

  test('garde le bouton d’actualisation sur toutes les pages', async ({ page }) => {
    await login(page);
    await page.goto('/communaute');
    await ready(page);
    await page.getByRole('button', { name: 'Actualiser mes comptes' }).click();
    await expect(page.getByText(/réessaie dans quelques minutes/)).toBeVisible();
  });

  test('montre une pastille sur un joueur présent', async ({ page }) => {
    await login(page);
    await page.goto('/u/demo');
    await ready(page);
    await expect(page.locator('header .avatar-online').first()).toBeVisible();
  });

  test('ajoute un ami et discute en direct', async ({ page, browser }) => {
    await login(page);
    await page.goto('/u/marco');
    await ready(page);
    await page.getByRole('button', { name: 'Ajouter' }).click();
    await expect(page.getByText('Demande envoyée.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Demande en attente' })).toBeVisible();

    const other = await browser.newContext();
    await dismissedSeason(other);
    const friend = await other.newPage();
    await friend.goto('/auth/dev?compte=marco');
    await friend.goto('/messages');
    await ready(friend);
    const unseen = friend.getByRole('link', { name: /^Amis\s*1$/ });
    await expect(unseen).toBeVisible();
    await unseen.click();
    await expect(friend).toHaveURL(/\/amis/);
    await expect(unseen).toHaveCount(0);
    await friend.reload();
    await ready(friend);
    await expect(unseen).toHaveCount(0);
    await friend.getByRole('button', { name: 'Accepter' }).first().click();
    await friend.getByRole('button', { name: 'Message', exact: true }).first().click();
    await expect(friend).toHaveURL(/\/messages\/./);
    await ready(friend);

    await page.goto('/amis');
    await ready(page);
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Marco' })
      .getByRole('button', { name: 'Message', exact: true })
      .click();
    await expect(page).toHaveURL(/\/messages\/./);
    await ready(page);

    const text = `Salut ${Date.now()}`;
    const field = page.getByLabel('Écris un message…');
    await expect(page.getByText(/Aucun message|Salut/).first()).toBeVisible();
    await field.fill(text);
    // L'emoji s'ajoute au curseur, en fin de texte, et le champ garde le focus pour l'envoi.
    await closePops(page);
    await page.getByRole('button', { name: 'Insérer un emoji' }).click();
    await page.getByRole('button', { name: '🦀' }).click();
    await expect(field).toHaveValue(`${text}🦀`);
    await field.press('Enter');
    await expect(friend.getByText(`${text}🦀`)).toBeVisible();
    await expect(friend.getByRole('link', { name: 'Demo', exact: true }).first()).toHaveAttribute(
      'href',
      '/u/demo',
    );

    // Un message reçu se signale sans ouvrir de fenêtre.
    const stream = page.waitForResponse((r) => r.url().includes('/api/sync/events'));
    await page.goto('/jeux');
    await stream;
    await ready(page);
    const reply = friend.getByLabel('Écris un message…');
    await reply.fill('Bien reçu');
    await reply.press('Enter');
    const bar = page.getByRole('button', { name: /^Messages/ });
    await expect(bar.locator('.social-badge')).toHaveText('1');
    await expect(page.getByRole('region', { name: 'Marco' })).toBeHidden();
    await other.close();

    await page.goto('/jeux');
    await ready(page);
    await page.getByRole('button', { name: /^Messages/ }).click();
    await page.getByRole('button', { name: /Marco/ }).click();
    await expect(page.getByRole('region', { name: 'Marco' })).toBeVisible();
    await page.reload();
    await ready(page);
    await expect(page.getByRole('region', { name: 'Marco' })).toBeVisible();
  });

  test('crée un clan et ouvre sa discussion', async ({ page }) => {
    await login(page);
    await page.goto('/clan');
    await ready(page);
    const leave = page.getByRole('button', { name: 'Quitter le clan' });
    if (await leave.isVisible()) await leave.click();
    // Le chef voit aussi « Nom du clan » dans ses réglages : seul le bouton Créer dit que le clan est quitté.
    await expect(page.getByRole('button', { name: 'Créer' })).toBeVisible();
    const name = `Clan ${Date.now()}`;
    await page.getByLabel('Nom du clan').fill(name);
    await page.getByRole('button', { name: 'Créer' }).click();
    await page.getByRole('link', { name: 'Page publique' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await page.goto('/clans');
    // Son clan s'affiche en tête de la liste, dans l'encart « Ton clan ».
    const mine = page.getByTestId('my-clan').getByRole('link', { name });
    await expect(mine).toBeVisible();

    // La modération retire le nom : le chef doit en choisir un autre.
    await mine.click();
    await page.getByRole('button', { name: 'Nom inapproprié' }).click();
    await expect(page).toHaveURL(/\/clans$/);
    await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
    await page.goto('/clan');
    await ready(page);
    const rename = page.getByTestId('clan-rename');
    await expect(rename).toContainText(name);
    const renamed = `${name} bis`;
    await rename.getByLabel('Nouveau nom du clan').fill(renamed);
    await rename.getByRole('button', { name: 'Renommer' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(renamed);
    await expect(rename).toHaveCount(0);

    // Un emblème envoyé sans analyse automatique attend la modération, visible du seul clan.
    // Il se choisit sur la page du clan, dans le panneau de l'emblème.
    await page.getByTestId('clan-settings').getByRole('link', { name: 'Personnaliser' }).click();
    await ready(page);
    const emblem = page.getByRole('dialog', { name: 'Personnaliser' });
    await emblem.locator('input[type="file"]').setInputFiles({
      name: 'emblem.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
    // L'image n'est envoyée qu'à la validation.
    await closePops(page);

    await page
      .getByRole('toolbar', { name: 'Personnaliser' })
      .getByRole('button', { name: 'Valider' })
      .click();
    await expect(page.getByText(/Emblème reçu/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    await expect(emblem).toContainText('attend la modération');
    await page.goto('/moderation');
    await expect(page.getByTestId('mod-emblems')).toContainText(renamed);
    await page
      .getByTestId('mod-emblems')
      .getByRole('listitem')
      .filter({ hasText: renamed })
      .getByRole('button', { name: 'Publier' })
      .click();
    await expect(page.getByTestId('mod-emblems').filter({ hasText: renamed })).toHaveCount(0);
    await page.goto('/clan');
    await ready(page);

    await page.getByRole('button', { name: 'Discussion du clan' }).click();
    await expect(page).toHaveURL(/\/messages\/./);
  });

  test('propose les notifications après un moment, puis se laisse reporter', async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      localStorage.setItem('pa_push_temps', '110');
      Object.defineProperty(Notification, 'permission', { value: 'default' });
    });
    await login(page);
    await page.goto('/jeux');
    await ready(page);
    await page.clock.fastForward(11_000);

    const prompt = page.getByRole('dialog', { name: /Tes amis/ });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('checkbox')).toHaveCount(3);
    await prompt.getByRole('button', { name: 'Plus tard' }).click();
    await expect(prompt).toBeHidden();

    await page.reload();
    await ready(page);
    await page.clock.fastForward(11_000);
    await expect(prompt).toBeHidden();
  });

  test('laisse masquer sa présence', async ({ page }) => {
    await page.goto('/auth/dev?compte=lea');
    await page.goto('/compte');
    await ready(page);
    const inPresence = async () =>
      ((await (await page.request.get('/api/presence')).json()) as string[]).includes('lea');
    await page.getByLabel(/Afficher ma présence/).check();
    await expect.poll(inPresence).toBe(true);

    await page.getByLabel(/Afficher ma présence/).uncheck();
    await expect(page.getByText('Présence enregistrée.')).toBeVisible();
    await expect.poll(inPresence).toBe(false);

    await page.getByLabel(/Afficher ma présence/).check();
    await expect.poll(inPresence).toBe(true);
  });

  test('donne le lien des réglages de confidentialité au seul compte fermé', async ({ page }) => {
    const settings = 'a[href="https://steamcommunity.com/my/edit/settings"]';
    await login(page);
    await page.goto('/compte?bienvenue=1');
    await ready(page);
    await expect(page.locator(settings)).toHaveCount(0);

    await page.goto('/auth/dev?compte=sam');
    await page.goto('/compte?bienvenue=1');
    await expect(page.getByRole('link', { name: 'Steam', exact: true })).toHaveAttribute(
      'href',
      'https://steamcommunity.com/my/edit/settings',
    );
  });

  test('réunit les amis, les messages et le clan dans Communauté', async ({ page }) => {
    await login(page);
    await page.goto('/jeux');
    await page
      .getByRole('navigation', { name: 'Navigation principale' })
      .getByRole('link', { name: 'Communauté' })
      .click();
    await expect(page).toHaveURL(/\/communaute/);
    const tabs = page.getByRole('navigation', { name: 'Communauté' });
    await tabs.getByRole('link', { name: 'Amis' }).click();
    await expect(page).toHaveURL(/\/amis/);
    await page
      .getByRole('navigation', { name: 'Communauté' })
      .getByRole('link', { name: 'Activité' })
      .click();
    await page
      .getByRole('group', { name: 'Activité' })
      .getByRole('link', { name: 'Global' })
      .click();
    await expect(page).toHaveURL(/onglet=global/);
    await expect(page.getByRole('link', { name: 'Classement', exact: true }).first()).toBeVisible();
    await page.getByRole('group', { name: 'Activité' }).getByRole('link', { name: 'Amis' }).click();
    await expect(page.getByRole('link', { name: 'Classement des amis' })).toBeVisible();
  });

  test('envoie un retour et le suit depuis la modération', async ({ page }) => {
    const text = `Le bouton plante ${Date.now()}`;
    await login(page);
    await page.goto('/retours');
    await ready(page);
    await page.getByLabel('Catégorie').selectOption('COMMUNITY');
    await page.getByLabel('Ton message').fill(text);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(
      page.getByText('Merci, c’est bien reçu.').or(page.getByText("Merci, c'est bien reçu.")),
    ).toBeVisible();
    await expect(page.getByText(text)).toBeVisible();

    // Trié depuis le board : le retour devient une tâche, et son joueur le voit prévu.
    await page.goto('/moderation');
    await page.getByRole('link', { name: /^Board/ }).click();
    await ready(page);
    const views = page.getByRole('navigation', { name: 'Vues du board' });
    await views.getByRole('link', { name: /^Retours/ }).click();
    const entry = page.getByRole('article').filter({ hasText: text });
    await entry.getByRole('button', { name: 'Ajouter au board' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nouvelle tâche' });
    await expect(dialog).toContainText(text);
    await dialog.getByLabel('Titre').fill(text);
    await dialog.getByRole('button', { name: 'Créer la tâche' }).click();
    const sheet = page.getByRole('dialog', { name: /^Tâche #/ });
    await sheet.getByLabel('Ajouter une note').fill('Reproduit sur mobile.');
    await sheet.getByRole('button', { name: 'Ajouter' }).click();
    await expect(sheet.getByRole('listitem').filter({ hasText: 'Reproduit' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Fermer' }).click();
    await views.getByRole('link', { name: 'Tâches' }).click();
    const backlog = page.getByRole('region', { name: 'Backlog' });
    await expect(backlog.getByRole('button', { name: text })).toBeVisible();
    await page.goto('/retours');
    await expect(page.getByRole('listitem').filter({ hasText: text })).toContainText('Prévu');
    const mine = page.getByRole('listitem').filter({ hasText: text });
    await expect(mine).toContainText('Communauté');

    // Son joueur le retire : la tâche reste, et son journal le dit.
    await ready(page);
    page.once('dialog', (question) => question.dismiss());
    await mine.getByRole('button', { name: 'Supprimer' }).click();
    await expect(mine).toBeVisible();
    page.once('dialog', (question) => question.accept());
    await mine.getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByText('Retour supprimé.')).toBeVisible();
    await expect(mine).toHaveCount(0);
    await page.goto('/moderation/board');
    await ready(page);
    await backlog.getByRole('button', { name: text }).click();
    await expect(sheet).toContainText('Le joueur a supprimé son retour.');
  });

  test('ouvre le centre de notifications et les marque toutes comme lues', async ({ page }) => {
    await login(page);
    await page.goto('/jeux');
    await ready(page);

    const bell = page.getByRole('button', { name: /Notifications/ });
    await expect(bell.locator('.social-badge')).toBeVisible();
    await bell.click();

    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Succès débloqué').first()).toBeVisible();
    await expect(panel.locator('a[data-unread="true"]').first()).toBeVisible();

    await panel.getByRole('button', { name: 'Tout marquer comme lu' }).click();

    await expect(bell.locator('.social-badge')).toBeHidden();
    await expect(panel.locator('a[data-unread="true"]')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Tout marquer comme lu' })).toBeDisabled();

    // La lecture tient d'une visite à l'autre : la cloche reste vide au rechargement.
    await page.reload();
    await ready(page);
    await expect(bell.locator('.social-badge')).toBeHidden();
    await bell.click();
    const reloaded = page.getByRole('dialog', { name: 'Notifications' });
    await expect(reloaded.getByRole('link').first()).toBeVisible();
    await expect(reloaded.locator('a[data-unread="true"]')).toHaveCount(0);
  });

  test('signale une demande d’ami en direct sur le site', async ({ page, browser }) => {
    const other = await browser.newContext();
    await dismissedSeason(other);
    const friend = await other.newPage();
    await friend.goto('/auth/dev?compte=lea');
    // Le flux en direct doit être ouvert avant la demande.
    const stream = friend.waitForResponse((r) => r.url().includes('/api/sync/events'));
    await friend.goto('/jeux');
    await stream;
    await ready(friend);

    // Les succès récents de la démonstration occupent déjà la cloche : on la vide d'abord,
    // pour ne voir que la demande qui arrive.
    const bell = friend.getByRole('button', { name: /Notifications/ });
    await bell.click();
    await friend.getByRole('button', { name: 'Tout marquer comme lu' }).click();
    await expect(bell.locator('.social-badge')).toBeHidden();
    await friend.keyboard.press('Escape');

    await page.goto('/auth/dev?compte=marco');
    await page.goto('/u/lea');
    await ready(page);
    await page.getByRole('button', { name: 'Ajouter' }).click();

    await expect(friend.getByText(/Marco veut t.ajouter en ami/)).toBeVisible();
    await expect(bell.locator('.social-badge')).toHaveText('1');
    await friend.goto('/amis');
    await ready(friend);
    await friend.getByRole('button', { name: 'Refuser' }).first().click();
    await expect(bell.locator('.social-badge')).toBeHidden();
    await other.close();
  });

  test('compare deux profils', async ({ page }) => {
    await login(page);
    await page.goto('/u/lea');
    await page.getByRole('link', { name: 'Comparer' }).click();
    await expect(page).toHaveURL(/\/comparer/);
    await expect(page.getByRole('heading', { name: /Jeux en commun/ })).toBeVisible();
  });

  test('accède à la modération avec le rôle adéquat', async ({ page }) => {
    await login(page);
    await page.goto('/moderation');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Modération');
    // Le suivi des inscriptions : quatorze jours, même vides.
    const signups = page.getByTestId('signups');
    await expect(signups).toContainText('Inscriptions et connexions');
    await expect(signups.getByRole('row')).toHaveCount(15);
  });

  test('se déconnecte', async ({ page }) => {
    await login(page);
    await page.goto('/compte');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page.getByRole('link', { name: 'Connexion' })).toBeVisible();
  });
});
