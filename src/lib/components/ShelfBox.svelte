<script lang="ts">
  import { isComplete } from '#lib/collection';
  import GameBoxSide from './GameBoxSide.svelte';
  import type { ShelfGame } from './GameBoxOpen.svelte';

  /** Une boîte dans le rang : sa tranche, et sa couverture quand elle en sort. */
  let {
    game,
    out = false,
    taken = false,
    live = false,
  }: {
    game: ShelfGame;
    out?: boolean;
    /** Ouverte au milieu de l'écran, elle laisse sa place vide. */
    taken?: boolean;
    live?: boolean;
  } = $props();
</script>

<span class="box" class:out class:taken>
  <GameBoxSide {game} side="spine" detailed={out} complete={isComplete(game.progress)} />
  {#if out}
    <span class="front"><GameBoxSide {game} side="cover" detailed {live} /></span>
  {/if}
</span>

<style>
  .box {
    --turn: 0deg;
    position: absolute;
    top: 0;
    left: 50%;
    display: block;
    width: calc(14 * var(--u));
    height: 100%;
    margin-left: calc(-7 * var(--u));
    pointer-events: none;
    transform-style: preserve-3d;
    transform: perspective(1200px)
      translate3d(calc(-67.5 * var(--u) * sin(var(--turn)) + var(--shift, 0px)), 0, 0)
      rotateY(calc(-1 * var(--turn)));
    transition: transform 0.3s cubic-bezier(0.3, 0.7, 0.3, 1);
  }
  .out {
    --turn: 61deg;
    transform: perspective(1200px)
      translate3d(
        calc(-67.5 * var(--u) * sin(var(--turn)) + var(--shift, 0px)),
        calc(-6 * var(--u)),
        90px
      )
      rotateY(calc(-1 * var(--turn)));
    transition: transform 0.42s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .taken {
    visibility: hidden;
  }
  .front {
    position: absolute;
    top: 0;
    left: 100%;
    width: calc(135 * var(--u));
    height: 100%;
    transform-origin: 0 50%;
    transform: rotateY(90deg);
    transform-style: preserve-3d;
  }
  @media (prefers-reduced-motion: reduce) {
    .box,
    .out {
      transition: none;
    }
  }
</style>
