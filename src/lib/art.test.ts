import { afterEach, describe, expect, it, vi } from 'vitest';
import { cssArt, firstArt, gameArt } from './art';

describe('images de jeu en fond', () => {
  it('passe par la grande image Steam, l’en-tête en secours', () => {
    expect(gameArt('https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/header.jpg')).toEqual(
      [
        'https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/library_hero.jpg',
        'https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/header.jpg',
      ],
    );
  });

  it('retrouve la grande image d’un jeu récent à l’en-tête à empreinte', () => {
    const header =
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/abc123/header.jpg?t=1700000000';
    expect(gameArt(header)).toEqual([
      'https://cdn.cloudflare.steamstatic.com/steam/apps/2358720/library_hero.jpg',
      header,
    ]);
  });

  it('garde telle quelle l’image d’une autre plateforme', () => {
    const icon = 'https://image.api.playstation.com/trophy/np/icon.png';
    expect(gameArt(icon)).toEqual([icon]);
  });

  it('ne pose que la meilleure image, jamais les secours par-dessous', () => {
    expect(cssArt(['https://x.test/a b.jpg', 'https://x.test/secours.jpg'])).toBe(
      'url("https://x.test/a%20b.jpg")',
    );
    expect(cssArt([])).toBeUndefined();
  });
});

describe('recherche de la première image qui existe', () => {
  /** Un navigateur où seules les images données existent ; retient ce qui a été demandé. */
  function browser(widths: Record<string, number>) {
    const asked: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 0;
        onload?: () => void;
        onerror?: () => void;
        set src(url: string) {
          asked.push(url);
          this.naturalWidth = widths[url] ?? 0;
          queueMicrotask(() => (widths[url] ? this.onload?.() : this.onerror?.()));
        }
      },
    );
    return asked;
  }
  const search = (images: string[]) =>
    new Promise<{ url: string; width: number } | null>((done) => {
      firstArt(images, done);
    });
  afterEach(() => vi.unstubAllGlobals());

  it('s’arrête à la première, sans demander les suivantes', async () => {
    const asked = browser({ grande: 1920, petite: 460 });
    expect(await search(['grande', 'petite'])).toEqual({ url: 'grande', width: 1920 });
    expect(asked).toEqual(['grande']);
  });

  it('passe à la suivante si une image manque', async () => {
    const asked = browser({ petite: 460 });
    expect(await search(['grande', 'petite'])).toEqual({ url: 'petite', width: 460 });
    expect(asked).toEqual(['grande', 'petite']);
    expect(await search(['grande'])).toBeNull();
  });

  it('se tait une fois abandonnée', async () => {
    browser({ grande: 1920 });
    const done = vi.fn();
    firstArt(['grande'], done)();
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
  });
});
