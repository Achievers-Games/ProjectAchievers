<script lang="ts">
  import { boxArt, type BoxGame } from '#lib/game-box';

  /** Le logo officiel du jeu ; son nom, dans la police des boîtes, quand il n'en a pas. */
  let {
    game,
    detailed = true,
    align = 'center',
  }: { game: BoxGame; detailed?: boolean; align?: 'center' | 'start' } = $props();

  const art = $derived(boxArt(game));
  let failedFor = $state<string | null>(null);
  const logo = $derived(detailed && art.logo && art.logo !== failedFor ? art.logo : null);
</script>

<span class="game-logo" data-align={align} aria-hidden="true">
  {#if logo}
    <img
      src={logo}
      alt=""
      draggable="false"
      class:white={art.whiteLogo}
      onerror={() => (failedFor = logo)}
    />
  {:else}
    <b>{game.name}</b>
  {/if}
</span>

<style>
  .game-logo {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: #fff;
    text-align: center;
  }
  .game-logo[data-align='start'] {
    justify-content: flex-start;
    text-align: start;
  }
  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.75));
  }
  .white {
    filter: brightness(0) invert(1) drop-shadow(0 1px 4px rgb(0 0 0 / 0.75));
  }
  b {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    font:
      900 var(--title, 20px) / 0.95 'Sofia Sans Extra Condensed',
      var(--font-sans);
    text-shadow: 0 1px 5px #000;
  }
</style>
