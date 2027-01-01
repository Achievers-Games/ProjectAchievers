<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import PageBackdrop from '#lib/components/PageBackdrop.svelte';
  import { gameArt } from '#lib/art';
  import Check from '@lucide/svelte/icons/check';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Star from '@lucide/svelte/icons/star';
  import Flame from '@lucide/svelte/icons/flame';
  import Lock from '@lucide/svelte/icons/lock';
  import Minus from '@lucide/svelte/icons/minus';
  import Users from '@lucide/svelte/icons/users';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import AchievementIcon from '#lib/components/AchievementIcon.svelte';
  import UnlockComments from '#lib/components/UnlockComments.svelte';
  import CompleteBadge from '#lib/components/CompleteBadge.svelte';
  import Progress from '#lib/components/Progress.svelte';
  import PointsChip from '#lib/components/PointsChip.svelte';
  import { rarityClassOf } from '#lib/score';
  import { revealChildren } from '#lib/actions/reveal';
  import { tilt } from '#lib/actions/tilt';
  import { steamLink, steamStore } from '#lib/actions/steam-link';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import { submitWithToast } from '#lib/forms';
  import { HOLO_TIER } from '#lib/collection';
  import CardFx from '#lib/components/CardFx.svelte';
  import LureCard from '#lib/components/LureCard.svelte';
  import MoreLinks from '#lib/components/MoreLinks.svelte';
  import Seo from '#lib/components/Seo.svelte';
  import GameReviews from './GameReviews.svelte';
  import GameGuides from './GameGuides.svelte';
  import SteamProofForm from './SteamProofForm.svelte';
  import {
    editionLabel,
    formatDateTime,
    formatNumber,
    formatPercent,
    formatRarity,
    formatScore,
  } from '#lib/labels';
  import { getLocale } from '#lib/paraglide/runtime';
  import { isComplete, sameEdition } from '#lib/collection';
  import { compareBucket } from '#lib/compare';

  let { data } = $props();

  type Filter =
    'tous' | 'obtenus' | 'restants' | 'manquables' | 'commun' | 'moi' | 'lui' | 'hors-score';
  const complete = $derived(isComplete(data.progress));
  const steamAppId = $derived(data.game.platform === 'STEAM' ? data.game.platformGameId : null);
  /** Un jeu sans succès (Honkai Impact 3rd sur Steam) : seul le temps de jeu y est suivi. */
  const noAchievements = $derived(data.achievementTotal === 0);
  const toggleHidden = submitWithToast({ reset: false });

  /** La comparaison ne se déroule que si les deux possèdent cette version précise. */
  const comparing = $derived(Boolean(data.compare?.progress && data.progress));
  const theirUnlocks = $derived(new Set(data.compare?.visible ?? []));
  const withHandle = $derived(data.compare?.user.handle ?? null);

  const filter = $derived(data.filter);
  const sort = $derived(data.sort);

  function achievementHref(changes: Record<string, string | null>) {
    const url = new URL(page.url.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    return url.pathname + url.search;
  }

  function changeAchievements(changes: Record<string, string | null>) {
    void goto(achievementHref({ affiches: null, ...changes }), { reset: false });
  }

  /** Les paramètres de la page voyagent ensemble : révéler les succès cachés garde `avec`. */
  function gameHref(
    slug: string,
    options: { avec?: string | null; joueur?: string | null; caches?: boolean } = {},
  ) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- copie locale, jamais observée
    const search = new URLSearchParams();
    if (options.joueur) search.set('joueur', options.joueur);
    if (options.avec) search.set('avec', options.avec);
    if (options.caches) search.set('caches', '1');
    const query = search.toString();
    return `/jeux/${slug}${query ? `?${query}` : ''}`;
  }

  /** L'état de l'autre sur une ligne : `masked` reste neutre, même s'il l'a débloqué. */
  const theirState = (achievement: (typeof data.achievements)[number]) =>
    achievement.masked
      ? 'masked'
      : compareBucket(achievement, theirUnlocks) === 'common' ||
          compareBucket(achievement, theirUnlocks) === 'theirs'
        ? 'yes'
        : 'no';

  const secrets = $derived(data.secrets);

  const filters: { value: Filter; label: string }[] = $derived(
    comparing
      ? [
          { value: 'tous', label: m.filter_all() },
          { value: 'commun', label: m.compare_filter_common() },
          { value: 'moi', label: m.compare_filter_mine() },
          {
            value: 'lui',
            label: m.compare_filter_theirs({ name: data.compare?.user.displayName ?? '' }),
          },
        ]
      : [
          { value: 'tous', label: m.filter_all() },
          { value: 'obtenus', label: m.filter_unlocked() },
          ...(data.hasExcluded
            ? [{ value: 'hors-score' as const, label: m.steam_review_unscored() }]
            : []),
          { value: 'restants', label: m.filter_remaining() },
          ...(data.hasMissables
            ? [{ value: 'manquables' as const, label: m.filter_missable() }]
            : []),
        ],
  );

  const missingMissables = $derived(data.missingMissables);

  /** Des minutes en heures, à la demi-heure près, écrites dans la langue du visiteur. */
  const hours = (minutes: number) =>
    new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(
      Math.max(0.5, Math.round(minutes / 30) / 2),
    );

  // Pour les moteurs : ce que cherchent les chasseurs de succès (« Hotline Miami succès 100 % »).
  // La plateforme s'ajoute quand le jeu a d'autres versions : deux fiches, deux titres distincts.
  const seoAchievements = $derived(m.count_achievements({ count: data.achievementTotal }));
  // Un guide du 100 % ne s'annonce que si la fiche en montre un (`GameGuides`), pas un guide replié.
  const fullGuides = $derived(data.guides.filter((guide) => !guide.buried).length);
  const seoTitle = $derived.by(() => {
    if (data.achievementTotal === 0) return data.game.name;
    const title = { game: data.game.name, achievements: seoAchievements };
    if (!data.versions.length) {
      return fullGuides ? m.game_seo_title(title) : m.game_seo_title_plain(title);
    }
    const edition = { ...title, platform: editionLabel(data.game) };
    return fullGuides
      ? m.game_seo_title_platform(edition)
      : m.game_seo_title_platform_plain(edition);
  });
  // Les vraies informations de la fiche, pas une formule creuse : manquables, temps, guides.
  const completionMinutes = $derived(
    data.completionTime?.median ?? data.lure?.completionistMinutes,
  );
  const seoDescription = $derived(
    [
      (fullGuides ? m.game_seo_description : m.game_seo_description_plain)({
        game: data.game.name,
        achievements: seoAchievements,
      }),
      data.missables && !data.missables.partial
        ? data.missables.count
          ? m.game_seo_missables({ count: data.missables.count })
          : m.game_seo_no_missables()
        : null,
      completionMinutes ? m.game_seo_time({ hours: hours(completionMinutes) }) : null,
      fullGuides ? m.game_seo_guides({ count: fullGuides }) : null,
      data.guidedTotal ? m.game_seo_achievement_guides({ count: data.guidedTotal }) : null,
    ]
      .filter(Boolean)
      .join(' '),
  );

  /** La liste en sections, jeu de base puis DLC ; d'un seul tenant quand rien ne les sépare. */
  const sections = $derived.by(() => {
    if (!data.parts.length) {
      return [{ id: '', title: null, count: '', rows: data.achievements }];
    }
    const counted = Boolean(data.player ?? data.progress);
    return data.parts.flatMap((part) => {
      const rows = data.achievements.filter((achievement) => achievement.part === part.id);
      return rows.length
        ? [
            {
              id: part.id,
              title: part.name,
              count: counted ? `${part.unlocked} / ${part.total}` : String(part.total),
              rows,
            },
          ]
        : [];
    });
  });
</script>

<!-- `?avec=` ne crée pas de variantes à indexer : une seule page par version. -->
<Seo
  title="{seoTitle} — Achievers"
  description={seoDescription}
  shareTitle={data.game.name}
  path={gameHref(data.game.slug)}
  image={data.game.headerUrl}
  jsonLd={{
    '@type': 'VideoGame',
    name: data.game.name,
    ...(data.game.headerUrl ? { image: data.game.headerUrl } : {}),
    ...(data.reviews.summary
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Math.round(data.reviews.summary.rating * 10) / 10,
            ratingCount: data.reviews.summary.count,
            bestRating: 20,
            worstRating: 0,
          },
        }
      : {}),
  }}
  breadcrumbs={[
    { name: m.nav_games(), path: '/jeux' },
    { name: data.game.name, path: gameHref(data.game.slug) },
  ]}
/>

{#if data.game.headerUrl}
  <!-- La grande image du jeu en ambiance, atténuée : la page se lit comme d'habitude. -->
  <PageBackdrop
    images={data.game.artUrl
      ? [data.game.artUrl, ...gameArt(data.game.headerUrl)]
      : gameArt(data.game.headerUrl)}
    fit={data.game.artUrl ? 'cover' : 'band'}
    soft
  />
{/if}

<div class="space-y-6" use:revealChildren>
  <header class="flex flex-col gap-4 sm:flex-row">
    {#if data.game.headerUrl}
      <div
        use:tilt
        data-complete={complete || undefined}
        data-tier={complete ? data.tier : undefined}
        data-copies={complete && data.copies > 1 ? data.copies : undefined}
        data-live
        class="game-card relative w-full shrink-0 self-start overflow-hidden rounded-md sm:w-72"
      >
        {#if steamAppId}
          <!-- Doublon du titre pour la souris : le clavier et les lecteurs d'écran passent par le titre. -->
          <a
            href={steamStore(steamAppId).web}
            use:steamLink={steamAppId}
            target="_blank"
            rel="noopener"
            tabindex="-1"
            aria-hidden="true"
            title={m.game_view_on_steam()}
            class="block transition-[filter] hover:brightness-110"
          >
            <img src={data.game.headerUrl} alt="" class="w-full" />
          </a>
        {:else}
          <img src={data.game.headerUrl} alt="" class="w-full" />
        {/if}
        {#if complete}
          {#if data.tier >= HOLO_TIER}<span class="foil" aria-hidden="true"></span>{/if}
          {#if data.copies > 1}<CardFx copies={data.copies} image={data.game.headerUrl} />{/if}
          <span class="absolute right-2 top-2">
            <CompleteBadge tier={data.tier} copies={data.copies} />
          </span>
        {:else if data.game.totalAchievements > 0}
          <span class="absolute bottom-2 left-2">
            <CompleteBadge tier={data.game.tier ?? 1} goal />
          </span>
        {/if}
      </div>
    {/if}
    <div class="min-w-0 flex-1 space-y-2">
      <h1>
        {#if steamAppId}
          <a
            href={steamStore(steamAppId).web}
            use:steamLink={steamAppId}
            target="_blank"
            rel="noopener"
            title={m.game_view_on_steam()}
            class="group decoration-1 underline-offset-4 hover:underline"
          >
            {data.game.name}<span class="sr-only"> ({m.game_view_on_steam()})</span>
            <ExternalLink
              size={18}
              aria-hidden="true"
              class="ml-1 inline align-baseline opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-60"
            />
          </a>
        {:else}
          {data.game.name}
        {/if}
      </h1>
      {#if data.steamSuspended || data.hasExcluded}
        <p class="rounded-md border border-line bg-surface p-3 text-sm">
          {data.steamSuspended === 'REJECTED'
            ? m.steam_review_player_rejected()
            : data.steamSuspended
              ? m.steam_review_player_detail()
              : m.steam_review_unscored_detail()}
        </p>
      {/if}
      {#if data.steamProof}
        <SteamProofForm sentAt={data.steamProof.sentAt} />
      {/if}
      {#if data.steamResetAppId}
        <div
          id="remise-a-zero"
          class="scroll-mt-20 space-y-2 rounded-md border border-line bg-surface p-3 text-sm"
        >
          <h2 class="text-sm font-semibold">{m.steam_reset_title()}</h2>
          <ol class="list-decimal space-y-1.5 pl-5">
            <li>{m.steam_reset_step_close()}</li>
            <li>
              {m.steam_reset_step_console()}
              <a class="underline" href="steam://open/console">{m.steam_reset_open_console()}</a>
            </li>
            <li>
              {m.steam_reset_step_command()}
              <code class="mt-1 block w-fit rounded bg-raised px-2 py-1 font-mono select-all"
                >reset_all_stats {data.steamResetAppId}</code
              >
            </li>
            <li>{m.steam_reset_step_replay()}</li>
          </ol>
        </div>
      {/if}
      {#if data.steamSuspended || data.hasExcluded}
        <a class="inline-block text-sm underline" href="/compte/verification-steam"
          >{m.steam_check_link()}</a
        >
      {/if}
      <p class="text-sm text-muted">
        {editionLabel(data.game)} · {m.count_achievements({
          count: data.achievementTotal,
        })}
        · {m.count_players({ count: data.players })}
      </p>
      {#if data.reviews.summary}
        <p class="tabular flex items-center gap-1.5 text-sm">
          <Star size={14} class="shrink-0 text-gold" aria-hidden="true" />
          <a href="#avis" class="hover:underline">
            {m.review_out_of({ value: formatScore(data.reviews.summary.rating), max: 20 })}
            · {m.count_reviews({ count: data.reviews.summary.count })}
            {#if data.reviews.summary.difficulty !== null}
              · {m.review_difficulty_value({
                value: formatScore(data.reviews.summary.difficulty),
              })}
            {/if}
          </a>
        </p>
      {/if}
      {#if data.completionTime}
        <p class="text-sm text-muted" data-testid="game-time">
          {m.game_completion_time({
            hours: hours(data.completionTime.median),
            count: data.completionTime.sample,
          })}
        </p>
      {/if}
      {#if data.lure}
        <LureCard
          url={data.lure.url}
          hours={!data.completionTime && data.lure.completionistMinutes
            ? hours(data.lure.completionistMinutes)
            : null}
        />
      {/if}
      {#if data.versions.length}
        <p class="flex flex-wrap gap-2 text-sm">
          {#each data.versions as version (version.slug)}
            <a
              href={gameHref(version.slug, {
                avec: withHandle,
                joueur: data.player?.user.handle,
                caches: data.revealed,
              })}
              class="btn h-8"
            >
              {!sameEdition(version.name, data.game.name)
                ? `${version.name} · ${editionLabel(version)}`
                : m.version_of({ platform: editionLabel(version) })}
              {#if version.completion !== null}· {formatPercent(version.completion)}{/if}
            </a>
          {/each}
        </p>
      {/if}
      {#if data.season && !data.steamSuspended}
        <a href="/saison" class="flex flex-wrap items-center gap-2 text-sm">
          {#if data.season.counts}
            <span class="season-badge"><Flame size={11} aria-hidden="true" /> {m.nav_season()}</span
            >
            {m.season_game_counts()}
          {:else if data.season.state === 'soon'}
            <span class="text-muted">
              {m.season_game_soon()}
            </span>
          {:else}
            <span class="text-muted">{m.season_game_no()}</span>
          {/if}
        </a>
      {/if}
      {#if data.user && !data.compare && !noAchievements}
        <details class="text-sm">
          <summary class="btn h-8 cursor-pointer list-none">
            <Users size={14} aria-hidden="true" />
            {m.compare_with_friend()}
          </summary>
          <div class="mt-2 max-w-sm rounded border border-line p-2">
            {#if data.friends.length}
              <ul class="space-y-0.5">
                {#each data.friends as friend (friend.id)}
                  <li>
                    <a
                      href={gameHref(data.game.slug, {
                        avec: friend.handle,
                        caches: data.revealed,
                      })}
                      class="block truncate rounded px-2 py-1 hover:bg-raised"
                    >
                      {friend.displayName}
                    </a>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="text-xs text-muted">
                {m.compare_no_friends()}
                <a class="underline hover:text-ink" href="/amis">{m.nav_friends()}</a>
              </p>
            {/if}
          </div>
        </details>
      {/if}
      {#if data.progress}
        <form method="POST" action="?/hide" use:enhance={toggleHidden}>
          <input type="hidden" name="hidden" value={data.progress.hidden ? '0' : '1'} />
          <button class="btn h-8">
            {#if data.progress.hidden}
              <Eye size={14} aria-hidden="true" /> {m.game_unhide()}
            {:else}
              <EyeOff size={14} aria-hidden="true" /> {m.game_hide()}
            {/if}
          </button>
        </form>
        <div class="max-w-sm space-y-1 pt-2">
          {#if data.next}
            <Progress
              value={data.next.completion}
              tier={data.tier}
              label={m.progress_toward({ tier: `×${data.next.copies}` })}
            />
            <p class="tabular text-sm text-muted">
              {m.next_tier({
                tier: `×${data.next.copies}`,
                platform: editionLabel(data.next),
                percent: Math.round(data.next.completion),
              })}
            </p>
          {/if}
          {#if noAchievements}
            {#if data.progress.playtimeMinutes > 0}
              <p class="tabular text-sm text-muted">
                {m.playtime_hours({ hours: hours(data.progress.playtimeMinutes) })}
              </p>
            {/if}
          {:else}
            <Progress value={data.progress.completion} tier={complete ? data.tier : 0} />
            <p class="tabular text-sm text-muted">
              {data.progress.unlockedCount} / {data.progress.totalCount} · {formatPercent(
                data.progress.completion,
              )}
              {#if data.progress.playtimeMinutes > 0}
                · {m.playtime_hours({ hours: hours(data.progress.playtimeMinutes) })}
              {/if}
            </p>
            <!-- Ce que le jeu rapporte au classement, et le prochain palier comme objectif. -->
            {#if data.score}
              <p class="text-sm" data-testid="game-score">
                <span class="font-semibold">
                  {m.score_game_points({ points: m.count_points({ count: data.score.points }) })}
                </span>
                <span class="text-muted">
                  {#if data.score.next}
                    {m.score_next_step({
                      achievements: m.count_achievements({ count: data.score.next.missing }),
                      percent: data.score.next.percent,
                      bonus: formatNumber(data.score.next.bonus),
                    })}
                  {:else}
                    {m.score_game_done()}
                  {/if}
                </span>
              </p>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  </header>

  {#if data.player}
    <section class="card space-y-3 p-3" data-testid="game-player">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-base">
          <a href="/u/{data.player.user.handle}" class="hover:underline">
            {m.game_player_progress({ name: data.player.user.displayName })}
          </a>
        </h2>
        <div class="ml-auto flex flex-wrap gap-2">
          {#if data.player.canCompare}
            <a
              class="btn h-8"
              href={gameHref(data.game.slug, {
                avec: data.player.user.handle,
                caches: data.revealed,
              })}
            >
              {m.game_player_compare()}
            </a>
          {/if}
          {#if !data.player.self}
            <a
              class="btn h-8"
              href={gameHref(data.game.slug, { caches: data.revealed })}
              data-sveltekit-reset="false"
            >
              {m.game_player_close()}
            </a>
          {/if}
        </div>
      </div>
      <div class="max-w-sm space-y-1">
        {#if !noAchievements}
          <Progress value={data.player.progress.completion} tier={0} />
        {/if}
        <p class="tabular text-sm text-muted">
          {#if !noAchievements}
            {data.player.progress.unlockedCount} / {data.player.progress.totalCount} · {formatPercent(
              data.player.progress.completion,
            )}
          {/if}
          {#if data.player.playtimePrivate}
            {#if !noAchievements}·{/if}
            <span data-testid="game-player-time">{m.playtime_private()}</span>
          {:else if data.player.progress.playtimeMinutes > 0}
            {#if !noAchievements}·{/if}
            <span data-testid="game-player-time"
              >{m.playtime_hours({ hours: hours(data.player.progress.playtimeMinutes) })}</span
            >
          {/if}
        </p>
        {#if data.parts.length}
          <ul class="tabular space-y-0.5 text-sm" data-testid="game-player-parts">
            {#each data.parts as part (part.id)}
              <li class="flex gap-2">
                <span class="truncate">{part.name}</span>
                <span class="ml-auto text-muted">
                  {part.unlocked} / {part.total}
                  {#if part.unlocked === part.total}· {formatPercent(100)}{/if}
                </span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>
  {/if}

  {#if data.compare}
    <section class="card space-y-3 p-3" data-testid="compare">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-base">
          {m.comparison()} · {data.compare.user.displayName}
        </h2>
        <a
          class="btn ml-auto h-8"
          href={gameHref(data.game.slug, { caches: data.revealed })}
          data-sveltekit-reset="false"
        >
          {m.compare_quit()}
        </a>
      </div>

      {#if !data.progress}
        <p class="text-sm text-muted">{m.compare_you_dont_own({ game: data.game.name })}</p>
      {:else if !data.compare.progress}
        <p class="text-sm text-muted">
          {m.compare_they_dont_own({
            name: data.compare.user.displayName,
            game: data.game.name,
          })}
        </p>
      {:else}
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <p class="text-xs font-medium text-muted">{m.compare_column_mine()}</p>
            <Progress value={data.progress.completion} tier={complete ? data.tier : 0} />
            <p class="tabular text-xs text-muted">
              {data.progress.unlockedCount} / {data.progress.totalCount}
            </p>
          </div>
          <div class="space-y-1">
            <p class="truncate text-xs font-medium text-muted">
              {data.compare.user.displayName}
            </p>
            <Progress value={data.compare.progress.completion} tier={0} />
            <p class="tabular text-xs text-muted">
              {data.compare.progress.unlockedCount} / {data.compare.progress.totalCount}
            </p>
          </div>
        </div>
        <p class="tabular text-sm" data-testid="compare-summary">
          {m.compare_summary({
            common: data.compare.counts.common,
            mine: data.compare.counts.mine,
            theirs: data.compare.counts.theirs,
            name: data.compare.user.displayName,
          })}
        </p>
      {/if}
    </section>
  {/if}

  {#if data.missables && !noAchievements}
    <div
      class="card flex items-start gap-3 p-3 text-sm"
      class:missables-alert={data.missables.count > 0}
      data-testid="missables"
    >
      {#if data.missables.count > 0}
        <TriangleAlert size={18} class="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
      {:else}
        <Check size={18} class="mt-0.5 shrink-0 text-success" aria-hidden="true" />
      {/if}
      <div class="min-w-0 space-y-1">
        <p class="font-medium">
          {data.missables.count > 0
            ? m.missables_title({ count: data.missables.count })
            : m.missables_none()}
        </p>
        <p class="text-muted">
          {#if data.missables.elsewhere}
            {m.missables_elsewhere()}
            <a class="underline hover:text-ink" href="/jeux/{data.missables.elsewhere}">
              {m.missables_elsewhere_link()}
            </a>
          {:else if data.missables.count > 0}
            {missingMissables > 0 || !data.user ? m.missables_text() : m.missables_done()}
            {#if data.missables.partial}{m.missables_partial()}{/if}
          {:else}
            {m.missables_none_text()}
          {/if}
        </p>
      </div>
    </div>
  {/if}

  {#if !noAchievements || data.guides.length}
    <GameGuides slug={data.game.slug} guides={data.guides} />
  {/if}

  <GameReviews reviews={data.reviews} signedIn={Boolean(data.user)} {hours} />

  {#if noAchievements}
    <div class="card space-y-1 p-3 text-sm" data-testid="no-achievements">
      <p class="font-medium">{m.game_no_achievements()}</p>
      <p class="text-muted">{m.game_no_achievements_text()}</p>
    </div>
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      <div
        class="flex rounded border border-line"
        role="group"
        aria-label={m.filter_achievements()}
      >
        {#each filters as item (item.value)}
          <button
            type="button"
            onclick={() =>
              changeAchievements({ succes: item.value === 'tous' ? null : item.value })}
            aria-pressed={filter === item.value}
            class="px-3 py-1.5 text-sm transition-colors"
            class:bg-raised={filter === item.value}
            class:text-muted={filter !== item.value}
          >
            {item.label}
          </button>
        {/each}
      </div>
      {#if data.groups.length > 1}
        <select
          class="input w-auto max-w-full"
          aria-label={m.achievement_group_all()}
          value={data.group ?? ''}
          onchange={(event) => changeAchievements({ groupe: event.currentTarget.value || null })}
        >
          <option value="">{m.achievement_group_all()}</option>
          {#each data.groups as group (group.id)}
            <option value={group.id}>{group.name}</option>
          {/each}
        </select>
      {/if}
      {#if secrets}
        <a
          href={achievementHref({ caches: data.revealed ? null : '1' })}
          rel="nofollow"
          data-sveltekit-reset="false"
          class="btn h-9"
        >
          {#if data.revealed}
            <EyeOff size={14} aria-hidden="true" /> {m.achievements_conceal()}
          {:else}
            <Eye size={14} aria-hidden="true" />
            {m.achievements_reveal({ count: secrets })}
          {/if}
        </a>
      {/if}
      <select
        class="input ml-auto w-auto"
        aria-label={m.sort_achievements_label()}
        value={sort}
        onchange={(event) =>
          changeAchievements({ tri: event.currentTarget.value === 'nom' ? 'nom' : null })}
      >
        <option value="rarete">{m.sort_rarest()}</option>
        <option value="nom">{m.sort_name()}</option>
      </select>
    </div>

    {#each sections as section (section.id)}
      {#if section.title}
        <h2 class="flex items-baseline gap-2 pt-2 text-base" data-testid="achievement-part">
          <span class="min-w-0 truncate">{section.title}</span>
          <span class="tabular shrink-0 text-sm font-normal text-muted">{section.count}</span>
        </h2>
      {/if}
      <ul class="card divide-y divide-line">
        {#each section.rows as achievement (achievement.id)}
          <li>
            <!-- Le lien du succès couvre toute la ligne ; la bulle de discussion se pose par-dessus. -->
            <div
              data-unlocked={achievement.unlockedAt ? '' : undefined}
              data-excluded={achievement.excludedAt ? '' : undefined}
              class="achievement-row relative flex flex-wrap items-center gap-x-3 gap-y-1 p-3 sm:flex-nowrap transition-colors hover:bg-raised"
            >
              <span class="relative shrink-0">
                {#if achievement.iconUrl}
                  <AchievementIcon
                    src={achievement.iconUrl}
                    size={40}
                    dim={!achievement.unlockedAt && !achievement.excludedAt}
                  />
                {:else if achievement.excludedAt}
                  <span class="grid h-10 w-10 place-items-center rounded bg-raised text-muted">
                    <TriangleAlert size={14} aria-hidden="true" />
                  </span>
                {:else}
                  <span class="grid h-10 w-10 place-items-center rounded bg-raised text-muted">
                    <Lock size={14} aria-hidden="true" />
                  </span>
                {/if}
                {#if achievement.unlockedAt}
                  <span class="achievement-check"><Check size={11} strokeWidth={3} /></span>
                {/if}
              </span>
              <div class="min-w-0 flex-1">
                <p class="flex items-center gap-1.5 text-sm font-medium">
                  <a
                    href="/succes/{achievement.id}{data.revealed && achievement.secret
                      ? '?caches=1'
                      : ''}"
                    class="achievement-link truncate"
                    class:text-muted={data.user &&
                      !achievement.unlockedAt &&
                      !achievement.excludedAt}
                  >
                    {achievement.name}
                  </a>
                  {#if achievement.secret && data.revealed}
                    <EyeOff
                      size={12}
                      role="img"
                      class="shrink-0 text-muted"
                      aria-label={m.achievement_hidden()}
                    />
                  {/if}
                  {#if achievement.missable}
                    <span class="missable-badge" title={m.missable_hint()}>
                      <TriangleAlert size={11} aria-hidden="true" />
                      {m.missable_badge()}
                    </span>
                  {/if}
                  {#if achievement.excludedAt}
                    <span class="missable-badge shrink-0">
                      <TriangleAlert size={11} aria-hidden="true" />
                      {m.steam_review_unscored()}
                    </span>
                  {/if}
                  {#if achievement.guided}
                    <BookOpen
                      size={12}
                      role="img"
                      class="shrink-0 text-accent"
                      aria-label={m.guide_badge()}
                    />
                  {/if}
                </p>
                <p class="truncate text-xs text-muted">{achievement.description}</p>
              </div>
              {#if comparing}
                <span class="flex shrink-0 items-center gap-1" aria-hidden="true">
                  <span
                    class="compare-mark"
                    data-state={achievement.unlockedAt ? 'yes' : 'no'}
                    title={m.compare_column_mine()}
                  >
                    {#if achievement.unlockedAt}
                      <Check size={11} strokeWidth={3} />
                    {:else}
                      <Minus size={11} strokeWidth={3} />
                    {/if}
                  </span>
                  <span
                    class="compare-mark"
                    data-state={theirState(achievement)}
                    title={data.compare?.user.displayName}
                  >
                    {#if theirState(achievement) === 'yes'}
                      <Check size={11} strokeWidth={3} />
                    {:else}
                      <Minus size={11} strokeWidth={3} />
                    {/if}
                  </span>
                </span>
                <span class="sr-only">
                  {#if !achievement.masked}
                    {theirState(achievement) === 'yes'
                      ? m.compare_check_theirs({ name: data.compare?.user.displayName ?? '' })
                      : m.compare_missing_theirs({ name: data.compare?.user.displayName ?? '' })}
                  {/if}
                </span>
              {/if}
              <!-- Sur téléphone, la date et la bulle passent dessous : le nom garde sa place. -->
              <div
                class="flex shrink-0 items-center gap-3 {achievement.unlockedAt
                  ? 'w-full pl-[52px] sm:w-auto sm:pl-0'
                  : ''}"
              >
                {#if data.unlockOwner && achievement.unlockedAt && !achievement.masked}
                  <div class="relative z-[1] -ml-1.5 sm:ml-0">
                    <UnlockComments
                      handle={data.unlockOwner}
                      id={achievement.id}
                      count={achievement.comments}
                    />
                  </div>
                {/if}
                <div class="ml-auto text-right">
                  <p class="tabular text-xs text-muted">
                    {#if achievement.unlockedAt}
                      <span class="font-semibold text-success"
                        >{formatDateTime(achievement.unlockedAt)}</span
                      >
                    {:else if achievement.excludedAt}
                      {formatDateTime(achievement.excludedAt)}
                    {/if}
                  </p>
                  <p class="tabular flex items-center justify-end gap-1.5 text-xs text-muted">
                    {#if achievement.globalRarity !== null}
                      {m.achievement_rarity({ value: formatRarity(achievement.globalRarity) })}
                    {/if}
                    <PointsChip rarity={rarityClassOf(achievement.globalRarity)} />
                  </p>
                </div>
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {/each}
    {#if data.nextAchievements}
      <a
        class="btn mx-auto block"
        data-sveltekit-reset="false"
        href={achievementHref({ affiches: String(data.nextAchievements) })}
      >
        {m.show_more()}
      </a>
    {/if}
  {/if}

  <MoreLinks
    title={m.game_neighbours()}
    links={data.neighbours.map((game) => ({
      href: `/jeux/${game.slug}`,
      name: game.name,
      note: editionLabel(game),
    }))}
  />
</div>
