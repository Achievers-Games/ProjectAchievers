// Tests sur un vrai PostgreSQL : les avis des joueurs sur un jeu et leurs moyennes.
import 'dotenv/config';
import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { resolveIdentity } from './accounts';
import { db } from './db';
import { openReports, resolveReport } from './moderation/reports';
import { listGames } from './queries';
import { gameReviews, reviewActions, reviewsOfGames } from './reviews';
import { PREFIX, identity, setupIntegration } from './test-helpers';

setupIntegration();

async function player() {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('compte non créé');
  return db.user.update({ where: { id: result.userId }, data: { isPublic: true } });
}

const createGame = (platform: 'STEAM' | 'PSN', familyKey: string) => {
  const key = `${PREFIX}-avis-${Math.random().toString(36).slice(2)}`;
  return db.game.create({
    data: { platform, platformGameId: key, name: key, slug: key, familyKey, totalAchievements: 10 },
  });
};
const family = () => `${PREFIX}-famille-${Math.random()}`;

const play = (userId: string, gameId: string, playtimeMinutes = 600) =>
  db.userGame.create({ data: { userId, gameId, playtimeMinutes, completion: 40, totalCount: 10 } });

type Player = Awaited<ReturnType<typeof player>>;
const viewer = (user: Player) => ({ ...user, sessionId: 'test' });

function event(user: Player | null, slug: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  const url = new URL(`http://localhost/jeux/${slug}`);
  return {
    request: new Request(url, { method: 'POST', body }),
    url,
    locals: { user },
    params: { slug },
    getClientAddress: () => '127.0.0.1',
  } as unknown as RequestEvent;
}

describe('avis sur un jeu', () => {
  it('réserve l’avis à ceux qui ont joué et refuse les notes hors barème', async () => {
    const game = await createGame('STEAM', family());
    const user = await player();
    const send = (fields: Record<string, string>) =>
      reviewActions.review(event(user, game.slug, fields));
    expect(await send({ rating: '15' })).toMatchObject({ status: 403 });
    await play(user.id, game.id);
    for (const rating of ['', '20.5', '-1', '12.3', 'abc']) {
      expect(await send({ rating })).toMatchObject({ status: 400 });
    }
    expect(await send({ rating: '15', difficulty: '11' })).toMatchObject({ status: 400 });
    expect(await send({ rating: '15,5' })).toMatchObject({ success: expect.any(String) });
    expect((await gameReviews(game, viewer(user))).mine).toMatchObject({
      rating: 15.5,
      difficulty: null,
    });
  });

  it('garde un seul avis par joueur pour toutes les versions du jeu', async () => {
    const key = family();
    const [steam, psn] = [await createGame('STEAM', key), await createGame('PSN', key)];
    const [user, other] = [await player(), await player()];
    await play(user.id, steam.id);
    await play(user.id, psn.id);
    await play(other.id, psn.id);
    await reviewActions.review(event(user, steam.slug, { rating: '10', difficulty: '3' }));
    await reviewActions.review(event(user, psn.slug, { rating: '16', difficulty: '5' }));
    await reviewActions.review(event(other, psn.slug, { rating: '18', content: 'Superbe' }));

    expect(await db.gameReview.count({ where: { userId: user.id } })).toBe(1);
    const page = await gameReviews(steam, null);
    expect(page.summary).toEqual({ rating: 17, difficulty: 5, count: 2 });
    expect(page.histogram).toEqual([0, 0, 0, 0, 2]);
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]).toMatchObject({ rating: 18, completion: 40, playtimeMinutes: 600 });
    expect((await reviewsOfGames([psn.id])).get(psn.id)?.count).toBe(2);

    await reviewActions.deleteReview(event(user, psn.slug, {}));
    expect((await gameReviews(psn, null)).summary?.count).toBe(1);
  });

  it('ne compte qu’une fois un joueur dont les deux avis se retrouvent dans la même famille', async () => {
    const key = family();
    const [a, b] = [await createGame('STEAM', key), await createGame('PSN', key)];
    const user = await player();
    await db.gameReview.create({ data: { userId: user.id, gameId: a.id, rating: 4 } });
    await db.gameReview.create({ data: { userId: user.id, gameId: b.id, rating: 14 } });
    expect((await gameReviews(a, null)).summary).toMatchObject({ rating: 14, count: 1 });
  });

  it('cache le parcours d’un profil privé et les avis des joueurs bloqués', async () => {
    const game = await createGame('STEAM', family());
    const [author, reader] = [await player(), await player()];
    await play(author.id, game.id);
    await reviewActions.review(event(author, game.slug, { rating: '12', content: 'Correct' }));
    await db.user.update({ where: { id: author.id }, data: { isPublic: false } });
    expect((await gameReviews(game, viewer(reader))).entries[0]).toMatchObject({
      completion: null,
      playtimeMinutes: 0,
    });
    await db.block.create({ data: { blockerId: author.id, blockedId: reader.id } });
    expect((await gameReviews(game, viewer(reader))).entries).toEqual([]);
  });

  it('retire de la moyenne un avis masqué, même réécrit par son auteur', async () => {
    const game = await createGame('STEAM', family());
    const [author, reader] = [await player(), await player()];
    await play(author.id, game.id);
    await reviewActions.review(event(author, game.slug, { rating: '1', content: 'Insultes' }));
    const [entry] = (await gameReviews(game, null)).entries;
    await reviewActions.reportReview(
      event(reader, game.slug, { id: entry!.id, reason: 'Insultes' }),
    );
    const report = (await openReports()).find((r) => r.target?.href === `/jeux/${game.slug}#avis`);
    expect(report?.target?.contentMd).toBe('Insultes');
    await resolveReport(report!.id, true);
    await reviewActions.review(event(author, game.slug, { rating: '2', content: 'Encore' }));
    const page = await gameReviews(game, viewer(author));
    expect(page).toMatchObject({ summary: null, entries: [], mine: { rating: 2, hidden: true } });
  });

  it('range et filtre le catalogue et la bibliothèque, les jeux sans avis en dernier', async () => {
    const [good, bad, none] = [
      await createGame('STEAM', family()),
      await createGame('STEAM', family()),
      await createGame('STEAM', family()),
    ];
    const user = await player();
    for (const game of [good, bad, none]) await play(user.id, game.id);
    await reviewActions.review(event(user, good.slug, { rating: '19', difficulty: '8' }));
    await reviewActions.review(event(user, bad.slug, { rating: '5', difficulty: '2' }));
    const ids = [good.id, bad.id, none.id];
    const q = `${PREFIX}-avis`;
    for (const ownerId of [undefined, user.id]) {
      const list = async (filters: Partial<Parameters<typeof listGames>[0]>) =>
        (await listGames({ sort: 'note', page: 1, q, ownerId, ...filters }, user.id)).games
          .map((game) => game.id)
          .filter((id) => ids.includes(id));
      expect(await list({})).toEqual([good.id, bad.id, none.id]);
      expect(await list({ direction: 'asc' })).toEqual([bad.id, good.id, none.id]);
      expect(await list({ sort: 'difficulte', direction: 'asc' })).toEqual([
        bad.id,
        good.id,
        none.id,
      ]);
      expect(await list({ sort: 'nom', difficulty: 'difficile' })).toEqual([good.id]);
      expect(await list({ difficulty: 'facile' })).toEqual([bad.id]);
      expect(await list({ difficulty: 'moyen' })).toEqual([]);
    }
  });
});
