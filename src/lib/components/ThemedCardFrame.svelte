<script lang="ts">
  import { unfoldOnReveal, type CardFrameTheme } from '#lib/card-frame';
  import type { EditionKind } from '#prisma';
  import DrawnCardFrame from './DrawnCardFrame.svelte';
  import FantasyCardFrame from './FantasyCardFrame.svelte';
  import UnderworldCardFrame from './UnderworldCardFrame.svelte';

  let {
    theme,
    kind,
    reveal = false,
    rest = false,
  }: {
    theme: CardFrameTheme;
    kind: EditionKind;
    reveal?: boolean;
    /** Le cadre reste monté au repos : sur l'étagère, on le reconnaît sans le survoler. */
    rest?: boolean;
  } = $props();
</script>

<span
  class="frame-layer"
  use:unfoldOnReveal={reveal}
  data-frame-theme={theme}
  data-frame-rest={rest ? '' : undefined}
  aria-hidden="true"
>
  {#if theme === 'forest'}
    <FantasyCardFrame {kind} {reveal} />
  {:else if theme === 'underworld'}
    <UnderworldCardFrame {kind} {reveal} />
  {:else}
    <DrawnCardFrame {theme} {kind} {reveal} />
  {/if}
</span>

<style>
  .frame-layer {
    position: absolute;
    inset: 0;
    transform-style: preserve-3d;
    pointer-events: none;
  }
</style>
