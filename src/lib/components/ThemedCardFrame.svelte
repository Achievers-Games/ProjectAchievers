<script lang="ts">
  import { CARD_HEIGHT as H, unfoldOnReveal, type CardFrameTheme } from '#lib/card-frame';
  import { FRAME_DESIGNS, type Shape } from '#lib/card-frame-designs';
  import type { EditionKind } from '#prisma';

  /**
   * Le cadre d'une carte, dessiné d'après `card-frame-designs.ts`, en trois niveaux :
   * - Relief : un filet de métal patiné et de petits coins ;
   * - Vivante : le cadre plein, ses côtés, et une crête qui sort au survol ;
   * - Mythique : deux cadres l'un dans l'autre, des coins doublés, des ornements sur chaque bord, une
   *   lumière permanente, et une grande crête avec son pendentif au survol.
   */
  let {
    theme,
    kind,
    reveal = false,
  }: {
    theme: CardFrameTheme;
    kind: EditionKind;
    /** La révélation d'un booster : tout le cadre se déploie, pas seulement les ornements. */
    reveal?: boolean;
  } = $props();
  const design = $derived(FRAME_DESIGNS[theme]);
  const mythique = $derived(kind === 'MYTHIQUE');
  const relief = $derived(kind === 'RELIEF');
  /** Le Relief tire sur l'acier brut : sa catégorie se devine, elle ne brille pas. */
  const dull = (color: string) => (relief ? `color-mix(in srgb, ${color} 30%, #6a6f7c)` : color);
  const metal = $derived(design.metal.map(dull));
  const base = $derived(relief ? [dull(design.base[0]), design.base[1]] : design.base);
  const rail = $derived(
    relief ? [8, 3.6, 0] : mythique ? [17, 12, 4.4] : [13, 8, 3.4],
  ) as unknown as [number, number, number];
  const id = $props.id();
  const OUTLINES = {
    round: [
      `M460 4H24Q4 4 4 24V${H - 24}Q4 ${H - 4} 24 ${H - 4}H460`,
      `M460 4H896Q916 4 916 24V${H - 24}Q916 ${H - 4} 896 ${H - 4}H460`,
    ],
    cut: [
      `M460 4H30L4 30V${H - 30}L30 ${H - 4}H460`,
      `M460 4H890L916 30V${H - 30}L890 ${H - 4}H460`,
    ],
    square: [`M460 4H4V${H - 4}H460`, `M460 4H916V${H - 4}H460`],
    pixel: [
      `M460 4H36V12H20V20H12V36H4V${H - 36}H12V${H - 20}H20V${H - 12}H36V${H - 4}H460`,
      `M460 4H884V12H900V20H908V36H916V${H - 36}H908V${H - 20}H900V${H - 12}H884V${H - 4}H460`,
    ],
  };
  const corners = [
    'translate(8 8)',
    'translate(912 8) scale(-1 1)',
    `translate(8 ${H - 8}) scale(1 -1)`,
    `translate(912 ${H - 8}) scale(-1 -1)`,
  ];
  const sides = [`translate(4 ${H / 2})`, `translate(916 ${H / 2}) scale(-1 1)`];
  const flanks = [
    'translate(228 4) rotate(90)',
    'translate(692 4) scale(-1 1) rotate(90)',
    `translate(228 ${H - 4}) scale(1 -1) rotate(90)`,
    `translate(692 ${H - 4}) scale(-1 -1) rotate(90)`,
  ];
  const paint = (name: Shape['fill']) =>
    !name || name === 'none'
      ? 'none'
      : name === 'light'
        ? 'var(--accent-light)'
        : `url(#${id}-${name})`;
</script>

{#snippet shapes(list: Shape[])}
  {#each list as shape, index (index)}
    <g transform={shape.at}>
      <g class="piece" style:--i={index / list.length}>
        <path
          class={shape.motion}
          d={shape.d}
          fill={paint(shape.fill)}
          fill-rule="evenodd"
          stroke={paint(shape.stroke)}
          stroke-width={shape.width}
          stroke-linejoin={design.outline === 'round' ? 'round' : 'miter'}
        />
      </g>
    </g>
  {/each}
{/snippet}

<span
  class="frame-layer"
  class:reveal
  use:unfoldOnReveal={reveal}
  data-frame-theme={theme}
  data-tier={kind.toLowerCase()}
  aria-hidden="true"
>
  <svg
    viewBox="-70 -90 1060 {H + 180}"
    preserveAspectRatio={reveal ? 'none' : 'xMidYMid meet'}
    style:--accent-light={design.accent[0]}
  >
    <defs>
      <linearGradient
        id="{id}-metal"
        gradientUnits="userSpaceOnUse"
        x2="38"
        y2="52"
        spreadMethod="reflect"
      >
        <stop stop-color={metal[0]} />
        <stop offset=".34" stop-color={metal[1]} />
        <stop offset=".58" stop-color={metal[0]} />
        <stop offset=".82" stop-color={metal[2]} />
        <stop offset="1" stop-color={metal[1]} />
      </linearGradient>
      <linearGradient id="{id}-base" x2=".55" y2="1">
        <stop stop-color={base[0]} /><stop offset="1" stop-color={base[1]} />
      </linearGradient>
      <linearGradient id="{id}-accent" x2=".6" y2="1">
        <stop stop-color={design.accent[0]} /><stop offset=".4" stop-color={design.accent[1]} />
        <stop offset="1" stop-color={design.accent[2]} />
      </linearGradient>
    </defs>

    <g fill="none" stroke-linejoin="miter">
      {#each OUTLINES[design.outline] as d (d)}
        {#if mythique}
          <path {d} stroke={design.accent[1]} stroke-width="44" opacity=".16" />
          <path {d} stroke={design.accent[1]} stroke-width="28" opacity=".24" />
          <g class="outer">
            <path {d} stroke={design.base[1]} stroke-width="8" />
            <path {d} stroke={paint('metal')} stroke-width="4.4" />
          </g>
        {/if}
        <path {d} stroke={design.base[1]} stroke-width={rail[0]} />
        <path {d} stroke={paint('metal')} stroke-width={rail[1]} />
        <path {d} stroke={design.base[1]} stroke-width={rail[2]} />
        {#if !relief}<path class="lit" {d} stroke={design.accent[1]} stroke-width="3.6" />{/if}
        <path class="trace halo" {d} pathLength="1" stroke={design.accent[1]} stroke-width="17" />
        <path class="trace" {d} pathLength="1" stroke={design.accent[0]} stroke-width="3.4" />
      {/each}
    </g>

    {#if mythique}
      <g transform="translate(460 {H - 2}) scale(1.15)">
        <g class="ornament pendant">{@render shapes(design.pendant)}</g>
      </g>
      {#each flanks as transform (transform)}
        <g {transform}><g class="part flank">{@render shapes(design.side)}</g></g>
      {/each}
    {/if}
    {#if !relief}
      {#each sides as transform (transform)}
        <g {transform}><g class="part side">{@render shapes(design.side)}</g></g>
      {/each}
    {/if}
    {#each corners as transform (transform)}
      <g {transform}>
        {#if mythique}
          <g class="part backing">
            <path
              d={design.corner[0]?.d}
              fill={paint('accent')}
              stroke={design.accent[1]}
              stroke-width="2"
            />
          </g>
        {/if}
        <g class="part corner">{@render shapes(design.corner)}</g>
      </g>
    {/each}
    {#if !relief}
      <g transform="translate(460 4) scale({mythique ? 1.3 : 0.78})">
        <g class="ornament crest">{@render shapes(design.crest)}</g>
      </g>
    {/if}
  </svg>
</span>

<style>
  .frame-layer {
    position: absolute;
    inset: 0;
    transform-style: preserve-3d;
    pointer-events: none;
  }
  svg {
    position: absolute;
    left: -7.609%;
    top: -15.437%;
    width: 115.218%;
    height: 130.875%;
    max-width: none;
    transform: translateZ(8px);
    backface-visibility: hidden;
    overflow: visible;
  }
  .outer {
    transform: translate(460px, 291.5px) scale(1.032, 1.0515) translate(-460px, -291.5px);
  }
  .lit {
    opacity: 0.85;
  }
  [data-tier='vivante'] .lit {
    opacity: 0.4;
  }
  .trace {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    transition: stroke-dashoffset 260ms ease-in;
  }
  .halo {
    opacity: 0.3;
  }
  .part {
    transform: var(--settled, none);
  }
  [data-tier='relief'] .corner {
    --settled: scale(0.42);
  }
  [data-tier='vivante'] :is(.corner, .side) {
    --settled: scale(1.12);
  }
  [data-tier='mythique'] .corner {
    --settled: scale(1.28);
  }
  [data-tier='mythique'] .side {
    --settled: scale(1.4);
  }
  .backing {
    --settled: translate(-7px, -7px) scale(1.56);
  }
  .flank {
    --settled: scale(0.8);
  }
  /* Les ornements dorment dans le bord de la carte et n'en sortent qu'au survol, pièce par pièce. */
  .ornament {
    transform: translateY(var(--sunk));
    transition: transform 240ms ease-in;
  }
  .crest {
    --sunk: 34px;
  }
  .pendant {
    --sunk: -30px;
  }
  .ornament .piece {
    opacity: 0;
    transform: scale(0.1);
    transition:
      transform 220ms ease-in calc((1 - var(--i)) * 90ms),
      opacity 160ms ease-in calc((1 - var(--i)) * 90ms);
  }
  .turn {
    transform-box: fill-box;
    transform-origin: center;
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .trace {
    stroke-dashoffset: 0;
    transition: stroke-dashoffset 560ms ease-out;
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .ornament {
    transform: none;
    transition: transform 620ms cubic-bezier(0.2, 1.5, 0.4, 1) 90ms;
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .ornament .piece {
    opacity: 1;
    transform: none;
    transition:
      transform 480ms cubic-bezier(0.2, 1.55, 0.4, 1) calc(90ms + var(--i) * 430ms),
      opacity 140ms ease-out calc(90ms + var(--i) * 430ms);
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .part {
    animation: wake 460ms cubic-bezier(0.25, 0.8, 0.4, 1) 120ms;
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .glow {
    animation: pulse 1.1s ease-in-out 240ms infinite alternate;
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .turn {
    animation: turn 6s linear infinite;
  }
  @keyframes wake {
    40% {
      transform: var(--settled, scale(1)) scale(1.12);
    }
  }
  /* Sans filtre : une lueur floue recalculée à chaque image ferait ramer la page. */
  @keyframes pulse {
    from {
      opacity: 1;
    }
    to {
      opacity: 0.68;
    }
  }
  @keyframes turn {
    to {
      transform: rotate(1turn);
    }
  }
  /* Dans un booster, les coins et les côtés arrivent eux aussi de rien. */
  .reveal:not(:global([data-frame-open])) .part {
    opacity: 0;
    transform: scale(0.34);
  }
  .reveal .part {
    transition:
      transform 430ms cubic-bezier(0.18, 1.35, 0.4, 1) 240ms,
      opacity 220ms ease-out 240ms;
  }
  .reveal:global([data-frame-open]) .part {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    svg * {
      animation: none !important;
      transition: none !important;
    }
    .ornament,
    .ornament .piece {
      opacity: 1;
      transform: none;
    }
  }
</style>
