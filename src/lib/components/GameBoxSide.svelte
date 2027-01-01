<script lang="ts">
  import '@fontsource/sofia-sans-extra-condensed/latin-900.css';
  import '@fontsource/sofia-sans-extra-condensed/latin-ext-900.css';
  import '@fontsource/sofia-sans-extra-condensed/cyrillic-900.css';
  import { boxPosition, HEADER_RATIO } from '#lib/card-art';
  import {
    boxArt,
    boxBrand,
    BRAND_LOGOS,
    colorShare,
    LOGO_SIZES,
    type BoxGame,
  } from '#lib/game-box';
  import AnimatedCover from './AnimatedCover.svelte';
  import ColorFill from './ColorFill.svelte';
  import GameLogo from './GameLogo.svelte';

  /** Une face de la boîte. Toutes ses tailles suivent `--u`, la taille d'un millimètre. */
  let {
    game,
    side,
    complete = false,
    /** La grande image et le logo du jeu : seulement pour une boîte qu'on regarde. */
    detailed = false,
    /** L'image d'un booster s'anime. */
    live = false,
  }: {
    game: BoxGame;
    side: 'spine' | 'cover' | 'jacket';
    complete?: boolean;
    detailed?: boolean;
    live?: boolean;
  } = $props();

  const brand = $derived(boxBrand(game));
  const art = $derived(boxArt(game));
  const logos = $derived(BRAND_LOGOS[brand]);
  const position = (ratio: number, focus: number) => `${boxPosition(side, focus, ratio)}% 50%`;
  /** Le bord gauche d'un en-tête ne porte presque jamais le logo, qui serait coupé sur la tranche. */
  const headerPosition = $derived(
    game.cover
      ? position(art.heroRatio, art.focus)
      : side === 'spine'
        ? '0% 50%'
        : position(HEADER_RATIO, 50),
  );
  const viewBox = (logo: string) => `0 0 ${(LOGO_SIZES[logo] ?? [24, 24]).join(' ')}`;
  let heroReady = $state(false);
  let failed = $state(false);

  /** L'image peut avoir échoué avant que Svelte ne prenne la main sur la page. */
  function watchHeader(node: HTMLElement) {
    const image = node.querySelector('img');
    if (image?.complete && image.naturalWidth === 0) failed = true;
    const onError = () => (failed = true);
    node.addEventListener('error', onError, true);
    return { destroy: () => node.removeEventListener('error', onError, true) };
  }
</script>

{#snippet mark(logo: string, name: string)}
  <svg class={name} viewBox={logo === 'xbox-mark' ? '0 0 512 512' : viewBox(logo)}>
    <use href="/brand/platforms.svg#{logo}" />
  </svg>
{/snippet}

<span class="side {side}" data-brand={brand} aria-hidden="true">
  <span class="sheet">
    <span class="band">
      {#if side === 'spine'}
        {@render mark(logos.mark, 'mark')}
      {:else}
        {#each logos.cover as logo (logo)}{@render mark(
            logo,
            logo.endsWith('-mark') ? 'mark' : `word ${logo}`,
          )}{/each}
        {#if brand === 'retro'}<span class="retro">{game.console ?? 'Retro'}</span>{/if}
        {#if brand === 'x360'}<span class="retro">360</span>{/if}
        <span class="wordmark"></span>
      {/if}
    </span>
    <span class="art" use:watchHeader>
      {#if art.header && !failed}
        <img
          src={art.header}
          alt=""
          loading="lazy"
          draggable="false"
          style:object-position={headerPosition}
        />
      {/if}
    </span>
    {#if detailed && art.hero}
      <span class="art hero" class:ready={heroReady}>
        <img
          src={art.hero}
          alt=""
          draggable="false"
          onload={() => (heroReady = true)}
          style:object-position={position(art.heroRatio, art.focus)}
        />
        {#if live && game.cover}
          <AnimatedCover
            cover={game.cover}
            position={boxPosition(side, art.focus, art.heroRatio)}
          />
        {/if}
      </span>
    {/if}
    <span class="tint"><ColorFill percent={colorShare(game)} /></span>
    {#if side === 'spine'}
      <span class="title" class:long={game.name.length > 27}><span>{game.name}</span></span>
      <span class="sign" class:complete></span>
    {:else if side === 'jacket'}
      <span class="folds"></span>
      <span class="gloss"></span>
    {:else}
      <span class="shade"></span>
      <span class="logo"><GameLogo {game} {detailed} /></span>
      <span class="gloss"></span>
    {/if}
  </span>
</span>

<style>
  .side {
    position: absolute;
    top: 0;
    height: 100%;
    display: block;
    background: var(--plastic);
    backface-visibility: hidden;
    user-select: none;
    /* Retournée, la face avant recevrait encore les clics destinés à la notice. */
    pointer-events: none;
  }
  .spine {
    left: 0;
    width: calc(14 * var(--u));
    box-shadow:
      inset 1px 0 0 rgb(255 255 255 / 0.15),
      inset -1px 0 0 rgb(0 0 0 / 0.4);
  }
  .cover {
    left: 0;
    width: calc(135 * var(--u));
    border-radius: 0 calc(2.5 * var(--u)) calc(2.5 * var(--u)) 0;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.24),
      inset -1px 0 0 rgb(255 255 255 / 0.17),
      inset 0 -2px 3px rgb(0 0 0 / 0.33);
  }
  /* La jaquette dépliée, vue de dos : l'illustration court sur les deux faces. */
  .jacket {
    left: 0;
    width: 100%;
    border-radius: calc(2.5 * var(--u));
    pointer-events: auto;
  }
  [data-brand='steam'] {
    --band: #0c0e13;
    --on-band: #fff;
    --plastic: #20232c;
  }
  [data-brand='ps5'] {
    --band: #f4f5f8;
    --on-band: #0c0d12;
    --plastic: #1d5fd6;
  }
  [data-brand='ps4'],
  [data-brand='psvita'] {
    --band: #0a5cc4;
    --on-band: #fff;
    --plastic: #0b57d0;
  }
  [data-brand='ps3'] {
    --band: #17181d;
    --on-band: #fff;
    --plastic: #a9b0bd;
  }
  [data-brand='xbox'] {
    --band: #107c10;
    --on-band: #fff;
    --plastic: #1c8f1c;
  }
  [data-brand='x360'] {
    --band: #e9ece8;
    --on-band: #3d7a0c;
    --plastic: #6fae1c;
  }
  [data-brand='blizzard'] {
    --band: #0a1a3c;
    --on-band: #5cc4ff;
    --plastic: #12305f;
  }
  [data-brand='retro'] {
    --band: #c9921a;
    --on-band: #17130a;
    --plastic: #2b2620;
  }
  .sheet {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(4.5 * var(--u));
    bottom: calc(4.5 * var(--u));
    overflow: hidden;
    /* Le gris du haut ne se mélange qu'à l'image de cette face. */
    isolation: isolate;
    background: linear-gradient(#2a2740, #12101f);
  }
  .jacket .sheet {
    left: calc(4.5 * var(--u));
    right: calc(4.5 * var(--u));
  }
  .cover .sheet {
    right: calc(4.5 * var(--u));
  }
  .band {
    position: absolute;
    inset: 0 0 auto;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: calc(3.4 * var(--u));
    height: calc(19 * var(--u));
    background: var(--band);
    color: var(--on-band);
  }
  .spine .band {
    justify-content: center;
  }
  .cover .band,
  .jacket .band {
    padding-inline: calc(6 * var(--u));
  }
  .band svg {
    flex: none;
    width: auto;
    height: calc(6 * var(--u));
    fill: currentColor;
  }
  .band .mark {
    width: calc(11.4 * var(--u));
    height: calc(11.4 * var(--u));
  }
  .spine .mark {
    width: calc(8.4 * var(--u));
    height: calc(8.4 * var(--u));
  }
  .band .steam {
    height: calc(12.4 * var(--u));
  }
  .band .blizzard {
    height: calc(15 * var(--u));
  }
  .retro {
    font:
      900 calc(9 * var(--u)) / 1 'Sofia Sans Extra Condensed',
      var(--font-sans);
    white-space: nowrap;
  }
  .wordmark {
    flex: none;
    margin-left: auto;
    width: calc(31 * var(--u));
    height: calc(7.8 * var(--u));
    background: currentColor;
    mask: url('/brand/achievers-wordmark.svg') center / contain no-repeat;
  }
  .art {
    position: absolute;
    inset: calc(19 * var(--u)) 0 0;
  }
  /* Sans calque à lui : son mélange doit atteindre l'image, pas un groupe vide. */
  .tint {
    position: absolute;
    inset: calc(19 * var(--u)) 0 0;
  }
  .folds {
    position: absolute;
    inset: calc(19 * var(--u)) calc(50% - 7 * var(--u)) 0;
    background: linear-gradient(
      90deg,
      rgb(0 0 0 / 0.4),
      rgb(255 255 255 / 0.12) 8% 14%,
      transparent 30% 70%,
      rgb(255 255 255 / 0.12) 86% 92%,
      rgb(0 0 0 / 0.4)
    );
  }
  .art img {
    width: 100%;
    height: 100%;
    max-width: none;
    object-fit: cover;
  }
  .hero {
    opacity: 0;
    transition: opacity 0.2s;
  }
  .hero.ready {
    opacity: 1;
  }
  .spine .sheet::after {
    content: '';
    position: absolute;
    inset: calc(19 * var(--u)) 0 0;
    background:
      linear-gradient(90deg, rgb(255 255 255 / 0.2), transparent 16% 78%, rgb(0 0 0 / 0.4)),
      linear-gradient(rgb(10 8 22 / 0.6), rgb(10 8 22 / 0.28) 60%, rgb(10 8 22 / 0.6));
  }
  .title {
    position: absolute;
    z-index: 3;
    left: 50%;
    top: calc(24 * var(--u));
    display: flex;
    align-items: center;
    width: calc(112 * var(--u));
    height: calc(13 * var(--u));
    color: #fff;
    font:
      900 calc(9.8 * var(--u)) / 1 'Sofia Sans Extra Condensed',
      var(--font-sans);
    text-shadow: 0 0 calc(2 * var(--u)) rgb(0 0 0 / 0.8);
    transform-origin: 0 0;
    transform: rotate(90deg) translateY(-50%);
  }
  .title span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-block: calc(1.2 * var(--u));
  }
  .title.long {
    font-size: calc(6.2 * var(--u));
  }
  .title.long span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    white-space: normal;
    padding-block: 0;
  }
  .sign {
    position: absolute;
    z-index: 3;
    left: 50%;
    bottom: calc(4 * var(--u));
    width: calc(8.4 * var(--u));
    height: calc(8.4 * var(--u));
    margin-left: calc(-4.2 * var(--u));
    background: #fff;
    mask: url('/brand/achievers-mark.svg') center / contain no-repeat;
  }
  .sign.complete {
    background: #f7c448;
  }
  .shade {
    position: absolute;
    inset: 55% 0 0;
    background: linear-gradient(transparent, rgb(7 6 15 / 0.7));
  }
  .logo {
    position: absolute;
    z-index: 2;
    left: 8%;
    right: 8%;
    bottom: calc(7 * var(--u));
    height: calc(34 * var(--u));
    --title: calc(19 * var(--u));
  }
  .gloss {
    position: absolute;
    inset: 0;
    z-index: 3;
    background: linear-gradient(
      112deg,
      transparent 60%,
      rgb(255 255 255 / 0.11) 60.4% 74%,
      transparent 74.4% 77%,
      rgb(255 255 255 / 0.07) 77.4% 80%,
      transparent 80.4%
    );
  }
</style>
