<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { cardLabel, editionName, type RevealCard } from '#lib/booster-reveal/reveal';
  import Maximize from '@lucide/svelte/icons/maximize-2';
  import RevealedCard from './RevealedCard.svelte';

  /**
   * Le récapitulatif d'un booster : ses cartes dans leurs cadres, la plus belle en grand et animée.
   * Il propose le booster suivant, la collection, ou de fermer.
   */
  let {
    cards,
    light,
    reduced,
    suspended,
    next = null,
    collectionHref = null,
    onclose,
    oninspect,
    onburst,
  }: {
    /** De la plus rare à la plus commune. */
    cards: RevealCard[];
    light: boolean;
    reduced: boolean;
    /** Une carte est ouverte en grand : celle du dessous se met en pause. */
    suspended: boolean;
    next?: { label: string; open: () => void } | null;
    collectionHref?: string | null;
    onclose: () => void;
    oninspect: (index: number) => void;
    /** La gerbe qui entoure la meilleure carte une fois posée. */
    onburst: (box: DOMRect) => void;
  } = $props();
  let opening = $state(false);
  let settled = $state(false);

  const best = $derived(cards[0]?.kind ?? 'RELIEF');
  const star = $derived(best !== 'RELIEF');
  let first = $state<HTMLElement>();
  let main = $state<HTMLElement>();

  $effect(() => {
    main?.focus({ preventScroll: true });
    const timer = setTimeout(() => {
      settled = true;
      if (star && first) onburst(first.getBoundingClientRect());
    }, 500);
    return () => clearTimeout(timer);
  });
</script>

<section class="recap" data-kind={best.toLowerCase()} data-testid="booster-recap">
  <ul class:star>
    {#each cards as card, index (index)}
      {@const top = star && index === 0}
      <li class:top data-kind={card.kind.toLowerCase()} style:--index={index}>
        <button
          type="button"
          aria-label={m.booster_inspect({ name: cardLabel(card) })}
          onclick={() => oninspect(index)}
        >
          {#if top}
            <span class="framed" bind:this={first} data-card-suspended={suspended ? '' : undefined}>
              <RevealedCard {card} {light} animated={!reduced} effect={settled ? 'auto' : 'none'} />
            </span>
          {:else}
            <span class="framed"><RevealedCard {card} /></span>
          {/if}
          <span class="zoom"><Maximize size={16} aria-hidden="true" /></span>
        </button>
        <p>
          <b>{editionName[card.kind]()}</b>
          <span>
            {card.duplicate ? m.boosters_duplicate({ count: card.shards }) : m.boosters_new()}
          </span>
        </p>
      </li>
    {/each}
  </ul>
  <p class="hint">{m.booster_recap_hint()}</p>
  <div class="actions">
    {#if next}
      <button
        bind:this={main}
        type="button"
        class="btn btn-primary"
        disabled={opening}
        onclick={() => {
          opening = true;
          next.open();
        }}>{next.label}</button
      >
    {/if}
    {#if collectionHref}
      <a href={collectionHref} class="btn" onclick={onclose}>{m.collection_link()}</a>
    {/if}
    <button type="button" class="btn" class:btn-primary={!next} onclick={onclose}
      >{m.booster_close()}</button
    >
  </div>
</section>

<style>
  [data-kind='relief'] {
    --c: var(--relief);
  }
  [data-kind='vivante'] {
    --c: var(--vivante);
  }
  [data-kind='mythique'] {
    --c: var(--mythique);
  }
  .recap {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: clamp(18px, 4vh, 40px);
    align-items: center;
    justify-content: safe center;
    overflow: auto;
    padding: 76px clamp(16px, 4vw, 60px) 40px;
    background: radial-gradient(
      90% 70% at 50% 34%,
      color-mix(in srgb, var(--c) 26%, #0b0916),
      #07060f 72%
    );
  }
  ul {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: clamp(20px, 3.2vw, 44px) clamp(18px, 2.6vw, 36px);
    width: min(960px, 100%);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    grid-column: span 2;
    min-width: 0;
    animation: land 0.7s cubic-bezier(0.16, 1, 0.3, 1) both;
    animation-delay: calc(var(--index) * 90ms);
  }
  li:nth-child(4) {
    grid-column: 2 / span 2;
  }
  /* Une carte rare prend toute la gauche, les quatre autres se rangent à côté. */
  ul.star {
    grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr) minmax(0, 1fr);
    align-items: center;
    width: min(1180px, 100%);
  }
  .star li,
  .star li:nth-child(4) {
    grid-column: auto;
  }
  .star li.top {
    grid-row: 1 / span 2;
    grid-column: 1;
  }
  li button {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: 3%/4.6%;
    background: none;
    color: inherit;
    text-align: inherit;
    cursor: pointer;
  }
  li button:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 6px;
  }
  .framed {
    display: block;
  }
  p {
    margin: 10px 0 0;
    color: #c9c6e4;
    font-size: 15px;
    text-align: center;
  }
  b {
    color: var(--c);
  }
  p span::before {
    content: '· ';
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
  }
  .hint {
    font-size: 14px;
  }
  li button {
    position: relative;
  }
  .zoom {
    position: absolute;
    z-index: 3;
    top: 7%;
    right: 5%;
    display: grid;
    width: 32px;
    height: 32px;
    place-items: center;
    border-radius: 50%;
    background: rgb(8 6 16 / 0.8);
    color: #fff;
    opacity: 0;
    transition: opacity 150ms;
  }
  li button:is(:hover, :focus-visible) .zoom {
    opacity: 1;
  }
  @media (pointer: coarse) {
    .zoom {
      width: 26px;
      height: 26px;
      opacity: 0.85;
    }
  }
  @keyframes land {
    from {
      opacity: 0;
      transform: translateY(70px) rotate(3deg) scale(0.86);
    }
  }
  @media (max-width: 700px) {
    .recap {
      gap: 16px;
      justify-content: flex-start;
      padding: 70px 16px 20px;
    }
    ul,
    ul.star {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px 14px;
    }
    li,
    li:nth-child(4) {
      grid-column: auto;
    }
    li:first-child,
    .star li.top {
      grid-row: auto;
      grid-column: 1 / -1;
    }
    p {
      margin-top: 6px;
      font-size: 13px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    li {
      animation: none;
    }
  }
</style>
