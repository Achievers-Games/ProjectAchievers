import { describe, expect, it } from 'vitest';
import { db } from './db';
import { MAX_SHOWCASE } from './queries/shared';
import {
  addShowcaseGame,
  moveShowcaseGame,
  removeShowcaseGames,
  setShowcaseMode,
  showcaseSettings,
} from './showcase';
import { PREFIX, setupIntegration } from './test-helpers';

setupIntegration();
const unique = () => `${PREFIX}-${Math.random()}`;
const player = () => db.user.create({ data: { handle: unique(), displayName: PREFIX } });
async function card(userId: string, hidden = false) {
  return db.game.create({
    data: {
      platform: 'STEAM',
      platformGameId: unique(),
      slug: unique(),
      name: `${PREFIX} carte`,
      totalAchievements: 1,
      tier: 1,
      players: { create: { userId, completion: 100, unlockedCount: 1, totalCount: 1, hidden } },
    },
  });
}
const pins = (userId: string) =>
  db.pinnedGame.findMany({ where: { userId }, orderBy: { position: 'asc' } });

describe('personnalisation de la vitrine', () => {
  it('refuse une carte cachée ou appartenant à un autre joueur, et évite les doublons', async () => {
    const user = await player(),
      other = await player();
    const owned = await card(user.id),
      hidden = await card(user.id, true),
      foreign = await card(other.id);
    expect(await addShowcaseGame(user.id, hidden.slug)).toBe('not_owned');
    expect(await addShowcaseGame(user.id, foreign.slug)).toBe('not_owned');
    expect(await addShowcaseGame(user.id, owned.slug)).toBeNull();
    expect(await addShowcaseGame(user.id, owned.slug)).toBeNull();
    expect(await pins(user.id)).toHaveLength(1);
    await addShowcaseGame(other.id, foreign.slug);
    await removeShowcaseGames(user.id, [owned.slug, foreign.slug]);
    expect(await pins(user.id)).toHaveLength(0);
    expect(await pins(other.id)).toHaveLength(1);
  });

  it('limite les cartes visibles sans compter les anciennes épingles cachées', async () => {
    const user = await player(),
      hidden = await card(user.id, true);
    await db.pinnedGame.create({ data: { userId: user.id, gameId: hidden.id, position: 0 } });
    const cards = [];
    for (let i = 0; i <= MAX_SHOWCASE; i++) cards.push(await card(user.id));
    for (const owned of cards.slice(0, MAX_SHOWCASE))
      expect(await addShowcaseGame(user.id, owned.slug)).toBeNull();
    expect(await addShowcaseGame(user.id, cards[MAX_SHOWCASE]!.slug)).toBe('full');
    expect((await showcaseSettings(user.id, '')).selected).toHaveLength(MAX_SHOWCASE);
  });

  it('déplace les cartes visibles en ignorant les épingles cachées et les demandes hors limites', async () => {
    const user = await player();
    const first = await card(user.id),
      hidden = await card(user.id, true),
      last = await card(user.id);
    await db.pinnedGame.createMany({
      data: [first, hidden, last].map((game, position) => ({
        userId: user.id,
        gameId: game.id,
        position,
      })),
    });
    await moveShowcaseGame(user.id, [last.slug], 'up');
    expect((await pins(user.id)).map((pin) => pin.gameId)).toEqual([last.id, hidden.id, first.id]);
    await moveShowcaseGame(user.id, [last.slug], 'up');
    await moveShowcaseGame(user.id, ['not-owned'], 'down');
    expect((await pins(user.id)).map((pin) => pin.gameId)).toEqual([last.id, hidden.id, first.id]);
    await setShowcaseMode(user.id, true);
    expect((await showcaseSettings(user.id, '')).custom).toBe(true);
    await setShowcaseMode(user.id, false);
    expect((await showcaseSettings(user.id, '')).custom).toBe(false);
  });
});
