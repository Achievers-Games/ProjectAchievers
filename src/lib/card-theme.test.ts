import { describe, expect, it } from 'vitest';
import { CARD_CATALOGUE, CARD_DRAFTS, publishedCardPath } from './card-catalogue';
import { FRAME_THEMES } from './card-frame';
import chosen from './card-frame-games.json';
import { frameThemeOf, frameThemeOfCard } from './card-theme';

describe('cadre d’un jeu', () => {
  it('suit ses étiquettes Steam', () => {
    // Forza Horizon 5, Resident Evil 4, Stellaris et Battlefield 6, dans l'ordre des votes.
    expect(frameThemeOf({ tags: [699, 1695, 1644, 3859] })).toBe('neon');
    expect(frameThemeOf({ tags: [1667, 3978, 19, 4182] })).toBe('shadow');
    expect(frameThemeOf({ tags: [1755, 4364, 9, 3942] })).toBe('cosmos');
    expect(frameThemeOf({ tags: [1663, 4168, 1678, 3859] })).toBe('tactical');
  });

  it('pèse plus les étiquettes les plus votées', () => {
    expect(frameThemeOf({ tags: [1667, 699] })).toBe('shadow');
    expect(frameThemeOf({ tags: [699, 1667] })).toBe('neon');
  });

  it('garde le cadre Achievers quand rien n’est net', () => {
    expect(frameThemeOf({})).toBe('classic');
    expect(frameThemeOf({ tags: [492, 4182] })).toBe('classic');
  });

  it('fait passer un choix à la main avant les étiquettes', () => {
    expect(frameThemeOf({ steamAppId: '1145360', tags: [699] })).toBe('underworld');
  });

  it('ne range un jeu qu’une fois, dans une catégorie qui existe', () => {
    const ids = Object.values(chosen).flatMap((games) => Object.keys(games));
    expect(new Set(ids).size).toBe(ids.length);
    for (const theme of Object.keys(chosen)) expect(FRAME_THEMES).toContain(theme);
  });

  it('donne un cadre choisi à chaque jeu du catalogue de cartes', () => {
    for (const game of [...CARD_CATALOGUE, ...CARD_DRAFTS])
      expect(frameThemeOf({ steamAppId: game.steamAppId }), game.name).not.toBe('classic');
    const hades = CARD_CATALOGUE.find((game) => game.name === 'Hades')!;
    expect(frameThemeOfCard(publishedCardPath(hades, 'MYTHIQUE'))).toBe('underworld');
  });
});
