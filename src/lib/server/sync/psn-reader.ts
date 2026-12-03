import {
  getTitleTrophies,
  getTitleTrophyGroups,
  getUserTitles,
  getUserTrophiesEarnedForTitle,
  type TrophyTitle,
} from 'psn-api';
import { baseLocale, type Locale } from '#lib/paraglide/runtime';
import { logger } from '#lib/logger';
import { psnAuthorization } from '../providers/psn';
import { assertPsnResponse, PSN_LANGUAGES } from './psn-data';

const PAGE = 800;
const log = logger('PlayStation');

/** Le service dépend de la génération du jeu, qui n'est pas conservée : PS5 d'abord. */
export async function fetchPsnTexts(titleId: string, locale: Locale) {
  const authorization = await psnAuthorization();
  const headerOverrides = { 'Accept-Language': PSN_LANGUAGES[locale] };
  const read = (npServiceName: 'trophy' | 'trophy2') =>
    getTitleTrophies(authorization, titleId, 'all', { npServiceName, headerOverrides });

  let catalog = await read('trophy2');
  if (!catalog.trophies) catalog = await read('trophy');
  assertPsnResponse(catalog);
  return catalog.trophies.map((trophy) => ({
    platformAchievementId: String(trophy.trophyId),
    name: trophy.trophyName ?? '',
    description: trophy.trophyDetail ?? '',
  }));
}

export async function allTitles(accountId: string) {
  const authorization = await psnAuthorization();
  const titles: TrophyTitle[] = [];
  for (let offset = 0; ;) {
    const page = await getUserTitles(authorization, accountId, { limit: PAGE, offset });
    assertPsnResponse(page);
    titles.push(...page.trophyTitles);
    if (!page.nextOffset) return titles;
    if (!Number.isSafeInteger(page.nextOffset) || page.nextOffset <= offset) {
      throw new Error('PSN : pagination des titres sans progression');
    }
    offset = page.nextOffset;
  }
}

export async function readPsnTitle(accountId: string, title: TrophyTitle) {
  const authorization = await psnAuthorization();
  const options = { npServiceName: title.npServiceName };
  // Dans la langue de base du site, comme Steam : sans elle, Sony répond dans celle du compte
  // de service, et les noms ne se comparent plus d'une plateforme à l'autre (familles, guides).
  const catalogOptions = {
    ...options,
    headerOverrides: { 'Accept-Language': PSN_LANGUAGES[baseLocale] },
  };
  const [catalog, progress] = await Promise.all([
    getTitleTrophies(authorization, title.npCommunicationId, 'all', catalogOptions),
    getUserTrophiesEarnedForTitle(
      authorization,
      accountId,
      title.npCommunicationId,
      'all',
      options,
    ),
  ]);
  assertPsnResponse(catalog);
  assertPsnResponse(progress);

  const groups = catalog.hasTrophyGroups
    ? await getTitleTrophyGroups(authorization, title.npCommunicationId, catalogOptions)
        .then((response) => {
          assertPsnResponse(response);
          return new Map(
            response.trophyGroups.map((group) => [group.trophyGroupId, group.trophyGroupName]),
          );
        })
        .catch((cause) => {
          log.warn('Groupes de trophées indisponibles :', cause);
          return null;
        })
    : null;
  return { catalog, progress, groups };
}
