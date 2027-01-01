// Tests sur un vrai PostgreSQL : `npm run dev:db` ou le service de la CI.
import 'dotenv/config';
import { afterAll, describe, expect, it } from 'vitest';
import type { EditionKind, User } from '#prisma';
import { db } from './db';
import { setCardsOpeningForTests } from './cards-launch';
import { chooseCover } from './game-covers';
import { gamesFromUrl } from './game-list';
import { upsertGame } from './sync/store';
import { PREFIX, setupIntegration } from './test-helpers';

setupIntegration();
afterAll(() => db.cardFamily.deleteMany({ where: { familyKey: { startsWith: PREFIX } } }));

/** Un joueur avec un jeu commencé, et une image de chaque rareté demandée. */
async function collector(completion: number, kinds: EditionKind[]) {
  // `?joueur=` n'accepte que 24 caractères, comme les pseudos.
  const key = `${PREFIX}-${Math.random().toString().slice(2, 14)}`;
  const user = await db.user.create({ data: { handle: key, displayName: key } });
  const game = await upsertGame({ platform: 'STEAM', platformGameId: key, name: key });
  await db.game.update({ where: { id: game.id }, data: { familyKey: key, familyLocked: true } });
  await db.userGame.create({
    data: { userId: user.id, gameId: game.id, unlockedCount: 1, totalCount: 2, completion },
  });
  await db.cardFamily.create({ data: { familyKey: key, enabled: true } });
  const editions = new Map<EditionKind, string>();
  for (const kind of kinds) {
    const { id } = await db.gameEdition.create({
      data: { familyKey: key, kind, assetPath: `/cartes/${kind}/1/` },
    });
    await db.userEdition.create({ data: { userId: user.id, editionId: id } });
    editions.set(kind, id);
  }
  return { user, editions };
}

const list = async (viewer: User | null, search = '') =>
  (
    await gamesFromUrl(
      new URL(`http://localhost/jeux${search}`),
      viewer && { ...viewer, sessionId: 'test' },
    )
  ).games;

describe('images des boosters sur les jeux', () => {
  it('montre la plus rare, puis celle que le joueur choisit', async () => {
    const { user, editions } = await collector(40, ['RELIEF', 'MYTHIQUE', 'VIVANTE']);
    const [before] = await list(user);
    expect(before?.cover?.kind).toBe('MYTHIQUE');
    expect(before?.covers.map((cover) => cover.kind)).toEqual(['MYTHIQUE', 'VIVANTE', 'RELIEF']);

    expect(await chooseCover(user.id, editions.get('RELIEF')!)).toBe(true);
    expect((await list(user))[0]?.cover?.kind).toBe('RELIEF');
    expect(await chooseCover(user.id, editions.get('VIVANTE')!)).toBe(true);
    expect((await list(user))[0]?.cover?.kind).toBe('VIVANTE');
    expect(await db.userEdition.count({ where: { userId: user.id, equipped: true } })).toBe(1);
  });

  it('refuse une image que le joueur n’a pas', async () => {
    const { editions } = await collector(40, ['RELIEF']);
    const { user } = await collector(40, []);
    expect(await chooseCover(user.id, editions.get('RELIEF')!)).toBe(false);
  });

  it('ne montre aux autres que les images des jeux finis, sans la collection', async () => {
    const started = await collector(40, ['VIVANTE']);
    const finished = await collector(100, ['VIVANTE']);
    const seen = async (owner: typeof started) =>
      (await list(null, `?joueur=${encodeURIComponent(owner.user.handle)}`))[0];
    expect(await seen(started)).toMatchObject({ progress: { completion: 40 }, cover: null });
    expect(await seen(finished)).toMatchObject({ cover: { kind: 'VIVANTE' }, covers: [] });
  });

  it('ne montre rien tant que les boosters sont fermés aux joueurs', async () => {
    const { user } = await collector(40, ['VIVANTE']);
    setCardsOpeningForTests(null);
    try {
      expect((await list(user))[0]).toMatchObject({ cover: null, covers: [] });
    } finally {
      setCardsOpeningForTests(new Date(0));
    }
  });
});
