import { baseLocale, isLocale, type Locale } from '#lib/paraglide/runtime';
import { parseGameGuideFile, parseGuideFile } from './curated-guides';
import { db } from './db';
import { countChecklist } from './markdown';

type Edition = { locale: Locale; contentMd: string; title?: string };

// Les éditions gardent la clé du guide publié. Elles n'ajoutent ni page ni suivi séparé.
const files = import.meta.glob<string>('/src/lib/guides/locales/*/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const editions = new Map<string, Edition & { steps: number }>();

function register(key: string, edition: Edition) {
  const index = `${key}:${edition.locale}`;
  if (editions.has(index)) throw new Error(`Édition de guide en double : ${index}`);
  editions.set(index, { ...edition, steps: countChecklist(edition.contentMd) });
}

for (const [path, source] of Object.entries(files)) {
  const locale = path.split('/')[5];
  if (!isLocale(locale) || locale === baseLocale)
    throw new Error(`Langue de guide invalide : ${path}`);

  if (path.includes('/jeux/')) {
    const { platform, gameId, title, content } = parseGameGuideFile(source);
    register(`${platform}:${gameId}:JEU`, { locale, title, contentMd: content });
  } else {
    const { platform, gameId, guides } = parseGuideFile(source);
    for (const { achievementId, content } of guides) {
      register(`${platform}:${gameId}:${achievementId}`, { locale, contentMd: content });
    }
  }
}

/** Le nombre de cases d'un guide : rangé avec lui, recompté seulement s'il ne l'est pas encore. */
export const guideSteps = (guide: { steps?: number | null; contentMd: string }) =>
  guide.steps ?? countChecklist(guide.contentMd);

function editionOf(guide: { curatedKey: string | null; locale: string | null }, locale: Locale) {
  if (!guide.curatedKey || guide.locale === locale) return undefined;
  return editions.get(`${guide.curatedKey}:${locale}`);
}

/** Le titre seul, sans relire le texte du guide : l'accueil n'affiche rien d'autre. */
export function editionTitle(
  guide: {
    curatedKey: string | null;
    title: string | null;
    locale: string | null;
    steps: number | null;
  },
  locale: Locale,
) {
  const edition = editionOf(guide, locale);
  return edition && edition.steps === guide.steps ? (edition.title ?? guide.title) : guide.title;
}

/** Compte les cases des guides écrits avant la colonne `steps`, ou sans passer par le site. */
export async function fillGuideSteps() {
  const guides = await db.guide.findMany({
    where: { steps: null },
    select: { id: true, contentMd: true },
  });
  for (const { id, contentMd } of guides) {
    // `contentMd` dans le filtre : un texte modifié entre-temps a déjà son propre compte.
    await db.guide.updateMany({
      where: { id, contentMd, steps: null },
      data: { steps: countChecklist(contentMd) },
    });
    // Chaque rendu occupe le serveur : il répond aux pages entre deux guides.
    await new Promise((resolve) => setImmediate(resolve));
  }
  return guides.length;
}

export function guideEdition<
  T extends {
    curatedKey: string | null;
    contentMd: string;
    locale: string | null;
    steps?: number | null;
  },
>(guide: T, locale: Locale): T | (T & Edition) {
  const edition = editionOf(guide, locale);
  // Les cases enregistrées sont indexées par position sur le guide d'origine.
  if (!edition || edition.steps !== guideSteps(guide)) return guide;
  const { locale: language, title, contentMd } = edition;
  return { ...guide, locale: language, contentMd, ...(title === undefined ? {} : { title }) };
}
