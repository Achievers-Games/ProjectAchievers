<script lang="ts">
  /**
   * Le projecteur du mode personnalisation : toute la page s'assombrit sauf les éléments donnés,
   * cernés d'un trait. D'ordinaire un seul, celui qu'on survole ou que l'onglet ouvert change ;
   * sur un écran tactile sans onglet ouvert, tous les éléments modifiables, pour montrer ce qui
   * se change. Un masque fixe qui laisse passer les clics : la page reste utilisable.
   */
  let { zones }: { zones: string[] } = $props();

  type Hole = { key: string; x: number; y: number; width: number; height: number; radius: number };
  const maskId = $props.id();
  let holes = $state<Hole[]>([]);
  /** Sans élément, les fenêtres restent où elles étaient et s'effacent en fondu : passer d'un
   * bloc à l'autre ne fait pas clignoter la page. */
  let shown = $state(false);

  /** L'arrondi de l'élément, borné à sa demi-taille : un cercle reste un cercle. */
  function cornerRadius(zone: Element, width: number, height: number) {
    const value = getComputedStyle(zone).borderTopLeftRadius;
    const amount = parseFloat(value) || 0;
    const px = value.endsWith('%') ? (amount / 100) * width : amount;
    return Math.min(px, width / 2, height / 2);
  }

  $effect(() => {
    const wanted = [...zones];
    if (wanted.length === 0) {
      shown = false;
      return;
    }
    let frame = 0;
    // Un simple registre de ce que l'observateur suit déjà : rien ne s'affiche d'après lui.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const observed = new Set<Element>();
    const observer = new ResizeObserver(() => schedule());
    function measure() {
      frame = 0;
      const found: Hole[] = [];
      for (const key of wanted) {
        const zone = document.querySelector(`[data-edit="${key}"]:not(.sr-only)`);
        if (!zone) continue;
        if (!observed.has(zone)) {
          observer.observe(zone);
          observed.add(zone);
        }
        const box = zone.getBoundingClientRect();
        const radius = cornerRadius(zone, box.width, box.height);
        found.push({ key, x: box.left, y: box.top, width: box.width, height: box.height, radius });
      }
      if (found.length) holes = found;
      shown = found.length > 0;
    }
    function schedule() {
      frame ||= requestAnimationFrame(measure);
    }
    measure();
    // Les éléments bougent avec le défilement, le panneau qui s'ouvre ou l'aperçu qui change.
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true });
    addEventListener('scroll', schedule, { passive: true, capture: true });
    addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      removeEventListener('scroll', schedule, { capture: true });
      removeEventListener('resize', schedule);
    };
  });
</script>

{#if holes.length}
  <svg class="edit-spotlight" data-shown={shown ? '' : undefined} aria-hidden="true">
    <defs>
      <mask id={maskId}>
        <rect width="100%" height="100%" fill="white" />
        {#each holes as hole (hole.key)}
          <rect
            x={hole.x}
            y={hole.y}
            width={hole.width}
            height={hole.height}
            rx={hole.radius}
            fill="black"
          />
        {/each}
      </mask>
    </defs>
    <rect class="edit-spotlight-shade" width="100%" height="100%" mask="url(#{maskId})" />
    {#each holes as hole (hole.key)}
      <rect
        class="edit-spotlight-ring"
        x={hole.x - 1}
        y={hole.y - 1}
        width={hole.width + 2}
        height={hole.height + 2}
        rx={hole.radius ? hole.radius + 1 : 0}
      />
    {/each}
  </svg>
{/if}

<style>
  .edit-spotlight {
    position: fixed;
    inset: 0;
    z-index: 35;
    width: 100%;
    height: 100%;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.2s;
  }
  .edit-spotlight[data-shown] {
    opacity: 1;
  }
  .edit-spotlight-shade {
    fill: rgb(2 6 23 / 0.68);
  }
  .edit-spotlight-ring {
    fill: none;
    stroke: rgb(147 197 253 / 0.9);
    stroke-width: 2;
  }
  @media (prefers-reduced-motion: reduce) {
    .edit-spotlight {
      transition: none;
    }
  }
</style>
