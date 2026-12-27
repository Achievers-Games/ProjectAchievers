/** La fiche d'un jeu montre cinq avis écrits ; « Afficher plus » en ajoute vingt. */
export const REVIEWS_STEP = 5;
const REVIEWS_MORE = 20;
const REVIEWS_MAX = 505;
export const REVIEWS_PARAM = 'avis';

/** Le nombre d'avis demandé dans l'adresse, plafonné. */
export function reviewLimit(url: { searchParams: Pick<URLSearchParams, 'get'> }): number {
  const asked = Number(url.searchParams.get(REVIEWS_PARAM));
  return Number.isSafeInteger(asked)
    ? Math.min(Math.max(asked, REVIEWS_STEP), REVIEWS_MAX)
    : REVIEWS_STEP;
}

/** L'adresse qui en montre davantage, ou `null` au plafond. */
export function moreReviewsHref(
  url: Pick<URL, 'href'> & Parameters<typeof reviewLimit>[0],
): string | null {
  const limit = reviewLimit(url);
  if (limit >= REVIEWS_MAX) return null;
  const next = new URL(url.href);
  next.searchParams.set(REVIEWS_PARAM, String(limit + REVIEWS_MORE));
  return `${next.pathname}${next.search}`;
}
