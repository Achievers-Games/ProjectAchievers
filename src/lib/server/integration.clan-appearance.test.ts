// Tests sur un vrai PostgreSQL : le chef personnalise son clan, et personne d'autre.
import { afterAll, describe, expect, it } from 'vitest';
import { db } from './db';
import { resolveIdentity } from './accounts';
import { PREFIX, identity, setupIntegration } from './test-helpers';
import {
  chooseClanArt,
  chooseClanFrame,
  clanArt,
  clanDressing,
  saveClanLook,
} from './clan-appearance';
import { checkClanAchievements } from './clan-achievements';
import { equipAvatar, saveProfileLook } from './profile-dressing';

afterAll(() => db.clan.deleteMany({ where: { name: { startsWith: PREFIX } } }));
setupIntegration();

const unique = () => `${PREFIX}-${Math.random().toString(36).slice(2)}`;

async function player() {
  const result = await resolveIdentity(identity(), null);
  if (!result.ok) throw new Error('Missing player');
  return db.user.findUniqueOrThrow({ where: { id: result.userId } });
}

async function clanWith(owner: string, member: string) {
  const slug = unique();
  const clan = await db.clan.create({ data: { name: `${PREFIX} ${slug}`, slug } });
  await db.clanMember.createMany({
    data: [
      { clanId: clan.id, userId: owner, role: 'OWNER' },
      { clanId: clan.id, userId: member, role: 'MEMBER' },
    ],
  });
  return clan;
}

const game = (data: { adultOnly?: boolean; heroUrl?: string | null } = {}) =>
  db.game.create({
    data: {
      platform: 'STEAM',
      platformGameId: unique(),
      slug: unique(),
      name: `${PREFIX} ${unique()}`,
      headerUrl: 'https://test/header',
      heroUrl: 'https://test/hero',
      artUrl: 'https://test/art',
      ...data,
    },
  });

describe('personnalisation du clan', () => {
  it('prend la bannière et le fond dans les jeux des membres, jamais pour adultes', async () => {
    // L'un après l'autre : créés ensemble, ils se disputeraient le même pseudo.
    const owner = await player();
    const member = await player();
    const outsider = await player();
    const clan = await clanWith(owner.id, member.id);
    const [shared, adult, foreign] = await Promise.all([game(), game({ adultOnly: true }), game()]);
    await db.userGame.createMany({
      data: [
        { userId: member.id, gameId: shared.id },
        { userId: member.id, gameId: adult.id },
        { userId: outsider.id, gameId: foreign.id },
      ],
    });

    expect(await chooseClanArt(member.id, clan.slug, 'banniere', shared.id)).toBe(false);
    expect(await chooseClanArt(owner.id, clan.slug, 'banniere', foreign.id)).toBe(false);
    expect(await chooseClanArt(owner.id, clan.slug, 'banniere', adult.id)).toBe(false);
    expect(await chooseClanArt(owner.id, clan.slug, 'banniere', shared.id)).toBe(true);
    expect(await chooseClanArt(owner.id, clan.slug, 'fond', shared.id)).toBe(true);
    expect(await clanArt(clan.slug)).toMatchObject({
      banner: { name: shared.name, images: expect.arrayContaining(['https://test/hero']) },
      background: { name: shared.name, cover: true },
    });

    const panel = await clanDressing(owner.id, clan.slug, 'banniere', { q: PREFIX });
    expect(panel && 'games' in panel && panel.games.map((row) => row.id)).toEqual([shared.id]);
    expect(await clanDressing(member.id, clan.slug, 'banniere')).toBeNull();

    expect(await chooseClanArt(owner.id, clan.slug, 'banniere', '')).toBe(true);
    expect((await clanArt(clan.slug)).banner).toBeNull();
  });

  it('garde le cadre choisi par le chef quand le clan en gagne un nouveau', async () => {
    const owner = await player();
    const member = await player();
    const clan = await clanWith(owner.id, member.id);
    const unlocks = (count: number) =>
      db.clanUnlock.createMany({
        data: Array.from({ length: count }, (_, index) => ({
          clanId: clan.id,
          code: `${PREFIX}-${index}`,
        })),
        skipDuplicates: true,
      });
    await unlocks(5);
    expect(await chooseClanFrame(owner.id, clan.slug, 'clan-2')).toBe(false);
    expect(await chooseClanFrame(member.id, clan.slug, 'clan-1')).toBe(false);
    expect(await chooseClanFrame(owner.id, clan.slug, 'none')).toBe(true);
    expect(await db.clan.findUniqueOrThrow({ where: { id: clan.id } })).toMatchObject({
      frame: null,
      frameChoice: 'none',
    });

    await unlocks(15);
    await checkClanAchievements(clan.id);
    expect((await db.clan.findUniqueOrThrow({ where: { id: clan.id } })).frame).toBeNull();
    expect(await chooseClanFrame(owner.id, clan.slug, 'clan-1')).toBe(true);
    expect((await db.clan.findUniqueOrThrow({ where: { id: clan.id } })).frame).toBe('clan-1');
    expect(await chooseClanFrame(owner.id, clan.slug, '')).toBe(true);
    expect((await db.clan.findUniqueOrThrow({ where: { id: clan.id } })).frame).toBe('clan-2');
  });
});

describe('validation du mode personnalisation', () => {
  it('enregistre d’un coup les essais du chef, et s’arrête au premier choix refusé', async () => {
    const owner = await player();
    const member = await player();
    const clan = await clanWith(owner.id, member.id);
    const shown = await game();
    await db.userGame.create({ data: { userId: member.id, gameId: shown.id } });

    expect(await saveClanLook(member.id, clan.slug, { banner: shown.id })).toBe('art');
    expect(
      await saveClanLook(owner.id, clan.slug, { frame: 'none', banner: shown.id, background: '' }),
    ).toBeNull();
    expect(await db.clan.findUniqueOrThrow({ where: { id: clan.id } })).toMatchObject({
      frameChoice: 'none',
      bannerGameId: shown.id,
      backgroundGameId: null,
    });
    expect(await saveClanLook(owner.id, clan.slug, { frame: 'clan-9' })).toBe('frame');
  });

  it('enregistre d’un coup les essais du joueur, sans équiper ce qu’il n’a pas', async () => {
    const user = await player();
    const chosen = await game();
    await db.userGame.create({ data: { userId: user.id, gameId: chosen.id } });
    expect(
      await saveProfileLook(user.id, {
        avatar: '',
        title: '',
        banner: `game:${chosen.id}`,
        background: 'off',
      }),
    ).toEqual({ avatarChanged: expect.any(Boolean) });
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      avatarUrl: null,
      bannerGameId: chosen.id,
      backgroundOff: true,
    });
    expect(await saveProfileLook(user.id, { frame: 'scorpion' })).toEqual({ failure: 'frame' });
    expect(await saveProfileLook(user.id, { banner: 'reward' })).toEqual({ failure: 'reward' });
  });
});

describe('avatar du profil', () => {
  it('n’accepte que l’image d’un compte lié, animation comprise', async () => {
    const user = await player();
    expect(await equipAvatar(user.id, 'https://test/free.png')).toBeNull();
    await db.linkedAccount.updateMany({
      where: { userId: user.id },
      data: { avatarUrl: 'https://test/linked.png', avatarMotionUrl: 'https://test/linked.gif' },
    });
    expect(await equipAvatar(user.id, 'https://test/linked.png')).toEqual({ changed: true });
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      avatarUrl: 'https://test/linked.png',
      avatarMotionUrl: 'https://test/linked.gif',
    });
    expect(await equipAvatar(user.id, '')).toEqual({ changed: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).avatarUrl).toBeNull();
  });
});
