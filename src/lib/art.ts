import type { Attachment } from 'svelte/attachments';

const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

/**
 * Steam a une grande image (1920 × 620) pour la plupart des jeux ; l'en-tête (460 × 215) prend
 * le relais sinon. Les jeux récents ont une adresse d'en-tête à empreinte, sans grande image à
 * côté : le numéro du jeu retrouve celle de l'adresse classique.
 */
export const gameArt = (headerUrl: string) => {
  const steam = /steamstatic\.com\/.*\/apps\/(\d+)\//.exec(headerUrl);
  if (steam) {
    const hero = `${STEAM_CDN}/${steam[1]}/library_hero.jpg`;
    return hero === headerUrl ? [hero] : [hero, headerUrl];
  }
  return headerUrl.endsWith('/header.jpg')
    ? [headerUrl.replace('/header.jpg', '/library_hero.jpg'), headerUrl]
    : [headerUrl];
};

/**
 * L'image à poser en fond CSS : la meilleure, seule. Empilées, les images de secours
 * apparaissaient l'une après l'autre, la plus légère d'abord, avant la bonne.
 */
export const cssArt = (images: string[]) =>
  images[0] ? `url("${encodeURI(images[0])}")` : undefined;

/**
 * Cherche la première image qui existe, sans charger les suivantes. Rend de quoi abandonner la
 * recherche ; `done` reçoit `null` si aucune ne répond.
 */
export function firstArt(
  images: string[],
  done: (found: { url: string; width: number } | null) => void,
) {
  let alive = true;
  const attempt = (index: number) => {
    const url = images[index];
    if (url === undefined) return done(null);
    const probe = new Image();
    probe.onload = () => {
      if (alive) done({ url, width: probe.naturalWidth });
    };
    probe.onerror = () => {
      if (alive) attempt(index + 1);
    };
    // La même adresse que le fond CSS : le navigateur ne la télécharge qu'une fois.
    probe.src = encodeURI(url);
  };
  attempt(0);
  return () => {
    alive = false;
  };
}

/** Sur un élément habillé par `cssArt` : prend l'image de secours si la première n'existe pas. */
export const artFallback =
  (images: string[] | null | undefined): Attachment<HTMLElement> =>
  (node) => {
    // Une image seule n'a pas de secours : rien à surveiller.
    if (!images || images.length < 2) return;
    return firstArt(images, (found) => {
      if (found?.url !== images[0]) {
        node.style.setProperty('--art', (found && cssArt([found.url])) ?? 'none');
      }
    });
  };

/** En dessous, l'image ne couvre plus un écran sans se pixeliser : on la floute en ambiance. */
export const SHARP_WIDTH = 1200;
