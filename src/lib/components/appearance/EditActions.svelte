<script lang="ts">
  import Pencil from '@lucide/svelte/icons/pencil';
  import { m } from '#lib/paraglide/messages';

  /**
   * Valider ou Réinitialiser le mode personnalisation. Sur ordinateur, une pastille en haut de
   * l'écran, sous l'en-tête du site, qui rappelle le mode et compte les changements ; sur
   * téléphone, en bas de l'écran, ou au pied du panneau (`inline`).
   */
  let {
    saving,
    changes,
    onsave,
    onreset,
    beside = false,
    inline = false,
  }: {
    saving: boolean;
    /** Le nombre d'éléments essayés, pas encore enregistrés. */
    changes: number;
    onsave: () => void;
    onreset: () => void;
    /** Le panneau est ouvert : la pastille se centre sur ce qui reste de la page. */
    beside?: boolean;
    inline?: boolean;
  } = $props();
</script>

<div
  class={inline ? 'flex flex-wrap items-center justify-end gap-2' : 'edit-actions'}
  data-beside={beside ? '' : undefined}
  role="toolbar"
  aria-label={m.customize()}
>
  {#if !inline}
    <p class="edit-actions-label" aria-live="polite">
      <Pencil size={14} aria-hidden="true" />
      <span class="font-semibold text-ink">{m.customize_mode()}</span>
      <span aria-hidden="true">·</span>
      {changes ? m.customize_changes({ count: changes }) : m.customize_none()}
    </p>
  {/if}
  <button type="button" class="btn h-9" disabled={saving} onclick={onreset}>
    {m.customize_reset()}
  </button>
  <button type="button" class="btn btn-primary h-9" disabled={saving} onclick={onsave}>
    {m.customize_save()}
  </button>
</div>
