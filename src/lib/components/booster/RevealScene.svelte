<script lang="ts">
  import { createBackdrop } from '#lib/booster-reveal/backdrop';
  import { CRACKS, shatter } from '#lib/booster-reveal/card-back';
  import { CARD_HEIGHT, CARD_WIDTH } from '#lib/card-frame';
  import { backImage, editionName, RANK, type RevealCard } from '#lib/booster-reveal/reveal';
  import { m } from '#lib/paraglide/messages';
  import RevealedCard from './RevealedCard.svelte';

  /**
   * Une carte du booster : le décor prend tout l'écran, la carte reste entière dans son cadre. Une
   * carte rare arrive de dos, et son image ne se montre jamais avant que ce dos éclate.
   * `BoosterReveal` mène la scène ; ce composant ne fait que la dessiner.
   */
  let { card, light, reduced }: { card: RevealCard; light: boolean; reduced: boolean } = $props();

  const rare = $derived(card.kind !== 'RELIEF');
  let root = $state<HTMLElement>();
  let pivot = $state<HTMLElement>();
  let flash = $state<HTMLElement>();
  let backdrop = $state<HTMLCanvasElement>();
  let cracks = $state(0);
  let squeezed = $state(false);
  let broken = $state(false);
  let awake = $state(false);
  let veiled = $state(false);
  let shown = $state(false);
  let clue = $state('');
  let hint = $state('');
  let canvas: HTMLCanvasElement | null = null;
  let isReady!: (canvas: HTMLCanvasElement) => void;
  /** La carte animée, une fois chargée. Ne se résout jamais si elle manque. */
  export const ready = new Promise<HTMLCanvasElement>((resolve) => (isReady = resolve));

  export const element = () => root!;
  export const holder = () => pivot!;
  export const blade = () => flash!;
  export const box = () => pivot!.getBoundingClientRect();
  export function crack(text: string) {
    cracks++;
    clue = text;
  }
  export function squeeze() {
    squeezed = true;
  }
  export function breakBack(force: number) {
    squeezed = false;
    broken = true;
    clue = '';
    if (!reduced) shatter(pivot!, backImage(card.kind), force, light);
  }
  /** La carte animée se met à tourner, en gardant le silence sur son cadre et son nom. */
  export function wake() {
    awake = true;
  }
  export function veil() {
    veiled = awake = true;
  }
  export function show(text = '') {
    veiled = false;
    shown = true;
    hint = text;
  }

  let paint = 0;
  /** Le décor : l'image de la carte, puis la carte animée en direct dès qu'elle tourne. */
  export function lightBackdrop() {
    if (paint || !backdrop || !root) return;
    const draw = createBackdrop(backdrop);
    const picture = root.querySelector<HTMLImageElement>('.art img');
    const pace = light ? 110 : 50;
    let last = -pace;
    const tick = (now: number) => {
      paint = requestAnimationFrame(tick);
      if (now - last < pace) return;
      last = now;
      const live = awake && canvas?.width ? canvas : null;
      const source = live ?? picture;
      if (!source) return cancelAnimationFrame(paint);
      try {
        // Une image fixe ne se peint qu'une fois.
        if (draw(source) && !live && (!rare || reduced)) cancelAnimationFrame(paint);
      } catch {
        // Une image d'un autre site ne se relit pas : le fond reste sombre.
        cancelAnimationFrame(paint);
      }
    };
    paint = requestAnimationFrame(tick);
  }
  $effect(() => () => cancelAnimationFrame(paint));
</script>

<div
  bind:this={root}
  class="scene"
  class:rare
  class:squeezed
  class:veiled
  class:shown
  data-kind={card.kind.toLowerCase()}
>
  <div class="backdrop"><canvas bind:this={backdrop}></canvas></div>
  <div class="rays"></div>
  <div class="block">
    <div class="pivot" bind:this={pivot}>
      <div class="place" class:hidden={!shown && !veiled}>
        <RevealedCard
          {card}
          {light}
          animated={rare && !reduced}
          asleep={!awake}
          effect={shown ? 'auto' : 'none'}
          onready={(mounted) => {
            canvas = mounted;
            isReady(mounted);
          }}
        />
      </div>
      {#if rare && !broken}
        <div class="back">
          <b class="aura"></b>
          <img src={backImage(card.kind)} alt="" />
          <svg viewBox="0 0 {CARD_WIDTH} {CARD_HEIGHT}" aria-hidden="true">
            {#each CRACKS as { path, wave }, index (index)}
              <path class="glow" class:open={wave < cracks} pathLength="1" d={path} />
              <path class:open={wave < cracks} pathLength="1" d={path} />
            {/each}
          </svg>
          <b class="white"></b>
        </div>
      {/if}
    </div>
    <div class="legend">
      <span class="rank">
        <u>
          {#each { length: RANK[card.kind] + 1 }, index (index)}<i></i>{/each}
        </u>
        {editionName[card.kind]()}
      </span>
      <span class="state" class:duplicate={card.duplicate}>
        {card.duplicate ? m.boosters_duplicate({ count: card.shards }) : m.boosters_new()}
      </span>
    </div>
    {#if card.artwork && shown}<p class="note">{card.artwork}</p>{/if}
    {#if hint}<p class="note">{hint}</p>{/if}
    {#key cracks}{#if clue}<p class="clue">{clue}</p>{/if}{/key}
  </div>
  <div class="flash" bind:this={flash}></div>
</div>

<style>
  .scene {
    --c: var(--relief);
    --blade: #1f7bff, #dcecff 50%, #1f7bff;
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #05040b;
    cursor: pointer;
  }
  .scene[data-kind='vivante'] {
    --c: var(--vivante);
    --blade: #7c4dff, #efe6ff 50%, #7c4dff;
  }
  .scene[data-kind='mythique'] {
    --c: var(--mythique);
    --blade: #ff9d00, #fff6d8 50%, #ff9d00;
  }
  .scene.rare {
    background: none;
  }
  .scene::after {
    position: absolute;
    inset: 0;
    background: radial-gradient(75% 75% at 50% 46%, transparent 45%, #05040bd9);
    content: '';
    opacity: 0;
    pointer-events: none;
  }
  .scene:is(.shown, :not(.rare))::after {
    opacity: 1;
  }
  .backdrop {
    position: absolute;
    inset: -9%;
    opacity: 0;
  }
  .backdrop canvas {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    animation: drift 9s ease-out both;
    will-change: transform;
  }
  .scene:is(.shown, :not(.rare)) .backdrop {
    opacity: 1;
    transition: opacity 0.25s;
  }
  /* La lumière qui s'ouvre en plein écran, à la couleur de la carte. */
  .flash {
    position: absolute;
    inset: 0;
    z-index: 5;
    background: linear-gradient(100deg, var(--blade));
    pointer-events: none;
    will-change: opacity;
  }
  .rays {
    position: absolute;
    inset: 0;
    background: repeating-conic-gradient(
      from 0deg,
      transparent 0 7deg,
      color-mix(in srgb, var(--c) 55%, transparent) 9deg,
      transparent 12deg 20deg
    );
    mask: radial-gradient(circle, #000 5%, transparent 60%);
    opacity: 0;
  }
  .shown[data-kind='vivante'] .rays {
    animation: rays 3s ease-out both;
  }
  .shown[data-kind='mythique'] .rays {
    animation: rays 5s ease-out both;
  }
  .block {
    position: absolute;
    top: 44%;
    left: 50%;
    z-index: 2;
    width: min(840px, 88vw, calc(63vh * 920 / 583));
    perspective: 1500px;
    translate: -50% -50%;
  }
  .pivot {
    position: relative;
    aspect-ratio: 920 / 583;
    will-change: transform;
  }
  .hidden,
  .hidden :global(*) {
    visibility: hidden !important;
  }
  .back {
    position: absolute;
    inset: 0;
    border-radius: 3%/4.7%;
    box-shadow:
      0 0 0 2px var(--c),
      0 0 60px 4px var(--c);
  }
  .back img,
  .back svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: inherit;
  }
  .aura {
    position: absolute;
    inset: -34% -24%;
    z-index: -1;
    background: radial-gradient(closest-side, var(--c) 45%, transparent);
    animation: breathe 0.9s ease-in-out infinite alternate;
    will-change: opacity;
  }
  .white {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: radial-gradient(#fff, #fff6 70%, #fff2);
    opacity: 0;
    transition: opacity 0.4s;
  }
  .squeezed .white {
    opacity: 0.5;
  }
  .squeezed .pivot {
    animation: squeeze 0.09s linear infinite;
  }
  /* La lueur des fêlures est un trait large et transparent : une ombre floue faisait ramer. */
  path {
    fill: none;
    stroke: #fff;
    stroke-width: 4;
    stroke-linejoin: round;
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    opacity: 0;
    transition: stroke-dashoffset 0.26s ease-out;
  }
  path.glow {
    stroke: var(--c);
    stroke-width: 17;
  }
  path.open {
    stroke-dashoffset: 0;
    opacity: 1;
  }
  path.glow.open {
    opacity: 0.42;
  }
  /* Pendant l'intro d'une Mythique : ni cadre ni nom, et son image se fond dans le décor. */
  .veiled {
    background: #020106 !important;
  }
  .veiled .backdrop {
    opacity: 0.55;
    transition: opacity 0.6s;
  }
  .veiled .block {
    mix-blend-mode: screen;
  }
  .veiled :global(:is(.frame-layer, .plate, .shine)) {
    opacity: 0 !important;
  }
  .veiled :global(.framed-card .body) {
    background: none !important;
    box-shadow: none !important;
  }
  .veiled :global(.framed-card .art) {
    mask:
      linear-gradient(90deg, transparent, #000 5% 95%, transparent) intersect,
      linear-gradient(transparent, #000 7% 93%, transparent);
  }
  .shown[data-kind='mythique'] :global(.frame-layer) {
    animation: settle 0.7s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .legend {
    display: flex;
    gap: 16px;
    align-items: center;
    justify-content: center;
    margin-top: 20px;
    font-size: 18px;
    white-space: nowrap;
    opacity: 0;
  }
  .shown .legend {
    opacity: 1;
    transition: opacity 0.3s 0.15s;
  }
  .rank {
    display: flex;
    gap: 11px;
    align-items: center;
    font:
      900 34px/1 'Sofia Sans Extra Condensed',
      var(--font-sans);
    color: var(--c);
    text-shadow:
      0 1px 3px #000c,
      0 0 22px #000;
  }
  .rank u {
    display: flex;
    gap: 6px;
    text-decoration: none;
  }
  .rank i {
    width: 11px;
    height: 11px;
    background: var(--c);
    box-shadow: 0 0 12px var(--c);
    transform: rotate(45deg);
  }
  .state {
    padding: 3px 12px;
    border-radius: 5px;
    background: var(--c);
    color: #0b0817;
    font-weight: 700;
  }
  .state.duplicate {
    background: #ffffff26;
    color: inherit;
  }
  .note {
    margin: 4px 0 0;
    color: #c9c6e4;
    font-size: 15px;
    text-align: center;
    text-shadow: 0 1px 8px #000;
  }
  .clue {
    position: absolute;
    top: calc(100% + 16px);
    right: -6vw;
    left: -6vw;
    margin: 0;
    font:
      900 clamp(30px, 4.6vw, 58px) / 1 'Sofia Sans Extra Condensed',
      var(--font-sans);
    text-align: center;
    text-shadow:
      0 0 50px var(--c),
      0 2px 14px #000;
    animation: land 0.24s ease-out;
  }
  @keyframes drift {
    from {
      transform: scale(1.3) rotate(-2deg);
    }
    to {
      transform: none;
    }
  }
  @keyframes rays {
    from {
      opacity: 0.95;
      transform: scale(1.6);
    }
    to {
      opacity: 0;
      transform: rotate(24deg) scale(2.8);
    }
  }
  @keyframes breathe {
    from {
      opacity: 0.25;
    }
    to {
      opacity: 0.8;
    }
  }
  @keyframes squeeze {
    0%,
    100% {
      transform: translate(5px, -3px) scale(0.95);
    }
    50% {
      transform: translate(-5px, 3px) scale(0.95);
    }
  }
  @keyframes settle {
    from {
      opacity: 0;
      transform: scale(1.3);
    }
  }
  @keyframes land {
    from {
      opacity: 0;
      transform: translateY(12px) scale(1.2);
    }
  }
  @media (max-width: 700px) {
    .legend {
      gap: 12px;
      font-size: 16px;
    }
    .rank {
      font-size: 30px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .scene *,
    .scene :global(.frame-layer) {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
