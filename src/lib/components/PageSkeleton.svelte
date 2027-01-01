<script lang="ts" module>
  /** Ce que l'on sait déjà de la page demandée, avant la réponse du serveur. */
  export interface PagePreview {
    route: string;
    /** La carte cliquée : son nom et son image s'affichent tout de suite sur la fiche du jeu. */
    title: string | null;
    image: string | null;
  }

  export function previewOf(route: string, target: EventTarget | null): PagePreview {
    const card = target instanceof Element ? target.closest('a.game-card, a.framed-card') : null;
    return {
      route,
      title: card?.querySelector('h3')?.textContent?.trim() || null,
      image: card?.querySelector('img')?.currentSrc || null,
    };
  }
</script>

<script lang="ts">
  /** Le cadre de la page demandée, posé par-dessus l'ancienne le temps que son contenu arrive. */
  let { page }: { page: PagePreview } = $props();
  const GRIDS = ['/', '/jeux', '/boosters', '/boosters/collection', '/clans', '/guides'];
</script>

<div
  class="page-skeleton fixed inset-x-0 bottom-0 top-14 z-20 overflow-hidden bg-bg"
  data-testid="page-skeleton"
  aria-hidden="true"
>
  <div class="mx-auto max-w-6xl space-y-6 px-4 pt-6">
    {#if page.route === '/jeux/[slug]'}
      <div class="flex flex-col gap-4 sm:flex-row">
        {#if page.image}
          <img src={page.image} alt="" class="w-full shrink-0 self-start rounded-md sm:w-72" />
        {:else}
          <div class="bone aspect-[460/215] w-full shrink-0 self-start sm:w-72"></div>
        {/if}
        <div class="min-w-0 flex-1 space-y-3">
          {#if page.title}
            <p class="page-skeleton-title">{page.title}</p>
          {:else}
            <div class="bone h-8 w-2/3"></div>
          {/if}
          <div class="bone h-4 w-1/2"></div>
          <div class="bone h-4 w-1/3"></div>
        </div>
      </div>
      {@render rows()}
    {:else if page.route === '/u/[handle]'}
      <div class="bone flex min-h-56 items-end gap-4 p-6">
        <div class="bone size-28 rounded-full!"></div>
        <div class="flex-1 space-y-3 pb-3">
          <div class="bone h-7 w-48"></div>
          <div class="bone h-4 w-64 max-w-full"></div>
        </div>
      </div>
      <div class="bone h-20"></div>
      {@render tiles()}
    {:else if GRIDS.includes(page.route)}
      <div class="bone h-8 w-56"></div>
      <div class="bone h-10"></div>
      {@render tiles()}
    {:else}
      <div class="bone h-8 w-56"></div>
      {@render rows()}
    {/if}
  </div>
</div>

{#snippet tiles()}
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {#each { length: 12 }, index (index)}<div class="bone h-52"></div>{/each}
  </div>
{/snippet}

{#snippet rows()}
  <div class="space-y-3">
    {#each { length: 10 }, index (index)}<div class="bone h-16"></div>{/each}
  </div>
{/snippet}
