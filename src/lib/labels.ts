import type { CardFrameTheme } from '#lib/card-frame';
import { RARITY_STEPS } from '#lib/collection';
import type { RarityClass } from '#lib/score';
import type { ShardMove } from '#lib/shards';
import type { Platform, Provider, ShardReason, TrophyType } from '#prisma';
import { m } from '#lib/paraglide/messages';
import { getLocale, type Locale } from '#lib/paraglide/runtime';

/** Chaque langue est écrite dans sa propre langue : le visiteur doit pouvoir la retrouver. */
export const LOCALE_LABELS: Record<Locale, string> = {
  fr: 'Français',
  en: 'English',
  es: 'Español',
  de: 'Deutsch',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
  'zh-CN': '简体中文',
  ja: '日本語',
};

export const PROVIDER_LABELS: Record<Provider, string> = {
  EPIC: 'Epic Games',
  BLIZZARD: 'Battle.net',
  STEAM: 'Steam',
  DISCORD: 'Discord',
  PSN: 'PlayStation',
  RETRO: 'RetroAchievements',
  XBOX: 'Xbox',
  GOOGLE: 'Google',
};

/** Les sites partenaires reliés à un compte. */
const PARTNER_LABELS: Record<string, string> = { lure: 'Lure' };

export const partnerLabel = (partner: string) => PARTNER_LABELS[partner] ?? partner;

/** Ce qu'un site partenaire peut lire, en mots du joueur, sur la page d'accord et dans `/compte`. */
const SCOPE_LABELS: Record<string, () => string> = {
  profile: m.oauth_scope_profile,
  library: m.oauth_scope_library,
  achievements: m.oauth_scope_achievements,
};

export const scopeLabel = (scope: string) => (SCOPE_LABELS[scope] ?? (() => scope))();

export const PLATFORM_LABELS: Record<Platform, string> = {
  BLIZZARD: 'Battle.net',
  STEAM: 'Steam',
  PSN: 'PlayStation',
  RETRO: 'RetroAchievements',
  XBOX: 'Xbox',
};

/** Une version de jeu : sa console quand on la connaît (PS3, PS4/PS5…), sinon sa plateforme. */
export const editionLabel = (version: { platform: Platform; console?: string | null }) =>
  version.console ?? PLATFORM_LABELS[version.platform];

const TROPHY_LABELS: Record<TrophyType, () => string> = {
  PLATINUM: m.trophy_platinum,
  GOLD: m.trophy_gold,
  SILVER: m.trophy_silver,
  BRONZE: m.trophy_bronze,
  ACHIEVEMENT: m.trophy_achievement,
};
export const trophyLabel = (type: TrophyType) => TROPHY_LABELS[type]();

const TIER_LABELS: Record<number, () => string> = {
  1: m.tier_bronze,
  2: m.tier_silver,
  3: m.tier_gold,
  4: m.tier_diamond,
  5: m.tier_prismatic,
  6: m.tier_legendary,
};
export const tierLabel = (tier: number) => (TIER_LABELS[tier] ?? m.tier_bronze)();

/** Le nom d'une classe de rareté au classement : il dit l'effort, pas le pourcentage. */
const RARITY_CLASS_LABELS: Record<RarityClass, () => string> = {
  common: m.score_rarity_common,
  uncommon: m.score_rarity_uncommon,
  rare: m.score_rarity_rare,
  epic: m.score_rarity_epic,
};
export const rarityClassLabel = (rarity: RarityClass) => RARITY_CLASS_LABELS[rarity]();

/**
 * Construire un formateur `Intl` coûte cher et ces fonctions sont appelées par ligne de liste :
 * un formateur par langue et par usage suffit pour toute la session.
 */
const formats = new Map<
  string,
  Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat
>();

function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat>(
  key: string,
  create: () => T,
): T {
  const id = `${getLocale()}|${key}`;
  let format = formats.get(id) as T | undefined;
  if (!format) {
    format = create();
    formats.set(id, format);
  }
  return format;
}

const numberFormat = () => cached('number', () => new Intl.NumberFormat(getLocale()));
const dateFormat = () =>
  cached('date', () => new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }));
const dateTimeFormat = () =>
  cached(
    'datetime',
    () => new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'medium' }),
  );
const decimalFormat = () =>
  cached(
    'decimal',
    () =>
      new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  );
const ruleFormat = () =>
  cached('rule', () => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }));
const relativeFormat = () =>
  cached('relative', () => new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' }));

/** Les seuils s'appliquent à la moyenne des taux les plus rares entre plateformes. */
export function tierRule(tier: number) {
  const low = RARITY_STEPS[tier - 1];
  const high = RARITY_STEPS[tier - 2];
  const number = (value: number) => m.percent({ value: ruleFormat().format(value) });
  if (high === undefined) return m.tier_rule_above({ percent: number(low as number) });
  if (low === undefined) return m.tier_rule_below({ percent: number(high) });
  return m.tier_rule_between({ low: number(low), high: number(high) });
}

/** Les erreurs de synchronisation sont stockées par code : chacun les lit dans sa langue. */
const SYNC_ERRORS: Record<string, () => string> = {
  sync_steam_private: m.sync_steam_private,
  sync_steam_achievements_private: m.sync_steam_achievements_private,
  sync_psn_private: m.sync_psn_private,
  sync_xbox_relink: m.sync_xbox_relink,
  sync_xbox_expired: m.sync_xbox_expired,
};
export const syncErrorText = (code: string | null | undefined) =>
  code ? (SYNC_ERRORS[code] ?? m.sync_failed_retry)() : null;

export const formatNumber = (value: number) => numberFormat().format(value);
/** Une note ou une moyenne d'avis : un chiffre après la virgule au plus. */
export const formatScore = (value: number) =>
  new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(value);
export const formatDate = (value: Date | string) => dateFormat().format(new Date(value));
/** Le jour et l'heure à la seconde, pour dater un déblocage. */
export const formatDateTime = (value: Date | string) => dateTimeFormat().format(new Date(value));
export const formatPercent = (value: number) => m.percent({ value: Math.round(value) });
export const formatRarity = (value: number) => decimalFormat().format(value);

export function formatRelative(value: Date | string, now = Date.now()): string {
  const format = relativeFormat();
  const seconds = Math.round((new Date(value).getTime() - now) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return m.just_now();
}

/** L'univers d'une carte, du nom de son cadre. */
const UNIVERSE_LABELS: Record<CardFrameTheme, () => string> = {
  underworld: m.universe_underworld,
  forest: m.universe_forest,
  maple: m.universe_maple,
  laboratory: m.universe_laboratory,
  neon: m.universe_neon,
  kingdom: m.universe_kingdom,
  shadow: m.universe_shadow,
  tactical: m.universe_tactical,
  abyss: m.universe_abyss,
  cosmos: m.universe_cosmos,
  arcade: m.universe_arcade,
  frontier: m.universe_frontier,
  classic: m.universe_classic,
};
export const universeLabel = (theme: CardFrameTheme) => UNIVERSE_LABELS[theme]();

/** Une part entre 0 et 1, plus précise quand elle est petite : 42 %, 3,1 %, 0,05 %. */
export const formatShare = (value: number, digits = value < 0.01 ? 2 : value < 0.1 ? 1 : 0) =>
  new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: digits }).format(
    value,
  );

const SHARD_LABELS: Record<Exclude<ShardReason, 'DUPLICATE'>, () => string> = {
  ACHIEVEMENT: m.shards_from_achievement,
  COMPLETION: m.shards_from_completion,
  STARTER: m.shards_from_starter,
  BOOSTER: m.shards_from_booster,
  REVOKED: m.shards_from_revoked,
};
/** Un mouvement d'éclats : le jeu d'abord, puis ce qui a rapporté. */
export function shardMoveText({ reason, game, rarity, cards }: Omit<ShardMove, 'id' | 'at'>) {
  const why =
    reason === 'DUPLICATE' ? m.shards_from_duplicate({ count: cards }) : SHARD_LABELS[reason]();
  const detail = rarity ? `${why} · ${formatShare(rarity / 100, 1)}` : why;
  return game ? { title: game, detail } : { title: why, detail: '' };
}
