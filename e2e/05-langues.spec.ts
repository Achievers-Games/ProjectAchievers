import { expect } from '@playwright/test';
import { login, ready, test } from './helpers';

test.describe('langues', () => {
  test.use({ locale: 'de-DE' });

  test('suit le navigateur, puis garde la langue choisie', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Sammle');

    await page.locator('html[data-ready="true"]').waitFor({ state: 'attached' });
    await page.getByLabel('Sprache').selectOption('ja');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');

    await page.goto('/jeux');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ゲーム');
  });

  test('donne une adresse à chaque langue, que les moteurs peuvent référencer', async ({
    page,
  }) => {
    // Le navigateur est en allemand, mais /en/ décide : la page est en anglais pour tout le monde.
    await page.goto('/en/jeux');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Games');

    const origin = new URL(page.url()).origin;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${origin}/en/jeux`,
    );
    const alternates = page.locator('link[rel="alternate"][hreflang]');
    await expect(alternates).toHaveCount(9);
    await expect(page.locator('link[hreflang="de"]')).toHaveAttribute('href', `${origin}/de/jeux`);
    await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
      'href',
      `${origin}/jeux`,
    );
    // Le français garde l'adresse sans préfixe, celle de tous les liens du site.
    await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute('href', `${origin}/jeux`);

    // Les liens sans préfixe gardent ensuite la langue de l'adresse par laquelle on est arrivé.
    await page.goto('/communaute');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    // /fr/… reste servie, mais renvoie les moteurs vers l'adresse sans préfixe.
    await page.goto('/fr/jeux');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${origin}/jeux`);
  });
});

test.describe('langue gardée par les liens', () => {
  test('chaque lien d’une page traduite y mène, dès le HTML du serveur', async ({ request }) => {
    for (const locale of ['en', 'pt-BR', 'ja']) {
      for (const path of [
        '',
        '/jeux',
        '/jeux/hades',
        '/guides',
        '/communaute',
        '/clans',
        '/saison',
      ]) {
        const response = await request.get(`/${locale}${path}`);
        expect(response.ok(), `${locale}${path}`).toBe(true);
        const html = (await response.text()).replace(/<script[\s\S]*?<\/script>/g, '');
        const links = [...html.matchAll(/<a\b[^>]*?\shref="(\/[^"]*)"/g)].map((match) => match[1]);
        expect(links.length, `${locale}${path}`).toBeGreaterThan(8);
        const lost = links.filter((href) => !new RegExp(`^/${locale}(?:[/?#]|$)`).test(href));
        expect(lost, `${locale}${path}`).toEqual([]);
      }
    }
    // Le français garde ses adresses sans préfixe.
    const french = await (
      await request.get('/jeux', { headers: { 'accept-language': 'fr' } })
    ).text();
    expect(french).not.toMatch(/<a\b[^>]*?\shref="\/(?:en|fr)\//);
  });

  test('suit toute la visite, puis change avec le sélecteur', async ({ page }) => {
    await page.goto('/en');
    await ready(page);
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Games' }).click();
    await expect(page).toHaveURL(/\/en\/jeux$/);
    // L'entrée du menu reste allumée sous un préfixe de langue.
    await expect(nav.getByRole('link', { name: 'Games' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');

    await page.getByRole('link', { name: 'Cards', exact: true }).click();
    await expect(page).toHaveURL(/\/en\/jeux\?vue=cartes$/);
    await page.locator('a.framed-card[href="/en/jeux/hades"]').first().click();
    await expect(page).toHaveURL(/\/en\/jeux\/hades$/);
    const unprefixed = page.locator('a[href^="/"]:not([href^="/en"])');
    await expect(unprefixed).toHaveCount(0);

    await page.getByLabel('Language').selectOption('de');
    await expect(page).toHaveURL(/\/de\/jeux\/hades$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(unprefixed).not.toHaveCount(0);
    await expect(page.locator('a[href^="/"]:not([href^="/de"])')).toHaveCount(0);

    await ready(page);
    await page.getByLabel('Sprache').selectOption('fr');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await ready(page);
    await page.getByRole('contentinfo').getByRole('link', { name: 'Confidentialité' }).click();
    await expect(page).toHaveURL(/localhost:\d+\/confidentialite$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  });

  test('garde la langue en passant par la connexion', async ({ page }) => {
    await page.goto('/en/amis');
    await expect(page).toHaveURL(/\/en\/connexion\?retour=/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // Les départs de connexion n'ont pas de version par langue.
    await expect(page.locator('a[href^="/en/auth/"], form[action^="/en/auth/"]')).toHaveCount(0);

    await login(page);
    await page.goto('/en/amis');
    await expect(page).toHaveURL(/\/en\/amis$/);
    await expect(page.locator('a[href^="/"]:not([href^="/en"])')).toHaveCount(0);
  });
});

test.describe('guides et titres', () => {
  test('n’annonce un guide du 100 % que si la fiche en montre un', async ({ page }) => {
    await page.goto('/jeux/hades');
    await expect(page.getByTestId('game-guides').locator('li')).not.toHaveCount(0);
    await expect(page).toHaveTitle(/guide du 100 %/);

    await page.goto('/jeux/astro-bot');
    await expect(page.getByTestId('game-guides').locator('li')).toHaveCount(0);
    await expect(page).toHaveTitle(/succès — Achievers$/);
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /guide/i);
  });

  test('mène de l’accueil à tous les guides', async ({ page, request }) => {
    const home = await (await request.get('/')).text();
    expect(home).toMatch(/<a\b[^>]*href="\/guides"/);
    expect(home).toMatch(/<a\b[^>]*href="\/jeux\/hades"/);

    // Un nom trop long se coupe au lieu d'élargir la page sur un téléphone.
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/guides');
    await ready(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await page.goto('/');
    await ready(page);
    await page.locator('#contenu').getByRole('link', { name: 'Tous les guides' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Guides 100 %');
    await page
      .getByTestId('guide-link')
      .filter({ hasText: 'Hades' })
      .getByRole('link')
      .first()
      .click();
    await expect(page).toHaveURL(/\/jeux\/hades[^/]*\/guides\/\w+$/);
  });
});
