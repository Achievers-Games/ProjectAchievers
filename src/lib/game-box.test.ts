import { describe, expect, it } from 'vitest';
import { boxArt, boxBrand, boxPosition, colorShare, HERO_RATIO, HEADER_RATIO } from './game-box';

const game = {
  name: 'OneShot',
  slug: 'oneshot',
  platform: 'STEAM' as const,
  headerUrl: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/420530/header.jpg',
};

describe('boîte de jeu', () => {
  it('choisit la marque de la console la plus récente', () => {
    expect(boxBrand({ platform: 'PSN', console: 'PS4/PS5' })).toBe('ps5');
    expect(boxBrand({ platform: 'PSN', console: 'PS3' })).toBe('ps3');
    expect(boxBrand({ platform: 'PSN', console: 'Vita' })).toBe('psvita');
    expect(boxBrand({ platform: 'PSN', console: null })).toBe('ps4');
    expect(boxBrand({ platform: 'XBOX', console: '360' })).toBe('x360');
    expect(boxBrand({ platform: 'XBOX', console: 'One/Series' })).toBe('xbox');
    expect(boxBrand({ platform: 'STEAM' })).toBe('steam');
  });

  it('préfère la grande image relevée par le site', () => {
    const heroUrl = 'https://shared.akamai.steamstatic.com/steam/apps/420530/abc/library_hero.jpg';
    expect(boxArt({ ...game, heroUrl }).hero).toBe(heroUrl);
    expect(boxArt(game).hero).toContain('/420530/library_hero.jpg');
    expect(boxArt(game).focus).toBe(67);
  });

  it('se passe de logo et de grande image hors de Steam', () => {
    const art = boxArt({ ...game, platform: 'PSN', headerUrl: 'https://image.api.example/x.png' });
    expect(art).toMatchObject({ hero: null, logo: null, focus: 50 });
  });

  it('remplace les logos inutilisables par le nom du jeu', () => {
    const headerUrl = game.headerUrl.replace('420530', '252950');
    expect(boxArt({ ...game, headerUrl }).logo).toBeNull();
  });

  it('montre l’image gagnée dans un booster à la place du visuel Steam', () => {
    const cover = {
      editionId: 'e',
      kind: 'VIVANTE' as const,
      assetPath: '/cartes/hades/1/',
      artwork: null,
    };
    expect(boxArt({ ...game, cover })).toMatchObject({
      hero: '/cartes/hades/1/full.jpg',
      header: '/cartes/hades/1/thumb.webp',
      focus: 57,
    });
  });

  it('colorie l’image selon l’avancement', () => {
    const progress = { completion: 40 };
    expect(colorShare({ ...game, totalAchievements: 10, progress })).toBe(40);
    expect(colorShare({ ...game, totalAchievements: 10, progress: null })).toBeNull();
    expect(colorShare({ ...game, totalAchievements: 0, progress })).toBeNull();
  });

  it('garde la tranche à gauche de la face, sans sortir de l’image', () => {
    for (const ratio of [HERO_RATIO, HEADER_RATIO])
      for (const focus of [0, 20, 50, 80, 100]) {
        const cover = boxPosition('cover', focus, ratio);
        const spine = boxPosition('spine', focus, ratio);
        expect(cover).toBeGreaterThan(0);
        expect(cover).toBeLessThanOrEqual(100);
        expect(spine).toBeGreaterThanOrEqual(0);
        expect(spine).toBeLessThan(cover);
      }
  });
});
