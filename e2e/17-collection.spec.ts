import { expect, type Page } from '@playwright/test';
import pg from 'pg';
import { closePops, login, ready, test } from './helpers';

const PATHS = ['/boosters', '/boosters/collection', '/boosters/eclats'];
const sheet = (page: Page) => page.locator('dialog.card-sheet');
const wallet = (page: Page) => page.getByTestId('wallet');
const menu = (page: Page, name: string) => page.locator(`nav[aria-label="${name}"] a`);

/** Trois jeux au catalogue, une Mythique chacun pour deux d'entre eux, et un compte prêt à ouvrir. */
async function stock() {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/achievers_test';
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query(`DELETE FROM "CardFamily"`);
    await db.query(`INSERT INTO "CardFamily" ("familyKey", enabled)
      SELECT DISTINCT "familyKey", true FROM "Game"
      WHERE slug IN ('hades', 'portal-2', 'hollow-knight')`);
    await db.query(`INSERT INTO "GameEdition" (id, "familyKey", kind, "assetPath")
      SELECT DISTINCT 'e2e-' || g.slug || '-' || k.kind, g."familyKey", k.kind::"EditionKind",
        '/_proto/' || g.slug || CASE WHEN k.kind = 'MYTHIQUE' THEN '-mythique/' ELSE '/' END
      FROM "Game" g, (VALUES ('RELIEF'), ('VIVANTE'), ('MYTHIQUE')) k(kind)
      WHERE g.slug IN ('hades', 'portal-2', 'hollow-knight')
        AND NOT (g.slug = 'hollow-knight' AND k.kind = 'MYTHIQUE')`);
    await db.query(`UPDATE "User" SET shards = 60, "dailyBoosters" = 2, "dailyAt" = now(),
      "boostersOpened" = 0, "bannerEditionId" = NULL WHERE handle = 'demo'`);
    await db.query(`INSERT INTO "UserEdition" ("userId", "editionId")
      SELECT id, 'e2e-hades-MYTHIQUE' FROM "User" WHERE handle = 'demo'`);
  } finally {
    await db.end();
  }
}

test.beforeEach(stock);

test('la collection et les boosters n’existent que pour la modération', async ({
  page,
  context,
}) => {
  const check = async (who: string, status: number) => {
    for (const path of PATHS)
      expect((await context.request.get(path)).status(), `${who} ${path}`).toBe(status);
  };
  const refused = async (who: string) => {
    for (const action of ['/boosters?/open', '/boosters/collection?/image']) {
      const response = await context.request.post(action, {
        form: { source: 'daily', editionId: 'e2e-hades-RELIEF' },
        headers: { origin: new URL(page.url()).origin },
      });
      expect(response.status(), `${who} ${action}`).toBe(404);
    }
  };
  /** Le menu, la barre du téléphone et les données de la page restent ceux d'avant. */
  const unchanged = async (last: string) => {
    await expect(menu(page, 'Navigation principale')).toHaveText([
      'Accueil',
      'Jeux',
      'Communauté',
      'Achève-les',
    ]);
    await expect(menu(page, 'Navigation mobile')).toHaveText([
      'Accueil',
      'Jeux',
      'Achève-les',
      'Communauté',
      last,
    ]);
    await expect(wallet(page)).toHaveCount(0);
    expect(await page.content()).not.toMatch(/boosters|shards:/);
  };
  await page.goto('/');
  await check('visiteur', 404);
  await refused('visiteur');
  await unchanged('Profil');

  await page.goto('/auth/dev?compte=lea');
  await page.goto('/');
  await check('membre', 404);
  await refused('membre');
  await unchanged('Profil');

  await login(page);
  await check('modération', 200);
  await page.goto('/');
  await expect(wallet(page)).toBeVisible();
  await expect(menu(page, 'Navigation principale')).toContainText(['Collection']);
  await expect(menu(page, 'Navigation mobile')).toHaveText([
    'Accueil',
    'Jeux',
    'Achève-les',
    'Collection',
    'Communauté',
  ]);
});

test('ouvre un booster offert, agrandit une carte et la met sur la boîte', async ({ page }) => {
  await login(page);
  await page.goto('/boosters');
  await ready(page);
  await closePops(page);
  await expect(page.getByRole('heading', { name: '2 boosters offerts' })).toBeVisible();
  await page.getByRole('button', { name: 'Ouvrir un booster offert' }).last().click();
  await page.getByRole('button', { name: 'Ouvrir d’un coup' }).click();
  const recap = page.getByTestId('booster-recap');
  await expect(recap.getByRole('listitem')).toHaveCount(5);
  await recap.getByRole('listitem').first().getByRole('button').click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText('1 / 5');
  await page.keyboard.press('ArrowRight');
  await expect(sheet(page)).toContainText('2 / 5');
  // Le démo n'a pas forcément chaque jeu : on avance jusqu'à une carte dont il a la boîte.
  const set = sheet(page).getByRole('button', { name: 'Mettre en fond de la boîte' });
  // Une annonce peut arriver après coup et couvrir le bouton : on la ferme, puis on réessaie.
  await expect(async () => {
    await closePops(page);
    if (!(await set.isVisible())) await page.keyboard.press('ArrowRight');
    await set.click({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await expect(sheet(page).getByRole('button', { name: 'En fond de ta boîte' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(recap).toBeVisible();
  await recap.getByRole('link', { name: 'Voir ma collection' }).click();
  await expect(page).toHaveURL(/\/boosters\/collection$/);
  await expect(page.getByRole('heading', { name: 'Ma collection', level: 1 })).toBeVisible();
});

test('achète un booster avec des éclats, le solde suit en haut de la page', async ({ page }) => {
  await login(page);
  await page.goto('/boosters');
  await ready(page);
  await closePops(page);
  await expect(wallet(page)).toContainText('60');
  await page.getByRole('button', { name: /^Acheter un booster/ }).click();
  await page.getByRole('button', { name: 'Ouvrir d’un coup' }).click();
  await page.getByRole('button', { name: 'Fermer' }).click();
  await expect(wallet(page)).not.toContainText('60');
  await expect(page.getByText('Booster acheté').first()).toBeVisible();
  await wallet(page).getByRole('button').click();
  await expect(wallet(page).getByRole('link', { name: 'Voir ma collection' })).toBeVisible();
});

test('parcourt la collection, sans dévoiler les cartes à trouver', async ({ page }) => {
  await login(page);
  const response = await page.goto('/boosters/collection');
  expect(await response!.text()).not.toMatch(/_proto\/(portal-2|hollow-knight)/);
  await ready(page);
  await closePops(page);
  await expect(page.getByText('1 sur 8 cartes')).toBeVisible();
  const cards = page.getByRole('button', { name: /^Inspecter/ });
  await expect(cards).toHaveCount(3);

  await page.getByRole('button', { name: 'Inspecter Hades' }).click();
  await expect(sheet(page)).toContainText('Obtenue le');
  await expect(sheet(page).getByRole('button', { name: /^Relief/ })).toBeDisabled();
  await expect(sheet(page).getByRole('link', { name: 'Voir la fiche du jeu' })).toHaveAttribute(
    'href',
    '/jeux/hades',
  );
  // Chaque appui change de carte, et le tour complet revient à la première.
  const seen = new Set<string>();
  for (let i = 0; i < 3; i++) {
    seen.add((await sheet(page).getAttribute('aria-label'))!);
    await page.keyboard.press('ArrowRight');
  }
  expect(seen.size).toBe(3);
  await expect(sheet(page)).toHaveAttribute('aria-label', 'Hades');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'À trouver' }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Chercher un jeu' }).fill('portal');
  await expect(cards).toHaveCount(1);
});
