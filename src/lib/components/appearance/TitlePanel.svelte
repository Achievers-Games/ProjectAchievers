<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import { m } from '#lib/paraglide/messages';
  import { TITLES } from '#lib/titles';
  import PlayerTitle from '#lib/components/PlayerTitle.svelte';
  import type { ProfileDressing } from '#lib/server/profile-dressing';

  let {
    data,
    value,
    onpick,
  }: {
    data: Extract<ProfileDressing, { panel: 'titre' }>;
    /** Le titre en cours d'essai (vide pour aucun), s'il y en a un. */
    value: string | undefined;
    onpick: (title: string) => void;
  } = $props();

  const now = $derived(value ?? data.equipped ?? '');
</script>

<div class="space-y-3">
  <p class="text-sm text-muted">{m.titles_hint()}</p>
  <div class="grid gap-3">
    <button
      type="button"
      class="pick !items-start !text-left"
      aria-pressed={!now}
      onclick={() => onpick('')}
    >
      {m.title_none()}
      {#if !now}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
    </button>
    {#each TITLES as title (title)}
      {@const owned = data.titles.includes(title)}
      <button
        type="button"
        class="pick !items-start !text-left"
        aria-pressed={now === title}
        disabled={!owned}
        onclick={() => onpick(title)}
      >
        <PlayerTitle {title} />
        {#if !owned}<span class="font-normal text-muted">{m.title_first_blood_hint()}</span>{/if}
        {#if now === title}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
          >{/if}
      </button>
    {/each}
  </div>
</div>
