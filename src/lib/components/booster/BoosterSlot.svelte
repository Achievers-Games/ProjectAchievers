<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import CardBack from '#lib/components/CardBack.svelte';
  import FantasyCardTitle from '#lib/components/FantasyCardTitle.svelte';
  import { cardTilt } from '#lib/card-tilt';
  import { dealFromPack } from '#lib/deal-from-pack';
  import { animatedCard, levelFor } from '#lib/animated-card';
  import {
    cardLabel,
    editionName,
    smallBurst,
    type RevealCard,
    type RevealStage,
  } from '#lib/booster-reveal/reveal';

  /**
   * Une carte de la grille : distribuée depuis le sachet, retournée d'un clic, puis rangée dans
   * la collection ou dissoute en éclats si c'est un doublon.
   */
  let {
    card,
    index,
    count,
    stage,
    reduced,
    packRect,
    dealing,
    inspecting,
    spotlight,
    revealed,
    charging,
    fast,
    settling,
    pending,
    autoReveal,
    replay,
    fantasyTitle,
    onselect,
    node = $bindable(),
  }: {
    card: RevealCard;
    index: number;
    count: number;
    stage: RevealStage;
    reduced: boolean;
    packRect: { x: number; y: number; width: number; height: number } | null;
    dealing: boolean;
    /** Une carte est ouverte en grand : la grille ne s'incline plus. */
    inspecting: boolean;
    spotlight: boolean;
    revealed: boolean;
    charging: boolean;
    /** Retournée par « tout révéler » : plus vite. */
    fast: boolean;
    settling: boolean;
    pending: boolean;
    autoReveal: boolean;
    /** Change à chaque relecture de l'effet de retournement. */
    replay: number;
    fantasyTitle: boolean;
    onselect: () => void;
    node?: HTMLButtonElement;
  } = $props();

  const popped = $derived(revealed && card.kind === 'VIVANTE');
</script>

<li
  class="slot"
  data-card-quality="grid"
  use:dealFromPack={{ from: packRect, index, count, enabled: dealing }}
  use:cardTilt={!reduced && !inspecting && (stage === 'cards' || stage === 'done')}
  class:popped
  class:spotlight
  class:collected={stage === 'done' && !card.duplicate}
  class:duplicate={stage === 'done' && card.duplicate}
  style:--index={index}
>
  {#if popped}
    <span class="halo" aria-hidden="true"></span>
  {/if}
  <span class="tilt-surface">
    <button
      bind:this={node}
      type="button"
      class="card"
      class:revealed
      class:charging
      class:fast
      data-edition={card.kind.toLowerCase()}
      onclick={onselect}
      disabled={(stage !== 'cards' && stage !== 'done') ||
        dealing ||
        settling ||
        pending ||
        charging}
      aria-label={revealed ? cardLabel(card) : m.booster_tap_card()}
    >
      <span class="back" aria-hidden="true"><CardBack edition={card.kind} /></span>
      <span class="front">
        <span class="art">
          <!-- Ne pas compiler le rendu WebGL entre deux retournements automatiques. -->
          {#if card.game?.headerUrl}<img src={card.game.headerUrl} alt="" />{/if}
          {#if revealed && !settling && (!autoReveal || !fast) && card.assetPath}
            <canvas use:animatedCard={{ assetPath: card.assetPath, level: levelFor(card.kind) }}
            ></canvas>
          {/if}
          {#if popped}
            {#key replay}<span class="wake" aria-hidden="true"></span>{/key}
          {/if}
        </span>
        <span class="frame-light" aria-hidden="true"></span>
        {#if revealed && card.kind === 'RELIEF'}
          {#key replay}<span class="glint" aria-hidden="true"></span>{/key}
        {/if}
        {#if fantasyTitle}
          <FantasyCardTitle name={card.game?.name ?? '—'} compact />
        {:else}
          <span class="front-ornament" aria-hidden="true">✦</span>
          <span class="plaque">
            <span class="name">{card.game?.name ?? '—'}</span>
            <span class="badge">{editionName[card.kind]()}</span>
          </span>
        {/if}
      </span>
    </button>
  </span>
  {#if revealed && stage !== 'mythique'}
    <span class="result-status" class:is-duplicate={card.duplicate}>
      {#if card.artwork}{card.artwork} ·{/if}
      {card.duplicate ? m.boosters_duplicate({ count: card.shards }) : m.boosters_new()}
    </span>
  {/if}
  {#if stage === 'done' && card.duplicate && !reduced}
    <span class="shard-cloud" aria-hidden="true">
      {#each smallBurst.slice(0, 12) as p, i (i)}
        <i
          style:--angle="{p.angle}deg"
          style:--distance="{p.distance * 0.65}px"
          style:--delay="{p.delay}ms"
        ></i>
      {/each}
    </span>
  {/if}
  {#if revealed && card.kind !== 'MYTHIQUE'}
    <span class="ring" aria-hidden="true"></span>
    {#if card.kind === 'VIVANTE'}
      <span class="burst" aria-hidden="true">
        {#each smallBurst as p, i (i)}
          <i
            style:--angle="{p.angle}deg"
            style:--distance="{p.distance}px"
            style:--size="{p.size}px"
            style:--delay="{p.delay}ms"
          ></i>
        {/each}
      </span>
      <span class="stamp" aria-hidden="true">{m.edition_vivante()}</span>
    {/if}
    {#if card.duplicate}<span class="gain" aria-hidden="true">+{card.shards}</span>{/if}
  {/if}
</li>

<style>
  @property --turn {
    syntax: '<angle>';
    inherits: false;
    initial-value: 0deg;
  }
  .slot {
    position: relative;
    perspective: 1200px;
    transition:
      filter 400ms ease,
      opacity 400ms ease;
    padding-bottom: 1.6rem;
  }
  .slot.spotlight {
    z-index: 4;
  }
  .slot.spotlight > .tilt-surface {
    transform: translateY(-18px) scale(1.08);
  }
  .card:focus-visible {
    outline: 2px solid #b3f4ff;
    outline-offset: 6px;
    border-radius: 0.9rem;
  }
  .card {
    --edition: var(--relief);
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 920 / 600;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
    transform-style: preserve-3d;
    transform: rotateY(0deg);
    transition: transform 0.48s cubic-bezier(0.32, 0.1, 0.35, 1);
  }
  .slot:global([data-tilting]) {
    z-index: 3;
  }
  .card[data-edition='vivante'] {
    --edition: var(--vivante);
  }
  .card[data-edition='mythique'] {
    --edition: var(--mythique);
  }
  .card:disabled {
    cursor: default;
    /* Une opacité inférieure à 1 aplatit le recto-verso dans Chromium. */
    opacity: 1;
  }
  .card.revealed {
    transform: rotateY(180deg);
  }
  .card[data-edition='vivante'] .back {
    animation: glow 1.4s ease-in-out infinite;
  }
  /* La Vivante se soulève et s'illumine, sans tremblement. */
  .card.charging {
    animation: swell var(--vivante-charge) ease-out forwards;
  }
  .card.charging .back {
    animation: none;
    transition: box-shadow var(--vivante-charge) ease;
    box-shadow: 0 0 46px var(--vivante);
  }
  /* Retournée, elle bondit vers l'avant avant de se reposer. */
  .slot.popped .card {
    animation: pop 0.7s cubic-bezier(0.3, 0.08, 0.35, 1) both;
  }
  .card.fast {
    transition-duration: 240ms;
  }
  .slot.popped .card.fast {
    animation-duration: 360ms;
  }
  .card.fast.revealed[data-edition='vivante'] .art,
  .card.fast .wake {
    animation-delay: 130ms;
  }
  .slot.popped {
    z-index: 2;
  }
  /* Son aura tourne derrière elle, tant que la scène reste ouverte. */
  .halo {
    position: absolute;
    inset: -7px;
    bottom: calc(1.6rem - 7px);
    border-radius: 1.1rem;
    background: conic-gradient(
      from var(--turn, 0deg),
      var(--vivante),
      #f0abfc,
      #22d3ee,
      var(--vivante),
      transparent 70%,
      var(--vivante)
    );
    filter: blur(4px);
    opacity: 1;
    pointer-events: none;
    animation:
      halo-in 0.6s ease-out both,
      halo-spin 2.4s linear infinite;
  }
  /*
   * La Relief : un reflet métallique bref traverse toute la carte, cadre compris, comme une
   * plaque d'acier qu'on incline sous la lumière ; le liseré s'allume au passage.
   */
  .glint {
    position: absolute;
    inset: 0;
    z-index: 6;
    border-radius: inherit;
    background: linear-gradient(
      100deg,
      transparent 38%,
      #dceaf522 44%,
      #f5faffd0 48.5%,
      #8fa9bd70 50.5%,
      #ffffffa0 52%,
      transparent 58%
    );
    background-size: 260% 100%;
    background-position: 100% 0;
    mix-blend-mode: screen;
    pointer-events: none;
    animation: glint 0.75s cubic-bezier(0.4, 0, 0.3, 1) 0.32s both;
  }
  .glint::after {
    content: '';
    position: absolute;
    inset: 0;
    padding: 2px;
    border-radius: inherit;
    background: linear-gradient(100deg, #8fb3c8, #ffffff 50%, #8fb3c8);
    mask:
      linear-gradient(#fff 0 0) content-box,
      linear-gradient(#fff 0 0);
    mask-composite: exclude;
    animation: glint-edge 0.9s ease-out 0.32s both;
  }
  /*
   * La Vivante s'éveille : l'illustration sort du gris et reprend ses couleurs, tandis qu'une
   * lueur s'épanouit depuis son centre.
   */
  .card.revealed[data-edition='vivante'] .art {
    animation: awaken 1.6s cubic-bezier(0.3, 0, 0.2, 1) 0.25s both;
  }
  .wake {
    position: absolute;
    inset: -20%;
    z-index: 1;
    background: radial-gradient(
      circle at 50% 55%,
      #e6fffbcc 0%,
      #6ff0e466 22%,
      #b37bff33 40%,
      transparent 62%
    );
    mix-blend-mode: screen;
    pointer-events: none;
    animation: wake 1.7s ease-out 0.3s both;
  }
  .card[data-edition='mythique'] .back {
    box-shadow: 0 0 40px var(--mythique);
  }
  .card[data-edition='vivante'] .front {
    border-color: #89f5ee;
    background: #07131e url('/cards/backs/vivante.webp') center / 100% 100%;
  }
  .card[data-edition='vivante'] .front::before {
    border-color: #7ce8eb;
    box-shadow:
      inset 0 0 12px #22c7da55,
      0 0 5px #62e8c166;
  }
  .card[data-edition='mythique'] .front {
    background: #07111f url('/cards/backs/mythique.webp') center / 100% 100%;
  }
  .card[data-edition='mythique'] .front::before {
    border: 2px ridge #bad2df;
    box-shadow:
      inset 0 0 12px #00ccff55,
      0 0 4px #b9f4ff99;
  }
  .art {
    position: absolute;
    inset: 10px 10px 24%;
    overflow: hidden;
    background: color-mix(in srgb, var(--edition) 25%, black);
    border-radius: 0.4rem;
    box-shadow: inset 0 0 16px #000;
  }
  .art img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .art img {
    transform: scale(1.035) translate(var(--parallax-x, 0px), var(--parallax-y, 0px));
  }
  .card[data-edition='relief'] .art img {
    transform: scale(1.02)
      translate(calc(var(--parallax-x, 0px) * 0.35), calc(var(--parallax-y, 0px) * 0.35));
  }
  .art canvas {
    transform: scale(1.035);
  }
  .art canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity 0.5s;
  }
  .art :global(canvas[data-ready]) {
    opacity: 1;
  }
  .result-status {
    position: absolute;
    bottom: 0;
    inset-inline: 0;
    text-align: center;
    font-size: clamp(9px, 1vw, 12px);
    color: #91ecdc;
    animation: rise-in 450ms ease both;
  }
  .result-status.is-duplicate {
    color: #d5c69d;
  }
  .slot.collected > .tilt-surface {
    animation: collection-settle 800ms ease;
  }
  .slot.duplicate > .tilt-surface {
    animation: dissolve 1100ms ease 200ms both;
  }
  .shard-cloud {
    position: absolute;
    top: 45%;
    left: 50%;
    pointer-events: none;
  }
  .shard-cloud i {
    position: absolute;
    width: 7px;
    height: 11px;
    background: #a7f5ff;
    clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
    filter: drop-shadow(0 0 4px #22ccff);
    animation: shoot 1s ease-out calc(300ms + var(--delay)) both;
  }
  .ring {
    position: absolute;
    inset: 10%;
    border-radius: 50%;
    border: 3px solid var(--relief);
    pointer-events: none;
    animation: ring 0.7s ease-out forwards;
  }
  .slot:has([data-edition='vivante']) .ring {
    border-color: var(--vivante);
    border-width: 6px;
    animation-duration: 0.9s;
  }
  .stamp {
    position: absolute;
    left: 50%;
    top: 40%;
    padding: 0.2rem 0.8rem;
    border: 2px solid var(--vivante);
    border-radius: 0.4rem;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--vivante);
    background: rgb(0 0 0 / 0.6);
    pointer-events: none;
    animation: stamp 1.6s ease-out forwards;
  }
  .gain {
    position: absolute;
    left: 50%;
    bottom: 20%;
    font-weight: 800;
    color: #fde68a;
    text-shadow: 0 0 8px rgb(0 0 0 / 0.8);
    pointer-events: none;
    animation: gain 1.2s ease-out forwards;
  }
  @media (max-width: 640px) {
    .art {
      inset: 7px 7px 25%;
    }
  }
  @keyframes collection-settle {
    45% {
      filter: brightness(1.2);
    }
  }
  @keyframes dissolve {
    30% {
      filter: brightness(1.8) saturate(0.4);
    }
    to {
      opacity: 0.18;
      filter: blur(2px) saturate(0.1);
      transform: scale(0.88) translateY(12px);
    }
  }
  @keyframes glow {
    50% {
      box-shadow: 0 0 46px var(--edition);
    }
  }
  @keyframes ring {
    from {
      transform: scale(0.4);
      opacity: 1;
    }
    to {
      transform: scale(2.2);
      opacity: 0;
    }
  }
  @keyframes shoot {
    from {
      transform: rotate(var(--angle)) translateX(0);
      opacity: 1;
    }
    to {
      transform: rotate(var(--angle)) translateX(var(--distance));
      opacity: 0;
    }
  }
  @keyframes swell {
    from {
      transform: translateY(0) rotateY(0deg) scale(1);
    }
    to {
      transform: translateY(-8px) rotateY(0deg) scale(1.08);
    }
  }
  @keyframes pop {
    0% {
      transform: translateY(-8px) rotateY(0deg) scale(1.08);
    }
    38% {
      transform: translateY(-14px) rotateY(108deg) scale(1.13);
    }
    72% {
      transform: translateY(-5px) rotateY(180deg) scale(1.09);
    }
    to {
      transform: translateY(0) rotateY(180deg) scale(1.04);
    }
  }
  @keyframes halo-in {
    from {
      opacity: 0;
      transform: scale(0.85);
    }
  }
  @keyframes halo-spin {
    to {
      --turn: 360deg;
    }
  }
  @keyframes glint {
    from {
      background-position: 100% 0;
      opacity: 0;
    }
    15% {
      opacity: 1;
    }
    to {
      background-position: 0 0;
      opacity: 0;
    }
  }
  @keyframes glint-edge {
    from,
    to {
      opacity: 0;
    }
    35% {
      opacity: 0.85;
    }
  }
  @keyframes awaken {
    from {
      filter: grayscale(1) brightness(0.4) contrast(1.15);
    }
    45% {
      filter: grayscale(0.6) brightness(0.75) contrast(1.05);
    }
    to {
      filter: none;
    }
  }
  @keyframes wake {
    from {
      transform: scale(0.15);
      opacity: 0;
    }
    30% {
      opacity: 1;
    }
    to {
      transform: scale(1.5);
      opacity: 0;
    }
  }
  @keyframes stamp {
    0% {
      transform: translate(-50%, -50%) scale(2.4) rotate(-12deg);
      opacity: 0;
    }
    20% {
      transform: translate(-50%, -50%) scale(1) rotate(-8deg);
      opacity: 1;
    }
    80% {
      opacity: 1;
    }
    to {
      transform: translate(-50%, -50%) scale(1) rotate(-8deg);
      opacity: 0;
    }
  }
  @keyframes gain {
    from {
      transform: translate(-50%, 0);
      opacity: 1;
    }
    to {
      transform: translate(-50%, -60px);
      opacity: 0;
    }
  }
  @keyframes rise-in {
    from {
      opacity: 0;
      transform: translateY(20px);
    }
  }

  /* Réduction des mouvements : pas de tremblement, de secousse ni de particules, des fondus. */
  :global(.booster-dialog.reduced) .slot,
  :global(.booster-dialog.reduced) .slot::before,
  :global(.booster-dialog.reduced) .slot::after,
  :global(.booster-dialog.reduced) .slot *,
  :global(.booster-dialog.reduced) .slot *::before,
  :global(.booster-dialog.reduced) .slot *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
  :global(.booster-dialog.reduced) .halo,
  :global(.booster-dialog.reduced) .card.revealed[data-edition='vivante'] .art {
    animation: none;
  }
  :global(.booster-dialog.reduced) .glint,
  :global(.booster-dialog.reduced) .wake,
  :global(.booster-dialog.reduced) .burst {
    display: none;
  }
</style>
