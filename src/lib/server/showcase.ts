import { db } from './db';
import { chosenCards, userCards } from './queries/library';
import { MAX_SHOWCASE } from './queries/shared';

export async function showcaseSettings(userId: string, q: string) {
  const [profile, cards, pins] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { showcaseCustom: true } }),
    userCards(userId, true),
    db.pinnedGame.findMany({
      where: { userId },
      orderBy: { position: 'asc' },
      select: { game: { select: { slug: true } } },
    }),
  ]);
  const selected = chosenCards(
    cards,
    pins.map((pin) => pin.game.slug),
  );
  const taken = new Set(selected.map((card) => card.id));
  return {
    max: MAX_SHOWCASE,
    custom: profile.showcaseCustom,
    selected,
    available: cards.filter((card) => !taken.has(card.id) && card.name.toLowerCase().includes(q)),
  };
}

export async function setShowcaseMode(userId: string, custom: boolean) {
  await db.user.update({ where: { id: userId }, data: { showcaseCustom: custom } });
}

export async function addShowcaseGame(userId: string, slug: string) {
  const cards = await userCards(userId, true);
  if (!cards.some((card) => card.versions.some((version) => version.slug === slug)))
    return 'not_owned';
  const pins = await db.pinnedGame.findMany({
    where: { userId },
    select: { position: true, game: { select: { slug: true } } },
  });
  // Une carte cachée ou perdue ne prend pas de place dans la vitrine.
  const shown = chosenCards(
    cards,
    pins.map((pin) => pin.game.slug),
  );
  if (shown.length >= MAX_SHOWCASE) return 'full';
  const game = await db.game.findUniqueOrThrow({ where: { slug }, select: { id: true } });
  await db.pinnedGame.createMany({
    data: [
      { userId, gameId: game.id, position: Math.max(-1, ...pins.map((pin) => pin.position)) + 1 },
    ],
    skipDuplicates: true,
  });
  return null;
}

export async function removeShowcaseGames(userId: string, slugs: string[]) {
  await db.pinnedGame.deleteMany({ where: { userId, game: { slug: { in: slugs } } } });
}

export async function moveShowcaseGame(userId: string, slugs: string[], direction: 'up' | 'down') {
  const [cards, allPins] = await Promise.all([
    userCards(userId, true),
    db.pinnedGame.findMany({
      where: { userId },
      orderBy: { position: 'asc' },
      include: { game: { select: { slug: true } } },
    }),
  ]);
  // On échange deux cartes visibles : les épingles d'une carte cachée ne comptent pas.
  const pins = allPins.filter((pin) => chosenCards(cards, [pin.game.slug]).length > 0);
  const index = pins.findIndex((pin) => slugs.includes(pin.game.slug));
  const other = pins[index + (direction === 'up' ? -1 : 1)],
    current = pins[index];
  if (!current || !other) return;
  const key = (gameId: string) => ({ userId_gameId: { userId, gameId } });
  await db.$transaction([
    db.pinnedGame.update({ where: key(current.gameId), data: { position: other.position } }),
    db.pinnedGame.update({ where: key(other.gameId), data: { position: current.position } }),
  ]);
}
