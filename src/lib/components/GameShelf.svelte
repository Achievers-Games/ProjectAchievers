<script lang="ts">
  import { tick } from 'svelte';
  import { formatNumber, formatPercent, editionLabel } from '#lib/labels';
  import type { EditionCover } from '#lib/game-box';
  import { floorLabel, shelfFloors, type Floor } from '#lib/shelf-floors';
  import GameBoxOpen, { type ShelfGame } from './GameBoxOpen.svelte';
  import ShelfBox from './ShelfBox.svelte';

  /**
   * Les jeux rangés par la tranche, avec un étage par palier du tri. Survolée (ou touchée une fois), une boîte sort du rang et montre
   * sa couverture ; un clic l'ouvre. Chaque boîte reste un vrai lien vers sa fiche, pour les robots,
   * les nouveaux onglets et les visiteurs sans JavaScript.
   */
  let {
    games,
    hrefOf,
    onpick,
    onmore,
  }: {
    games: (ShelfGame & { floor: Floor })[];
    hrefOf: (game: ShelfGame) => string;
    onpick: (gameId: string, cover: EditionCover) => void;
    /** Charge la suite de la liste ; absent quand tout est là. */
    onmore?: () => void;
  } = $props();

  /** Le plus petit téléphone en range au moins autant : assez d'étiquettes pour chaque rangée. */
  const MIN_PER_ROW = 11;
  const floors = $derived(shelfFloors(games));

  let list = $state<HTMLElement>();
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
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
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
  {#each floors as { floor, start, shared, games: row } (start)}
    {@const label = floorLabel(floor)}
    <section class="floor" class:shared data-floor={label}>
      <!-- L'étiquette revient à chaque rangée ; celles qui dépassent de l'étage sont coupées. -->
      <div class="tags" class:letter={floor.by === 'nom'}>
        <h2>{label}</h2>
        {#each { length: Math.ceil(row.length / MIN_PER_ROW) - 1 }, line (line)}
          <span aria-hidden="true" style:--rank={line + 1}>{label}</span>
        {/each}
      </div>
      <ul>
        {#each row as game, index (game.id)}
          {@const isOut = out === game.slug}
          {@const taken = opened !== null && games[opened]?.slug === game.slug}
          {@const progress = game.progress}
          <li
            class="slot"
            class:out={isOut}
            class:taken
            data-box={game.slug}
            style:--shift={isOut ? `${shift}px` : undefined}
            style:--order={(start + index) % 36}
          >
            <a href={hrefOf(game)} data-sveltekit-preload-data="false" draggable="false">
              <span class="sr-only">
                {game.name}, {editionLabel(game)}{#if progress}, {formatPercent(
                    progress.completion,
                  )}{/if}
              </span>
            </a>
            <ShelfBox {game} out={isOut} {taken} live={opened === null} />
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
    </section>
  {/each}
</div>

{#if opened !== null && games[opened]}
  <GameBoxOpen
    {games}
    start={opened}
    {hrefOf}
    {elementOf}
    onclose={closed}
    {onpick}
    {onmore}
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
    padding: 0 10px;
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
  .floor {
    position: relative;
    flex: 0 0 100%;
    min-width: 0;
  }
  .floor ul {
    display: flex;
    flex-wrap: wrap;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* Les lettres de quelques jeux se suivent sur le même étage, chacune dans son casier. */
  .shared {
    flex: none;
    min-width: 66px;
    margin-right: 10px;
    padding-right: 20px;
  }
  .shared::after {
    content: '';
    position: absolute;
    inset: 0 0 var(--plank) auto;
    width: 8px;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, rgb(var(--line)), rgb(var(--ink)) 14%),
      rgb(var(--raised))
    );
    box-shadow: 4px 0 10px rgb(0 0 0 / 0.45);
  }
  .tags {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .tags > * {
    position: absolute;
    left: 0;
    top: calc(var(--row) * (var(--rank, 0) + 1) - var(--plank) + 6px);
    min-width: 30px;
    height: 23px;
    padding: 0 10px;
    border-radius: 3px;
    background: #f1eff9;
    color: #1a162c;
    font: 600 13px/23px var(--font-sans);
    letter-spacing: 0;
    text-align: center;
    white-space: nowrap;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.5);
  }
  .tags.letter > * {
    padding: 0 8px;
    font:
      900 21px/23px 'Sofia Sans Extra Condensed',
      var(--font-sans);
  }
  /* L'étage continue : la même étiquette, en retrait. */
  .tags > span {
    background: rgb(var(--raised));
    color: rgb(var(--muted));
    box-shadow: inset 0 0 0 1px rgb(var(--line));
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
  .taken .label {
    visibility: hidden;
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
  }
</style>
