import { fetchRetry } from './errors';

const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';
const STORE = 'https://store.steampowered.com/api/appdetails';

/** Nom et gratuité d'un jeu, selon la boutique : une seule demande par jeu tant que le site tourne. */
const appInfos = new Map<number, { name: string; free: boolean }>();

/**
 * Un jeu gratuit lancé pour la première fois n'entre dans la bibliothèque qu'une fois son temps de
 * jeu compté par Steam. La boutique dit tout de suite qu'il est gratuit, donc à tout le monde.
 * Une réponse manquante ne se garde pas : elle sera redemandée.
 */
export async function steamAppInfo(appId: number) {
  const known = appInfos.get(appId);
  if (known) return known;
  try {
    const response = await fetchRetry(`${STORE}?appids=${appId}&filters=basic`);
    const data = (await response.json()) as Record<
      string,
      { success?: boolean; data?: { name?: string; is_free?: boolean } } | undefined
    >;
    const app = data[appId]?.data;
    if (!data[appId]?.success || !app?.name) return null;
    const info = { name: app.name, free: app.is_free === true };
    appInfos.set(appId, info);
    return info;
  } catch {
    return null;
  }
}

/**
 * La boutique fournit la vignette officielle. Un HTTP 200 sur une ancienne URL
 * du CDN ne garantit pas que son image corresponde au jeu.
 */
export async function steamImages(appId: string | number) {
  const classic = {
    coverUrl: `${CDN}/${appId}/library_600x900.jpg`,
    headerUrl: `${CDN}/${appId}/header.jpg`,
  };
  try {
    const response = await fetchRetry(`${STORE}?appids=${appId}&filters=basic`, {
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json()) as Record<
      string,
      { data?: { header_image?: string } } | undefined
    >;
    const image = data[appId]?.data?.header_image;
    if (!image) return classic;

    const cover = await fetch(classic.coverUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(3_000),
    }).catch(() => null);
    return { coverUrl: cover?.ok ? classic.coverUrl : image, headerUrl: image };
  } catch {
    return classic;
  }
}
