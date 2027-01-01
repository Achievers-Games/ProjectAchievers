<script lang="ts">
  import { FRAME_DESIGNS, type DrawnTheme, type Shape } from '#lib/card-frame-designs';
  import type { EditionKind } from '#prisma';

  /** Un cadre dessiné d'après `card-frame-designs.ts` ; l'enfer et la forêt ont le leur. */
  let { theme, kind, reveal }: { theme: DrawnTheme; kind: EditionKind; reveal: boolean } = $props();
  const design = $derived(FRAME_DESIGNS[theme]);
  const id = $props.id();
  const OUTLINES = {
    round: [
      'M460 4H24Q4 4 4 24V576Q4 596 24 596H460',
      'M460 4H896Q916 4 916 24V576Q916 596 896 596H460',
    ],
    cut: ['M460 4H30L4 30V570L30 596H460', 'M460 4H890L916 30V570L890 596H460'],
    square: ['M460 4H4V596H460', 'M460 4H916V596H460'],
    pixel: [
      'M460 4H36V12H20V20H12V36H4V564H12V580H20V588H36V596H460',
      'M460 4H884V12H900V20H908V36H916V564H908V580H900V588H884V596H460',
    ],
  };
  const corners = [
    'translate(8 8)',
    'translate(912 8) scale(-1 1)',
    'translate(8 592) scale(1 -1)',
    'translate(912 592) scale(-1 -1)',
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
  {/each}
{/snippet}

<svg
  class="drawn-frame"
  class:reveal
  data-tier={kind.toLowerCase()}
  viewBox="-70 -90 1060 780"
  preserveAspectRatio={reveal ? 'none' : 'xMidYMid meet'}
  style:--accent-light={design.accent[0]}
  aria-hidden="true"
>
  <defs>
    <linearGradient
      id="{id}-metal"
      gradientUnits="userSpaceOnUse"
      x2="38"
      y2="52"
      spreadMethod="reflect"
    >
      <stop stop-color={design.metal[0]} />
      <stop offset=".34" stop-color={design.metal[1]} />
      <stop offset=".58" stop-color={design.metal[0]} />
      <stop offset=".82" stop-color={design.metal[2]} />
      <stop offset="1" stop-color={design.metal[1]} />
    </linearGradient>
    <linearGradient id="{id}-base" x2=".55" y2="1">
      <stop stop-color={design.base[0]} /><stop offset="1" stop-color={design.base[1]} />
    </linearGradient>
    <linearGradient id="{id}-accent" x2=".6" y2="1">
      <stop stop-color={design.accent[0]} /><stop offset=".4" stop-color={design.accent[1]} />
      <stop offset="1" stop-color={design.accent[2]} />
    </linearGradient>
  </defs>

  <g fill="none" stroke-linejoin="miter">
    {#each OUTLINES[design.outline] as d (d)}
      <path {d} stroke={design.base[1]} stroke-width="13" />
      <path {d} stroke={paint('metal')} stroke-width="8" />
      <path {d} stroke={design.base[1]} stroke-width="3.4" />
      <path class="trace halo" {d} pathLength="1" stroke={design.accent[1]} stroke-width="17" />
      <path class="trace" {d} pathLength="1" stroke={design.accent[1]} stroke-width="3.4" />
    {/each}
  </g>

  {#if kind === 'MYTHIQUE'}
    <g transform="translate(460 596)"><g class="pendant">{@render shapes(design.pendant)}</g></g>
  {/if}
  {#if kind !== 'RELIEF'}
    <g transform="translate(4 300)"><g class="side">{@render shapes(design.side)}</g></g>
    <g transform="translate(916 300) scale(-1 1)">
      <g class="side">{@render shapes(design.side)}</g>
    </g>
  {/if}
  {#each corners as transform (transform)}
    <g {transform}>
      <g class="corner" class:small={kind === 'RELIEF'}>{@render shapes(design.corner)}</g>
    </g>
  {/each}
  {#if kind === 'MYTHIQUE'}
    <g transform="translate(460 4)"><g class="crest">{@render shapes(design.crest)}</g></g>
  {/if}
</svg>

<style>
  .drawn-frame {
    position: absolute;
    left: -7.609%;
    top: -15%;
    width: 115.218%;
    height: 130%;
    transform: translateZ(8px);
    backface-visibility: hidden;
    overflow: visible;
    pointer-events: none;
  }
  .trace {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    transition: stroke-dashoffset 260ms ease-in;
  }
  .halo {
    opacity: 0.3;
  }
  /* Chaque pièce se pose depuis son ancrage : le coin depuis l'angle, la crête depuis le bord. */
  .corner,
  .crest,
  .side,
  .pendant {
    transform: scale(0.34);
    opacity: 0;
    transition:
      transform 270ms ease-in,
      opacity 210ms ease-in;
  }
  .corner {
    --arrival: 240ms;
  }
  .crest {
    --arrival: 120ms;
  }
  .side {
    --arrival: 380ms;
  }
  .pendant {
    --arrival: 460ms;
  }
  .turn {
    transform-box: fill-box;
    transform-origin: center;
  }
  /* Posé sur l'étagère, le cadre reste monté : le survol ne fait que le réveiller. */
  :global([data-frame-rest]) :is(.corner, .crest, .side, .pendant) {
    opacity: 1;
    transform: none;
  }
  :global([data-frame-rest]) .small,
  .small {
    --settled: scale(0.72);
  }
  :global([data-frame-rest]) .corner.small {
    transform: var(--settled);
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .trace {
    stroke-dashoffset: 0;
    transition: stroke-dashoffset 560ms ease-out;
  }
  :global(:is([data-tilting], [data-frame-open])) :is(.corner, .crest, .side, .pendant) {
    opacity: 1;
    transform: var(--settled, none);
    transition:
      transform 430ms cubic-bezier(0.18, 1.35, 0.4, 1) var(--arrival),
      opacity 220ms ease-out var(--arrival);
  }
  :global([data-frame-rest][data-fx-on]) :is(.corner, .crest, .side, .pendant),
  :global([data-fx-on] [data-frame-rest]) :is(.corner, .crest, .side, .pendant) {
    animation: wake 460ms cubic-bezier(0.25, 0.8, 0.4, 1) calc(var(--arrival) * 0.5);
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .glow {
    animation: pulse 1.1s ease-in-out 240ms infinite alternate;
  }
  :global(:is([data-tilting], [data-frame-open], [data-fx-on])) .turn {
    animation: turn 6s linear infinite;
  }
  @keyframes wake {
    40% {
      transform: scale(1.14);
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
  @media (hover: none) {
    .drawn-frame:not(.reveal) :is(.corner, .crest, .side, .pendant) {
      opacity: 1;
      transform: var(--settled, none);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .drawn-frame * {
      animation: none !important;
      transition: none !important;
    }
    .drawn-frame :is(.corner, .crest, .side, .pendant) {
      opacity: 1;
      transform: var(--settled, none);
    }
  }
</style>
