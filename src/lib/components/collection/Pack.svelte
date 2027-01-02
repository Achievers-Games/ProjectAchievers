<script lang="ts">
  import { CARDS_PER_BOOSTER } from '#lib/boosters';
  import { m } from '#lib/paraglide/messages';

  /** Le sachet d'un booster : bleu et violet, ou doré une fois sur dix. */
  let { golden = false, still = false }: { golden?: boolean; still?: boolean } = $props();
</script>

<span class="pack" class:golden class:still aria-hidden="true">
  <span class="wrap">
    <svg class="facets" viewBox="0 0 300 420" preserveAspectRatio="none">
      <path d="M0 0H170L96 150 0 96Z" fill="#fff" opacity=".13" /><path
        d="M170 0H300V120L96 150Z"
        fill="#000"
        opacity=".12"
      />
      <path d="M300 120V300L210 250 96 150Z" fill="#fff" opacity=".07" /><path
        d="M0 96 96 150 60 300 0 260Z"
        fill="#000"
        opacity=".2"
      />
      <path d="M60 300 210 250 300 300V420H130Z" fill="#000" opacity=".22" /><path
        d="M0 260 60 300 130 420H0Z"
        fill="#fff"
        opacity=".06"
      />
    </svg>
    <span class="mark"></span>
    <span class="name"></span>
    <span class="count"
      >{golden ? m.boosters_golden() : m.boosters_pack_cards({ count: CARDS_PER_BOOSTER })}</span
    >
    <span class="gloss"></span>
  </span>
  <span class="crimp top"></span><span class="crimp bottom"></span>
</span>

<style>
  .pack {
    --a: #2f7df0;
    --b: #5a35c9;
    --c: #1a0f45;
    --m: linear-gradient(20deg, #d7e9ff, #fff 45%, #b9a9ff);
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 300 / 430;
    container-type: inline-size;
  }
  .golden {
    --a: #ffd45e;
    --b: #c9781a;
    --c: #3d1a05;
    --m: linear-gradient(20deg, #5a2c04, #2c1302 60%, #7a430a);
  }
  .wrap {
    position: absolute;
    inset: 4.5% 0;
    overflow: hidden;
    border-radius: 1.5cqw;
    background: linear-gradient(155deg, var(--a), var(--b) 48%, var(--c));
    box-shadow:
      inset 4cqw 0 5cqw -4cqw rgb(255 255 255 / 0.5),
      inset -5cqw 0 7cqw -4cqw rgb(0 0 0 / 0.6);
  }
  .facets {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .mark {
    position: absolute;
    left: 16%;
    right: 16%;
    top: 20%;
    aspect-ratio: 885 / 854;
    background: var(--m);
    mask: url('/brand/achievers-mark.svg') center / contain no-repeat;
  }
  .name {
    position: absolute;
    left: 20%;
    right: 20%;
    bottom: 17%;
    height: 8%;
    background: var(--m);
    mask: url('/brand/achievers-wordmark.svg') center / contain no-repeat;
  }
  .count {
    position: absolute;
    inset: auto 0 8%;
    text-align: center;
    font-size: 5.6cqw;
    font-weight: 600;
    line-height: 1.3;
    color: #fff;
    opacity: 0.86;
  }
  .golden .count {
    color: #2c1302;
  }
  .crimp {
    position: absolute;
    left: 0;
    right: 0;
    height: 6.5%;
    background:
      repeating-linear-gradient(
        90deg,
        rgb(255 255 255 / 0.22) 0 1.2cqw,
        rgb(0 0 0 / 0.2) 1.2cqw 2.4cqw
      ),
      linear-gradient(90deg, var(--a), var(--b));
  }
  .top {
    top: 0;
    clip-path: polygon(
      0 20%,
      2.5% 0,
      5% 20%,
      7.5% 0,
      10% 20%,
      12.5% 0,
      15% 20%,
      17.5% 0,
      20% 20%,
      22.5% 0,
      25% 20%,
      27.5% 0,
      30% 20%,
      32.5% 0,
      35% 20%,
      37.5% 0,
      40% 20%,
      42.5% 0,
      45% 20%,
      47.5% 0,
      50% 20%,
      52.5% 0,
      55% 20%,
      57.5% 0,
      60% 20%,
      62.5% 0,
      65% 20%,
      67.5% 0,
      70% 20%,
      72.5% 0,
      75% 20%,
      77.5% 0,
      80% 20%,
      82.5% 0,
      85% 20%,
      87.5% 0,
      90% 20%,
      92.5% 0,
      95% 20%,
      97.5% 0,
      100% 20%,
      100% 100%,
      0 100%
    );
  }
  .bottom {
    bottom: 0;
    transform: scaleY(-1);
    clip-path: polygon(
      0 20%,
      2.5% 0,
      5% 20%,
      7.5% 0,
      10% 20%,
      12.5% 0,
      15% 20%,
      17.5% 0,
      20% 20%,
      22.5% 0,
      25% 20%,
      27.5% 0,
      30% 20%,
      32.5% 0,
      35% 20%,
      37.5% 0,
      40% 20%,
      42.5% 0,
      45% 20%,
      47.5% 0,
      50% 20%,
      52.5% 0,
      55% 20%,
      57.5% 0,
      60% 20%,
      62.5% 0,
      65% 20%,
      67.5% 0,
      70% 20%,
      72.5% 0,
      75% 20%,
      77.5% 0,
      80% 20%,
      82.5% 0,
      85% 20%,
      87.5% 0,
      90% 20%,
      92.5% 0,
      95% 20%,
      97.5% 0,
      100% 20%,
      100% 100%,
      0 100%
    );
  }
  .gloss {
    position: absolute;
    inset: 0 -60%;
    background: linear-gradient(
      105deg,
      transparent 44%,
      rgb(255 255 255 / 0.5) 50%,
      transparent 56%
    );
    transform: translateX(-60%);
    animation: pass 5s ease-in-out 1s infinite;
  }
  .still .gloss {
    display: none;
  }
  @keyframes pass {
    30%,
    100% {
      transform: translateX(60%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .gloss {
      display: none;
    }
  }
</style>
