<script lang="ts">
  import '@fontsource/sofia-sans-extra-condensed/latin-900.css';
  import '@fontsource/sofia-sans-extra-condensed/latin-ext-900.css';
  import '@fontsource/sofia-sans-extra-condensed/cyrillic-900.css';
  import type { Snippet } from 'svelte';
  import type { EditionKind, Platform } from '#prisma';
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import Flame from '@lucide/svelte/icons/flame';
  import Star from '@lucide/svelte/icons/star';
  import { m } from '#lib/paraglide/messages';
  import { stage } from '#lib/actions/stage';
  import { editionThumb } from '#lib/animated-card';
  import { cardPosition } from '#lib/card-art';
  import type { CardFrameTheme } from '#lib/card-frame';
  import { FRAME_DESIGNS } from '#lib/card-frame-designs';
  import { cardTilt } from '#lib/card-tilt';
  import { isComplete, stepOf, type CardProgress, type NextCopy } from '#lib/collection';
  import { colorShare, type EditionCover } from '#lib/game-box';
  import { editionLabel, formatNumber, formatPercent, formatScore } from '#lib/labels';
  import AnimatedCover from './AnimatedCover.svelte';
  import ColorFill from './ColorFill.svelte';
  import CompleteBadge from './CompleteBadge.svelte';
  import FrameFx from './FrameFx.svelte';
  import Progress from './Progress.svelte';
  import ThemedCardFrame from './ThemedCardFrame.svelte';

  /**
   * La carte d'un jeu dans la vue en cartes : la même que dans les boosters, avec le cadre de sa
   * catégorie. Le survol l'incline et lance l'effet du cadre.
   */
  interface Props {
    game: {
      name: string;
      slug: string;
      platform: Platform;
      console?: string | null;
      headerUrl: string | null;
      totalAchievements: number;
    };
    theme: CardFrameTheme;
    /** Sans lien, la carte ne fait que se montrer : l'ouverture d'un booster. */
    href?: string;
    progress?: CardProgress | null;
    versions?: { platform: Platform; console?: string | null; slug: string; completion: number }[];
    tier?: number;
    /** Le niveau à gagner, quand la carte n'est pas finie ; sinon `tier`. */
    target?: number;
    copies?: number;
    next?: NextCopy | null;
    seasonEligible?: boolean;
    review?: { rating: number; difficulty: number | null; count: number } | null;
    cover?: EditionCover | null;
    /** Le niveau du cadre : celui de la carte gagnée, Relief tant qu'on n'en a pas. */
    kind?: EditionKind;
    /** L'effet du cadre : au survol, tout seul, ou aucun. */
    effect?: 'hover' | 'auto' | 'none';
    /** Posé sur l'image à la place de celle d'un booster : elle reste alors en couleur. */
    media?: Snippet;
  }
  let {
    game,
    theme,
    href,
    progress = null,
    versions = [],
    tier = 0,
    target = 0,
    copies = 1,
    next = null,
    seasonEligible = false,
    review = null,
    cover = null,
    kind = cover?.kind ?? 'RELIEF',
    effect = 'hover',
    media,
  }: Props = $props();

  const complete = $derived(isComplete(progress));
  const level = $derived(tier || 1);
  const step = $derived(progress ? stepOf(progress.completion) : 0);
  /** Un jeu sans succès : ni niveau à viser, ni progression. */
  const statless = $derived(game.totalAchievements === 0);
  const goal = $derived(complete || statless ? 0 : target || tier);
  const image = $derived(cover ? editionThumb(cover.assetPath, game.headerUrl) : game.headerUrl);
  let imageFailed = $state(false);
  let onStage = $state(false);

  /** L'image peut avoir déjà échoué avant que Svelte ne prenne la main sur la page. */
  function watchImage(frame: HTMLElement) {
    const picture = frame.querySelector('img');
    if (picture?.complete && picture.naturalWidth === 0) imageFailed = true;
    // Sur le cadre : une action sur l'image ajouterait un gestionnaire en ligne, refusé par la CSP.
    const onError = () => (imageFailed = true);
    frame.addEventListener('error', onError, true);
    return { destroy: () => frame.removeEventListener('error', onError, true) };
  }
  const detail = $derived.by(() => {
    if (!progress)
      return `${editionLabel(game)} · ${m.count_achievements({ count: game.totalAchievements })}`;
    if (statless) return m.game_no_achievements();
    if (next)
      return m.next_tier({
        tier: `×${next.copies}`,
        platform: editionLabel(next),
        percent: Math.round(next.completion),
      });
    if (versions.length > 1)
      return versions.map((v) => `${editionLabel(v)} ${formatPercent(v.completion)}`).join(' · ');
    return `${progress.unlockedCount} / ${game.totalAchievements} · ${formatPercent(progress.completion)}`;
  });
</script>

<svelte:element
  this={href ? 'a' : 'div'}
  {href}
  class="framed-card"
  data-testid="framed-card"
  data-fx-host
  data-theme={theme}
  data-kind={kind.toLowerCase()}
  data-complete={complete || undefined}
  data-tier={complete ? level : undefined}
  data-step={step || undefined}
  data-next={next?.copies}
  data-copies={complete && copies > 1 ? copies : undefined}
  style:--body-light={FRAME_DESIGNS[theme].body[0]}
  style:--accent-light={FRAME_DESIGNS[theme].accent[0]}
  style:--accent-vivid={FRAME_DESIGNS[theme].accent[1]}
  style:--body-dark={FRAME_DESIGNS[theme].body[1]}
  use:cardTilt
>
  <span class="tilt">
    {#if effect !== 'none'}
      {#key effect}<FrameFx {theme} {kind} auto={effect === 'auto'} />{/key}
    {/if}
    <span class="body">
      <span class="art" use:watchImage use:stage={cover ? (active) => (onStage = active) : null}>
        {#if image && !imageFailed}
          <img
            src={image}
            alt=""
            loading="lazy"
            draggable="false"
            style:object-position="{cardPosition(image)}% 50%"
          />
        {:else}
          <span class="empty"><Gamepad2 size={28} aria-hidden="true" /></span>
        {/if}
        {#if media}
          {@render media()}
        {:else}
          {#if cover && onStage}<AnimatedCover
              {cover}
              position={cardPosition(cover.assetPath)}
            />{/if}
          <ColorFill percent={colorShare({ ...game, progress })} />
        {/if}
      </span>
      <span class="shade"></span>
      <span class="shine"></span>
      {#if kind !== 'RELIEF'}<span class="sheen-sweep"></span>{/if}
      {#if seasonEligible}
        <span class="season season-badge" title={m.season_badge_help()}>
          <Flame size={11} aria-hidden="true" />
          {m.nav_season()}
        </span>
      {/if}
      {#if review}
        <span class="review tabular" data-testid="card-review">
          <Star size={11} class="shrink-0 text-gold" aria-hidden="true" />
          {m.review_out_of({ value: formatScore(review.rating), max: 20 })} ({formatNumber(
            review.count,
          )})
          {#if review.difficulty !== null}
            · {m.review_difficulty_value({ value: formatScore(review.difficulty) })}
          {/if}
        </span>
      {/if}
      <span class="plate">
        <h3 class:long={game.name.length > 26}>{game.name}</h3>
        {#if progress && !statless}
          <Progress
            value={next ? next.completion : progress.completion}
            tier={complete ? level : 0}
            {step}
            label={next
              ? m.progress_toward_on({ tier: `×${next.copies}`, game: game.name })
              : m.progress_on({ game: game.name })}
          />
        {/if}
        <span class="detail tabular">
          <span class="truncate">{detail}</span>
          {#if complete}
            <CompleteBadge tier={level} {copies} />
          {:else if goal}
            <CompleteBadge tier={goal} goal />
          {/if}
        </span>
      </span>
    </span>
    <ThemedCardFrame {theme} {kind} />
  </span>
</svelte:element>

<style>
  .framed-card {
    position: relative;
    display: block;
    aspect-ratio: 920 / 556;
    perspective: 1100px;
    color: #f7f3ff;
    isolation: isolate;
    outline: 0;
  }
  /* L'effet déborde sur les cartes voisines : celle qu'on regarde passe devant. */
  .framed-card:is(:hover, :focus-visible, :global([data-fx-on])) {
    z-index: 2;
  }
  .framed-card:focus-visible .body {
    box-shadow: 0 0 0 4px rgb(var(--accent));
  }
  .tilt {
    position: absolute;
    inset: 0;
    display: block;
    transform-style: preserve-3d;
    transform: translateY(var(--hover-lift, 0px)) rotateX(var(--tilt-x, 0deg))
      rotateY(var(--tilt-y, 0deg));
  }
  .body {
    position: absolute;
    inset: 0;
    display: block;
    overflow: hidden;
    border-radius: 3%/5%;
    background: radial-gradient(ellipse at 50% 30%, var(--body-light), var(--body-dark) 82%);
    box-shadow: 0 14px 30px -10px rgb(0 0 0 / 0.8);
    container-type: inline-size;
  }
  .art {
    position: absolute;
    top: 2.5%;
    left: 1.6%;
    right: 1.6%;
    aspect-ratio: 274 / 143;
    container-type: size;
    display: block;
    overflow: hidden;
    /* Le gris du haut ne se mélange qu'à l'image. */
    isolation: isolate;
    border-radius: 1.6%/3%;
    background: #07060f;
  }
  .art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* Le nom commence sur le bas de l'image, comme le logo sur la face d'une boîte. */
  .shade {
    position: absolute;
    /* Hors de l'image et 1,5 px plus large : découpé avec elle, il laissait voir son bord. */
    inset: 54.3% calc(1.6% - 1.5px) calc(13.9% - 1.5px);
    border-radius: 0 0 1.6% 1.6%/0 0 6% 6%;
    background: linear-gradient(transparent, rgb(7 6 15 / 0.82) calc(100% - 1.5px));
  }
  .empty {
    display: grid;
    height: 100%;
    place-items: center;
    opacity: 0.45;
  }
  .shine {
    position: absolute;
    inset: 0;
    opacity: calc(var(--shine, 0) * 0.5);
    background: radial-gradient(
      circle at var(--light-x, 50%) var(--light-y, 50%),
      rgb(255 255 255 / 0.5),
      transparent 42%
    );
    mix-blend-mode: soft-light;
  }
  /* Un reflet passe sur la carte au survol ; sur une Mythique il est irisé et revient. */
  .sheen-sweep {
    position: absolute;
    inset: 0;
    pointer-events: none;
    mix-blend-mode: color-dodge;
    opacity: 0;
    background-image: linear-gradient(
      108deg,
      transparent 40%,
      rgb(255 255 255 / 0.26) 50%,
      transparent 60%
    );
    background-size: 300% 100%;
  }
  [data-kind='mythique'] .sheen-sweep {
    background-image: linear-gradient(
      108deg,
      transparent 32%,
      rgb(255 90 170 / 0.34) 41%,
      rgb(255 220 110 / 0.34) 46%,
      rgb(255 255 255 / 0.5) 50%,
      rgb(100 240 255 / 0.34) 54%,
      rgb(150 110 255 / 0.34) 59%,
      transparent 68%
    );
  }
  .framed-card:global([data-fx-on]) .sheen-sweep {
    opacity: 0.8;
    animation: sweep 900ms ease-in-out 160ms both;
  }
  .framed-card[data-kind='mythique']:global([data-fx-on]) .sheen-sweep {
    opacity: 0.5;
    animation: sweep 2.6s ease-in-out 200ms infinite both;
  }
  /* Le fond glisse, pas l'élément : un calque déplacé dans la carte inclinée y laissait un trait. */
  @keyframes sweep {
    from {
      background-position: 100% 0;
    }
    60%,
    to {
      background-position: 0 0;
    }
  }
  [data-kind='mythique'] h3 {
    color: transparent;
    background: linear-gradient(180deg, #fff 30%, var(--accent-light) 55%, var(--accent-vivid));
    background-clip: text;
    text-shadow: none;
  }
  .season {
    position: absolute;
    top: 7%;
    left: 5%;
  }
  .plate {
    position: absolute;
    inset: 70% 9% 4.5%;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 1.1cqw;
    text-align: center;
  }
  h3 {
    flex: none;
    overflow: hidden;
    font:
      900 clamp(15px, 6.3cqw, 26px) / 1.05 'Sofia Sans Extra Condensed',
      var(--font-sans);
    letter-spacing: 0.02em;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-shadow: 0 2px 5px rgb(0 0 0 / 0.75);
  }
  h3.long {
    font-size: clamp(13px, 5cqw, 21px);
  }
  .plate :global(.progress-track) {
    height: 4px;
    flex: none;
    background: rgb(0 0 0 / 0.5);
  }
  .detail {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-width: 0;
    font-size: clamp(10px, 3.3cqw, 12.5px);
    line-height: 1.2;
    color: rgb(255 255 255 / 0.74);
  }
  .detail :global(.complete-badge) {
    flex: none;
    padding: 1px 7px;
    font-size: 10.5px;
  }
  .review {
    position: absolute;
    bottom: 35%;
    left: 4%;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 99px;
    background: rgb(8 6 16 / 0.78);
    font-size: 11px;
  }
  @media (prefers-reduced-motion: reduce) {
    .tilt {
      transform: none;
    }
    .sheen-sweep {
      display: none;
    }
  }
</style>
