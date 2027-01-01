<script lang="ts">
  import { animatedCard, editionStill, levelFor } from '#lib/animated-card';
  import FramedGameCard from '#lib/components/FramedGameCard.svelte';
  import type { RevealCard } from '#lib/booster-reveal/reveal';

  /** Une carte de booster dans le cadre de sa catégorie, fixe ou animée. */
  let {
    card,
    animated = false,
    asleep = false,
    light = false,
    effect = 'hover',
    onready,
  }: {
    card: RevealCard;
    animated?: boolean;
    /** Chargée mais en pause et invisible, le temps que son dos la cache. */
    asleep?: boolean;
    /** Sur téléphone, la carte se dessine en plus petit. */
    light?: boolean;
    effect?: 'hover' | 'auto' | 'none';
    onready?: (canvas: HTMLCanvasElement) => void;
  } = $props();

  /** Le cadre est dessiné pour 320 px au moins : en dessous, la carte entière est réduite. */
  const SMALLEST = 320;
  let width = $state(0);
  const zoom = $derived(width && width < SMALLEST ? width / SMALLEST : 1);
  const frame = $derived(card.frame);
  const game = $derived({
    name: card.game?.name ?? '—',
    slug: frame?.slug ?? '',
    platform: frame?.platform ?? ('STEAM' as const),
    console: frame?.console,
    headerUrl: editionStill(card.assetPath, card.game?.headerUrl ?? null),
    totalAchievements: frame?.totalAchievements ?? 0,
  });
</script>

{#snippet media()}
  {#if animated && card.assetPath}
    <canvas
      class:asleep
      class:light
      data-card-suspended={asleep ? '' : undefined}
      use:animatedCard={{ assetPath: card.assetPath, level: levelFor(card.kind), onready }}
    ></canvas>
  {/if}
{/snippet}

<div class="holder" bind:clientWidth={width}>
  <div style:zoom style:width={zoom < 1 ? `${SMALLEST}px` : null}>
    <FramedGameCard
      {game}
      theme={frame?.theme ?? 'classic'}
      kind={card.kind}
      tier={frame?.tier ?? 0}
      target={frame?.tier ?? 0}
      progress={frame?.progress}
      {effect}
      {media}
    />
  </div>
</div>

<style>
  .holder {
    width: 100%;
  }
  canvas {
    --scale: 1;
    position: absolute;
    top: 0;
    left: var(--card-x);
    width: calc(100cqh * var(--card-ratio) * var(--scale));
    height: calc(100% * var(--scale));
    max-width: none;
    transform: translateX(calc(-1 * var(--card-x))) scaleX(var(--flip, 1))
      scale(calc(1 / var(--scale)));
    transform-origin: var(--card-x) 0;
    opacity: 0;
  }
  canvas:global([data-ready]) {
    opacity: 1;
  }
  canvas.asleep {
    opacity: 0;
  }
  /* Les cartes règlent leur finesse sur leur taille : plus petites puis agrandies, elles coûtent
     presque moitié moins, sans que ça se voie sur un petit écran. */
  canvas.light {
    --scale: 0.75;
  }
</style>
