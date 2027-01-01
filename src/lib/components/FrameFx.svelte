<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { CardFrameTheme } from '#lib/card-frame';
  import { frameFx, FX_MARGIN_X, FX_MARGIN_Y } from '#lib/frame-fx';

  /** Les effets d'un cadre, derrière et devant ce qu'il entoure. */
  let {
    theme,
    auto = false,
    children,
  }: { theme: CardFrameTheme; auto?: boolean; children?: Snippet } = $props();
  const inset = `${(-FX_MARGIN_Y / 600) * 100}% ${(-FX_MARGIN_X / 920) * 100}%`;
</script>

<span class="fx" style:inset use:frameFx={{ theme, auto }} aria-hidden="true">
  <canvas class="behind" width="0" height="0"></canvas>
  <canvas class="ahead" width="0" height="0"></canvas>
</span>
{@render children?.()}

<style>
  .fx,
  canvas {
    position: absolute;
    pointer-events: none;
  }
  canvas {
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
  }
  /* Dans une carte inclinée, c'est la profondeur qui range les plans, pas `z-index`. */
  .fx {
    transform-style: preserve-3d;
  }
  .behind {
    z-index: -1;
    transform: translateZ(-2px);
  }
  .ahead {
    z-index: 5;
    transform: translateZ(10px);
  }
</style>
