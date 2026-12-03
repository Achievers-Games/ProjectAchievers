import { describe, expect, it, vi } from 'vitest';
import { onePerFamily, profileArt, toBanner, type ArtChoice } from './profile-art';

// Ces règles doivent rester utilisables sans charger de requête ni de connexion à Postgres.
vi.mock('./db', () => {
  throw new Error('Les règles d’apparence ne doivent pas importer la base');
});

const game = {
  name: 'Hades',
  slug: 'hades',
  headerUrl: 'https://cdn.example/header.jpg',
  artUrl: 'https://cdn.example/art.jpg',
  heroUrl: 'https://cdn.example/hero.jpg',
};
const chosen = { ...game, platform: 'STEAM', adultOnly: false, players: [{}] };
const choice = (overrides: Partial<ArtChoice> = {}): ArtChoice => ({
  off: false,
  steam: false,
  game: chosen,
  ...overrides,
});

describe('règles communes des images de profil', () => {
  it('préfère le bandeau pour une bannière et la capture pour un fond, sans doublons', () => {
    expect(toBanner(game).images.slice(0, 2)).toEqual([game.heroUrl, game.artUrl]);
    expect(toBanner(game, 'background')).toMatchObject({ cover: true });
    expect(toBanner(game, 'background').images.slice(0, 2)).toEqual([game.artUrl, game.heroUrl]);
    const images = toBanner({ ...game, heroUrl: game.artUrl }).images;
    expect(new Set(images).size).toBe(images.length);
  });

  it('respecte le retrait et le fond Steam, puis reprend la vitrine si Steam manque', () => {
    const steam = {
      backgroundUrl: 'https://steam.example/bg',
      backgroundMotionUrl: 'https://steam.example/motion',
    };
    expect(
      profileArt(choice({ off: true, steam: true }), steam, [game], false, 'banner'),
    ).toBeNull();
    expect(profileArt(choice({ steam: true }), steam, [game], false, 'banner')).toEqual({
      kind: 'steam',
      images: [steam.backgroundUrl],
      motion: steam.backgroundMotionUrl,
    });
    expect(
      profileArt(choice({ steam: true, game: null }), null, [game], false, 'banner'),
    ).toMatchObject({
      kind: 'game',
      slug: 'hades',
    });
  });

  it('ne divulgue pas un jeu adulte choisi ni un jeu que le joueur ne possède plus', () => {
    const adult = choice({ game: { ...chosen, slug: 'private-choice', adultOnly: true } });
    expect(profileArt(adult, null, [game], false, 'banner')).toMatchObject({ slug: 'hades' });
    expect(profileArt(adult, null, [game], true, 'banner')).toMatchObject({
      slug: 'private-choice',
    });
    expect(
      profileArt(choice({ game: { ...chosen, players: [] } }), null, [], true, 'banner'),
    ).toBeNull();
  });

  it('conserve le choix explicite par famille, sinon la version Steam', () => {
    const rows = [
      { id: 'psn', platform: 'PSN', familyKey: 'same' },
      { id: 'steam', platform: 'STEAM', familyKey: 'same' },
      { id: 'other', platform: 'PSN', familyKey: null },
    ];
    expect(onePerFamily(rows, null).map((row) => row.id)).toEqual(['steam', 'other']);
    expect(onePerFamily(rows, 'psn').map((row) => row.id)).toEqual(['psn', 'other']);
  });
});
