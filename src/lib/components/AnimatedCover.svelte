<script lang="ts">
  import { prefersReducedMotion } from 'svelte/motion';
  import { animatedCard, levelFor } from '#lib/animated-card';
  import { cardRatio } from '#lib/card-art';
  import type { EditionCover } from '#lib/game-box';

  /**
   * L'image animée d'un booster, posée sur son image fixe et cadrée comme elle : elle couvre son
   * cadre, et `position` a le sens d'`object-position` (en %).
   */
  let {
    cover,
    position = 50,
    quality = 'grid',
    onready,
  }: {
    cover: EditionCover;
    position?: number;
    /** `full` pour une carte montrée seule en grand. */
    quality?: 'grid' | 'full';
    onready?: (canvas: HTMLCanvasElement) => void;
  } = $props();
</script>

{#if !prefersReducedMotion.current}
  <span
    class="frame"
    data-card-quality={quality === 'grid' ? 'grid' : undefined}
    style:--position={position / 100}
    style:--ratio={cardRatio(cover.assetPath)}
  >
    <span class="plane">
      {#key `${cover.assetPath}${cover.kind}`}
        <canvas
          use:animatedCard={{ assetPath: cover.assetPath, level: levelFor(cover.kind), onready }}
        ></canvas>
      {/key}
    </span>
  </span>
{/if}

<style>
  .frame {
    position: absolute;
    inset: 0;
    display: block;
    overflow: hidden;
    container-type: size;
  }
  .plane {
    --width: max(100cqw, 100cqh * var(--ratio));
    --height: max(100cqh, 100cqw / var(--ratio));
    position: absolute;
    top: calc((100cqh - var(--height)) * 0.2);
    left: calc((100cqw - var(--width)) * var(--position));
    width: var(--width);
    height: var(--height);
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    max-width: none;
    transform: scaleX(var(--flip, 1));
    opacity: 0;
    transition: opacity 0.25s;
  }
  canvas:global([data-ready]) {
    opacity: 1;
  }
</style>
