// Tests sur un vrai PostgreSQL : `npm run dev:db` ou le service de la CI.
import 'dotenv/config';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import { db } from './db';
import { neighbourGuides } from './queries/achievement-page';
import { neighbourGames } from './queries/game-page';
import { identity, PREFIX, setupIntegration } from './test-helpers';

setupIntegration();

const create = (name: string, more: { adultOnly?: boolean; familyKey?: string } = {}) =>
  db.game.create({
    data: {
      name: `${PREFIX} ${name}`,
      slug: `${PREFIX}-${Math.random()}`,
      platform: 'STEAM',
      platformGameId: `${PREFIX}-${Math.random()}`,
      ...more,
    },
  });
type Game = Awaited<ReturnType<typeof create>>;

describe('liens entre voisins', () => {
  let games: Game[];
  let adult: Game;

  beforeAll(async () => {
    games = [];
    // Deux jeux du même nom : aucun ne doit disparaître derrière l'autre.
    for (const name of ['a', 'b', 'c', 'c', 'd', 'e', 'f']) games.push(await create(name));
    adult = await create('d bis', { adultOnly: true });
  });

  it('lie chaque jeu depuis au moins un autre, sans les jeux adultes', async () => {
    const linked = new Set<string>();
    for (const game of games) {
      const list = await neighbourGames(game);
      expect(list.map((item) => item.slug)).not.toContain(game.slug);
      expect(list.length).toBeLessThanOrEqual(8);
      for (const item of list) linked.add(item.slug);
    }
    expect(games.filter((game) => !linked.has(game.slug))).toEqual([]);
    expect(linked.has(adult.slug)).toBe(false);
    const shown = await neighbourGames(games[4]!, true);
    expect(shown.map((item) => item.slug)).toContain(adult.slug);
  });

  it('laisse de côté les autres versions du même jeu', async () => {
    const familyKey = `${PREFIX}-famille`;
    const one = await create('g', { familyKey });
    const two = await create('g', { familyKey });
    const slugs = (await neighbourGames(one)).map((item) => item.slug);
    expect(slugs).not.toContain(two.slug);
    expect(slugs).toContain(games[6]!.slug);
  });

  it('mène aux succès qui ont un guide publié, jamais aux succès cachés', async () => {
    const result = await resolveIdentity(identity(), null);
    if (!result.ok) throw new Error('compte non créé');
    const gameId = games[0]!.id;
    const add = async (key: string, hidden: boolean, guided: boolean) =>
      db.achievement.create({
        data: {
          gameId,
          platformAchievementId: key,
          name: key,
          description: '',
          hidden,
          ...(guided
            ? { guides: { create: { authorId: result.userId, contentMd: 'Texte', locale: 'fr' } } }
            : {}),
        },
      });
    const first = await add('premier', false, true);
    const second = await add('second', false, true);
    await add('secret', true, true);
    await add('sans guide', false, false);
    expect((await neighbourGuides(first)).map((item) => item.id)).toEqual([second.id]);
    expect((await neighbourGuides(second)).map((item) => item.id)).toEqual([first.id]);
  });
});
