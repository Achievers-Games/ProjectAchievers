<script module lang="ts">
  import type { CardProgress } from '#lib/collection';
  import type { BoxGame } from '#lib/game-box';

  export interface ShelfGame extends BoxGame {
    id: string;
    totalAchievements: number;
    progress: CardProgress | null;
    lastUnlockedAt?: Date | string | null;
    tier?: number;
    copies?: number;
    review?: { rating: number } | null;
  }
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import X from '@lucide/svelte/icons/x';
  import { m } from '#lib/paraglide/messages';
  import { isComplete } from '#lib/collection';
  import { boxArt, boxBrand } from '#lib/game-box';
  import {
    editionLabel,
    formatNumber,
    formatPercent,
    formatRelative,
    formatScore,
  } from '#lib/labels';
  import CompleteBadge from './CompleteBadge.svelte';
  import GameBoxSide from './GameBoxSide.svelte';
  import GameLogo from './GameLogo.svelte';

  /** La boîte sortie de l'étagère : elle se lève, se centre, puis s'ouvre sur sa notice. */
  let {
    games,
    start,
    hrefOf,
    elementOf,
    onclose,
    onmove,
  }: {
    games: ShelfGame[];
    start: number;
    hrefOf: (game: ShelfGame) => string;
    /** La place d'une boîte sur l'étagère : elle en part et y retourne. */
    elementOf: (slug: string) => HTMLElement | null;
    onclose: (slug: string) => void;
    onmove: (index: number) => void;
  } = $props();

  // L'étagère suit `index` par `onmove` : `start` ne sert qu'à l'ouverture.
  // svelte-ignore state_referenced_locally
  let index = $state(start);
  // svelte-ignore state_referenced_locally
  let game = $state.raw(games[start] as ShelfGame);
  let dialog = $state<HTMLDialogElement>();
  let box = $state<HTMLElement>();
  let lid = $state<HTMLElement>();
  let disc = $state<HTMLElement>();
  let shown = $state(false);
  let open = $state(false);
  let unit = $state(1);
  let busy = true;

  const art = $derived(boxArt(game));
  const picture = $derived(art.hero ?? art.header);
  const complete = $derived(isComplete(game.progress));
  const focus = $derived(art.hero ? `${art.focus}%` : '50%');
  /** Au-delà, une case par succès ne se lit plus : la barre prend le relais. */
  const MAX_CELLS = 120;

  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = () => matchMedia('(max-width: 820px)').matches;
  const pose = (x: number, y: number, scale: number, turn: number, tip = 0) =>
    `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, ${scale}) rotateX(${tip}deg) rotateY(${turn}deg)`;
  const hinge = (angle: number) => `translateZ(${7 * unit}px) rotateY(${angle}deg)`;
  const CLOSED = 0;
  const OPEN = -172;

  async function play(
    node: HTMLElement | undefined,
    frames: Keyframe[],
    duration: number,
    easing = 'ease',
  ) {
    const animation = node?.animate(frames, {
      duration: still() ? 1 : duration,
      easing,
      fill: 'forwards',
    });
    // Fermée en cours de route, la boîte disparaît avec son animation.
    await animation?.finished.catch(() => undefined);
  }

  function measure() {
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    unit = narrow()
      ? Math.min((width - 24) / 274, (Math.max(height * 0.44, 270) - 40) / 171)
      : Math.min((height - 90) / 171, (width - 170) / 276, 4.2);
  }

  /** La pose exacte de la boîte sur l'étagère, vue depuis le centre de l'écran. */
  function shelved() {
    const slot = elementOf(game.slug);
    const scene = box?.parentElement?.getBoundingClientRect();
    if (!slot || !scene) return { x: 0, y: 0, scale: 0.5 };
    const rect = slot.getBoundingClientRect();
    const shift = parseFloat(slot.style.getPropertyValue('--shift')) || 0;
    return {
      x: rect.x + rect.width / 2 + shift - (scene.x + scene.width / 2),
      y: rect.y + rect.height / 2 - (scene.y + scene.height / 2),
      scale: rect.height / (171 * unit),
    };
  }

  const FRONT = pose(0, 0, 0.94, 0);
  const spread = () => pose(67.5 * unit, 0, 1, 0);
  const SWING = 'cubic-bezier(.4, 0, .15, 1)';

  async function unfold() {
    open = true;
    void play(
      disc,
      [{ transform: 'rotate(-220deg)' }, { transform: 'rotate(0deg)' }],
      1500,
      'cubic-bezier(.1, .7, .2, 1)',
    );
    void play(lid, [{ transform: hinge(CLOSED) }, { transform: hinge(OPEN) }], 850, SWING);
    await play(box, [{ transform: FRONT }, { transform: spread() }], 850, SWING);
  }

  async function fold(duration = 480) {
    open = false;
    void play(lid, [{ transform: hinge(OPEN) }, { transform: hinge(CLOSED) }], duration, SWING);
    await play(box, [{ transform: spread() }, { transform: FRONT }], duration, SWING);
  }

  async function close() {
    if (busy) return;
    busy = true;
    await fold();
    elementOf(game.slug)?.scrollIntoView({ block: 'nearest' });
    const { x, y, scale } = shelved();
    shown = false;
    await play(
      box,
      [
        { transform: FRONT, easing: 'cubic-bezier(.4, 0, .3, 1)' },
        { transform: pose(x, y - 40, scale * 1.15, 29), offset: 0.7, easing: 'ease-in' },
        { transform: pose(x, y, scale * 1.08, 29) },
      ],
      620,
    );
    onclose(game.slug);
  }

  async function move(step: 1 | -1) {
    if (busy || games.length < 2) return;
    busy = true;
    const away = window.innerWidth / 2;
    await fold(300);
    // Le fondu porte sur la scène : posé sur la boîte, il l'aplatirait.
    const scene = box?.parentElement ?? undefined;
    void play(scene, [{ opacity: 1 }, { opacity: 0 }], 260, 'ease-in');
    await play(
      box,
      [{ transform: FRONT }, { transform: pose(-step * away, 0, 0.8, step * 50) }],
      260,
      'ease-in',
    );
    index = (index + step + games.length) % games.length;
    game = games[index] as ShelfGame;
    onmove(index);
    await tick();
    const settle = 'cubic-bezier(.2, .8, .2, 1)';
    void play(scene, [{ opacity: 0 }, { opacity: 1 }], 380, settle);
    await play(
      box,
      [{ transform: pose(step * away, 0, 0.8, -step * 50) }, { transform: FRONT }],
      380,
      settle,
    );
    await unfold();
    busy = false;
  }

  onMount(() => {
    measure();
    dialog?.showModal();
    dialog?.focus({ preventScroll: true });
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = 'hidden';
    void (async () => {
      await tick();
      shown = true;
      const { x, y, scale } = shelved();
      const rise = Math.min(120, window.innerHeight * 0.14);
      await play(
        box,
        [
          { transform: pose(x, y, scale * 1.08, 29), easing: 'cubic-bezier(.3, 0, .3, 1)' },
          {
            transform: pose(x * 0.9, y - rise, scale * 1.2, 24, -4),
            offset: 0.36,
            easing: 'cubic-bezier(.45, 0, .2, 1)',
          },
          { transform: FRONT },
        ],
        950,
      );
      await unfold();
      busy = false;
    })();
    return () => {
      document.documentElement.style.overflow = overflow;
    };
  });

  async function onresize() {
    measure();
    await tick();
    if (!open || busy) return;
    void play(lid, [{ transform: hinge(OPEN) }], 1);
    void play(box, [{ transform: spread() }], 1);
  }
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowRight') void move(1);
    else if (event.key === 'ArrowLeft') void move(-1);
    else return;
    event.preventDefault();
  }
  /** Un clic dans le vide range la boîte. */
  function onclick(event: MouseEvent) {
    if (event.target instanceof Element && !event.target.closest('.box, .sheet, button, a'))
      void close();
  }
</script>

<svelte:window {onresize} />

{#snippet notice()}
  <div class="notice" class:complete>
    <h2>{game.name}</h2>
    {#if game.progress && game.totalAchievements}
      <p class="score">
        <b>{formatPercent(Math.floor(game.progress.completion))}</b>
        <span>
          {m.box_achievements({
            count: formatNumber(game.progress.unlockedCount),
            total: formatNumber(game.totalAchievements),
          })}
        </span>
      </p>
      {#if game.totalAchievements <= MAX_CELLS}
        <p class="cells" aria-hidden="true">
          {#each { length: game.totalAchievements }, cell (cell)}
            <i class:done={cell < game.progress.unlockedCount}></i>
          {/each}
        </p>
      {:else}
        <p class="bar" aria-hidden="true"><i style:width="{game.progress.completion}%"></i></p>
      {/if}
    {:else}
      <p class="score"><span>{m.count_achievements({ count: game.totalAchievements })}</span></p>
    {/if}
    <dl>
      {#if complete && game.tier}
        <dt>{m.box_card()}</dt>
        <dd><CompleteBadge tier={game.tier} copies={game.copies} /></dd>
      {/if}
      {#if game.lastUnlockedAt}
        <dt>{m.box_last_unlock()}</dt>
        <dd>{formatRelative(game.lastUnlockedAt)}</dd>
      {/if}
      <dt>{m.box_platform()}</dt>
      <dd>{game.platform === 'XBOX' && game.console ? 'Xbox ' : ''}{editionLabel(game)}</dd>
      {#if game.review}
        <dt>{m.box_reviews()}</dt>
        <dd>{formatScore(game.review.rating)}/20</dd>
      {/if}
    </dl>
    <div class="actions">
      <a href={hrefOf(game)}>{m.box_open_game()}</a>
      <button type="button" onclick={close}>{m.box_put_away()}</button>
    </div>
  </div>
{/snippet}

<!-- Le clic dans le vide double la croix et Échap. -->
<dialog
  bind:this={dialog}
  aria-label={game.name}
  tabindex="-1"
  class:shown
  class:open
  oncancel={(event) => {
    event.preventDefault();
    void close();
  }}
  {onkeydown}
  {onclick}
>
  <div class="backdrop" aria-hidden="true">
    {#if picture}<img src={picture} alt="" style:object-position="{focus} 50%" />{/if}
  </div>
  <div class="scene">
    {#key game.id}
      <div class="box" bind:this={box} data-brand={boxBrand(game)} style:--u="{unit}px">
        <div class="tray">
          <div class="disc" bind:this={disc} aria-hidden="true">
            {#if picture}<img src={picture} alt="" style:object-position="{focus} 50%" />{/if}
            <span class="disc-logo"><GameLogo {game} /></span>
            <span class="hub"></span>
          </div>
        </div>
        <div class="wall top"></div>
        <div class="wall bottom"></div>
        <div class="wall right"></div>
        <div class="back-spine"><GameBoxSide {game} side="spine" {complete} /></div>
        <div class="lid" bind:this={lid}>
          <GameBoxSide {game} side="cover" detailed />
          <div class="inside">
            <i class="clip high"></i>
            <i class="clip low"></i>
            <div class="paper">
              <div class="strip" aria-hidden="true">
                {#if picture}<img src={picture} alt="" style:object-position="{focus} 30%" />{/if}
                <span class="strip-logo"><GameLogo {game} align="start" /></span>
              </div>
              <div class="wide">{@render notice()}</div>
            </div>
          </div>
        </div>
      </div>
    {/key}
  </div>
  <div class="sheet">{@render notice()}</div>
  {#if games.length > 1}
    <button
      type="button"
      class="round previous"
      aria-label={m.box_previous()}
      onclick={() => move(-1)}
    >
      <ChevronLeft size={20} aria-hidden="true" />
    </button>
    <button type="button" class="round next" aria-label={m.box_next()} onclick={() => move(1)}>
      <ChevronRight size={20} aria-hidden="true" />
    </button>
  {/if}
  <button type="button" class="round close" aria-label={m.box_put_away()} onclick={close}>
    <X size={20} aria-hidden="true" />
  </button>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    outline: 0;
    background: none;
    color: #eeecf8;
  }
  dialog::backdrop {
    background: none;
  }
  .backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #0c0b16;
    opacity: 0;
    transition: opacity 0.5s;
  }
  .shown .backdrop {
    opacity: 1;
  }
  .backdrop img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .backdrop::after {
    content: '';
    position: absolute;
    inset: 0;
    background: radial-gradient(90% 90% at 50% 50%, rgb(12 11 22 / 0.6), rgb(12 11 22 / 0.9));
  }
  .scene {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    perspective: 2200px;
  }
  .box {
    --plastic: #20232c;
    position: relative;
    width: calc(135 * var(--u));
    height: calc(171 * var(--u));
    transform-style: preserve-3d;
  }
  .box[data-brand='ps5'] {
    --plastic: #1d5fd6;
  }
  .box[data-brand='ps4'],
  .box[data-brand='psvita'] {
    --plastic: #0b57d0;
  }
  .box[data-brand='ps3'] {
    --plastic: #a9b0bd;
  }
  .box[data-brand='xbox'] {
    --plastic: #1c8f1c;
  }
  .box[data-brand='x360'] {
    --plastic: #6fae1c;
  }
  .box[data-brand='blizzard'] {
    --plastic: #12305f;
  }
  .box[data-brand='retro'] {
    --plastic: #2b2620;
  }
  .tray {
    position: absolute;
    inset: 0;
    border-radius: calc(2.5 * var(--u));
    background: var(--plastic);
    transform: translateZ(calc(-7 * var(--u)));
  }
  .tray::before {
    content: '';
    position: absolute;
    inset: calc(3.5 * var(--u));
    border-radius: calc(2 * var(--u));
    background: linear-gradient(rgb(255 255 255 / 0.08), rgb(0 0 0 / 0.28));
    box-shadow: inset 0 0 calc(5 * var(--u)) rgb(0 0 0 / 0.6);
  }
  .wall {
    position: absolute;
    background: linear-gradient(rgb(255 255 255 / 0.18), rgb(0 0 0 / 0.2)) var(--plastic);
  }
  .top,
  .bottom {
    left: 0;
    width: 100%;
    height: calc(14 * var(--u));
    transform: rotateX(90deg);
  }
  .top {
    top: calc(-7 * var(--u));
  }
  .bottom {
    bottom: calc(-7 * var(--u));
  }
  .right {
    top: 0;
    right: calc(-7 * var(--u));
    width: calc(14 * var(--u));
    height: 100%;
    transform: rotateY(90deg);
  }
  .back-spine {
    position: absolute;
    top: 0;
    left: calc(-7 * var(--u));
    width: calc(14 * var(--u));
    height: 100%;
    transform: rotateY(-90deg);
    transform-style: preserve-3d;
  }
  .lid {
    position: absolute;
    inset: 0;
    transform: translateZ(calc(7 * var(--u)));
    transform-origin: 0 50%;
    transform-style: preserve-3d;
  }
  .inside {
    position: absolute;
    inset: 0;
    padding: calc(5 * var(--u));
    border-radius: calc(2.5 * var(--u)) 0 0 calc(2.5 * var(--u));
    background: var(--plastic);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.24);
    backface-visibility: hidden;
    transform: rotateY(180deg);
  }
  .clip {
    position: absolute;
    z-index: 2;
    right: calc(2.4 * var(--u));
    width: calc(7 * var(--u));
    height: calc(13 * var(--u));
    border-radius: calc(3 * var(--u)) 0 0 calc(3 * var(--u));
    background: var(--plastic);
    box-shadow:
      -1px 1px 3px rgb(0 0 0 / 0.5),
      inset 1px 1px 0 rgb(255 255 255 / 0.25);
  }
  .high {
    top: 18%;
  }
  .low {
    bottom: 18%;
  }
  .paper {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    border-radius: 2px;
    background: #f3f1fa;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.45);
  }
  .strip {
    position: relative;
    flex: none;
    height: 37%;
    background: #17142a;
  }
  .strip img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .strip::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(transparent 20%, rgb(11 10 22 / 0.7));
  }
  .strip-logo {
    position: absolute;
    z-index: 1;
    left: 24px;
    right: 35%;
    bottom: 14px;
    height: 62%;
    --title: 34px;
  }
  .wide {
    flex: 1;
    min-height: 0;
  }
  .notice {
    display: flex;
    flex-direction: column;
    gap: clamp(8px, 2vh, 18px);
    height: 100%;
    padding: clamp(12px, 3.2vh, 26px) clamp(18px, 8%, 34px) clamp(12px, 3vh, 24px) 24px;
    color: #1a162c;
  }
  .wide h2 {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .sheet h2 {
    font-size: 22px;
    line-height: 1.2;
  }
  .score {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 12px;
  }
  .score b {
    font:
      900 clamp(56px, 10vh, 92px) / 0.8 'Sofia Sans Extra Condensed',
      var(--font-sans);
    font-variant-numeric: tabular-nums;
  }
  .score span {
    color: #5c5676;
  }
  .cells {
    --cell: clamp(9px, 1.9vh, 18px);
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .cells i {
    width: var(--cell);
    height: var(--cell);
    border-radius: 2px;
    background: #d9d4ea;
  }
  .bar {
    height: 12px;
    overflow: hidden;
    border-radius: 3px;
    background: #d9d4ea;
  }
  .bar i {
    display: block;
    height: 100%;
  }
  .done,
  .bar i {
    background: #623ee2 !important;
  }
  .complete .done,
  .complete .bar i {
    background: #c9921a !important;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 7px 18px;
    align-items: center;
  }
  dt {
    color: #5c5676;
  }
  dd {
    font-weight: 600;
    text-align: end;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: auto;
  }
  .actions > * {
    display: grid;
    place-items: center;
    min-height: 42px;
    padding: 0 16px;
    border-radius: 6px;
    background: #623ee2;
    color: #fff;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
  }
  .actions a:hover {
    background: #5231c9;
  }
  .actions button {
    background: #e2ddf2;
    color: #1a162c;
  }
  .actions button:hover {
    background: #d3cce9;
  }
  .disc {
    position: absolute;
    top: 50%;
    left: 50%;
    width: calc(119 * var(--u));
    height: calc(119 * var(--u));
    margin: calc(-59.5 * var(--u));
    border-radius: 50%;
    background: #dfe2ec;
    box-shadow: 0 calc(1.5 * var(--u)) calc(4 * var(--u)) rgb(0 0 0 / 0.65);
  }
  .disc img {
    position: absolute;
    inset: calc(1.6 * var(--u));
    width: calc(100% - 3.2 * var(--u));
    height: calc(100% - 3.2 * var(--u));
    border-radius: 50%;
    object-fit: cover;
  }
  .disc :global(.game-logo img) {
    position: static;
    width: auto;
    height: auto;
    border-radius: 0;
    object-fit: contain;
  }
  .disc-logo {
    position: absolute;
    left: 24%;
    right: 24%;
    bottom: 14%;
    height: 18%;
    --title: calc(11 * var(--u));
  }
  .disc::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: conic-gradient(
      from 20deg,
      transparent,
      rgb(255 255 255 / 0.3) 22deg,
      transparent 46deg 180deg,
      rgb(255 255 255 / 0.25) 205deg,
      transparent 232deg
    );
    mix-blend-mode: screen;
  }
  .hub {
    position: absolute;
    z-index: 1;
    top: 50%;
    left: 50%;
    width: calc(33 * var(--u));
    height: calc(33 * var(--u));
    margin: calc(-16.5 * var(--u));
    border-radius: 50%;
    background:
      radial-gradient(circle, rgb(0 0 0 / 0.4) 0 12%, transparent 13%),
      radial-gradient(
        circle,
        var(--plastic) 0 45%,
        rgb(196 200 214 / 0.8) 46% 68%,
        rgb(238 240 247 / 0.69) 69%
      );
  }
  .round {
    position: absolute;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 1px solid rgb(255 255 255 / 0.23);
    border-radius: 50%;
    background: rgb(12 11 22 / 0.7);
    color: #eeecf8;
    opacity: 0;
    transition:
      opacity 0.3s,
      background-color 0.15s;
  }
  .open .round {
    opacity: 1;
  }
  .round:hover {
    background: #322f4e;
  }
  .close {
    top: 20px;
    right: 20px;
  }
  .previous {
    top: calc(50% - 22px);
    left: 20px;
  }
  .next {
    top: calc(50% - 22px);
    right: 20px;
  }
  .sheet {
    display: none;
  }
  @media (max-width: 820px) {
    .scene {
      inset: 0 0 auto;
      height: max(44dvh, 270px);
    }
    .wide,
    .previous,
    .next {
      display: none;
    }
    .strip {
      height: 100%;
    }
    .strip-logo {
      left: 10%;
      right: 10%;
      bottom: 12%;
      height: 40%;
      --title: 22px;
    }
    .sheet {
      position: absolute;
      inset: max(44dvh, 270px) 0 0;
      display: block;
      overflow: auto;
      border-radius: 14px 14px 0 0;
      background: #f3f1fa;
      transform: translateY(102%);
      visibility: hidden;
      transition:
        transform 0.5s cubic-bezier(0.16, 1, 0.3, 1),
        visibility 0.5s;
    }
    .open .sheet {
      transform: none;
      visibility: visible;
    }
    .sheet .notice {
      min-height: 100%;
      height: auto;
      gap: 16px;
      padding: 20px 20px 24px;
    }
    .actions > * {
      flex: 1;
      min-height: 46px;
    }
    .close {
      top: 12px;
      right: 12px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .backdrop,
    .round,
    .sheet {
      transition: none;
    }
  }
</style>
