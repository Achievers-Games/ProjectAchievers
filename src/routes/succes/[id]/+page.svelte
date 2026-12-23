<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import type { SubmitFunction } from '$app/forms';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronUp from '@lucide/svelte/icons/chevron-up';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Flag from '@lucide/svelte/icons/flag';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import AchievementIcon from '#lib/components/AchievementIcon.svelte';
  import Discussion from '#lib/components/Discussion.svelte';
  import Empty from '#lib/components/Empty.svelte';
  import MoreLinks from '#lib/components/MoreLinks.svelte';
  import Seo from '#lib/components/Seo.svelte';
  import TranslateButton from '#lib/components/TranslateButton.svelte';
  import { formatDateTime, formatRarity, formatRelative } from '#lib/labels';
  import { guideChecks } from '#lib/actions/guide-checks';
  import { postAction, reportContent, submitWithToast } from '#lib/forms';
  import { Translations } from '#lib/translations.svelte';

  let { data } = $props();

  type Guide = (typeof data.guides)[number];

  let writingGuide = $state(false);
  let showBuried = $state(false);
  const shownGuides = $derived(data.guides.filter((guide) => !guide.buried));
  const buriedGuides = $derived(data.guides.filter((guide) => guide.buried));
  // Les commentaires se traduisent dans leur composant : ici, seulement les guides.
  const translations = new Translations<Guide>((guide) =>
    postAction('translate', { targetType: 'GUIDE', targetId: guide.id }),
  );
  $effect(() => translations.auto(data.guides));

  /** Applique la réponse sans recharger la page et remonte le résultat en toast. */
  const submit = submitWithToast({
    onSuccess: (form) => {
      if (form.dataset.closes) writingGuide = false;
    },
  });

  /** Le vote optimiste vit ici : `data` appartient à la route et serait écrasé au moindre rechargement. */
  let votes = $state<Record<string, { score: number; myVote: number }>>({});
  const scoreOf = (guide: { id: string; score: number }) => votes[guide.id]?.score ?? guide.score;
  const voteOf = (guide: { id: string; myVote: number }) => votes[guide.id]?.myVote ?? guide.myVote;

  /** Vote optimiste : le score bouge tout de suite, le serveur tranche ensuite. */
  const vote: SubmitFunction = ({ formData }) => {
    const guide = data.guides.find((g) => g.id === formData.get('guideId'));
    const value = Number(formData.get('value'));
    if (guide) {
      const current = voteOf(guide);
      const next = current === value ? 0 : value;
      votes = { ...votes, [guide.id]: { score: scoreOf(guide) + next - current, myVote: next } };
    }
    return async ({ result }) => {
      if (result.type === 'redirect') location.assign(result.location);
      else await invalidateAll();
    };
  };
</script>

<Seo
  title={data.secret
    ? `${data.achievement.name} — ${data.achievement.game.name}`
    : `${m.achievement_seo_title({ achievement: data.achievement.name, game: data.achievement.game.name })} — Achievers`}
  description={data.secret
    ? data.achievement.description
    : [
        data.achievement.description,
        data.achievement.globalRarity !== null
          ? m.achievement_seo_rarity({ rarity: formatRarity(data.achievement.globalRarity) })
          : null,
        data.achievement.missable ? m.achievement_seo_missable() : null,
        data.guides.length ? m.achievement_seo_guides({ count: data.guides.length }) : null,
      ]
        .filter(Boolean)
        .join(' ')}
  image={data.achievement.iconUrl}
  noindex={data.secret}
  type="article"
  jsonLd={data.secret
    ? null
    : {
        '@type': 'Article',
        headline: `${data.achievement.name} — ${data.achievement.game.name}`,
        description: data.achievement.description,
        about: { '@type': 'VideoGame', name: data.achievement.game.name },
      }}
  breadcrumbs={[
    { name: m.nav_games(), path: '/jeux' },
    { name: data.achievement.game.name, path: `/jeux/${data.achievement.game.slug}` },
    { name: data.achievement.name, path: `/succes/${data.achievement.id}` },
  ]}
/>

<div class="mx-auto max-w-3xl space-y-8">
  <header class="flex gap-4">
    {#if data.achievement.iconUrl}
      <AchievementIcon src={data.achievement.iconUrl} size={64} />
    {/if}
    <div class="min-w-0 space-y-1">
      <a href="/jeux/{data.achievement.game.slug}" class="text-sm text-muted hover:text-ink">
        {data.achievement.game.name}
      </a>
      <h1>{data.achievement.name}</h1>
      <p class="text-sm text-muted">{data.achievement.description}</p>
      <p class="tabular flex flex-wrap items-center gap-x-3 text-xs text-muted">
        {#if data.achievement.globalRarity !== null}
          <span>{m.achievement_rarity({ value: formatRarity(data.achievement.globalRarity) })}</span
          >
        {/if}
        {#if data.unlockedAt}
          <span class="text-success"
            >{m.achievement_unlocked_on({ date: formatDateTime(data.unlockedAt) })}</span
          >
        {/if}
      </p>
      {#if data.secret}
        <a
          href={data.revealed ? '?' : '?caches=1'}
          rel="nofollow"
          data-sveltekit-reset="false"
          class="btn mt-2 h-8"
        >
          {#if data.revealed}
            <EyeOff size={14} aria-hidden="true" /> {m.achievement_conceal()}
          {:else}
            <Eye size={14} aria-hidden="true" /> {m.achievement_reveal()}
          {/if}
        </a>
      {/if}
    </div>
  </header>

  {#if data.achievement.missable}
    <div class="card missables-alert flex items-start gap-3 p-3 text-sm" role="note">
      <TriangleAlert size={18} class="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
      <div class="space-y-1">
        <p class="font-medium">{m.missable_title()}</p>
        <p class="text-muted">
          {data.unlockedAt
            ? m.missable_done()
            : data.secret && !data.revealed
              ? m.missable_secret()
              : m.missable_text()}
        </p>
      </div>
    </div>
  {/if}

  <section class="space-y-3">
    <div class="flex items-center justify-between">
      <h2>{m.guides()}</h2>
      {#if data.canWriteGuide}
        <button type="button" class="btn" onclick={() => (writingGuide = !writingGuide)}>
          {writingGuide ? m.cancel() : m.guide_write()}
        </button>
      {/if}
    </div>

    {#if writingGuide}
      <form method="POST" action="?/guide" use:enhance={submit} data-closes="1" class="space-y-2">
        <label class="label" for="guide-content">{m.guide_label()}</label>
        <textarea
          id="guide-content"
          name="content"
          rows="8"
          required
          minlength="3"
          class="input h-auto py-2"></textarea>
        <button class="btn btn-primary">{m.publish()}</button>
      </form>
    {/if}

    {#snippet guideCard(guide: Guide)}
      <article class="card flex gap-3 p-4">
        <form method="POST" action="?/vote" use:enhance={vote} class="flex flex-col items-center">
          <input type="hidden" name="guideId" value={guide.id} />
          <button
            name="value"
            value="1"
            class="btn btn-ghost h-7 w-7 px-1"
            class:text-accent={voteOf(guide) === 1}
            aria-label={m.vote_up()}
            aria-pressed={voteOf(guide) === 1}
          >
            <ChevronUp size={18} />
          </button>
          <span class="tabular text-sm font-medium">{scoreOf(guide)}</span>
          <button
            name="value"
            value="-1"
            class="btn btn-ghost h-7 w-7 px-1"
            class:text-danger={voteOf(guide) === -1}
            aria-label={m.vote_down()}
            aria-pressed={voteOf(guide) === -1}
          >
            <ChevronDown size={18} />
          </button>
        </form>
        <div class="min-w-0 flex-1 space-y-2">
          <p class="flex items-center gap-2 text-xs text-muted">
            {#if guide.official}
              <span class="flex items-center gap-1 font-medium text-accent">
                <BookOpen size={12} aria-hidden="true" />{m.guide_badge()}
              </span>
              <span class="font-medium text-ink">{guide.author.displayName}</span>
            {:else}
              <a href="/u/{guide.author.handle}" class="font-medium text-ink">
                {guide.author.displayName}
              </a>
            {/if}
            {formatRelative(guide.createdAt)}
          </p>
          <div
            class="prose-user"
            lang={guide.official ? (guide.locale ?? undefined) : undefined}
            use:guideChecks={{
              guideId: guide.id,
              checked: guide.checked,
              enabled: Boolean(data.user),
              html: translations.html(guide),
            }}
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- assaini par renderGuide -->
            {@html translations.html(guide)}
          </div>
          {#if guide.source !== null}
            <details class="text-sm">
              <summary class="cursor-pointer text-xs text-muted hover:text-ink">
                {m.game_guide_edit()}
              </summary>
              <form method="POST" action="?/editGuide" use:enhance={submit} class="mt-2 space-y-2">
                <input type="hidden" name="id" value={guide.id} />
                <textarea
                  name="content"
                  rows="14"
                  class="input h-auto min-h-64 w-full py-2 font-mono text-xs"
                  aria-label={m.game_guide_edit()}>{guide.source}</textarea
                >
                <button class="btn btn-primary h-8">{m.save()}</button>
              </form>
            </details>
          {/if}
          <div class="flex gap-3">
            {#if !guide.mine && !guide.official && data.canTranslate}<TranslateButton
                {translations}
                item={guide}
              />{/if}
            {#if guide.mine}
              <form method="POST" action="?/deleteGuide" use:enhance={submit}>
                <input type="hidden" name="id" value={guide.id} />
                <button class="text-xs text-muted hover:text-danger">{m.delete()}</button>
              </form>
            {:else if data.user}
              <button
                type="button"
                class="flex items-center gap-1 text-xs text-muted hover:text-ink"
                onclick={() => reportContent('report', { targetType: 'GUIDE', targetId: guide.id })}
              >
                <Flag size={12} aria-hidden="true" />
                {m.report()}
              </button>
            {/if}
          </div>
        </div>
      </article>
    {/snippet}

    {#each shownGuides as guide (guide.id)}
      {@render guideCard(guide)}
    {:else}
      {#if !buriedGuides.length}
        <Empty title={data.masked ? m.guides_masked() : m.guides_empty()}>
          {data.masked ? m.guides_masked_text() : m.guides_empty_text()}
        </Empty>
      {/if}
    {/each}

    {#if buriedGuides.length}
      <button
        type="button"
        class="text-sm text-muted hover:text-ink"
        aria-expanded={showBuried}
        onclick={() => (showBuried = !showBuried)}
      >
        {showBuried ? m.guides_buried_hide() : m.guides_buried_show({ count: buriedGuides.length })}
      </button>
      {#if showBuried}
        <p class="text-xs text-muted">{m.guides_buried_note()}</p>
        {#each buriedGuides as guide (guide.id)}
          {@render guideCard(guide)}
        {/each}
      {/if}
    {/if}
  </section>

  <MoreLinks
    title={m.achievement_neighbours()}
    links={data.neighbours.map(({ id, name }) => ({ href: `/succes/${id}`, name }))}
  />

  <Discussion
    comments={data.comments}
    signedIn={Boolean(data.user)}
    signInHref="/connexion?retour=/succes/{data.achievement.id}"
    canTranslate={data.canTranslate}
  />
</div>
