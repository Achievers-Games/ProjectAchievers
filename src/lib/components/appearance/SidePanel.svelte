<script lang="ts" generics="T">
  import { onMount, type Snippet } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import { m } from '#lib/paraglide/messages';

  /**
   * Le panneau de personnalisation : à droite de l'écran sur ordinateur, en bas sur téléphone.
   * Il reste ouvert d'un élément à l'autre : seuls son titre et son contenu changent. Ce qu'il
   * propose se lit une fois par élément (`cache`) ; les choix, eux, restent dans la page jusqu'à
   * la validation. Non modal et sans voile : la page change derrière lui à chaque essai.
   */
  let {
    title,
    view,
    source,
    cache,
    onclose,
    children,
    tabs,
    footer,
  }: {
    title: string;
    /** L'onglet affiché : en changer remonte le contenu en haut. */
    view: string;
    source: string;
    /** Ce qui a déjà été lu pendant cette session de personnalisation, par adresse. */
    cache: Map<string, T>;
    onclose: () => void;
    children: Snippet<[T, (query?: Record<string, string>) => Promise<void>]>;
    /** Les onglets, sous le titre : un clic sur la page en change aussi. */
    tabs?: Snippet;
    /** Les boutons Valider et Réinitialiser, au pied du panneau sur téléphone. */
    footer?: Snippet;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let body = $state<HTMLDivElement>();
  $effect(() => {
    void view;
    body?.scrollTo({ top: 0 });
  });
  /** Le contenu reste lié à son adresse : un autre élément n'affiche jamais celui d'avant. */
  let loaded = $state<{ source: string; value: T } | null>(null);
  let failed = $state(false);
  let request: AbortController | undefined;

  async function reload(query: Record<string, string> = {}) {
    const from = source;
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    const url = new URL(from, location.href);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`Réponse ${response.status}`);
      const value = (await response.json()) as T;
      cache.set(from, value);
      loaded = { source: from, value };
      failed = false;
    } catch {
      if (!signal.aborted) failed = true;
    }
  }

  // Un autre élément : son contenu déjà lu revient aussitôt, sinon il se lit maintenant.
  $effect(() => {
    const from = source;
    failed = false;
    const known = cache.get(from);
    if (known) loaded = { source: from, value: known };
    else void reload();
  });

  onMount(() => {
    dialog?.show();
    return () => {
      request?.abort();
      dialog?.close();
    };
  });

  /** Un panneau non modal ne se ferme pas tout seul à la touche Échap. */
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape' && dialog?.open) {
      event.preventDefault();
      dialog.close();
    }
  }
</script>

<svelte:window onkeydown={escape} />

<!-- Le nom suit le titre : un panneau réutilisé d’un élément à l’autre garde un nom juste. -->
<dialog bind:this={dialog} class="side-panel" aria-label={title} {onclose}>
  <header class="side-panel-head">
    <h2 class="text-lg">{title}</h2>
    <button
      type="button"
      class="side-panel-close"
      aria-label={m.panel_close()}
      onclick={() => dialog?.close()}
    >
      <X size={18} aria-hidden="true" />
    </button>
  </header>
  {#if tabs}<div class="side-panel-tabs">{@render tabs()}</div>{/if}
  <div class="side-panel-body" bind:this={body}>
    {#if loaded && loaded.source === source}
      {@render children(loaded.value, reload)}
    {:else if failed}
      <div class="space-y-3 p-1 text-sm">
        <p class="text-muted">{m.panel_failed()}</p>
        <button type="button" class="btn" onclick={() => reload()}>{m.retry()}</button>
      </div>
    {:else}
      <p class="p-1 text-sm text-muted" aria-live="polite">{m.loading()}</p>
    {/if}
  </div>
  {#if footer}<div class="side-panel-foot">{@render footer()}</div>{/if}
</dialog>

<style>
  .side-panel {
    position: fixed;
    inset: 0 0 0 auto;
    z-index: 45;
    margin: 0;
    height: 100vh;
    height: 100dvh;
    max-height: none;
    width: min(30rem, 100vw);
    border: 0;
    border-left: 1px solid var(--color-line);
    padding: 0;
    background: var(--color-surface);
    color: var(--color-ink);
    box-shadow: -20px 0 60px rgb(0 0 0 / 0.35);
  }
  .side-panel[open] {
    display: flex;
    flex-direction: column;
    animation: side-panel-in 0.22s ease-out;
  }
  .side-panel-head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    border-bottom: 1px solid var(--color-line);
    padding: 1rem 1.25rem;
  }
  .side-panel-close {
    display: grid;
    place-items: center;
    height: 2.25rem;
    width: 2.25rem;
    border-radius: 999px;
    color: var(--color-muted);
  }
  .side-panel-close:hover {
    background: var(--color-raised);
    color: var(--color-ink);
  }
  .side-panel-foot {
    display: none;
  }
  .side-panel-tabs {
    flex-shrink: 0;
    border-bottom: 1px solid var(--color-line);
    padding: 0.75rem 1.25rem;
  }
  .side-panel-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 1.25rem;
  }
  @keyframes side-panel-in {
    from {
      transform: translateX(100%);
    }
  }
  /* Sur téléphone, le panneau monte du bas de l'écran et laisse voir la moitié haute de la page. */
  @media (max-width: 639px) {
    .side-panel {
      inset: auto 0 0 0;
      height: auto;
      /* La moitié basse seulement : la page reste visible au-dessus pendant les essais. */
      max-height: 50vh;
      max-height: 50dvh;
      width: 100vw;
      max-width: 100vw;
      border-left: 0;
      border-top: 1px solid var(--color-line);
      border-radius: 1rem 1rem 0 0;
    }
    .side-panel[open] {
      animation-name: side-panel-up;
    }
    .side-panel-tabs {
      padding: 0.5rem 1rem;
    }
    .side-panel-foot {
      display: block;
      flex-shrink: 0;
      border-top: 1px solid var(--color-line);
      padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom));
    }
  }
  @keyframes side-panel-up {
    from {
      transform: translateY(100%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .side-panel[open] {
      animation: none;
    }
  }
</style>
