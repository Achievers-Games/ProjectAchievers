import { baseLocale, locales } from '#lib/paraglide/runtime';

/**
 * L'adresse qu'on donne aux moteurs pour une page dans une langue : `/en/…`, `/de/…`, sans barre
 * finale (`/en` pour l'accueil), et l'adresse sans préfixe pour le français. Google gardait déjà
 * celle-ci, et les liens des pages françaises y mènent : déclarer `/fr/…` le contredisait, et chaque page
 * finissait « en double ». `/fr/…` reste servie et désigne cette adresse comme canonique.
 *
 * Construite à la main : le plan du site en demande des milliers, et le motif générique de
 * Paraglide les rendait trop lents (plus de 20 secondes sur le NAS).
 */
export const localizedPath = (path: string, locale: string) =>
  locale === baseLocale ? path : `/${locale}${path === '/' ? '' : path}`;

const PREFIX = new RegExp(`^/(${locales.join('|')})(?=/|$)`);

/** `/en/jeux` → `/jeux` : pour reconnaître une page sans se soucier de la langue de l'adresse. */
export const withoutLocale = (pathname: string) => pathname.replace(PREFIX, '') || '/';

/** Ces adresses n'ont pas de version par langue : interfaces, connexions et fichiers. */
const NEUTRAL = /^\/(?:api|auth|oauth|cartes|dev|_proto)(?:[/?#]|$)/;

/**
 * Un lien du site, dans la langue de l'adresse ouverte : sur `/en/…`, `/jeux` devient `/en/jeux`.
 * Sans préfixe (ou sous `/fr`), il reste tel quel : c'est l'adresse canonique du français.
 */
export function linkFrom<T>(href: T, pathname: string): T | string {
  if (typeof href !== 'string' || !/^\/(?!\/)/.test(href)) return href;
  const locale = PREFIX.exec(pathname)?.[1];
  if (!locale || locale === baseLocale || PREFIX.test(href.split(/[?#]/)[0])) return href;
  if (NEUTRAL.test(href)) return href;
  return `/${locale}${href.replace(/^\/(?=[?#]|$)/, '')}`;
}
