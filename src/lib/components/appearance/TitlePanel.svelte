<script lang="ts">
  import { enhance } from '$app/forms';
  import Check from '@lucide/svelte/icons/check';
  import { m } from '#lib/paraglide/messages';
  import { TITLES } from '#lib/titles';
  import { submitWithToast } from '#lib/forms';
  import PlayerTitle from '#lib/components/PlayerTitle.svelte';
  import type { ProfileDressing } from '#lib/server/profile-dressing';

  let {
    data,
    reload,
  }: {
    data: Extract<ProfileDressing, { panel: 'titre' }>;
    reload: () => Promise<void>;
  } = $props();

  const submit = submitWithToast({ reset: false, onSuccess: () => void reload() });
</script>

<div class="space-y-3">
  <p class="text-sm text-muted">{m.titles_hint()}</p>
  <form method="POST" action="?/title" use:enhance={submit} class="grid gap-3">
    <button
      class="pick !items-start !text-left"
      name="title"
      value=""
      aria-pressed={!data.equipped}
    >
      {m.title_none()}
      {#if !data.equipped}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
        >{/if}
    </button>
    {#each TITLES as title (title)}
      {@const owned = data.titles.includes(title)}
      {@const current = data.equipped === title}
      <button
        class="pick !items-start !text-left"
        name="title"
        value={title}
        aria-pressed={current}
        disabled={!owned}
      >
        <PlayerTitle {title} />
        {#if !owned}<span class="font-normal text-muted">{m.title_first_blood_hint()}</span>{/if}
        {#if current}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
      </button>
    {/each}
  </form>
</div>
