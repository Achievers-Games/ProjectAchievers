import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { SEASON_BANNER_REWARD } from '#lib/season';
import {
  appearanceMode,
  chooseAppearanceGame,
  equipEditionBanner,
  equipProfileFrame,
  equipSeasonBanner,
  refreshSteamBackground,
  setAppearanceMode,
} from './appearance';
import { PREFIX, setupIntegration } from './test-helpers';
import { actions } from '../../routes/u/[handle]/+page.server';

const steamLook = vi.hoisted(() => vi.fn());
vi.mock('./providers/steam', async (original) => ({
  ...(await original<typeof import('./providers/steam')>()),
  fetchSteamLook: steamLook,
}));
beforeEach(() => steamLook.mockReset());
afterAll(() => db.cardFamily.deleteMany({ where: { familyKey: { startsWith: PREFIX } } }));
setupIntegration();

const unique = () => `${PREFIX}-${Math.random()}`;
const player = () => db.user.create({ data: { handle: unique(), displayName: PREFIX } });
const profile = (id: string) => db.user.findUniqueOrThrow({ where: { id } });
const game = () =>
  db.game.create({
    data: {
      platform: 'STEAM',
      platformGameId: unique(),
      slug: unique(),
      name: PREFIX,
      headerUrl: 'https://test/header',
      heroUrl: 'https://test/hero',
      artUrl: 'https://test/art',
    },
  });

describe('équipement des apparences', () => {
  it('isole le fond de la bannière et garde le jeu en réserve en mode Steam', async () => {
    const user = await player(),
      chosen = await game();
    await db.userGame.create({ data: { userId: user.id, gameId: chosen.id } });
    await db.userBanner.create({ data: { userId: user.id, banner: SEASON_BANNER_REWARD } });
    expect(await equipSeasonBanner(user.id, SEASON_BANNER_REWARD)).toBe(true);
    expect(await chooseAppearanceGame(user.id, 'fond', chosen.id)).toBe(true);
    expect(await setAppearanceMode(user.id, 'fond', 'steam')).toBe(true);
    const saved = await profile(user.id);
    expect(saved).toMatchObject({
      backgroundSteam: true,
      backgroundGameId: chosen.id,
      bannerReward: SEASON_BANNER_REWARD,
    });
    expect(appearanceMode(saved, 'banniere')).toBe('reward');
    expect(appearanceMode(saved, 'fond')).toBe('steam');
    await setAppearanceMode(user.id, 'fond', 'off');
    expect(await profile(user.id)).toMatchObject({
      backgroundOff: true,
      backgroundSteam: false,
      backgroundGameId: null,
      bannerReward: SEASON_BANNER_REWARD,
    });
  });

  it('refuse les jeux non possédés, cachés ou sans image adaptée, sans modifier le choix', async () => {
    const user = await player(),
      chosen = await game();
    expect(await chooseAppearanceGame(user.id, 'banniere', chosen.id)).toBe(false);
    await db.userGame.create({ data: { userId: user.id, gameId: chosen.id, hidden: true } });
    expect(await chooseAppearanceGame(user.id, 'fond', chosen.id)).toBe(false);
    await db.userGame.update({
      where: { userId_gameId: { userId: user.id, gameId: chosen.id } },
      data: { hidden: false },
    });
    await db.game.update({ where: { id: chosen.id }, data: { heroUrl: '' } });
    expect(await chooseAppearanceGame(user.id, 'banniere', chosen.id)).toBe(false);
    expect(await chooseAppearanceGame(user.id, 'fond', chosen.id)).toBe(true);
    expect(await profile(user.id)).toMatchObject({
      bannerGameId: null,
      backgroundGameId: chosen.id,
    });
  });

  it('refuse un mode inconnu au lieu d’effacer les réglages existants', async () => {
    const user = await player();
    await db.user.update({ where: { id: user.id }, data: { bannerOff: true } });
    const result = await actions.look!({
      locals: { user },
      params: { handle: user.handle },
      request: new Request(`http://localhost/u/${user.handle}`, {
        method: 'POST',
        body: new URLSearchParams({ cible: 'banniere', mode: 'unexpected' }),
      }),
    } as never);
    expect(result).toMatchObject({ status: 400 });
    expect((await profile(user.id)).bannerOff).toBe(true);
  });

  it('n’équipe que les cadres acquis ou ceux des comptes liés, et retire leur animation au retrait', async () => {
    const user = await player(),
      other = await player();
    await db.userFrame.create({ data: { userId: other.id, frame: 'scorpion' } });
    expect(await equipProfileFrame(user.id, 'scorpion')).toBe(false);
    expect(await equipProfileFrame(user.id, 'https://test/free-frame')).toBe(false);
    expect(await equipProfileFrame(user.id, 'compte:constructor')).toBe(false);
    await db.linkedAccount.create({
      data: {
        userId: user.id,
        provider: 'STEAM',
        providerUserId: unique(),
        displayName: PREFIX,
        frameUrl: 'https://test/frame',
        frameMotionUrl: 'https://test/motion',
      },
    });
    expect(await equipProfileFrame(user.id, 'compte:STEAM')).toBe(true);
    expect(await profile(user.id)).toMatchObject({
      frame: 'https://test/frame',
      frameMotionUrl: 'https://test/motion',
    });
    await db.userFrame.create({ data: { userId: user.id, frame: 'scorpion' } });
    expect(await equipProfileFrame(user.id, 'scorpion')).toBe(true);
    expect(await profile(user.id)).toMatchObject({ frame: 'scorpion', frameMotionUrl: null });
    expect(await equipProfileFrame(user.id, '')).toBe(true);
    expect((await profile(user.id)).frame).toBeNull();
    expect(await db.userFrame.count({ where: { userId: user.id } })).toBe(1);
  });

  it('passe d’une récompense à une édition puis à un jeu sans perdre les gains', async () => {
    const user = await player(),
      chosen = await game();
    const familyKey = unique();
    await db.game.update({ where: { id: chosen.id }, data: { familyKey } });
    const edition = await db.gameEdition.create({
      data: {
        kind: 'RELIEF',
        assetPath: `/cartes/${familyKey}/1`,
        family: { create: { familyKey, enabled: true } },
      },
    });
    expect(await equipSeasonBanner(user.id, SEASON_BANNER_REWARD)).toBe(false);
    expect(await equipEditionBanner(user.id, edition.id)).toBe(false);
    await db.userBanner.create({ data: { userId: user.id, banner: SEASON_BANNER_REWARD } });
    await db.userEdition.create({ data: { userId: user.id, editionId: edition.id } });
    expect(await equipEditionBanner(user.id, edition.id)).toBe(false);
    await db.userGame.create({ data: { userId: user.id, gameId: chosen.id, completion: 100 } });
    expect(await equipSeasonBanner(user.id, SEASON_BANNER_REWARD)).toBe(true);
    expect(await equipEditionBanner(user.id, edition.id)).toBe(true);
    expect(await profile(user.id)).toMatchObject({
      bannerReward: null,
      bannerEditionId: edition.id,
    });
    await equipSeasonBanner(user.id, SEASON_BANNER_REWARD);
    expect(await profile(user.id)).toMatchObject({
      bannerReward: SEASON_BANNER_REWARD,
      bannerEditionId: null,
    });
    await chooseAppearanceGame(user.id, 'banniere', chosen.id);
    expect(await profile(user.id)).toMatchObject({
      bannerReward: null,
      bannerEditionId: null,
      bannerGameId: chosen.id,
    });
    expect(await db.userEdition.count({ where: { userId: user.id } })).toBe(1);
    expect(await db.userBanner.count({ where: { userId: user.id } })).toBe(1);
  });

  it('conserve le fond Steam connu en cas de panne, puis enregistre un changement ou un retrait', async () => {
    const user = await player();
    expect(await refreshSteamBackground(user.id)).toBeNull();
    await db.linkedAccount.create({
      data: {
        userId: user.id,
        provider: 'STEAM',
        providerUserId: unique(),
        displayName: PREFIX,
        backgroundUrl: 'https://test/old',
        backgroundMotionUrl: 'https://test/old-motion',
      },
    });
    steamLook
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ backgroundUrl: 'https://test/new' })
      .mockResolvedValueOnce({});
    expect(await refreshSteamBackground(user.id)).toEqual({
      url: 'https://test/old',
      motion: 'https://test/old-motion',
    });
    expect(await refreshSteamBackground(user.id)).toEqual({
      url: 'https://test/new',
      motion: null,
    });
    expect(await refreshSteamBackground(user.id)).toEqual({ url: null, motion: null });
    expect(
      await db.linkedAccount.findUniqueOrThrow({
        where: { userId_provider: { userId: user.id, provider: 'STEAM' } },
      }),
    ).toMatchObject({ backgroundUrl: null, backgroundMotionUrl: null });
  });
});
