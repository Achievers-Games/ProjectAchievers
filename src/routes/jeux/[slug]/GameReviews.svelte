<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Star from '@lucide/svelte/icons/star';
  import Avatar from '#lib/components/Avatar.svelte';
  import TranslateButton from '#lib/components/TranslateButton.svelte';
  import { postAction, reportContent, submitWithToast } from '#lib/forms';
  import {
    editionLabel,
    formatNumber,
    formatPercent,
    formatRelative,
    formatScore,
  } from '#lib/labels';
  import { moreReviewsHref } from '#lib/reviews';
  import { Translations } from '#lib/translations.svelte';
  import type { ReviewEntry } from '#lib/server/reviews';
  import type { PageData } from './$types';

  /** Les avis des joueurs, communs à toutes les versions du jeu, et le formulaire du visiteur. */
  let {
    reviews,
    signedIn,
    hours,
  }: {
    reviews: PageData['reviews'];
    signedIn: boolean;
    hours: (minutes: number) => string;
  } = $props();

  let editing = $state(false);
  const submit = submitWithToast({ reset: false, onSuccess: () => (editing = false) });
  const remove = submitWithToast({ onSuccess: () => (editing = false) });

  const STEPS = ['0–4', '4–8', '8–12', '12–16', '16–20'];
  const highest = $derived(Math.max(1, ...reviews.histogram));
  const moreHref = $derived(reviews.more ? moreReviewsHref(page.url) : null);

  const translations = new Translations<ReviewEntry>((item) =>
    postAction('translateReview', { id: item.id }),
  );
  $effect(() => translations.auto(reviews.entries));
</script>

<section id="avis" class="scroll-mt-20 space-y-3" data-testid="game-reviews">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 class="flex items-center gap-2 text-base">
      <Star size={16} aria-hidden="true" />
      {m.reviews_title()}
    </h2>
    {#if !signedIn}
      <a
        class="btn h-8"
        href="/connexion?retour={encodeURIComponent(page.url.pathname)}"
        rel="nofollow">{m.review_sign_in()}</a
      >
    {:else if reviews.canReview || reviews.mine}
      <button
        type="button"
        class="btn h-8"
        aria-expanded={editing}
        onclick={() => (editing = !editing)}
      >
        {reviews.mine ? m.review_edit() : m.review_write()}
      </button>
    {/if}
  </div>

  {#if signedIn && !reviews.canReview && !reviews.mine}
    <p class="text-xs text-muted">{m.review_play_first()}</p>
  {/if}

  {#if editing}
    <div class="card space-y-3 p-3">
      <form
        method="POST"
        action="?/review"
        use:enhance={submit}
        class="space-y-3"
        data-testid="review-form"
      >
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="space-y-1">
            <span class="label">{m.review_rating_label()}</span>
            <input
              class="input"
              type="number"
              name="rating"
              min="0"
              max="20"
              step="0.5"
              inputmode="decimal"
              required
              value={reviews.mine?.rating ?? ''}
            />
          </label>
          <label class="space-y-1">
            <span class="label">{m.review_difficulty_label()}</span>
            <input
              class="input"
              type="number"
              name="difficulty"
              min="0"
              max="10"
              step="0.5"
              inputmode="decimal"
              value={reviews.mine?.difficulty ?? ''}
            />
          </label>
        </div>
        <label class="block space-y-1">
          <span class="label">{m.review_content_label()}</span>
          <textarea
            class="input h-auto py-2"
            name="content"
            rows="4"
            maxlength="4000"
            value={reviews.mine?.contentMd ?? ''}></textarea>
        </label>
        <button class="btn btn-primary">{m.publish()}</button>
      </form>
      {#if reviews.mine}
        <form method="POST" action="?/deleteReview" use:enhance={remove}>
          <button class="btn btn-danger h-8">{m.review_delete()}</button>
        </form>
      {/if}
    </div>
  {:else if reviews.mine}
    <p class="text-sm" data-testid="my-review">
      <span class="font-medium">{m.review_mine()}</span>
      <span class="tabular text-muted">
        {m.review_out_of({ value: formatScore(reviews.mine.rating), max: 20 })}
        {#if reviews.mine.difficulty !== null}
          · {m.review_difficulty_value({ value: formatScore(reviews.mine.difficulty) })}
        {/if}
      </span>
      {#if reviews.mine.hidden}<span class="text-danger">{m.review_hidden()}</span>{/if}
    </p>
    {#if reviews.mine.contentMd}
      <p class="whitespace-pre-line text-sm">{reviews.mine.contentMd}</p>
    {/if}
  {/if}

  {#if reviews.summary}
    <div class="card flex flex-wrap items-center gap-x-8 gap-y-4 p-3">
      <div>
        <p class="stat-value tabular" data-testid="review-average">
          {m.review_out_of({ value: formatScore(reviews.summary.rating), max: 20 })}
        </p>
        <p class="text-xs text-muted">{m.count_reviews({ count: reviews.summary.count })}</p>
      </div>
      {#if reviews.summary.difficulty !== null}
        <div>
          <p class="stat-value tabular">
            {m.review_out_of({ value: formatScore(reviews.summary.difficulty), max: 10 })}
          </p>
          <p class="text-xs text-muted">{m.review_difficulty()}</p>
        </div>
      {/if}
      <ul class="flex h-16 min-w-48 flex-1 gap-1.5" aria-label={m.review_histogram()}>
        {#each reviews.histogram as count, index (index)}
          <li class="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span class="sr-only">{STEPS[index]} : {formatNumber(count)}</span>
            <span
              class="w-full rounded-t {count ? 'bg-accent' : 'bg-raised'}"
              style:height="{count ? Math.max(8, (count / highest) * 100) : 4}%"
              title={formatNumber(count)}
            ></span>
            <span class="tabular text-[11px] leading-none text-muted" aria-hidden="true"
              >{STEPS[index]}</span
            >
          </li>
        {/each}
      </ul>
    </div>
  {:else}
    <p class="text-sm text-muted">{m.reviews_empty()}</p>
  {/if}

  {#if reviews.entries.length}
    <ul class="space-y-2">
      {#each reviews.entries as review (review.id)}
        <li class="card flex gap-3 p-3" data-testid="review">
          <Avatar person={review.author} size={32} />
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
              <a href="/u/{review.author.handle}" class="text-sm font-medium text-ink">
                {review.author.displayName}
              </a>
              <span>{formatRelative(review.updatedAt)}</span>
              <span class="tabular ml-auto text-sm font-semibold text-ink">
                {m.review_out_of({ value: formatScore(review.rating), max: 20 })}
              </span>
            </div>
            <p class="tabular text-xs text-muted">
              {[
                editionLabel(review.edition),
                review.completion !== null ? formatPercent(review.completion) : null,
                review.playtimeMinutes > 0
                  ? m.playtime_hours({ hours: hours(review.playtimeMinutes) })
                  : null,
                review.difficulty !== null
                  ? m.review_difficulty_value({ value: formatScore(review.difficulty) })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- assaini par renderMarkdown -->
            <div class="prose-user">{@html translations.html(review)}</div>
            <div class="flex gap-3 text-xs text-muted">
              {#if reviews.canTranslate}<TranslateButton {translations} item={review} />{/if}
              {#if signedIn}
                <button
                  type="button"
                  class="hover:text-ink"
                  onclick={() => reportContent('reportReview', { id: review.id })}
                >
                  {m.report()}
                </button>
              {/if}
            </div>
          </div>
        </li>
      {/each}
    </ul>
    {#if moreHref}
      <a href={moreHref} class="btn btn-ghost" rel="nofollow" data-sveltekit-reset="false">
        {m.show_more()}
      </a>
    {/if}
  {/if}
</section>
