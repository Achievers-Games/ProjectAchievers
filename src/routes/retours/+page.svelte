<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance, type SubmitFunction } from '$app/forms';
  import SocialNav from '#lib/components/SocialNav.svelte';
  import {
    FEEDBACK_AREAS,
    feedbackAreaLabel,
    feedbackKindLabel,
    feedbackStatusLabel,
  } from '#lib/feedback';
  import { submitWithToast } from '#lib/forms';
  import { formatRelative } from '#lib/labels';

  let { data } = $props();
  const submit = submitWithToast();

  const remove: SubmitFunction = (input) => {
    if (!confirm(m.feedback_delete_confirm())) return input.cancel();
    return submit(input);
  };
</script>

<svelte:head><title>{m.feedback_title()} — Project Achievers</title></svelte:head>

<div class="mx-auto max-w-2xl space-y-6">
  <h1>{m.feedback_title()}</h1>
  <SocialNav />
  <p class="text-sm text-muted">{m.feedback_intro()}</p>
  <!-- Un lot Steam se défend sur la page du jeu : la preuve y arrive tout droit aux modérateurs. -->
  {#if data.steamReviews.some((review) => review.state !== 'unblocked')}
    <aside class="card space-y-1 border-accent/60 p-4 text-sm" data-testid="feedback-steam-hint">
      <p class="font-semibold">{m.feedback_steam_title()}</p>
      <p class="text-muted">{m.feedback_steam_detail()}</p>
      <a class="inline-block underline" href="/compte/verification-steam">{m.steam_check_link()}</a>
    </aside>
  {/if}

  <form method="POST" action="?/send" use:enhance={submit} class="card space-y-3 p-4">
    <fieldset class="flex gap-4">
      <legend class="sr-only">{m.feedback_kind()}</legend>
      <label class="flex items-center gap-2 text-sm">
        <input type="radio" name="kind" value="BUG" checked />
        {m.feedback_bug()}
      </label>
      <label class="flex items-center gap-2 text-sm">
        <input type="radio" name="kind" value="IDEA" />
        {m.feedback_idea()}
      </label>
    </fieldset>
    <div class="space-y-1">
      <label for="feedback-area" class="label block">{m.feedback_area()}</label>
      <select id="feedback-area" name="area" required class="input w-auto">
        <option value="" disabled selected>{m.feedback_area_pick()}</option>
        {#each FEEDBACK_AREAS as area (area)}
          <option value={area}>{feedbackAreaLabel(area)}</option>
        {/each}
      </select>
    </div>
    <textarea
      name="content"
      rows="6"
      required
      minlength="10"
      maxlength="4000"
      aria-label={m.feedback_content()}
      placeholder={m.feedback_placeholder()}
      class="input h-auto py-2"></textarea>
    <button class="btn btn-primary">{m.feedback_send()}</button>
  </form>

  {#if data.sent.length}
    <section class="space-y-2">
      <h2>{m.feedback_mine()}</h2>
      <ul class="card divide-y divide-line">
        {#each data.sent as item (item.id)}
          <li class="space-y-1 p-3">
            <div class="flex items-start justify-between gap-3 text-xs text-muted">
              <p>
                {feedbackKindLabel(item.kind)} · {feedbackAreaLabel(item.area)} ·
                {feedbackStatusLabel(item.status)} ·
                {formatRelative(item.createdAt)}
              </p>
              <form method="POST" action="?/delete" use:enhance={remove} class="shrink-0">
                <input type="hidden" name="id" value={item.id} />
                <button class="hover:text-danger">{m.delete()}</button>
              </form>
            </div>
            <p class="whitespace-pre-wrap break-words text-sm">{item.content}</p>
            {#if item.reply}
              <div class="border-l-2 border-accent pl-3 text-sm">
                <p class="text-xs font-medium text-muted">{m.feedback_reply_label()}</p>
                <p class="whitespace-pre-wrap break-words">{item.reply}</p>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
