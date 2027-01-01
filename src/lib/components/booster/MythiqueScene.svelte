<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import CardBack from '#lib/components/CardBack.svelte';
  import FrameFx from '#lib/components/FrameFx.svelte';
  import ThemedCardFrame from '#lib/components/ThemedCardFrame.svelte';
  import FantasyCardTitle from '#lib/components/FantasyCardTitle.svelte';
  import { cardTilt } from '#lib/card-tilt';
  import { animatedCard, levelFor, type EditionManifest, type Focus } from '#lib/animated-card';
  import {
    bigBurst,
    EASE,
    embers,
    type MythiquePhase,
    type RevealCard,
  } from '#lib/booster-reveal/reveal';

  /**
   * La scène d'une Mythique, le moment le plus rare du site. La carte grandit face cachée pendant
   * que ses indices tombent (`charge`), se retourne sur des gros plans filmés par la caméra
   * (`focus`), puis apparaît entière dans une gerbe de lumière (`burst`). Le déroulé est piloté
   * par `BoosterReveal` : cette scène ne fait que le montrer.
   */
  let {
    card,
    phase,
    manifest,
    clues,
    charge,
    view,
    moving,
    blackout,
    fadeIn,
    fadeOut,
    reduced,
    introPending,
    revealInIntro,
    odds,
    onadvance,
    onskip,
    oncontinue,
    onready,
    onintroreveal,
  }: {
    card: RevealCard;
    phase: MythiquePhase;
    manifest: EditionManifest | null;
    /** Les indices déjà donnés. */
    clues: string[];
    /** La durée de la montée, indices compris. */
    charge: number;
    /** Ce que montre la caméra (point visé et zoom), et la durée du mouvement en cours. */
    view: Focus | null;
    moving: number;
    blackout: boolean;
    fadeIn: number;
    fadeOut: number;
    reduced: boolean;
    introPending: boolean;
    revealInIntro: boolean;
    odds: string;
    onadvance: () => void;
    onskip: () => void;
    oncontinue: () => void;
    /** La carte animée tourne : son intro, et le filet qui la surveille, partent de là. */
    onready: () => void;
    /** L'intro de la carte annonce qu'elle se dévoile. */
    onintroreveal: () => void;
  } = $props();

  const revealFrame = $derived(manifest?.frame ?? null);

  function watchCardIntro(node: HTMLElement) {
    const reveal = () => onintroreveal();
    node.addEventListener('card-intro-reveal', reveal);
    return { destroy: () => node.removeEventListener('card-intro-reveal', reveal) };
  }
</script>

<div
  class="mythique"
  class:intro-pending={introPending}
  data-phase={phase}
  data-atmosphere={manifest?.atmosphere ?? 'sparks'}
  style:--game-glow={manifest?.glow ?? '#fbbf24'}
  role="presentation"
>
  <div class="rays" aria-hidden="true"></div>
  <div class="flash" aria-hidden="true"></div>
  {#if phase === 'burst' && !introPending}
    <div class="burst big" aria-hidden="true">
      {#each bigBurst as p, i (i)}
        <i
          style:--angle="{p.angle}deg"
          style:--distance="{p.distance}px"
          style:--size="{p.size + 2}px"
          style:--delay="{p.delay}ms"
        ></i>
      {/each}
    </div>
    <div class="embers" aria-hidden="true">
      {#each embers as ember, i (i)}
        <span
          style:left="{ember.left}%"
          style:--drift="{ember.drift}px"
          style:animation-delay="{ember.delay}ms"
          style:animation-duration="{ember.duration}ms"
        ></span>
      {/each}
    </div>
  {/if}

  {#if phase === 'charge'}
    <!-- Les indices au-dessus de la carte, du plus vague au plus parlant. -->
    <ul class="clues" aria-live="polite">
      {#each clues as clue, i (i)}<li class="clue">{clue}</li>{/each}
    </ul>
  {/if}

  <button
    type="button"
    class="hero"
    use:cardTilt={!reduced && phase !== 'focus'}
    onclick={onadvance}
    disabled={phase === 'burst'}
    aria-label={m.booster_tap_flip()}
  >
    <span class="tilt-surface">
      <span class="hero-card" class:flipped={phase !== 'charge'} style:--charge="{charge}ms">
        <span class="back" aria-hidden="true"><CardBack edition="MYTHIQUE" /></span>
        <span class="front mythique-front" data-frame-theme={revealFrame ?? undefined}>
          <span
            class="lens"
            use:watchCardIntro
            data-card-quality="close-up"
            data-card-intro={phase === 'burst' && !reduced && revealInIntro ? '' : undefined}
            style:transform-origin={view ? `${view.x * 100}% ${view.y * 100}%` : '50% 50%'}
            style:transform={view ? `scale(${view.zoom})` : 'none'}
            style:transition={moving
              ? `transform ${moving}ms ${EASE}, transform-origin ${moving}ms ${EASE}`
              : 'none'}
          >
            <!-- Montée dès les indices, face cachée : ses textures et son rendu sont prêts
                 quand elle se retourne, même chargés de loin. -->
            {#if card.game?.headerUrl}<img src={card.game.headerUrl} alt="" />{/if}
            {#if card.assetPath}
              <canvas
                use:animatedCard={{
                  assetPath: card.assetPath,
                  level: levelFor(card.kind),
                  onready,
                }}
              ></canvas>
            {/if}
          </span>
          {#if phase === 'focus'}<span class="holo" aria-hidden="true"></span>{/if}
          <span class="frame-light" aria-hidden="true"></span>
          {#if !revealFrame}
            <span class="front-ornament" aria-hidden="true">✦</span>
          {/if}
          {#if phase === 'burst' && !introPending}
            {#if revealFrame}
              <FantasyCardTitle name={card.game?.name ?? '—'} theme={revealFrame} reveal />
            {:else}
              <span class="plaque"
                ><span class="name">{card.game?.name ?? '—'}</span><span class="badge"
                  >{m.edition_mythique()}</span
                ></span
              >
            {/if}
          {/if}
          <!-- Le noir passe au-dessus du reflet : rien ne brille pendant le fondu. -->
          <span
            class="blackout"
            class:on={blackout}
            style:transition-duration="{blackout ? fadeIn : fadeOut}ms"
            aria-hidden="true"
          ></span>
        </span>
        {#if phase === 'burst' && revealFrame && !introPending}
          <span class="hero-themed-frame"
            ><FrameFx theme={revealFrame} kind="MYTHIQUE" auto /><ThemedCardFrame
              theme={revealFrame}
              kind="MYTHIQUE"
              reveal
            /></span
          >
        {/if}
      </span>
    </span>
  </button>

  {#if phase === 'focus'}
    <button type="button" class="btn skip" onclick={onskip}>
      {m.reveal_skip()}
    </button>
  {/if}

  {#if phase === 'burst'}
    <div class="mythique-text" inert={introPending} aria-live="assertive">
      <p class="title">
        {#each m.booster_mythique_title().split('') as letter, i (i)}
          <!-- Une lettre animée faite d'un seul espace s'écraserait : espace insécable. -->
          <span style:--i={i}>{letter === ' ' ? ' ' : letter}</span>
        {/each}
      </p>
      <p class="game">{card.game?.name ?? ''}</p>
      {#if card.artwork}<p class="odds">{card.artwork}</p>{/if}
      <p class="odds">{m.booster_mythique_odds({ odds })}</p>
      {#if card.duplicate}
        <p class="odds">{m.boosters_duplicate({ count: card.shards })}</p>
      {/if}
      <button type="button" class="btn btn-primary" onclick={oncontinue}>
        {m.booster_continue()}
      </button>
    </div>
  {/if}
</div>

<style>
  /* La scène de la Mythique. */
  .mythique {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.25rem;
    padding: 1rem;
  }
  .mythique[data-phase='charge'] {
    background: radial-gradient(
      circle at 50% 42%,
      color-mix(in srgb, var(--game-glow) 10%, transparent),
      transparent 55%
    );
  }
  .mythique[data-phase='burst'] {
    background: radial-gradient(
      circle at 50% 42%,
      color-mix(in srgb, var(--game-glow) 25%, transparent),
      transparent 60%
    );
  }
  .mythique :is(.rays, .flash, .burst.big, .embers) {
    z-index: 0;
  }
  .rays {
    position: absolute;
    left: 50%;
    top: 42%;
    width: 220vmax;
    height: 220vmax;
    margin: -110vmax 0 0 -110vmax;
    background: repeating-conic-gradient(
      color-mix(in srgb, var(--game-glow) 32%, transparent) 0 8deg,
      transparent 8deg 22deg
    );
    mask: radial-gradient(circle, black 0, transparent 55%);
    opacity: 0;
    transition: opacity 0.6s;
    pointer-events: none;
  }
  .mythique[data-phase='burst'] .rays {
    opacity: 1;
    animation: spin 18s linear infinite;
  }
  .flash {
    position: absolute;
    inset: 0;
    background: white;
    opacity: 0;
    pointer-events: none;
  }
  .mythique[data-phase='focus'] .flash,
  .mythique[data-phase='burst'] .flash {
    animation: flash 0.9s ease-out forwards;
  }
  .burst.big {
    top: 42%;
  }
  .burst.big i {
    background: var(--game-glow);
    box-shadow: 0 0 12px var(--game-glow);
    animation-duration: 1.4s;
  }
  .embers {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }
  .embers span {
    position: absolute;
    bottom: -10px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--game-glow);
    box-shadow: 0 0 10px var(--game-glow);
    animation: rise linear infinite;
  }
  .mythique[data-atmosphere='sparks'] .embers span {
    width: 2px;
    height: 12px;
  }
  .mythique[data-atmosphere='wisps'] .embers span {
    width: 8px;
    height: 14px;
    filter: blur(2px);
    opacity: 0.7;
  }
  .mythique[data-atmosphere='ash'] .embers span {
    width: 4px;
    height: 4px;
    border-radius: 1px;
    opacity: 0.6;
  }
  .hero {
    position: relative;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    perspective: 1600px;
    cursor: pointer;
    z-index: 2;
  }
  .hero:disabled {
    cursor: default;
    opacity: 1;
  }
  .hero-card {
    position: relative;
    display: block;
    /* L'image d'un jeu est un bandeau : la carte en grand garde ce format, pour la montrer entière. */
    width: min(560px, 86vw, 90vh);
    aspect-ratio: 920 / 430;
    transform-style: preserve-3d;
    transition: transform 0.9s cubic-bezier(0.2, 1.4, 0.4, 1);
  }
  .mythique[data-phase='charge'] .hero-card {
    animation: charge var(--charge) cubic-bezier(0.5, 0, 0.75, 0.6) forwards;
  }
  .hero-card.flipped {
    transform: rotateY(180deg) scale(1.08);
  }
  :global(.auto-reveal) .hero-card {
    transition-duration: 530ms;
  }
  .hero-themed-frame {
    position: absolute;
    inset: 0;
    transform: rotateY(180deg);
    transform-style: preserve-3d;
    pointer-events: none;
  }
  .hero-card .back {
    --edition: var(--mythique);
    box-shadow: 0 0 80px var(--mythique);
  }
  .hero-card .front {
    border: 3px solid var(--mythique);
    box-shadow:
      0 0 60px var(--mythique),
      0 0 140px rgb(251 191 36 / 0.5);
  }
  .hero-card .front .lens {
    inset: 10px;
    overflow: hidden;
    border-radius: 0.5rem;
  }
  .hero-card .front[data-frame-theme] {
    border: 0;
    background: #101d25;
  }
  .hero-card .front[data-frame-theme='underworld'] {
    background: #21131c;
  }
  .hero-card .front[data-frame-theme]::before,
  .hero-card .front[data-frame-theme]::after,
  .hero-card .front[data-frame-theme] .frame-light {
    display: none;
  }
  .hero-card .front[data-frame-theme] .lens {
    inset: 0;
    border-radius: inherit;
  }
  .hero-card .plaque {
    inset-inline: 18%;
    bottom: 4%;
    min-height: 14%;
    background: linear-gradient(120deg, #142431f0, #080f19f0 48%, #243e4cf0);
  }
  /* La caméra : son mouvement est réglé plan par plan, depuis le script. */
  .lens {
    position: absolute;
    inset: 0;
  }
  /* Le fondu au noir entre deux plans. */
  .blackout {
    position: absolute;
    inset: 0;
    background: black;
    opacity: 0;
    transition: opacity 380ms ease-in;
    pointer-events: none;
  }
  .blackout.on {
    opacity: 1;
  }
  /* Pendant les gros plans, la carte prend plus de place : on regarde ses détails de près. */
  .mythique[data-phase='focus'] .hero-card {
    transform: rotateY(180deg) scale(1.25);
  }
  .holo {
    position: absolute;
    inset: 0;
    background: linear-gradient(
        115deg,
        transparent 25%,
        rgb(255 255 255 / 0.55) 40%,
        rgb(147 197 253 / 0.4) 48%,
        rgb(244 114 182 / 0.4) 56%,
        transparent 70%
      )
      0 0 / 250% 100%;
    mix-blend-mode: screen;
    animation: foil 2.2s linear infinite;
    pointer-events: none;
  }
  /* Les indices au-dessus de la carte : rien ne passe derrière elle. */
  .clues {
    position: relative;
    z-index: 3;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem 0.75rem;
    width: min(760px, 94vw);
    min-height: 2.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
    pointer-events: none;
  }
  .clue {
    animation: teaser 0.55s cubic-bezier(0.2, 1.5, 0.4, 1) both;
  }
  .clue {
    display: inline-block;
    padding: 0.4rem 0.8rem;
    border: 1px solid rgb(251 191 36 / 0.6);
    border-radius: 0.6rem;
    font-weight: 700;
    color: #fde68a;
    background: rgb(20 14 2 / 0.75);
    box-shadow: 0 0 18px rgb(251 191 36 / 0.35);
  }
  .skip {
    position: absolute;
    bottom: 8%;
  }
  .mythique-text {
    position: relative;
    z-index: 2;
    text-align: center;
    animation: rise-in 0.6s ease-out 0.4s both;
  }
  .intro-pending .mythique-text {
    animation: none;
    visibility: hidden;
  }
  .intro-pending :is(.rays, .flash) {
    display: none;
  }
  .intro-pending .lens img {
    visibility: hidden;
  }
  .title {
    margin: 0;
    font-size: clamp(2.5rem, 9vw, 5rem);
    font-weight: 900;
    letter-spacing: 0.08em;
    line-height: 1;
    text-transform: uppercase;
    filter: drop-shadow(0 0 18px rgb(251 191 36 / 0.7));
  }
  /* Le dégradé va sur chaque lettre : une lettre animée a son propre calque, que le dégradé
     du titre entier ne traverse pas. */
  .title span {
    display: inline-block;
    background: linear-gradient(180deg, #fff7d6, #fbbf24 55%, #b45309);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: letter 0.5s cubic-bezier(0.2, 1.6, 0.4, 1) both;
    animation-delay: calc(0.5s + var(--i) * 0.05s);
  }
  .game {
    margin: 0.25rem 0 0;
    font-size: 1.25rem;
    font-weight: 700;
  }
  .odds {
    margin: 0.25rem 0 1rem;
    color: rgb(255 255 255 / 0.75);
  }
  /* Le recto de la Mythique : son propre fond, et un liseré ciselé. */
  .front.mythique-front {
    background: #07111f url('/cards/backs/mythique.webp') center / 100% 100%;
  }
  .front.mythique-front::before {
    border: 2px ridge #bad2df;
    box-shadow:
      inset 0 0 12px #00ccff55,
      0 0 4px #b9f4ff99;
  }
  .lens img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .lens canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity 0.5s;
  }
  .lens :global(canvas[data-ready]) {
    opacity: 1;
  }
  @media (max-width: 640px) {
    .hero-card.flipped {
      transform: rotateY(180deg);
    }
    .mythique[data-phase='focus'] .hero-card {
      transform: rotateY(180deg) scale(1.05);
    }
  }

  @keyframes foil {
    to {
      background-position:
        -250% 0,
        0 0;
    }
  }
  @keyframes charge {
    from {
      transform: scale(0.45);
      filter: brightness(1);
    }
    to {
      transform: scale(1);
      filter: brightness(1.8);
    }
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes flash {
    from {
      opacity: 0.95;
    }
    to {
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      transform: translate(0, 0);
      opacity: 0;
    }
    15% {
      opacity: 1;
    }
    to {
      transform: translate(var(--drift), -105vh);
      opacity: 0;
    }
  }
  @keyframes rise-in {
    from {
      opacity: 0;
      transform: translateY(20px);
    }
  }
  @keyframes letter {
    from {
      opacity: 0;
      transform: translateY(-60px) scale(1.6);
    }
  }
  @keyframes teaser {
    from {
      opacity: 0;
      transform: scale(0.4) translateY(20px);
    }
  }

  /* Réduction des mouvements : pas de secousse ni de particules, des fondus. */
  :global(.booster-dialog.reduced) .mythique,
  :global(.booster-dialog.reduced) .mythique *,
  :global(.booster-dialog.reduced) .mythique::before,
  :global(.booster-dialog.reduced) .mythique::after,
  :global(.booster-dialog.reduced) .mythique *::before,
  :global(.booster-dialog.reduced) .mythique *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
  :global(.booster-dialog.reduced) .burst,
  :global(.booster-dialog.reduced) .embers,
  :global(.booster-dialog.reduced) .rays,
  :global(.booster-dialog.reduced) .flash {
    display: none;
  }
</style>
