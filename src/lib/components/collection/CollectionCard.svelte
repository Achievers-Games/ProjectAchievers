<script lang="ts">
  import '@fontsource/sofia-sans-extra-condensed/latin-900.css';
  import '@fontsource/sofia-sans-extra-condensed/latin-ext-900.css';
  import '@fontsource/sofia-sans-extra-condensed/cyrillic-900.css';
  import { cardTilt } from '#lib/card-tilt';
  import { FRAME_DESIGNS } from '#lib/card-frame-designs';
  import ThemedCardFrame from '#lib/components/ThemedCardFrame.svelte';
  import FrameFx from '#lib/components/FrameFx.svelte';
  import AnimatedCover from '#lib/components/AnimatedCover.svelte';
  import { cardPosition } from '#lib/card-art';
  import { editionStill, editionThumb } from '#lib/animated-card';
  import { isFresh, type CollectionSlot, type OwnedEdition } from '#lib/card-collection';
  import { m } from '#lib/paraglide/messages';
  import EditionStars from './EditionStars.svelte';

  /** Une carte gagnée : entière dans le cadre de son univers, sans chiffre de succès. */
  let {
    slot,
    edition,
    big = false,
    onready,
  }: {
    slot: CollectionSlot;
    edition: OwnedEdition;
    /** En grand, la carte s'anime toute seule ; sinon, au survol. */
    big?: boolean;
    onready?: (canvas: HTMLCanvasElement) => void;
  } = $props();
  const kind = $derived(edition.kind);
  const design = $derived(FRAME_DESIGNS[slot.theme]);
  const path = $derived(edition.assetPath);
  let hover = $state(false);
</script>

<span
  class="ccard"
  class:big
  role="presentation"
  data-fx-host
  data-kind={kind.toLowerCase()}
  style:--light={design.body[0]}
  style:--dark={design.body[1]}
  style:--hi={design.accent[0]}
  style:--mid={design.accent[1]}
  onpointerenter={() => (hover = true)}
  onpointerleave={() => (hover = false)}
  use:cardTilt
>
  <span class="tilt">
    {#key kind}<FrameFx theme={slot.theme} {kind} auto={big} />{/key}
    <span class="body">
      <span class="art">
        <img
          src={big ? editionStill(path, null) : editionThumb(path, null)}
          style:object-position="{cardPosition(path)}% 50%"
          alt=""
          loading="lazy"
          decoding="async"
          draggable="false"
        />
        {#if big || hover}<AnimatedCover
            cover={{ editionId: edition.editionId, kind, assetPath: path, artwork: slot.artwork }}
            position={cardPosition(path)}
            quality={big ? 'full' : 'grid'}
            {onready}
          />{/if}
      </span>
      <span class="shade"></span>
      <span class="plate">
        <strong class:long={slot.name.length > 24}>{slot.name}</strong>
        <span class="sub"
          >{#if slot.artwork}<span class="aw">{slot.artwork}</span>{/if}<EditionStars
            {slot}
          /></span
        >
      </span>
    </span>
    <ThemedCardFrame theme={slot.theme} {kind} />
  </span>
  {#if !big && isFresh(edition)}<span class="new">{m.boosters_new()}</span>{/if}
</span>

<style>
  .ccard {
    position: relative;
    display: block;
    aspect-ratio: 920 / 556;
    perspective: 1100px;
    isolation: isolate;
    color: #f7f3ff;
  }
  .ccard:hover {
    z-index: 2;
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
    background: radial-gradient(ellipse at 50% 30%, var(--light), var(--dark) 82%);
    box-shadow: 0 14px 30px -10px rgb(0 0 0 / 0.8);
    container-type: inline-size;
  }
  .art {
    position: absolute;
    top: 2.5%;
    left: 1.6%;
    right: 1.6%;
    aspect-ratio: 274 / 143;
    display: block;
    overflow: hidden;
    border-radius: 1.6%/3%;
    background: #07060f;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* Hors de l'image et 1,5 px plus large : découpé avec elle, il laissait voir son bord. */
  .shade {
    position: absolute;
    inset: 57.7% calc(1.6% - 1.5px) calc(13.9% - 1.5px);
    border-radius: 0 0 1.6% 1.6%/0 0 7% 7%;
    background: linear-gradient(transparent, rgb(7 6 15 / 0.85) calc(100% - 1.5px));
  }
  .plate {
    position: absolute;
    inset: auto 7% 5%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.9cqw;
  }
  strong {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font:
      900 clamp(14px, 7.2cqw, 34px) / 1.05 'Sofia Sans Extra Condensed',
      var(--font-sans);
    letter-spacing: 0.02em;
    text-shadow: 0 2px 5px rgb(0 0 0 / 0.75);
  }
  strong.long {
    font-size: clamp(12px, 5.6cqw, 27px);
  }
  [data-kind='mythique'] strong {
    color: transparent;
    background: linear-gradient(180deg, #fff 30%, var(--hi) 55%, var(--mid));
    background-clip: text;
    text-shadow: none;
  }
  .sub {
    display: flex;
    max-width: 100%;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .aw {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: clamp(10px, 4cqw, 15px);
    line-height: 1.2;
    color: rgb(255 255 255 / 0.72);
  }
  .new {
    position: absolute;
    z-index: 3;
    top: -9px;
    right: 6px;
    padding: 1px 9px;
    border-radius: 99px;
    background: #fff;
    color: #17132e;
    font-size: 12px;
    font-weight: 700;
    line-height: 18px;
  }
  @media (prefers-reduced-motion: reduce) {
    .tilt {
      transform: none;
    }
  }
</style>
