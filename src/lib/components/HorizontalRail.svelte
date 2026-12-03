<script lang="ts">
  import type { Snippet } from 'svelte';
  import { dragScroll } from '#lib/actions/drag-scroll';
  import CarouselArrows from './CarouselArrows.svelte';

  let {
    children,
    labelledby,
    class: trackClass = '',
    live,
  }: {
    children: Snippet;
    labelledby: string;
    class?: string;
    live?: 'polite';
  } = $props();

  const id = $props.id();
  let rail = $state<HTMLUListElement>();
  let overflow = $state(false);
  let atStart = $state(true);
  let atEnd = $state(true);

  $effect(() => {
    const node = rail;
    if (!node) return;
    let frame = 0;
    const measure = () => {
      const max = node.scrollWidth - node.clientWidth;
      overflow = max > 1;
      atStart = node.scrollLeft <= 1;
      atEnd = node.scrollLeft >= max - 1;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    const observeItems = () => {
      resize.disconnect();
      resize.observe(node);
      for (const item of node.children) resize.observe(item);
      schedule();
    };
    const changes = new MutationObserver(() => {
      // L'ancrage natif garde l'ancienne première carte à l'écran quand le direct
      // en insère devant. Au début du rail, on veut au contraire voir les arrivées.
      // Plus loin dans la liste, conserver l'ancrage du navigateur.
      if (atStart) node.scrollTo({ left: 0, behavior: 'instant' });
      observeItems();
    });
    changes.observe(node, { childList: true });
    node.addEventListener('scroll', measure, { passive: true });
    observeItems();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      changes.disconnect();
      node.removeEventListener('scroll', measure);
    };
  });

  function scroll(direction: -1 | 1) {
    if (!rail) return;
    const current = rail.scrollLeft;
    const edge = rail.getBoundingClientRect().left;
    const destination = current + direction * rail.clientWidth;
    // Repartir au début d'une carte, en gardant autant de cartes entières que possible.
    const positions = Array.from(
      rail.children,
      (item) => item.getBoundingClientRect().left - edge + current,
    );
    const target =
      direction === 1
        ? positions.filter((x) => x > current + 1 && x <= destination + 1).at(-1)
        : positions.find((x) => x >= destination - 1 && x < current - 1);
    rail.scrollTo({
      left: Math.max(0, Math.min(target ?? destination, rail.scrollWidth - rail.clientWidth)),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
</script>

<div class="scroll-rail" data-overflow={overflow}>
  <ul
    {id}
    class="live-rail {trackClass}"
    aria-labelledby={labelledby}
    aria-live={live}
    bind:this={rail}
    use:dragScroll
  >
    {@render children()}
  </ul>
  {#if overflow}
    <CarouselArrows
      controls={id}
      previous={() => scroll(-1)}
      next={() => scroll(1)}
      previousDisabled={atStart}
      nextDisabled={atEnd}
    />
  {/if}
</div>
