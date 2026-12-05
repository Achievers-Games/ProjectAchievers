<script lang="ts">
  /**
   * Le projecteur du mode personnalisation : toute la page s'assombrit sauf l'élément que
   * l'onglet ouvert change. Une fenêtre fixe posée sur l'élément, dont l'ombre couvre le reste ;
   * elle laisse passer les clics, la page reste utilisable.
   */
  let { which }: { which: string | null } = $props();

  let rect = $state<{ top: number; left: number; width: number; height: number } | null>(null);
  let radius = $state('0');
  /** Sans élément, la fenêtre reste où elle était et s'efface en fondu : passer d'un bloc à
   * l'autre ne fait pas clignoter la page. */
  let shown = $state(false);

  $effect(() => {
    if (!which) {
      shown = false;
      return;
    }
    const target = which;
    let frame = 0;
    let observed: Element | null = null;
    const observer = new ResizeObserver(() => schedule());
    function measure() {
      frame = 0;
      const zone = document.querySelector(`[data-edit="${target}"]:not(.sr-only)`);
      if (zone !== observed) {
        if (observed) observer.unobserve(observed);
        if (zone) observer.observe(zone);
        observed = zone;
      }
      if (!zone) {
        shown = false;
        return;
      }
      const box = zone.getBoundingClientRect();
      rect = { top: box.top, left: box.left, width: box.width, height: box.height };
      radius = getComputedStyle(zone).borderRadius;
      shown = true;
    }
    function schedule() {
      frame ||= requestAnimationFrame(measure);
    }
    measure();
    // L'élément bouge avec le défilement, le panneau qui s'ouvre ou l'aperçu qui change.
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

{#if rect}
  <div
    class="edit-spotlight"
    data-shown={shown ? '' : undefined}
    style:top="{rect.top}px"
    style:left="{rect.left}px"
    style:width="{rect.width}px"
    style:height="{rect.height}px"
    style:border-radius={radius}
    aria-hidden="true"
  ></div>
{/if}

<style>
  .edit-spotlight {
    position: fixed;
    z-index: 35;
    pointer-events: none;
    box-shadow:
      0 0 0 2px rgb(147 197 253 / 0.9),
      0 0 0 200vmax rgb(2 6 23 / 0.68);
    opacity: 0;
    transition: opacity 0.2s;
  }
  .edit-spotlight[data-shown] {
    opacity: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    .edit-spotlight {
      transition: none;
    }
  }
</style>
