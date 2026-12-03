<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import CardBack from '#lib/components/CardBack.svelte';
  import { cardTilt } from '#lib/card-tilt';
  import { packTear } from '#lib/pack-tear';
  import type { BoosterKind } from '#prisma';

  /**
   * Le sachet fermé. On le déchire en tirant sa languette, ou d'un clic ; pendant le déballage il
   * reste figé à sa place (`rect`), le temps que les cartes en sortent.
   */
  let {
    kind,
    count,
    stage,
    reduced,
    rect,
    ontear,
    node = $bindable(),
  }: {
    kind: BoosterKind;
    count: number;
    stage: 'pack' | 'tearing' | 'unpacking';
    reduced: boolean;
    rect: { x: number; y: number; width: number; height: number } | null;
    ontear: () => void;
    node?: HTMLButtonElement;
  } = $props();
</script>

<button
  bind:this={node}
  type="button"
  class="pack"
  use:cardTilt={!reduced && stage === 'pack'}
  use:packTear={ontear}
  class:tearing={stage === 'tearing'}
  class:unpacking={stage === 'unpacking'}
  style:--pack-left="{rect?.x ?? 0}px"
  style:--pack-top="{rect?.y ?? 0}px"
  style:--pack-width="{rect?.width ?? 0}px"
  style:--pack-height="{rect?.height ?? 0}px"
  data-kind={kind.toLowerCase()}
  onclick={ontear}
  disabled={stage !== 'pack'}
  aria-label={m.booster_tap_open()}
>
  <span class="tilt-surface">
    <span class="aura" aria-hidden="true"></span>
    <span class="pack-seal" aria-hidden="true"></span>
    <span class="pack-body" aria-hidden="true">
      <CardBack edition="RELIEF" />
      <span class="pack-foil"></span>
      <span class="pack-edition"
        >{kind === 'GOLDEN' ? m.boosters_golden() : m.boosters_title()}</span
      >
      <span class="pack-logo">Achievers</span>
      <span class="pack-count">{count}<span class="pack-stack">▱</span></span>
    </span>
    <span class="pack-top" aria-hidden="true"><span>⌄<br />⌄</span></span>
    <span class="pack-fold" aria-hidden="true"></span>
    <span class="leak" aria-hidden="true"></span>
  </span>
</button>

<style>
  @property --peel {
    syntax: '<number>';
    inherits: true;
    initial-value: 0;
  }
  /* Le sachet. Sa lueur annonce la meilleure carte, comme une étoile filante. */
  .pack {
    --glow: var(--relief);
    --pack-ink: #8be7ee;
    position: relative;
    width: min(620px, 86vw, 115vh);
    aspect-ratio: 2 / 1;
    perspective: 1200px;
    border: 0;
    background: none;
    padding: 0;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    animation: float 3s ease-in-out infinite;
  }
  .pack > .tilt-surface {
    position: absolute;
    inset: 0;
  }
  .pack:focus-visible {
    outline: 2px solid var(--pack-ink);
    outline-offset: 12px;
    border-radius: 12px;
  }
  .pack:global([data-dragging]) {
    animation: none;
  }
  .pack:global([data-dragging]) .leak {
    opacity: calc(var(--peel) * 1.6);
  }
  .pack[data-kind='golden'] {
    --pack-ink: #e8cd91;
  }
  :global(.booster-dialog[data-best='vivante']) .pack {
    --glow: var(--vivante);
  }
  :global(.booster-dialog[data-best='mythique']) .pack {
    --glow: var(--mythique);
  }
  .aura {
    position: absolute;
    inset: -30%;
    border-radius: 50%;
    background: radial-gradient(
      circle,
      color-mix(in srgb, var(--glow) 55%, transparent),
      transparent 65%
    );
    filter: blur(10px);
    animation: pulse 1.6s ease-in-out infinite;
  }
  .pack-top,
  .pack-seal {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 7%;
    background:
      repeating-linear-gradient(0deg, #ffffff12 0 1px, transparent 1px 5px),
      linear-gradient(90deg, #101923, #4e6472 48%, #17232d 72%, #080e16);
    border: 1px solid color-mix(in srgb, var(--pack-ink) 45%, #26323d);
    box-shadow: inset 0 0 12px #0009;
  }
  .pack-seal {
    left: 0;
    border-radius: 4px 0 0 4px;
  }
  .pack-top {
    right: 0;
    width: 9%;
    z-index: 3;
    display: grid;
    place-items: center;
    border-radius: 0 4px 4px 0;
    border-left: 1px dashed var(--pack-ink);
    clip-path: inset(calc(var(--peel) * 100%) 0 0);
    cursor: grab;
  }
  .pack-top > span {
    position: absolute;
    top: 5%;
    color: var(--pack-ink);
    font-size: clamp(12px, 2vw, 20px);
    line-height: 0.7;
    text-shadow: 0 0 12px var(--pack-ink);
  }
  .pack-fold {
    position: absolute;
    right: 0;
    top: 0;
    z-index: 5;
    width: 9%;
    height: 100%;
    transform-origin: top center;
    transform: translateY(calc(var(--peel) * 100%))
      rotate(calc(var(--peel) * -32deg + var(--peel-side, 0deg))) skewX(calc(var(--peel) * 8deg))
      scaleY(var(--peel));
    opacity: min(1, calc(var(--peel) * 12));
    background:
      linear-gradient(170deg, #03070d 0%, #d6e5ec 5%, #6c818d 12%, transparent 28%),
      repeating-linear-gradient(0deg, #ffffff18 0 1px, transparent 1px 5px),
      linear-gradient(110deg, #21343e, #d5e4ea 38%, #758c98 65%, #e3edf2 82%, #30434e);
    border: 1px solid #c6dce8;
    border-radius: 35% 65% 22% 40% / 4% 12% 24% 18%;
    box-shadow:
      -6px 8px 12px #0009,
      inset 0 2px 3px #ffffffbb;
    pointer-events: none;
  }
  .pack-fold::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background:
      radial-gradient(ellipse at 0% 72%, #0007, transparent 65%),
      linear-gradient(90deg, transparent 72%, #fff8 86%, #0005);
  }
  .pack-body {
    position: absolute;
    inset: 0 9% 0 6%;
    overflow: hidden;
    border-block: 1px solid color-mix(in srgb, var(--pack-ink) 60%, #26323d);
    border-radius: 5px;
    background: #101017;
    box-shadow:
      0 18px 35px #0009,
      0 0 35px color-mix(in srgb, var(--glow) 30%, transparent);
  }
  .pack-body :global(.card-back) {
    inset: 8% -1%;
  }
  .pack-foil {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(90deg, #0008, transparent 7% 92%, #000a),
      linear-gradient(180deg, #ffffff22, transparent 4% 94%, #ffffff28),
      linear-gradient(112deg, transparent 32%, #bfe9ff20 45%, #ffffff38 49%, transparent 57%);
    background-size:
      100% 100%,
      100% 100%,
      250% 100%;
    background-position:
      0 0,
      0 0,
      var(--foil-x, 50%) 50%;
    mix-blend-mode: screen;
  }
  .pack[data-kind='golden'] .pack-foil {
    background-color: #d4a54a20;
    mix-blend-mode: lighten;
  }
  .pack-edition,
  .pack-logo,
  .pack-count {
    position: absolute;
    color: var(--pack-ink);
    text-shadow: 0 2px 5px #000;
  }
  .pack-edition {
    top: 4%;
    left: 8%;
    font-size: clamp(8px, 1.4vw, 11px);
    text-transform: uppercase;
    letter-spacing: 0.25em;
  }
  .pack-logo {
    bottom: 2%;
    left: 50%;
    transform: translateX(-50%);
    font-weight: 800;
    font-style: italic;
    text-transform: uppercase;
    letter-spacing: 0.16em;
    font-size: clamp(11px, 2.1vw, 17px);
  }
  .pack-count {
    right: 8%;
    top: 3%;
    display: flex;
    align-items: center;
    gap: 0.35em;
    font-size: clamp(12px, 2vw, 18px);
    font-weight: 800;
  }
  .pack-stack {
    font-size: 1.4em;
  }
  .leak {
    position: absolute;
    right: 8%;
    top: 0;
    height: calc(var(--peel) * 100%);
    width: 4px;
    background: var(--glow);
    filter: blur(6px);
    opacity: 0;
  }
  .pack.tearing {
    animation: peel-open 0.6s cubic-bezier(0.2, 0.6, 0.3, 1) forwards;
  }
  .pack.tearing .pack-fold {
    animation: fold-fade 0.65s ease forwards;
  }
  .pack.tearing .leak {
    animation: leak 0.75s ease-out forwards;
  }
  .pack.unpacking {
    position: fixed;
    left: var(--pack-left);
    top: var(--pack-top);
    width: var(--pack-width);
    height: var(--pack-height);
    aspect-ratio: auto;
    z-index: 6;
    pointer-events: none;
    animation: empty-pack 650ms ease 850ms both;
  }
  .pack.unpacking .pack-top,
  .pack.unpacking .pack-fold,
  .pack.unpacking .leak {
    display: none;
  }
  .pack.unpacking::after {
    content: '';
    position: absolute;
    right: 8.5%;
    top: 6%;
    height: 88%;
    width: 1.5%;
    border-left: 1px solid #cce8f0;
    border-radius: 50%;
    background: #02050b;
    box-shadow:
      -5px 0 10px #0009,
      2px 0 8px #8be7ee55;
  }

  @keyframes float {
    50% {
      transform: translateY(-10px);
    }
  }
  @keyframes pulse {
    50% {
      opacity: 0.6;
      scale: 1.08;
    }
  }
  @keyframes peel-open {
    to {
      --peel: 1;
    }
  }
  @keyframes fold-fade {
    70% {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }
  @keyframes leak {
    40% {
      width: 12px;
      opacity: 1;
    }
    to {
      width: 12%;
      opacity: 0;
    }
  }
  @keyframes empty-pack {
    to {
      transform: translate(-4%, 22%) rotate(-4deg) scale(0.94);
      opacity: 0;
    }
  }

  /* Réduction des mouvements : pas de tremblement ni de secousse, des fondus. */
  :global(.booster-dialog.reduced) .pack,
  :global(.booster-dialog.reduced) .pack *,
  :global(.booster-dialog.reduced) .pack::before,
  :global(.booster-dialog.reduced) .pack::after,
  :global(.booster-dialog.reduced) .pack *::before,
  :global(.booster-dialog.reduced) .pack *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
</style>
