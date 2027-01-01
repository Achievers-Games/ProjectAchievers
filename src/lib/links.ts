import { page } from '$app/state';
import { linkFrom } from './localized-path';

/**
 * Garde la langue de l'adresse dans un lien du site. Les `<a href>` et `<form action>` y passent
 * tous seuls à la compilation (`localized-links.mjs`) ; seuls les `goto` l'appellent à la main.
 */
export const localHref = <T>(href: T) => linkFrom(href, page.url.pathname);
