<script lang="ts">
  import type { Snippet } from 'svelte';
  import { m } from '#lib/paraglide/messages';

  /**
   * Valider ou Réinitialiser le mode personnalisation : en bas à droite de l'écran, ou au pied du
   * panneau sur téléphone (`inline`).
   */
  let {
    saving,
    onsave,
    onreset,
    beside = false,
    inline = false,
    extra,
  }: {
    saving: boolean;
    onsave: () => void;
    onreset: () => void;
    /** Le panneau est ouvert : la barre passe à sa gauche. */
    beside?: boolean;
    inline?: boolean;
    extra?: Snippet;
  } = $props();
</script>

<div
  class={inline ? 'flex flex-wrap items-center justify-end gap-2' : 'edit-actions'}
  data-beside={beside ? '' : undefined}
  role="toolbar"
  aria-label={m.customize()}
>
  {@render extra?.()}
  <button type="button" class="btn h-9" disabled={saving} onclick={onreset}>
    {m.customize_reset()}
  </button>
  <button type="button" class="btn btn-primary h-9" disabled={saving} onclick={onsave}>
    {m.customize_save()}
  </button>
</div>
