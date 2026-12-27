<script lang="ts">
  import { onMount } from 'svelte';
  import { formatNumber } from '#lib/labels';

  /** Un nombre qui défile jusqu'à sa valeur quand il arrive à l'écran, puis à chaque changement. */
  let { value }: { value: number } = $props();

  const DURATION = 900;
  /** La valeur en cours de défilement ; au repos, le vrai nombre s'affiche. */
  let rolling = $state<number | null>(null);
  let node = $state<HTMLElement>();
  let frame = 0;
  /** Le dernier nombre montré : un changement repart de lui. Vide tant qu'on ne l'a pas vu. */
  let last: number | null = null;

  function roll(from: number, to: number) {
    cancelAnimationFrame(frame);
    last = to;
    if (from === to) {
      rolling = null;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / DURATION));
      rolling = progress < 1 ? Math.round(from + (to - from) * (1 - (1 - progress) ** 3)) : null;
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  onMount(() => {
    if (
      !node ||
      typeof IntersectionObserver === 'undefined' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    // À l'ouverture du site, le nombre est déjà lisible à l'écran : le remettre à zéro ferait
    // clignoter la page. Il ne défile alors que s'il faut descendre pour le voir.
    let shown = document.documentElement.dataset.ready !== 'true';
    if (!shown) rolling = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        if (shown) last = value;
        else roll(0, value);
      }
      shown = false;
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  });

  $effect(() => {
    if (last !== null && value !== last) roll(last, value);
  });
</script>

<!-- Le vrai nombre garde la place : la case ne bouge pas pendant que les chiffres défilent. -->
<span
  bind:this={node}
  class="count-up"
  data-rolling={rolling === null ? undefined : formatNumber(rolling)}
  ><span>{formatNumber(value)}</span></span
>
