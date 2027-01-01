<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { m } from '#lib/paraglide/messages';
  import type { EditionCover } from '#lib/game-box';
  import GameBoxOpen, { type ShelfGame } from './GameBoxOpen.svelte';
  import ShelfBox from './ShelfBox.svelte';

  /**
   * Un jeu à finir tiré au sort : l'étagère défile, ralentit, et la boîte choisie sort du rang puis
   * s'ouvre. Le jeu vient du serveur, parmi toute la bibliothèque ; les autres tranches ne font que
   * passer.
   */
  let {
    pool,
    draw,
    hrefOf,
    onpick,
    onclose,
  }: {
    /** Les jeux déjà à l'écran, qui garnissent l'étagère. */
    pool: ShelfGame[];
    /** Demande un jeu au serveur, autre que celui-ci si possible. */
    draw: (except?: string) => Promise<ShelfGame | null>;
    hrefOf: (game: ShelfGame) => string;
    onpick: (gameId: string, cover: EditionCover) => void;
    onclose: (problem?: 'none' | 'failed') => void;
  } = $props();

  /** Boîtes qui passent devant le repère avant la bonne. */
  const TRAVEL = 58;
  const SPIN_MS = 3200;

  let dialog = $state<HTMLDialogElement>();
  let track = $state<HTMLElement>();
  let row = $state.raw<ShelfGame[]>([]);
  let winner = $state.raw<ShelfGame | null>(null);
  /** La place de la boîte tirée dans la rangée. */
  let place = $state(0);
  let step = $state<'spin' | 'out' | 'open'>('spin');
  let spinning: Animation | undefined;
  let gone = false;

  const slot = () => track?.children[place] as HTMLElement | undefined;
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const filler = (count: number) =>
    Array.from({ length: count }, () => pool[Math.floor(Math.random() * pool.length)]!);

  async function spin() {
    const previous = winner;
    let found: ShelfGame | null;
    try {
      found = await draw(previous?.id);
    } catch {
      if (!gone) onclose('failed');
      return;
    }
    if (gone) return;
    if (!found) return onclose('none');

    const unit = parseFloat(getComputedStyle(track!).getPropertyValue('--u'));
    const pitch = 14.35 * unit;
    const half = Math.ceil(window.innerWidth / 2 / pitch) + 2;
    // Une relance repart de la rangée telle qu'on la voit.
    const seen = previous ? row.slice(place - half, place + half + 1) : filler(2 * half + 1);
    const passing = [...seen, ...filler(TRAVEL)].slice(0, half + TRAVEL);
    row = [...passing, found, ...filler(half)];
    place = passing.length;
    winner = found;
    step = 'spin';
    await tick();
    const at = (index: number) => `translateX(${-(index + 0.5) * pitch}px)`;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    spinning = track!.animate([{ transform: at(half) }, { transform: at(place) }], {
      duration: still ? 1 : SPIN_MS,
      easing: 'cubic-bezier(.3, .25, .08, 1)',
      fill: 'forwards',
    });
    await spinning.finished.catch(() => undefined);
    if (gone) return;
    step = 'out';
    await pause(still ? 1 : 620);
    if (!gone) step = 'open';
  }

  onMount(() => {
    dialog?.showModal();
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = 'hidden';
    void spin();
    return () => {
      gone = true;
      document.documentElement.style.overflow = overflow;
    };
  });
</script>

<!-- Un clic pendant le défilement mène droit au résultat ; Échap range tout. -->
<dialog
  bind:this={dialog}
  aria-label={m.draw_title()}
  data-testid="game-draw"
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
  onclick={() => step === 'spin' && spinning?.finish()}
>
  <p class="sr-only" role="status">{step === 'spin' ? m.draw_title() : winner?.name}</p>
  <div class="rack" class:ready={row.length > 0} aria-hidden="true">
    <div class="track" bind:this={track}>
      {#each row as game, index (index)}
        {@const chosen = index === place && step !== 'spin'}
        <div class="slot" class:chosen>
          <ShelfBox {game} out={chosen} taken={chosen && step === 'open'} />
        </div>
      {/each}
    </div>
    <span class="pointer"></span>
  </div>
</dialog>

{#if step === 'open' && winner}
  <GameBoxOpen
    games={[winner]}
    start={0}
    {hrefOf}
    elementOf={() => slot() ?? null}
    onclose={() => onclose()}
    onmove={() => undefined}
    onagain={() => {
      step = 'spin';
      void spin();
    }}
    onpick={(id, cover) => {
      if (winner) winner = { ...winner, cover };
      onpick(id, cover);
    }}
  />
{/if}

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
  }
  dialog::backdrop {
    background: rgb(12 11 22 / 0.88);
  }
  .rack {
    --u: 2.1px;
    --plank: 34px;
    position: absolute;
    inset: 50% 0 auto;
    height: calc(187 * var(--u) + var(--plank));
    margin-top: calc(-94 * var(--u));
    border-top: 12px solid rgb(var(--raised));
    opacity: 0;
    transition: opacity 0.25s;
    background:
      linear-gradient(90deg, rgb(0 0 0 / 0.7), transparent 30% 70%, rgb(0 0 0 / 0.7)),
      linear-gradient(
        transparent calc(100% - var(--plank) - 14px),
        rgb(0 0 0 / 0.45) calc(100% - var(--plank)),
        color-mix(in srgb, rgb(var(--line)), rgb(var(--ink)) 22%) calc(100% - var(--plank)),
        color-mix(in srgb, rgb(var(--line)), rgb(var(--ink)) 8%) calc(100% - var(--plank) + 1px),
        rgb(var(--raised)) 100%
      ),
      rgb(var(--surface));
    box-shadow: 0 24px 60px -10px rgb(0 0 0 / 0.8);
  }
  .rack.ready {
    opacity: 1;
  }
  .track {
    position: absolute;
    top: calc(16 * var(--u));
    left: 50%;
    display: flex;
    will-change: transform;
  }
  .slot {
    position: relative;
    flex: none;
    width: calc(14.35 * var(--u));
    height: calc(171 * var(--u));
  }
  .chosen {
    z-index: 2;
  }
  /* Le repère, posé sur la planche, sous la boîte qui va sortir. */
  .pointer {
    position: absolute;
    bottom: 9px;
    left: 50%;
    width: 20px;
    height: 14px;
    margin-left: -10px;
    background: #f1eff9;
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }
  @media (max-width: 640px) {
    .rack {
      --u: 1.7px;
    }
  }
</style>
