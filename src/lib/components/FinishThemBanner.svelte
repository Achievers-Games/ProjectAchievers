<script lang="ts">
  import { ARENA_BANNER, createArenaBanner } from '#lib/season-banners/finish-them-arena.js';
  let canvas: HTMLCanvasElement | undefined = $state();
  let ready = $state(false);

  $effect(() => {
    const target = canvas;
    if (!target) return;
    let disposed = false,
      request = 0,
      visible = true,
      started: number | null = null,
      last = -Infinity;
    let renderer: Awaited<ReturnType<typeof createArenaBanner>> | null = null;
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    // The artwork lets clicks through. Listen on its visible container instead.
    const host = target.closest('[data-banner-replay]') ?? target.parentElement?.parentElement;
    const replay = (event: Event) => {
      if ((event as PointerEvent).pointerType === 'touch' || media.matches || !renderer) return;
      started = performance.now();
      last = -Infinity;
      renderer.render(0, 'intro');
    };
    host?.addEventListener('pointerenter', replay);
    const resize = new ResizeObserver(() => {
      const rect = target.getBoundingClientRect(),
        dpr = Math.min(devicePixelRatio || 1, 2);
      target.width = Math.max(1, Math.round(rect.width * dpr));
      target.height = Math.max(1, Math.round(rect.height * dpr));
      renderer?.render(
        media.matches ? 0 : started === null ? 0 : (performance.now() - started) / 1000,
        media.matches ? 'idle' : 'auto',
      );
    });
    resize.observe(target);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    observer.observe(target);
    const tick = (now: number) => {
      if (disposed || !renderer) return;
      if (visible && !document.hidden && now - last > 1000 / 30) {
        started ??= now;
        renderer.render(
          media.matches ? 0 : (now - started) / 1000,
          media.matches ? 'idle' : 'auto',
        );
        last = media.matches ? Infinity : now;
      }
      request = requestAnimationFrame(tick);
    };
    const preference = () => {
      last = -Infinity;
    };
    media.addEventListener('change', preference);
    void createArenaBanner(target)
      .then((result) => {
        if (disposed) {
          result.dispose();
          return;
        }
        renderer = result;
        result.render(0, media.matches ? 'idle' : 'intro');
        ready = true;
        request = requestAnimationFrame(tick);
      })
      .catch(() => {
        ready = false;
      });
    return () => {
      disposed = true;
      cancelAnimationFrame(request);
      resize.disconnect();
      observer.disconnect();
      host?.removeEventListener('pointerenter', replay);
      media.removeEventListener('change', preference);
      renderer?.dispose();
    };
  });
</script>

<div
  class="arena-art"
  aria-hidden="true"
  style:background-image="url('{ARENA_BANNER.assets}/background.webp')"
>
  <canvas bind:this={canvas} class:ready></canvas>
</div>

<style>
  .arena-art {
    position: absolute;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
    background-size: cover;
    background-position: 76% 50%;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0;
  }
  canvas.ready {
    opacity: 1;
  }
  .arena-art::after {
    content: '';
    position: absolute;
    inset: 0;
    background:
      linear-gradient(0deg, rgba(7, 8, 15, 0.82), rgba(7, 8, 15, 0.04) 76%),
      linear-gradient(90deg, rgba(7, 8, 15, 0.62), rgba(7, 8, 15, 0.28) 40%, transparent 75%);
  }
</style>
