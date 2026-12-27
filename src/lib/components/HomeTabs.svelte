<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Tab {
    id: string;
    label: string;
    panel: Snippet;
  }
  /** Plusieurs rangées sous un même titre : une seule s'affiche, les autres sont à un clic. */
  let { id, title, tabs }: { id: string; title: string; tabs: Tab[] } = $props();
  let chosen = $state<string | null>(null);
  const current = $derived(tabs.find((tab) => tab.id === chosen) ?? tabs[0]);

  function move(event: KeyboardEvent, index: number) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    chosen = next.id;
    document.getElementById(`${id}-${next.id}`)?.focus();
  }
</script>

{#if current}
  <section class="home-frame home-tabs" aria-labelledby={id}>
    <div class="flex flex-wrap items-center gap-x-8 gap-y-3">
      <h2 {id} class="home-title">{title}</h2>
      {#if tabs.length > 1}
        <div class="home-tablist" role="tablist" aria-labelledby={id}>
          {#each tabs as tab, index (tab.id)}
            <button
              type="button"
              role="tab"
              id="{id}-{tab.id}"
              aria-selected={tab === current}
              aria-controls="{id}-rangee"
              tabindex={tab === current ? 0 : -1}
              onclick={() => (chosen = tab.id)}
              onkeydown={(event) => move(event, index)}>{tab.label}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    {#key current.id}
      <div id="{id}-rangee" role="tabpanel" aria-labelledby="{id}-{current.id}" class="home-row">
        {@render current.panel()}
      </div>
    {/key}
  </section>
{/if}
