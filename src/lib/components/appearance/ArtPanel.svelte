<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import Check from '@lucide/svelte/icons/check';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import Ban from '@lucide/svelte/icons/ban';
  import { m } from '#lib/paraglide/messages';
  import FinishThemBanner from '#lib/components/FinishThemBanner.svelte';
  import { SEASON_BANNER_REWARD } from '#lib/season';
  import { sameArt, type ArtChoice } from '#lib/appearance-draft';
  import type { AppearanceGame, AppearanceTarget } from '#lib/server/appearance-games';

  /** Ce qu'un panneau de bannière ou de fond reçoit, pour un joueur comme pour un clan. */
  interface ArtData {
    chosen: string | null;
    q: string;
    games: AppearanceGame[];
    pages: number;
    /** Le joueur seulement : auto, Steam, aucune, un jeu ou une récompense. */
    mode?: 'auto' | 'steam' | 'game' | 'off' | 'reward';
    steam?: { url: string | null; motion: string | null } | null;
    rewards?: string[];
  }

  let {
    target,
    data,
    source,
    reload,
    clan = false,
    value,
    onpick,
  }: {
    target: AppearanceTarget;
    data: ArtData;
    /** L'adresse du panneau, pour lire les pages suivantes de la grille. */
    source: string;
    reload: (query?: Record<string, string>) => Promise<void>;
    clan?: boolean;
    /** Le choix en cours d'essai, s'il y en a un ; sinon celui enregistré. */
    value: ArtChoice | undefined;
    onpick: (choice: ArtChoice) => void;
  } = $props();

  const isBanner = $derived(target === 'banniere');
  /** Le réglage enregistré, ramené à un choix d'image pour le comparer aux tuiles. */
  const saved = $derived.by((): ArtChoice => {
    const mode = clan ? (data.chosen ? 'game' : 'off') : (data.mode ?? 'auto');
    if (mode === 'game') return { kind: 'game', id: data.chosen ?? '', name: '', image: '' };
    if (mode === 'steam') return { kind: 'steam', url: data.steam?.url ?? '', motion: null };
    return { kind: mode };
  });
  const current = $derived(value ?? saved);
  const is = (choice: ArtChoice) => sameArt(current, choice);

  let extra = $state<AppearanceGame[]>([]);
  let loaded = $state(1);
  let loading = $state(false);
  let failed = $state(false);
  /** La recherche tapée, remise à celle de la page reçue à chaque nouvelle lecture. */
  let query = $derived(data.q);
  /** Les images qui n'ont pas pu se charger : leur jeu quitte la grille plutôt que d'y laisser un trou. */
  const broken = new SvelteSet<string>();

  // Une nouvelle première page (recherche ou choix) repart de zéro.
  $effect(() => {
    void data;
    extra = [];
    loaded = 1;
    failed = false;
  });

  const games = $derived(
    [...new Map([...data.games, ...extra].map((game) => [game.id, game])).values()].filter(
      (game) => !broken.has(game.image),
    ),
  );
  const hasMore = $derived(loaded < data.pages);

  async function loadMore() {
    if (loading || !hasMore) return;
    loading = true;
    failed = false;
    try {
      const url = new URL(source, location.href);
      url.searchParams.set('q', data.q);
      url.searchParams.set('page', String(loaded + 1));
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Réponse ${response.status}`);
      extra = [...extra, ...((await response.json()) as { games: AppearanceGame[] }).games];
      loaded += 1;
    } catch {
      failed = true;
    }
    loading = false;
  }

  function whenNear(element: HTMLElement) {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void loadMore();
      },
      { rootMargin: '400px' },
    );
    observer.observe(element);
    return { destroy: () => observer.disconnect() };
  }

  /**
   * Une seule écoute attrape l'erreur de chaque image : une action sur l'`<img>` ferait écrire
   * à Svelte un `onerror` en ligne, que la CSP bloque.
   */
  function brokenTile(event: Event) {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.dataset.image) broken.add(image.dataset.image);
  }

  function search(event: SubmitEvent) {
    event.preventDefault();
    void reload({ q: query.trim() });
  }
</script>

<div class="space-y-6">
  {#if isBanner && data.rewards?.includes(SEASON_BANNER_REWARD)}
    <div>
      <button
        type="button"
        class="pick !items-stretch !p-2"
        aria-pressed={is({ kind: 'reward' })}
        onclick={() => onpick({ kind: 'reward' })}
      >
        <span class="relative isolate block aspect-[3/1] overflow-hidden rounded-md">
          <FinishThemBanner />
        </span>
        {m.season_banner_name()}
        {#if is({ kind: 'reward' })}<span class="pick-check" aria-hidden="true"
            ><Check size={12} /></span
          >{/if}
      </button>
    </div>
  {/if}

  <section class="space-y-3" aria-labelledby="panel-source">
    <h3 id="panel-source" class="label">{m.appearance_source()}</h3>
    <div class="pick-grid">
      {#if !clan}
        <button
          type="button"
          class="pick"
          aria-pressed={is({ kind: 'auto' })}
          onclick={() => onpick({ kind: 'auto' })}
        >
          <Sparkles size={20} aria-hidden="true" />
          {m.appearance_auto()}
          <span class="font-normal text-muted">{m.appearance_auto_desc()}</span>
          {#if is({ kind: 'auto' })}<span class="pick-check" aria-hidden="true"
              ><Check size={12} /></span
            >{/if}
        </button>
        {#if data.steam}
          {@const steam = data.steam}
          <button
            type="button"
            class="pick"
            aria-pressed={current.kind === 'steam'}
            disabled={!steam.url}
            onclick={() =>
              steam.url && onpick({ kind: 'steam', url: steam.url, motion: steam.motion })}
          >
            <span
              class="block h-10 w-16 rounded bg-raised bg-cover bg-center"
              style:background-image={data.steam.url
                ? `url("${encodeURI(data.steam.url)}")`
                : undefined}
            ></span>
            {m.appearance_steam()}
            <span class="font-normal text-muted">
              {data.steam.url ? m.appearance_steam_desc() : m.background_steam_none()}
            </span>
            {#if current.kind === 'steam'}<span class="pick-check" aria-hidden="true"
                ><Check size={12} /></span
              >{/if}
          </button>
        {/if}
      {/if}
      <button
        type="button"
        class="pick"
        aria-pressed={is({ kind: 'off' })}
        onclick={() => onpick({ kind: 'off' })}
      >
        <Ban size={20} aria-hidden="true" />
        {isBanner ? m.banner_off() : m.background_off()}
        <span class="font-normal text-muted">
          {clan ? m.clan_banner_off_desc() : m.appearance_none_desc()}
        </span>
        {#if is({ kind: 'off' })}<span class="pick-check" aria-hidden="true"
            ><Check size={12} /></span
          >{/if}
      </button>
    </div>
  </section>

  <section class="space-y-3" aria-labelledby="panel-games">
    <h3 id="panel-games" class="label">
      {clan ? m.appearance_clan_game() : m.appearance_game()}
    </h3>
    <form class="flex gap-2" role="search" onsubmit={search}>
      <input
        type="search"
        bind:value={query}
        aria-label={m.showcase_search()}
        placeholder={m.showcase_search()}
        class="input min-w-0 flex-1"
      />
      <button class="btn">{m.search_short()}</button>
    </form>
    {#if games.length}
      <ul class="grid grid-cols-2 gap-2" onerrorcapture={brokenTile}>
        {#each games as game (game.id)}
          {@const chosen = current.kind === 'game' && current.id === game.id}
          <li>
            <button
              type="button"
              class="pick !gap-1 !p-1.5"
              aria-pressed={chosen}
              onclick={() =>
                onpick({ kind: 'game', id: game.id, name: game.name, image: game.image })}
              aria-label={isBanner
                ? m.banner_choose({ game: game.name })
                : m.background_choose({ game: game.name })}
            >
              {#key game.image}
                <img
                  src={game.image}
                  data-image={game.image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  class="aspect-video w-full rounded object-cover"
                />
              {/key}
              <span class="w-full truncate">{game.name}</span>
              {#if chosen}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
                >{/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-sm text-muted">{m.showcase_no_results()}</p>
    {/if}
    {#if hasMore}
      {#key loaded}
        <div class="flex justify-center" use:whenNear>
          <button type="button" class="btn" disabled={loading} onclick={loadMore}>
            {#if loading}{m.loading()}{:else if failed}{m.retry()}{:else}{m.show_more()}{/if}
          </button>
        </div>
      {/key}
    {/if}
  </section>
</div>
