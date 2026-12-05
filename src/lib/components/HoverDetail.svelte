<script lang="ts">
  import type { Snippet } from 'svelte';
  import CircleHelp from '@lucide/svelte/icons/circle-help';

  /**
   * Un total suivi d'une icône « ? » qui ouvre son détail au survol, au clavier ou d'un toucher
   * (sur téléphone). Le détail flotte au-dessus de la page : un en-tête ou une liste qui coupe ce
   * qui dépasse ne le cache pas.
   */
  let {
    label,
    width = 13,
    testid,
    trigger,
    children,
  }: {
    /** Le nom du détail pour les lecteurs d'écran. */
    label: string;
    /** Largeur du détail, en rem. */
    width?: number;
    testid?: string;
    /** Le total, affiché tel quel devant l'icône. */
    trigger: Snippet;
    children: Snippet;
  } = $props();

  const panelId = $props.id();
  let open = $state(false);
  /** Ouvert d'un clic : il reste ouvert quand la souris s'en va, jusqu'au clic suivant. */
  let pinned = $state(false);
  let button = $state<HTMLButtonElement>();
  let panel = $state<HTMLElement>();
  let place = $state({ top: 0, left: 0 });
  let leaving: ReturnType<typeof setTimeout> | undefined;
  /**
   * Le détail vit dans `body` : une marche du podium, transformée au survol et qui coupe ce qui
   * dépasse, enfermerait sinon même un élément `fixed`.
   */
  function portal(node: HTMLElement) {
    document.body.append(node);
    return { destroy: () => node.remove() };
  }
  /** La largeur du détail en pixels : la racine grandit sur les grands écrans. */
  const panelWidth = () => width * parseFloat(getComputedStyle(document.documentElement).fontSize);

  function show() {
    clearTimeout(leaving);
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const size = panelWidth();
    // À droite du total s'il y a la place ; sinon dessous, sans sortir de l'écran.
    place =
      rect.right + size + 16 <= viewport
        ? { top: rect.top - 6, left: rect.right + 10 }
        : { top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, viewport - size - 8)) };
    open = true;
  }

  /**
   * Une fois dessiné, et chaque fois qu'il change de taille (un détail qui se déplie), le détail
   * remonte s'il dépasse du bas de l'écran.
   */
  function fit(node: HTMLElement) {
    const adjust = () => {
      if (!button) return;
      const height = node.offsetHeight;
      const bottom = document.documentElement.clientHeight - 8;
      const rect = button.getBoundingClientRect();
      const top = place.top + height <= bottom ? place.top : rect.top - height - 6;
      place = { ...place, top: top >= 8 ? top : Math.max(8, bottom - height) };
    };
    const observer = new ResizeObserver(adjust);
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }

  function hide() {
    open = false;
    pinned = false;
  }

  /** Un court délai laisse le temps de passer du total au détail sans qu'il se ferme. */
  function leave() {
    if (pinned) return;
    leaving = setTimeout(hide, 150);
  }

  function toggle(event: MouseEvent) {
    // Dans une ligne cliquable, le total ouvre son détail sans suivre le lien.
    event.preventDefault();
    event.stopPropagation();
    if (pinned) return hide();
    show();
    pinned = true;
  }
</script>

<svelte:window
  onpointerdown={(event) => {
    if (!open) return;
    const target = event.target as Node;
    if (panel?.contains(target) || button?.contains(target)) return;
    hide();
  }}
  onkeydown={(event) => {
    if (event.key === 'Escape' && open) {
      hide();
      button?.focus();
    }
  }}
  onscrollcapture={(event) => {
    // Seul un défilement qui déplace le total le ferme : le carrousel de l'accueil ou le rail du
    // direct, qui défilent seuls, le fermaient sinon au bout de quelques secondes.
    const scrolled = event.target;
    if (!open || !button) return;
    if (scrolled === document || (scrolled instanceof Node && scrolled.contains(button))) hide();
  }}
  onresize={() => open && hide()}
/>

<span class="detail-total" data-testid={testid}>
  {@render trigger()}
  <button
    bind:this={button}
    type="button"
    class="detail-help"
    aria-label={label}
    aria-expanded={open}
    aria-controls={panelId}
    onclick={toggle}
    onpointerenter={(event) => event.pointerType === 'mouse' && show()}
    onpointerleave={(event) => event.pointerType === 'mouse' && leave()}
    onfocus={show}
    onblur={(event) => {
      if (!panel?.contains(event.relatedTarget as Node)) leave();
    }}
  >
    <CircleHelp size={14} aria-hidden="true" />
  </button>
</span>

{#if open}
  <div
    bind:this={panel}
    use:portal
    use:fit
    id={panelId}
    class="detail-panel"
    style:top="{place.top}px"
    style:left="{place.left}px"
    style:width="{width}rem"
    role="group"
    aria-label={label}
    onpointerenter={() => clearTimeout(leaving)}
    onpointerleave={(event) => event.pointerType === 'mouse' && leave()}
    onfocusout={(event) => {
      if (!panel?.contains(event.relatedTarget as Node) && event.relatedTarget !== button) leave();
    }}
  >
    {@render children()}
  </div>
{/if}

<style>
  .detail-total {
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
  }
  /* Une zone de clic plus large que l'icône, pour le doigt. */
  .detail-help {
    display: inline-grid;
    place-items: center;
    margin: -0.375rem;
    padding: 0.375rem;
    border-radius: 9999px;
    color: var(--color-muted);
    cursor: help;
    transition: color 0.15s;
  }
  .detail-help:hover,
  .detail-help:focus-visible,
  .detail-help[aria-expanded='true'] {
    color: var(--color-ink);
  }
  .detail-panel {
    position: fixed;
    z-index: 50;
    border-radius: 0.5rem;
    border: 1px solid var(--color-line);
    background: var(--color-surface);
    padding: 0.375rem;
    box-shadow: 0 10px 28px rgb(0 0 0 / 0.45);
    text-align: left;
  }
</style>
