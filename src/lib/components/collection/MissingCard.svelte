<script lang="ts">
  import type { CollectionSlot } from '#lib/card-collection';
  import EditionStars from './EditionStars.svelte';

  /** Une place vide : le dos de la carte et le nom du jeu, jamais l'image. */
  let { slot }: { slot: CollectionSlot } = $props();
</script>

<span class="miss">
  <img src="/cards/backs/relief.webp" alt="" loading="lazy" draggable="false" />
  <span class="plate"
    ><strong>{slot.name}</strong><span class="sub"
      >{#if slot.artwork}<span class="aw">{slot.artwork}</span>{/if}<EditionStars {slot} /></span
    ></span
  >
</span>

<style>
  .miss {
    position: relative;
    display: block;
    aspect-ratio: 920 / 556;
    overflow: hidden;
    border-radius: 3%/5%;
    container-type: inline-size;
    background: #0a0913;
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0.42;
    transition: opacity 150ms;
  }
  :global(button:hover) > .miss img {
    opacity: 0.75;
  }
  .miss::after {
    content: '';
    position: absolute;
    inset: 55% 0 0;
    background: linear-gradient(transparent, rgb(10 9 19 / 0.92) 60%);
  }
  .plate {
    position: absolute;
    z-index: 1;
    inset: auto 7% 7%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.9cqw;
    color: rgb(var(--muted));
  }
  strong {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font:
      900 clamp(13px, 6cqw, 24px) / 1.05 'Sofia Sans Extra Condensed',
      var(--font-sans);
    letter-spacing: 0.02em;
  }
  .sub {
    display: flex;
    max-width: 100%;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .aw {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: clamp(10px, 4cqw, 13px);
    line-height: 1.2;
  }
</style>
