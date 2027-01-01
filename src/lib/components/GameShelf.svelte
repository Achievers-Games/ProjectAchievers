<script lang="ts">
  import { tick } from 'svelte';
  import { formatNumber, formatPercent, editionLabel } from '#lib/labels';
  import type { EditionCover } from '#lib/game-box';
  import { isComplete } from '#lib/collection';
  import GameBoxOpen, { type ShelfGame } from './GameBoxOpen.svelte';
  import GameBoxSide from './GameBoxSide.svelte';

  /**
   * Les jeux rangés par la tranche. Survolée (ou touchée une fois), une boîte sort du rang et montre
   * sa couverture ; un clic l'ouvre. Chaque boîte reste un vrai lien vers sa fiche, pour les robots,
   * les nouveaux onglets et les visiteurs sans JavaScript.
   */
  let {
    games,
    hrefOf,
    onpick,
  }: {
    games: ShelfGame[];
    hrefOf: (game: ShelfGame) => string;
    onpick: (gameId: string, cover: EditionCover) => void;
  } = $props();

  let list = $state<HTMLUListElement>();
  let out = $state<string | null>(null);
  let opened = $state<number | null>(null);
  /** Décalage d'une boîte du bord, pour que sa couverture reste dans le meuble. */
  let shift = $state(0);
  let touch: 'pull' | 'open' | null = null;

  const boxOf = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>('[data-box]') : null;
  const elementOf = (slug: string) =>
    list?.querySelector<HTMLElement>(`[data-box="${CSS.escape(slug)}"]`) ?? null;

  function pull(box: HTMLElement | null) {
    const slug = box?.dataset.box ?? null;
    if (slug === out) return;
    if (box && list) {
      const unit = parseFloat(getComputedStyle(list).getPropertyValue('--u'));
      const frame = list.getBoundingClientRect();
      const slot = box.getBoundingClientRect();
      const middle = slot.x + slot.width / 2;
      const half = 76 * unit;
      shift = Math.max(0, frame.x + half - middle) - Math.max(0, middle + half - frame.right);
    }
    out = slug;
  }

  function onpointerdown(event: PointerEvent) {
    if (event.pointerType === 'mouse') return;
    const box = boxOf(event.target);
    touch = box && box.dataset.box === out ? 'open' : 'pull';
    if (box) pull(box);
  }
  function onpointermove(event: PointerEvent) {
    // Le doigt glisse le long de l'étagère : la boîte en dessous sort, comme à la souris.
    if (event.pointerType === 'mouse') pull(boxOf(event.target));
    else if (touch) pull(boxOf(document.elementFromPoint(event.clientX, event.clientY)) ?? null);
  }
  function onclick(event: MouseEvent) {
    const box = boxOf(event.target);
    if (!box || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const pulled = touch === 'pull';
    touch = null;
    if (pulled) return;
    pull(box);
    opened = games.findIndex((game) => game.slug === box.dataset.box);
  }
  function onfocusin(event: FocusEvent) {
    if (event.target instanceof Element && event.target.matches(':focus-visible'))
      pull(boxOf(event.target));
  }

  async function closed(slug: string) {
    opened = null;
    out = null;
    // Tant que la fenêtre est là, rien derrière elle ne peut prendre le focus.
    await tick();
    elementOf(slug)?.querySelector('a')?.focus({ preventScroll: true });
  }
</script>

<!-- Les gestes ne font que sortir une boîte ; au clavier, le lien prend le focus et l'ouvre. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<ul
  bind:this={list}
  class="shelf"
  data-testid="game-shelf"
  {onpointerdown}
  {onpointermove}
  onpointerleave={(event) => event.pointerType === 'mouse' && pull(null)}
  onpointercancel={() => (touch = null)}
  {onclick}
  {onfocusin}
  onfocusout={() => opened === null && pull(null)}
>
  {#each games as game, index (game.id)}
    {@const isOut = out === game.slug}
    {@const progress = game.progress}
    <li
      class="slot"
      class:out={isOut}
      class:taken={opened !== null && games[opened]?.slug === game.slug}
      data-box={game.slug}
      style:--shift={isOut ? `${shift}px` : undefined}
      style:--order={index % 36}
    >
      <a href={hrefOf(game)} data-sveltekit-preload-data="false" draggable="false">
        <span class="sr-only">
          {game.name}, {editionLabel(game)}{#if progress}, {formatPercent(progress.completion)}{/if}
        </span>
      </a>
      <span class="box">
        <GameBoxSide {game} side="spine" detailed={isOut} complete={isComplete(progress)} />
        {#if isOut}
          <span class="front"
            ><GameBoxSide {game} side="cover" detailed live={opened === null} /></span
          >
        {/if}
      </span>
      {#if isOut}
        <span class="label" aria-hidden="true">
          <b>{game.name}</b>
          {#if progress && game.totalAchievements}
            <span class="tabular">
              {formatNumber(progress.unlockedCount)} / {formatNumber(game.totalAchievements)}
            </span>
          {/if}
        </span>
      {/if}
    </li>
  {/each}
</ul>

{#if opened !== null && games[opened]}
  <GameBoxOpen
    {games}
    start={opened}
    {hrefOf}
    {elementOf}
    onclose={closed}
    {onpick}
    onmove={(index) => (opened = index)}
  />
{/if}

<style>
  .shelf {
    --u: 1.72px;
    --plank: 34px;
    --headroom: calc(16 * var(--u));
    --row: calc(187 * var(--u) + var(--plank));
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    margin: 0;
    padding: 0 10px;
    list-style: none;
    border: 12px solid rgb(var(--raised));
    border-bottom-width: 0;
    border-radius: var(--radius-lg);
    touch-action: pan-y;
    /* Une étagère par rangée : le fond se répète, sans rien mesurer. */
    background:
      linear-gradient(90deg, rgb(0 0 0 / 0.35), transparent 5% 95%, rgb(0 0 0 / 0.35)),
      linear-gradient(
          transparent calc(100% - var(--plank) - 14px),
          rgb(0 0 0 / 0.45) calc(100% - var(--plank)),
          color-mix(in srgb, rgb(var(--line)), rgb(var(--ink)) 22%) calc(100% - var(--plank)),
          color-mix(in srgb, rgb(var(--line)), rgb(var(--ink)) 8%) calc(100% - var(--plank) + 1px),
          rgb(var(--raised)) 100%
        )
        0 0 / 100% var(--row),
      linear-gradient(rgb(0 0 0 / 0.5), transparent 14%) 0 0 / 100% var(--row),
      rgb(var(--surface));
    box-shadow: 0 24px 60px -24px rgb(0 0 0 / 0.7);
  }
  .slot {
    position: relative;
    flex: none;
    width: calc(14.35 * var(--u));
    height: calc(171 * var(--u));
    margin-top: var(--headroom);
    margin-bottom: var(--plank);
    animation: shelve 0.42s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
    animation-delay: calc(var(--order) * 11ms);
  }
  @keyframes shelve {
    from {
      transform: translateY(-40px);
      opacity: 0;
    }
  }
  .slot a {
    position: absolute;
    inset: 0;
    z-index: 2;
    border-radius: 2px;
    -webkit-touch-callout: none;
  }
  .out {
    z-index: 6;
  }
  .out a:focus-visible {
    outline: 0;
  }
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
  .out .box {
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
  .taken .box,
  .taken .label {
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
  .label {
    position: absolute;
    top: calc(100% + 5px);
    left: 50%;
    display: flex;
    gap: 9px;
    max-width: min(320px, 80vw);
    height: 24px;
    padding: 0 10px;
    border-radius: 3px;
    background: #f1eff9;
    color: #1a162c;
    font-size: 13px;
    line-height: 24px;
    white-space: nowrap;
    pointer-events: none;
    transform: translateX(calc(-50% + var(--shift, 0px)));
  }
  .label b {
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
  }
  .label span {
    color: #5c5676;
  }
  @media (max-width: 640px) {
    .shelf {
      --u: 1.46px;
      border-width: 8px 6px 0;
      margin-inline: -8px;
      padding-inline: 5px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .slot {
      animation: none;
    }
    .box,
    .out .box {
      transition: none;
    }
  }
</style>
