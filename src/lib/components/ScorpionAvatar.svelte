<script lang="ts">
  import { createScorpionFrame, SCORPION } from '#lib/avatar-frames/scorpion.js';

  let {
    src = null,
    name = '',
    size = 112,
    animate = true,
  }: { src?: string | null; name?: string; size?: number; animate?: boolean } = $props();
  let canvas: HTMLCanvasElement | undefined = $state();
  let failed = $state(false);

  $effect(() => {
    const target = canvas;
    const currentSrc = src;
    const currentName = name;
    const currentSize = size;
    const currentAnimate = animate;
    if (!target) return;
    let disposed = false;
    let request = 0;
    let visible = false;
    let started: number | null = null;
    let renderer: Awaited<ReturnType<typeof createScorpionFrame>> | null = null;
    let staticDrawn = false;
    failed = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    target.width = target.height = Math.ceil(currentSize * SCORPION.frameScale * dpr);
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const host = target.closest('[data-avatar-replay]') ?? target.closest('.scorpion-avatar');
    const replay = (event: Event) => {
      if (
        (event as PointerEvent).pointerType === 'touch' ||
        media.matches ||
        !currentAnimate ||
        !renderer
      )
        return;
      started = performance.now();
      staticDrawn = false;
      renderer.render(0, 'intro');
    };
    host?.addEventListener('pointerenter', replay);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer.observe(target);
    const tick = (now: number) => {
      if (disposed || !renderer) return;
      if ((media.matches || !currentAnimate) && !staticDrawn) {
        renderer.render(0, 'idle');
        staticDrawn = true;
      } else if (visible && !document.hidden) {
        if (media.matches || !currentAnimate) {
          request = requestAnimationFrame(tick);
          return;
        }
        staticDrawn = false;
        started ??= now;
        renderer.render((now - started) / 1000);
      }
      request = requestAnimationFrame(tick);
    };
    void createScorpionFrame(target, {
      src: currentSrc,
      name: currentName,
      demo: true,
      cropped: true,
    })
      .then((result) => {
        if (disposed) {
          result.dispose();
          return;
        }
        renderer = result;
        result.render(0, media.matches || !currentAnimate ? 'idle' : 'intro');
        request = requestAnimationFrame(tick);
      })
      .catch(() => {
        if (!disposed) failed = true;
      });
    return () => {
      disposed = true;
      cancelAnimationFrame(request);
      observer.disconnect();
      host?.removeEventListener('pointerenter', replay);
      renderer?.dispose();
    };
  });
</script>

<span
  class="scorpion-avatar"
  style:width="{size}px"
  style:height="{size}px"
  style:margin="{(size * (SCORPION.frameScale - 1)) / 2}px"
  role="img"
  aria-label={name}
>
  {#if failed}
    {#if src}<img {src} alt="" width={size} height={size} />{:else}<span class="fallback"
        >{name.charAt(0).toUpperCase()}</span
      >{/if}
  {/if}
  <span class="scorpion-viewport">
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
  </span>
</span>

<style>
  .scorpion-avatar {
    position: relative;
    display: inline-block;
    flex-shrink: 0;
    overflow: visible;
  }
  .scorpion-viewport {
    position: absolute;
    inset: -11%;
    overflow: hidden;
    pointer-events: none;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  img,
  .fallback {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
  }
  .fallback {
    display: grid;
    place-items: center;
    background: #171b24;
    color: #d3d5da;
  }
</style>
