import { error } from '@sveltejs/kit';
import { env } from '#lib/server/env';
import { baseLocale, locales } from '#lib/paraglide/runtime';
import { localizedPath } from '#lib/localized-path';
import { sitemapEntries, type SitemapEntry } from '#lib/server/queries/sitemap';
import type { RequestHandler } from './$types';

const CACHE_MS = 3_600_000;
/** Les moteurs refusent un plan de plus de 50 000 adresses : au-delà, un index le découpe. */
const PER_FILE = 45_000;

const XML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  "'": '&apos;',
  '"': '&quot;',
};

const escapeXml = (value: string) =>
  value.replace(/[&<>'"]/g, (char) => XML_ENTITIES[char] ?? char);

let cache: { entries: SitemapEntry[]; at: number; xml: Map<string, string> } | null = null;

/**
 * Chaque page une fois, à son adresse française (sans préfixe), avec ses versions dans toutes les langues
 * (hreflang) : les moteurs découvrent ainsi les huit langues sans un plan huit fois plus long.
 */
const urlset = (origin: string, list: SitemapEntry[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${list
    .map(({ path, updated }) => {
      const alternates = locales
        .map(
          (locale) =>
            `<xhtml:link rel="alternate" hreflang="${locale}" href="${escapeXml(origin + localizedPath(path, locale))}"/>`,
        )
        .join('');
      const fallback = `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(origin + path)}"/>`;
      return `<url><loc>${escapeXml(origin + localizedPath(path, baseLocale))}</loc>${updated ? `<lastmod>${updated.toISOString()}</lastmod>` : ''}${alternates}${fallback}</url>`;
    })
    .join('')}</urlset>`;

const sitemapIndex = (origin: string, files: number) =>
  `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from(
    { length: files },
    (_, index) =>
      `<sitemap><loc>${escapeXml(`${origin}/sitemap.xml?page=${index + 1}`)}</loc></sitemap>`,
  ).join('')}</sitemapindex>`;

export const GET: RequestHandler = async ({ url }) => {
  // Le plan du site change lentement : une heure de cache suffit, pour tous les visiteurs.
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    cache = { entries: await sitemapEntries(), at: Date.now(), xml: new Map() };
  }
  const origin = env().ORIGIN;
  const files = Math.ceil(cache.entries.length / PER_FILE);
  const asked = url.searchParams.get('page');

  // Le XML aussi est gardé l'heure durant : le reconstruire à chaque passage de robot coûte cher.
  let xml = cache.xml.get(asked ?? '');
  if (!xml) {
    if (asked === null) {
      xml = files > 1 ? sitemapIndex(origin, files) : urlset(origin, cache.entries);
    } else {
      const index = Number(asked);
      if (!Number.isInteger(index) || index < 1 || index > files) error(404);
      xml = urlset(origin, cache.entries.slice((index - 1) * PER_FILE, index * PER_FILE));
    }
    cache.xml.set(asked ?? '', xml);
  }
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
