import pg from 'pg';
import { expect, type Locator, type Page } from '@playwright/test';
import { test, login, ready, closePops } from './helpers';

// Préparer les listes d'amis avec la seed, dans la base E2E seulement.
const database = new URL(process.env.DATABASE_URL!);
database.pathname = '/achievers_test';
const client = new pg.Client({ connectionString: database.href });
let friendship: { id: string; accepted: boolean } | undefined;
let played: { userId: string; gameId: string }[] = [];
test.beforeAll(async () => {
  await client.connect();
  const pair = await client.query<{ id: string; accepted: boolean }>(`
    SELECT f.id, f.accepted FROM "Friendship" f
    JOIN "User" a ON a.id = f."requesterId" JOIN "User" b ON b.id = f."addresseeId"
    WHERE (a.handle = 'demo' AND b.handle = 'lea') OR (a.handle = 'lea' AND b.handle = 'demo')
  `);
  friendship = pair.rows[0];
  if (friendship)
    await client.query('UPDATE "Friendship" SET accepted = true WHERE id = $1', [friendship.id]);
  else
    await client.query(`
    INSERT INTO "Friendship" (id, "requesterId", "addresseeId", accepted)
    SELECT 'e2e-rails-friend', a.id, b.id, true FROM "User" a CROSS JOIN "User" b
    WHERE a.handle = 'demo' AND b.handle = 'lea'
  `);
  const result = await client.query<{ userId: string; gameId: string }>(`
    UPDATE "UserGame" SET "lastPlayedAt" = NOW()
    WHERE "userId" = (SELECT id FROM "User" WHERE handle = 'lea') AND "lastPlayedAt" IS NULL
    RETURNING "userId", "gameId"
  `);
  played = result.rows;
});
test.afterAll(async () => {
  try {
    if (friendship)
      await client.query('UPDATE "Friendship" SET accepted = $1 WHERE id = $2', [
        friendship.accepted,
        friendship.id,
      ]);
    else await client.query('DELETE FROM "Friendship" WHERE id = $1', ['e2e-rails-friend']);
    for (const row of played)
      await client.query(
        'UPDATE "UserGame" SET "lastPlayedAt" = NULL WHERE "userId" = $1 AND "gameId" = $2',
        [row.userId, row.gameId],
      );
  } finally {
    await client.end();
  }
});

const drops = Array.from({ length: 12 }, (_, index) => ({
  user: { handle: `live-${index}`, displayName: `Direct ${index}`, avatarUrl: null },
  game: { name: 'Hades', slug: 'hades', headerUrl: null, tier: 1 },
  unlockedAt: new Date().toISOString(),
}));
const stream = drops.map((drop) => `data: ${JSON.stringify(drop)}\n\n`).join('');

async function inspectRail(page: Page, shell: Locator) {
  const rail = shell.locator('ul');
  await expect(rail).toHaveAttribute('aria-labelledby', /.+/);
  const overflowing = await rail.evaluate((node) => node.scrollWidth > node.clientWidth + 1);
  if (!overflowing) {
    await expect(shell.locator('button.carousel-arrow')).toHaveCount(0);
    return;
  }
  const next = shell.getByRole('button', { name: 'Suivant', exact: true });
  const previous = shell.getByRole('button', { name: 'Précédent', exact: true });
  // Sous 640px on fait glisser la rangée au doigt : pas de flèche, et toute la largeur pour les cartes.
  if (page.viewportSize()!.width < 640) {
    await expect(next).toBeHidden();
    await expect(previous).toBeHidden();
    await rail.evaluate((node) => node.scrollTo({ left: node.scrollWidth, behavior: 'instant' }));
    await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await rail.evaluate((node) => node.scrollTo({ left: 0, behavior: 'instant' }));
    return;
  }
  await next.scrollIntoViewIfNeeded();
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  const box = (await next.boundingBox())!,
    track = (await rail.boundingBox())!;
  expect((await rail.locator(':scope > li').first().boundingBox())!.width).toBeLessThanOrEqual(
    track.width + 1,
  );
  // Les flèches sont à hauteur du titre, à droite : elles ne couvrent jamais une carte.
  expect(box.y + box.height).toBeLessThanOrEqual(track.y + 1);
  expect(box.x + box.width).toBeLessThanOrEqual(track.x + track.width + 1);
  await next.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  expect(Math.abs((await next.boundingBox())!.x - box.x)).toBeLessThan(1);
  await expect(previous).toBeEnabled();
  for (let i = 0; i < 20; i++) {
    const position = await rail.evaluate((node) => ({
      left: node.scrollLeft,
      max: node.scrollWidth - node.clientWidth,
    }));
    if (position.left >= position.max - 1) break;
    await next.click();
    await expect
      .poll(() => rail.evaluate((node) => node.scrollLeft))
      .toBeGreaterThan(position.left);
  }
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await previous.click();
  await expect(next).toBeEnabled();
  await rail.evaluate((node) => node.scrollTo({ left: 0, behavior: 'instant' }));
  await expect(previous).toBeDisabled();
}

for (const width of [390, 1440]) {
  test(`toutes les listes de l'accueil partagent les contrôles à ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/cartes', (route) =>
      route.fulfill({ contentType: 'text/event-stream', body: stream }),
    );
    await login(page);
    await ready(page);
    await closePops(page);
    await expect(page.locator('section[aria-labelledby="direct"] .live-rail > li')).toHaveCount(12);
    // Chaque groupe montre une rangée à la fois : on les ouvre toutes, une par une.
    const seen: string[] = [];
    for (const group of ['mes-jeux', 'mes-amis']) {
      const section = page.locator(`section.home-tabs[aria-labelledby="${group}"]`);
      const tabs = await section.getByRole('tab').all();
      expect(tabs.length).toBeGreaterThanOrEqual(2);
      for (const tab of tabs) {
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        const shell = section.locator('.scroll-rail');
        await expect(shell).toHaveCount(1);
        seen.push((await shell.locator('ul').getAttribute('aria-labelledby'))!);
        await inspectRail(page, shell);
      }
    }
    expect(seen).toEqual(expect.arrayContaining(['amis-jouent', 'amis-succes']));
    await inspectRail(page, page.locator('section[aria-labelledby="direct"] .scroll-rail'));
    const ids = await page
      .locator('.scroll-rail ul')
      .evaluateAll((nodes) => nodes.map((node) => node.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.locator('section[aria-labelledby="direct"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('rails.png') });
  });
}

test('les arrivées en direct et le redimensionnement actualisent les contrôles', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/cartes', async (route) => {
    await pending;
    await route.fulfill({ contentType: 'text/event-stream', body: stream });
  });
  await login(page);
  await ready(page);
  await closePops(page);
  const shell = page.locator('section[aria-labelledby="direct"] .scroll-rail');
  await expect(shell.locator('ul > li')).not.toHaveCount(12);
  release();
  await expect(shell.locator('ul > li')).toHaveCount(12);
  await expect(shell).toHaveAttribute('data-overflow', 'true');
  await inspectRail(page, shell);
  await page.setViewportSize({ width: 390, height: 900 });
  await inspectRail(page, shell);
});

test('le carrousel garde sa bannière après un changement de largeur', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await ready(page);
  const third = page.getByRole('button', { name: 'Aller à la bannière 3' });
  await third.click();
  await expect(third).toHaveAttribute('aria-current', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(third).toHaveAttribute('aria-current', 'true');
  await page.getByRole('button', { name: 'Bannière suivante' }).click();
  await expect(page.getByRole('button', { name: 'Aller à la bannière 4' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.getByRole('button', { name: 'Bannière suivante' }).click();
  await expect(page.getByRole('button', { name: 'Aller à la bannière 1' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});
