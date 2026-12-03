<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';

  /** À placer à côté du rail, dans un conteneur relatif qui ne défile pas. */
  let { rail }: { rail: HTMLUListElement | null } = $props();

  function scroll(direction: number) {
    if (!rail) return;
    const step = rail.clientWidth || 320;
    rail.scrollBy({
      left: direction * step,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
</script>

<button
  type="button"
  class="carousel-arrow left-2 z-10"
  aria-label={m.rail_previous()}
  onclick={() => scroll(-1)}
>
  <ChevronLeft size={18} aria-hidden="true" />
</button>
<button
  type="button"
  class="carousel-arrow right-2 z-10"
  aria-label={m.rail_next()}
  onclick={() => scroll(1)}
>
  <ChevronRight size={18} aria-hidden="true" />
</button>
