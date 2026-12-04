<script lang="ts" generics="T">
  import { onMount, type Snippet } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import { m } from '#lib/paraglide/messages';

  /**
   * Un panneau de personnalisation : à droite de l'écran sur ordinateur, en bas sur téléphone.
   * Son contenu se lit à l'ouverture (`source`), puis après chaque choix (`reload`). Il reste
   * non modal, sans voile : la page change derrière lui à chaque choix, et les avis et succès
   * qui en découlent restent lisibles et cliquables.
   */
  let {
    title,
    source,
    onclose,
    children,
  }: {
    title: string;
    source: string;
    onclose: () => void;
    children: Snippet<[T, (query?: Record<string, string>) => Promise<void>]>;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let data = $state<T | null>(null);
  let failed = $state(false);
  let request: AbortController | undefined;
  const id = `panel-${Math.random().toString(36).slice(2, 8)}`;

  async function reload(query: Record<string, string> = {}) {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    const url = new URL(source, location.href);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`Réponse ${response.status}`);
      data = (await response.json()) as T;
      failed = false;
    } catch {
      if (!signal.aborted) failed = true;
    }
  }

  onMount(() => {
    // Le focus entre dans le panneau, puis revient à l'élément qui l'a ouvert.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.show();
    // Chaque panneau est recréé à l'ouverture : sa source ne change pas ensuite.
    void reload();
    dialog?.querySelector<HTMLElement>('.side-panel-close')?.focus();
    return () => {
      request?.abort();
      dialog?.close();
      if (opener?.isConnected) opener.focus();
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

<dialog bind:this={dialog} class="side-panel" aria-labelledby={id} {onclose}>
  <header class="side-panel-head">
    <h2 {id} class="text-lg">{title}</h2>
    <button
      type="button"
      class="side-panel-close"
      aria-label={m.panel_close()}
      onclick={() => dialog?.close()}
    >
      <X size={18} aria-hidden="true" />
    </button>
  </header>
  <div class="side-panel-body">
    {#if data}
      {@render children(data, reload)}
    {:else if failed}
      <div class="space-y-3 p-1 text-sm">
        <p class="text-muted">{m.panel_failed()}</p>
        <button type="button" class="btn" onclick={() => reload()}>{m.retry()}</button>
      </div>
    {:else}
      <p class="p-1 text-sm text-muted" aria-live="polite">{m.loading()}</p>
    {/if}
  </div>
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
  /* Sur téléphone, le panneau monte du bas de l'écran et laisse voir le haut de la page. */
  @media (max-width: 639px) {
    .side-panel {
      inset: auto 0 0 0;
      height: auto;
      max-height: 88vh;
      max-height: 88dvh;
      width: 100vw;
      max-width: 100vw;
      border-left: 0;
      border-top: 1px solid var(--color-line);
      border-radius: 1rem 1rem 0 0;
    }
    .side-panel[open] {
      animation-name: side-panel-up;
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
