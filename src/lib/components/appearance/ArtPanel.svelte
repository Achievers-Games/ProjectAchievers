<script lang="ts">
  import { enhance } from '$app/forms';
  import { SvelteSet } from 'svelte/reactivity';
  import Check from '@lucide/svelte/icons/check';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import Ban from '@lucide/svelte/icons/ban';
  import { m } from '#lib/paraglide/messages';
  import FinishThemBanner from '#lib/components/FinishThemBanner.svelte';
  import { SEASON_BANNER_REWARD } from '#lib/season';
  import { submitWithToast } from '#lib/forms';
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
    card?: { name: string } | null;
    cards?: boolean;
  }

  let {
    target,
    data,
    source,
    reload,
    clan = false,
  }: {
    target: AppearanceTarget;
    data: ArtData;
    /** L'adresse du panneau, pour lire les pages suivantes de la grille. */
    source: string;
    reload: (query?: Record<string, string>) => Promise<void>;
    clan?: boolean;
  } = $props();

  const isBanner = $derived(target === 'banniere');
  const gameAction = $derived(clan ? '?/clanArt' : '?/lookGame');
  const mode = $derived(clan ? (data.chosen ? 'game' : 'off') : data.mode);
  const submit = submitWithToast({ reset: false, onSuccess: () => void reload({ q: data.q }) });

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
  {#if data.card}
    <div class="card space-y-2 p-3 text-sm">
      <p>{m.card_banner_active({ game: data.card.name })}</p>
      <form method="POST" action="?/lookCardOff" use:enhance={submit}>
        <button class="btn">{m.card_banner_remove()}</button>
      </form>
    </div>
  {/if}

  {#if isBanner && data.rewards?.includes(SEASON_BANNER_REWARD)}
    <form method="POST" action="?/lookReward" use:enhance={submit}>
      <button
        class="pick !items-stretch !p-2"
        name="banner"
        value={SEASON_BANNER_REWARD}
        aria-pressed={mode === 'reward'}
      >
        <span class="relative isolate block aspect-[3/1] overflow-hidden rounded-md">
          <FinishThemBanner />
        </span>
        {m.season_banner_name()}
        {#if mode === 'reward'}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
          >{/if}
      </button>
    </form>
  {/if}

  <section class="space-y-3" aria-labelledby="panel-source">
    <h3 id="panel-source" class="label">{m.appearance_source()}</h3>
    <form
      method="POST"
      action={clan ? '?/clanArt' : '?/look'}
      use:enhance={submit}
      class="pick-grid"
    >
      <input type="hidden" name="cible" value={target} />
      {#if !clan}
        <button class="pick" name="mode" value="auto" aria-pressed={mode === 'auto'}>
          <Sparkles size={20} aria-hidden="true" />
          {m.appearance_auto()}
          <span class="font-normal text-muted">{m.appearance_auto_desc()}</span>
          {#if mode === 'auto'}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
            >{/if}
        </button>
        {#if data.steam}
          <button
            class="pick"
            name="mode"
            value="steam"
            aria-pressed={mode === 'steam'}
            disabled={!data.steam.url}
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
            {#if mode === 'steam'}<span class="pick-check" aria-hidden="true"
                ><Check size={12} /></span
              >{/if}
          </button>
        {/if}
      {/if}
      <button
        class="pick"
        name={clan ? 'game' : 'mode'}
        value={clan ? '' : 'off'}
        aria-pressed={mode === 'off'}
      >
        <Ban size={20} aria-hidden="true" />
        {isBanner ? m.banner_off() : m.background_off()}
        <span class="font-normal text-muted">
          {clan ? m.clan_banner_off_desc() : m.appearance_none_desc()}
        </span>
        {#if mode === 'off'}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
          >{/if}
      </button>
    </form>
    {#if isBanner && data.cards && !data.card}
      <a href="/boosters/collection" class="text-sm text-muted underline hover:text-ink">
        {m.card_banner_pick()}
      </a>
    {/if}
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
          {@const current = mode === 'game' && data.chosen === game.id}
          <li>
            <form method="POST" action={gameAction} use:enhance={submit}>
              <input type="hidden" name="cible" value={target} />
              <button
                class="pick !gap-1 !p-1.5"
                name="game"
                value={game.id}
                aria-pressed={current}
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
                {#if current}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
                  >{/if}
              </button>
            </form>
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
