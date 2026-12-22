import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import { db } from './db';
import { editionTitle, fillGuideSteps } from './guide-editions';
import { homeRails, refreshHomeRails, staleHomeRails } from './home-rails';
import { playerHead } from './queries';
import { dismissSuggestion } from './recommendations';
import { PREFIX, identity, setupIntegration } from './test-helpers';

setupIntegration();

async function player() {
  const created = await resolveIdentity(identity(), null);
  if (!created.ok) throw new Error('Joueur manquant');
  return created.userId;
}

async function owned(
  userId: string,
  name: string,
  data: { completion?: number; playtimeMinutes?: number; hidden?: boolean } = {},
  game: { adultOnly?: boolean; familyKey?: string; console?: string } = {},
) {
  const id = `${PREFIX}-${Math.random()}`;
  const row = await db.game.create({
    data: {
      platform: 'PSN',
      platformGameId: id,
      slug: id,
      name: `${PREFIX} ${name}`,
      headerUrl: 'https://example.test/header.jpg',
      totalAchievements: 10,
      ...game,
    },
  });
  await db.userGame.create({ data: { userId, gameId: row.id, ...data } });
  return row;
}

const item = (gameId: string) => ({
  game: { id: gameId, name: 'x', slug: 'x', platform: 'PSN', console: null, headerUrl: null },
  tier: 1,
  progress: { unlockedCount: 0, completion: 0, platinum: false },
  points: 10,
  hours: 1,
});

/** Des rangées déjà préparées, sans passer par le calcul des goûts. */
const stored = (userId: string, ids: string[], computedAt = new Date()) =>
  db.homeRails.create({
    data: {
      userId,
      showAdult: false,
      suggested: { finish: [], start: ids.map(item) },
      profitable: ids.map(item),
      computedAt,
    },
  });
const shown = async (userId: string) =>
  (await homeRails(userId)).profitable.map((entry) => entry.game.id);

describe('suggestions préparées', () => {
  it('range le premier calcul et le ressert', async () => {
    const userId = await player();
    expect(await homeRails(userId)).toEqual({ suggested: null, profitable: [] });
    expect(await db.homeRails.count({ where: { userId } })).toBe(1);
    expect(await homeRails(userId)).toEqual({ suggested: null, profitable: [] });
  });

  it('retire aussitôt un jeu fini, caché, écarté ou quitté, et montre la progression du moment', async () => {
    const userId = await player();
    const games = [];
    for (const name of ['reste', 'fini', 'caché', 'écarté', 'quitté'])
      games.push(await owned(userId, name));
    const [stays, done, hidden, dismissed, gone] = games.map((game) => game.id) as [
      string,
      string,
      string,
      string,
      string,
    ];
    await stored(
      userId,
      games.map((game) => game.id),
    );
    expect(await shown(userId)).toHaveLength(5);
    const where = (gameId: string) => ({ userId_gameId: { userId, gameId } });
    await db.userGame.update({ where: where(stays), data: { completion: 40, unlockedCount: 4 } });
    await db.userGame.update({ where: where(done), data: { completion: 100 } });
    await db.userGame.update({ where: where(hidden), data: { hidden: true } });
    await dismissSuggestion(userId, dismissed, true);
    await db.userGame.delete({ where: where(gone) });
    const rails = await homeRails(userId);
    expect(rails.profitable.map((entry) => entry.game.id)).toEqual([stays]);
    expect(rails.suggested?.start[0]?.progress).toMatchObject({ completion: 40, unlockedCount: 4 });
  });

  it('refait après une synchronisation les seules rangées périmées', async () => {
    const userId = await player();
    const game = await owned(userId, 'périmé');
    const old = new Date(Date.now() - 60_000);
    await stored(userId, [game.id], old);
    await refreshHomeRails(userId);
    expect(await shown(userId)).toEqual([game.id]);
    await staleHomeRails(userId);
    await refreshHomeRails(userId);
    // Le vrai calcul ne connaît pas la durée de ce jeu : il ne le propose pas.
    expect(await shown(userId)).toEqual([]);
    const row = await db.homeRails.findFirstOrThrow({ where: { userId } });
    expect(row.computedAt.getTime()).toBeGreaterThan(old.getTime());
  });
});

describe('haut de l’accueil', () => {
  it('résume la bibliothèque en une lecture', async () => {
    const userId = await player();
    await owned(userId, 'fini', { completion: 100 }, { familyKey: `${PREFIX}-f`, console: 'PS4' });
    await owned(userId, 'fini', { completion: 20 }, { familyKey: `${PREFIX}-f`, console: 'PS5' });
    const closest = await owned(userId, 'proche', { completion: 80, playtimeMinutes: 900 });
    const barely = await owned(userId, 'lancé', { playtimeMinutes: 30 });
    await owned(userId, 'caché', { completion: 99, playtimeMinutes: 5, hidden: true });
    await owned(userId, 'adulte', { completion: 95, playtimeMinutes: 5 }, { adultOnly: true });
    expect(await playerHead(userId)).toEqual({
      games: 4,
      finished: 1,
      closest: expect.objectContaining({ slug: closest.slug, completion: 80 }),
      barelyPlayed: expect.objectContaining({ slug: barely.slug, minutes: 30 }),
    });
    expect(await playerHead(await player())).toEqual({
      games: 0,
      finished: 0,
      closest: null,
      barelyPlayed: null,
    });
  });
});

describe('cases des guides', () => {
  it('compte les guides qui ne l’étaient pas, et le titre traduit suit ce compte', async () => {
    const authorId = await player();
    const contentMd = '- [ ] Un\n- [ ] Deux';
    const { id: gameId } = await owned(authorId, 'guidé');
    const guide = await db.guide.create({
      data: { authorId, contentMd, gameId, title: 'Mon guide' },
    });
    await fillGuideSteps();
    expect((await db.guide.findUniqueOrThrow({ where: { id: guide.id } })).steps).toBe(2);
    const official = { curatedKey: 'STEAM:1030300:JEU', title: 'Guide complet', locale: 'fr' };
    expect(editionTitle({ ...official, steps: 51 }, 'es')).toContain('Guía completa');
    expect(editionTitle({ ...official, steps: 50 }, 'es')).toBe('Guide complet');
    expect(editionTitle({ ...official, steps: 51 }, 'fr')).toBe('Guide complet');
  });
});
