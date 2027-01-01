<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { localHref } from '#lib/links';
  import { pageLinks } from '#lib/pagination';
  import Seo from '#lib/components/Seo.svelte';
  import { afterNavigate, goto, snapshot } from '$app/navigation';
  import { page } from '$app/state';
  import { onDestroy, untrack } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import Dices from '@lucide/svelte/icons/dices';
  import LayoutGrid from '@lucide/svelte/icons/layout-grid';
  import Library from '@lucide/svelte/icons/library';
  import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
  import Empty from '#lib/components/Empty.svelte';
  import FramedGameCard from '#lib/components/FramedGameCard.svelte';
  import GameDraw from '#lib/components/GameDraw.svelte';
  import GameShelf from '#lib/components/GameShelf.svelte';
  import TierLegend from '#lib/components/TierLegend.svelte';
  import { PLATFORM_LABELS, tierLabel, tierRule } from '#lib/labels';
  import { TIERS, TIER_SLUGS } from '#lib/collection';
  import type { EditionCover } from '#lib/game-box';
  import type { PageData } from './$types';

  type GameListItem = PageData['games'][number];

  let { data } = $props();

  let timer: ReturnType<typeof setTimeout> | undefined;
  let searchDraft = $state(untrack(() => data.params.q ?? ''));

  const heading = $derived.by(() => {
    if (data.player) return m.games_of({ name: data.player.displayName });
    return data.user ? m.games_mine() : m.games_title();
  });

  let extra = $state<GameListItem[]>([]);
  /** Les images changées depuis l'ouverture de la page : les suites déjà chargées les ignorent. */
  let picked = $state<Record<string, EditionCover>>({});
  let loadedPages = $state(0);
  let loadedFor = $state<string | null>(null);
  let loading = $state(false);
  let failed = $state(false);
  let request: AbortController | undefined;

  /** Un jeu peut changer de rang entre deux pages : il ne doit pas apparaître deux fois. */
  const games = $derived([
    ...new Map(
      [...data.games, ...extra].map((game) => [
        game.id,
        picked[game.id] ? { ...game, cover: picked[game.id]! } : game,
      ]),
    ).values(),
  ]);
  const nextPage = $derived(data.params.page + 1 + loadedPages);
  const hasMore = $derived(nextPage <= data.pages);

  // Nouveaux filtres : la liste repart de la page rendue par le serveur.
  $effect(() => {
    const search = page.url.search;
    if (search === loadedFor) return;
    request?.abort();
    loadedFor = search;
    extra = [];
    loadedPages = 0;
    loading = false;
    failed = false;
  });

  async function loadMore() {
    if (loading || !hasMore) return;
    loading = true;
    failed = false;
    request = new AbortController();
    const { signal } = request;
    try {
      const response = await fetch(`/api${hrefWith({ page: String(nextPage) })}`, { signal });
      if (!response.ok) throw new Error(`Réponse ${response.status}`);
      const results = (await response.json()) as GameListItem[];
      if (signal.aborted) return;
      extra = [...extra, ...results];
      loadedPages += 1;
      loading = false;
    } catch {
      if (signal.aborted) return;
      failed = true;
      loading = false;
    }
  }

  /** Charge la suite avant d'atteindre le bas de page. */
  function whenNear(element: HTMLElement) {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) loadMore();
      },
      { rootMargin: '600px' },
    );
    observer.observe(element);
    return { destroy: () => observer.disconnect() };
  }

  /** Au retour depuis une fiche, la liste revient telle qu'elle était. */
  snapshot<{
    extra: GameListItem[];
    picked: Record<string, EditionCover>;
    loadedPages: number;
    loadedFor: string | null;
  }>({
    capture: () => ({
      extra: $state.snapshot(extra),
      picked: $state.snapshot(picked),
      loadedPages,
      loadedFor,
    }),
    restore: (saved) => {
      extra = saved.extra;
      picked = saved.picked ?? {};
      loadedPages = saved.loadedPages;
      loadedFor = saved.loadedFor;
    },
  });

  /** Les filtres vivent dans l'URL : une vue filtrée se partage et survit au rechargement. */
  function hrefWith(changes: Record<string, string | null>) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- copie locale, jamais observée
    const next = new URLSearchParams([...page.url.searchParams]);
    if (!('page' in changes)) {
      next.delete('page');
      if (searchDraft.trim()) next.set('q', searchDraft.trim());
      else next.delete('q');
    }
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const search = next.toString();
    return search ? `/jeux?${search}` : '/jeux';
  }

  const apply = (changes: Record<string, string | null>) =>
    goto(localHref(hrefWith(changes)), { replace: true, reset: false });

  function onSearch(event: Event & { currentTarget: HTMLInputElement }) {
    searchDraft = event.currentTarget.value;
    clearTimeout(timer);
    if (event instanceof InputEvent && event.isComposing) return;
    timer = setTimeout(() => {
      const query = searchDraft.trim().slice(0, 80);
      void apply({ q: query || null });
    }, 300);
  }

  afterNavigate(({ type }) => {
    if (type === 'goto') return;
    clearTimeout(timer);
    searchDraft = data.params.q ?? '';
  });
  onDestroy(() => {
    clearTimeout(timer);
    request?.abort();
  });

  const collections = [
    { value: null, label: m.games_all_mine() },
    { value: 'termines', label: m.games_finished() },
    { value: 'restants', label: m.games_unfinished() },
    { value: 'saison', label: m.nav_season() },
    { value: 'caches', label: m.games_hidden() },
    { value: 'non-possedes', label: m.games_not_owned() },
  ];

  const tiers = TIERS.map((tier) => ({
    value: TIER_SLUGS[tier - 1],
    label: tierLabel(tier),
    tier,
  }));

  /** Chaque groupe de filtres est indépendant : changer l'un garde les autres. */
  const filtered = $derived(
    ['q', 'plateforme', 'filtre', 'niveau', 'difficulte', 'tri', 'ordre'].some((key) =>
      page.url.searchParams.has(key),
    ),
  );
  /** La page du catalogue public au-delà de la première, sans aucun filtre. */
  const catalogPage = $derived(
    data.params.page > 1 && page.url.searchParams.size === 1 ? data.params.page : null,
  );
  const clearHref = $derived.by(() => {
    const vue = page.url.searchParams.get('vue');
    const joueur = page.url.searchParams.get('joueur');
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- copie locale, jamais observée
    const next = new URLSearchParams();
    if (joueur) next.set('joueur', joueur);
    if (vue) next.set('vue', vue);
    const search = next.toString();
    return search ? `/jeux?${search}` : '/jeux';
  });

  const CONSOLE_PLATFORMS: Record<string, string> = {
    PS3: 'PSN',
    PS4: 'PSN',
    PS5: 'PSN',
    VITA: 'PSN',
    X360: 'XBOX',
    XONE: 'XBOX',
  };

  const views = [
    { value: 'boites', label: m.view_boxes(), icon: Library },
    { value: 'cartes', label: m.view_cards(), icon: LayoutGrid },
  ];
  /** Un jeu à acheter porte un lien vers sa boutique : il reste en carte. */
  const shelf = $derived(data.params.vue === 'boites' && data.params.filtre !== 'non-possedes');

  /** Sa propre bibliothèque, sauf les vues où il n'y a rien à finir. */
  const canDraw = $derived(
    Boolean(data.user) &&
      !data.player &&
      games.length > 0 &&
      !['termines', 'caches', 'non-possedes'].includes(data.params.filtre ?? ''),
  );
  let drawing = $state(false);
  let drawProblem = $state<'none' | 'failed' | undefined>();

  /** Le tirage garde les filtres de la page et porte sur toute la bibliothèque, pas sur sa suite. */
  async function drawGame(except?: string) {
    const response = await fetch(`/api/jeux/hasard${hrefWith({ sauf: except ?? null }).slice(5)}`);
    if (!response.ok) throw new Error(`Réponse ${response.status}`);
    return (await response.json()) as GameListItem | null;
  }

  const hrefOf = (game: { slug: string }) =>
    data.player
      ? `/jeux/${game.slug}?joueur=${encodeURIComponent(data.player.handle)}`
      : `/jeux/${game.slug}`;

  /** La plateforme filtrée n'a rien à montrer parce que le joueur ne l'a pas liée. */
  const toLink = $derived(
    !data.player && !data.params.q
      ? data.unlinked.find(
          (platform) =>
            platform ===
            (CONSOLE_PLATFORMS[data.params.plateforme ?? ''] ?? data.params.plateforme),
        )
      : undefined,
  );

  /** Les consoles se filtrent séparément : un joueur cherche « PS3 », pas « PlayStation ». */
  const platforms = [
    { value: null, label: m.games_all_platforms() },
    { value: 'STEAM', label: PLATFORM_LABELS.STEAM },
    { value: 'PS5', label: 'PS5' },
    { value: 'PS4', label: 'PS4' },
    { value: 'PS3', label: 'PS3' },
    { value: 'VITA', label: 'Vita' },
    { value: 'XONE', label: 'Xbox One/Series' },
    { value: 'X360', label: 'Xbox 360' },
    { value: 'RETRO', label: PLATFORM_LABELS.RETRO },
    { value: 'BLIZZARD', label: PLATFORM_LABELS.BLIZZARD },
  ];
</script>

<!-- Chaque page de la liste a sa propre adresse pour les moteurs : elle mène à d'autres jeux. -->
<Seo
  title="{catalogPage
    ? `${heading} — ${m.page_number({ page: catalogPage })}`
    : heading} — Project Achievers"
  description={m.site_description()}
  path={catalogPage ? `/jeux?page=${catalogPage}` : undefined}
  noindex={catalogPage !== null && data.games.length === 0}
/>

<div class="space-y-5">
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
    <div class="flex items-baseline gap-4">
      <h1>{heading}</h1>
      <p class="tabular text-sm text-muted">{m.count_games({ count: data.total })}</p>
    </div>
    {#if canDraw}
      <div class="flex flex-wrap items-center gap-3 sm:flex-row-reverse">
        <button
          type="button"
          class="btn btn-primary"
          onclick={() => {
            drawProblem = undefined;
            drawing = true;
          }}
        >
          <Dices size={18} aria-hidden="true" />
          {m.draw_button()}
        </button>
        <p class="text-sm text-muted" role="status">
          {#if drawProblem === 'none'}{m.draw_none()}{:else if drawProblem}{m.action_failed()}{/if}
        </p>
      </div>
    {/if}
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <input
      type="search"
      value={searchDraft}
      oninput={onSearch}
      maxlength="80"
      placeholder={m.games_filter()}
      aria-label={m.games_filter_label()}
      class="input sm:w-64"
    />

    <div
      class="flex flex-wrap rounded border border-line"
      role="group"
      aria-label={m.games_platform()}
    >
      {#each platforms as platform (platform.label)}
        <a
          href={hrefWith({ plateforme: platform.value })}
          rel="nofollow"
          data-sveltekit-reset="false"
          aria-current={(data.params.plateforme ?? null) === platform.value ? 'true' : undefined}
          class="px-3 py-1.5 text-sm transition-colors"
          class:bg-raised={(data.params.plateforme ?? null) === platform.value}
          class:text-muted={(data.params.plateforme ?? null) !== platform.value}
        >
          {platform.label}
        </a>
      {/each}
    </div>

    {#if data.params.mine}
      <div
        class="flex flex-wrap rounded border border-line"
        role="group"
        aria-label={m.games_collection()}
      >
        {#each collections.filter((item) => !data.player || !['caches', 'saison', 'non-possedes'].includes(item.value ?? '')) as item (item.label)}
          <a
            href={hrefWith({ filtre: item.value })}
            rel="nofollow"
            data-sveltekit-reset="false"
            aria-current={(data.params.filtre ?? null) === item.value ? 'true' : undefined}
            class="whitespace-nowrap px-3 py-1.5 text-sm transition-colors"
            class:bg-raised={(data.params.filtre ?? null) === item.value}
            class:text-muted={(data.params.filtre ?? null) !== item.value}
          >
            {item.label}
          </a>
        {/each}
      </div>
    {/if}
    <div
      class="flex flex-wrap rounded border border-line"
      role="group"
      aria-label={m.games_rarity()}
    >
      {#each tiers as item (item.value)}
        <a
          href={hrefWith({ niveau: data.params.niveau === item.value ? null : item.value })}
          data-sveltekit-reset="false"
          title={tierRule(item.tier)}
          aria-current={data.params.niveau === item.value ? 'true' : undefined}
          class="tier-filter px-3 py-1.5 transition-colors"
        >
          <span class="stat-value !text-sm" data-tier={item.tier}>{item.label}</span>
        </a>
      {/each}
    </div>

    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      {#if filtered}
        <a href={clearHref} data-sveltekit-reset="false" class="text-sm text-muted hover:text-ink">
          {m.games_clear()}
        </a>
      {/if}
      <select
        class="input w-auto"
        aria-label={m.review_difficulty()}
        value={data.params.difficulte ?? ''}
        onchange={(event) => apply({ difficulte: event.currentTarget.value || null })}
      >
        <option value="">{m.difficulty_all()}</option>
        <option value="facile">{m.difficulty_easy()}</option>
        <option value="moyen">{m.difficulty_medium()}</option>
        <option value="difficile">{m.difficulty_hard()}</option>
      </select>
      <select
        class="input w-auto"
        aria-label={m.games_sort()}
        value={data.params.tri}
        onchange={(event) => apply({ tri: event.currentTarget.value, ordre: null })}
      >
        <option value="nom">{m.sort_name()}</option>
        <option value="succes">{m.sort_achievements()}</option>
        <option value="recent">{m.sort_recent()}</option>
        <option value="rarete">{m.sort_tier()}</option>
        <option value="note">{m.sort_rating()}</option>
        <option value="difficulte">{m.review_difficulty()}</option>
        {#if data.params.mine}<option value="progression">{m.sort_progress()}</option>{/if}
      </select>
      <a
        href={hrefWith({ ordre: data.params.ordre === 'asc' ? 'desc' : 'asc' })}
        rel="nofollow"
        data-sveltekit-reset="false"
        class="btn w-9 px-0"
        aria-label={data.params.ordre === 'asc' ? m.sort_descending() : m.sort_ascending()}
        title={data.params.ordre === 'asc' ? m.sort_descending() : m.sort_ascending()}
      >
        {#if data.params.ordre === 'asc'}<ArrowUp size={16} aria-hidden="true" />{:else}<ArrowDown
            size={16}
            aria-hidden="true"
          />{/if}
      </a>
      <div class="flex rounded border border-line" role="group" aria-label={m.games_layout()}>
        {#each views as view (view.value)}
          <a
            href={hrefWith({ vue: view.value === 'boites' ? null : view.value })}
            rel="nofollow"
            data-sveltekit-reset="false"
            aria-current={data.params.vue === view.value ? 'true' : undefined}
            class="flex h-9 items-center gap-2 px-3 text-sm transition-colors hover:text-ink"
            class:bg-raised={data.params.vue === view.value}
            class:text-muted={data.params.vue !== view.value}
          >
            <view.icon size={16} aria-hidden="true" />
            {view.label}
          </a>
        {/each}
      </div>
    </div>
  </div>

  {#if data.params.mine}<TierLegend />{/if}

  {#if games.length === 0}
    {#if toLink}
      <Empty title={m.platform_unlinked_title({ platform: PLATFORM_LABELS[toLink] })}>
        {m.platform_unlinked_text()}
        {#snippet action()}<a href={`/compte#${toLink.toLowerCase()}`} class="btn btn-primary"
            >{m.link_account()}</a
          >{/snippet}
      </Empty>
    {:else if data.user && !data.player && !data.params.q && !data.params.plateforme && !data.params.filtre && !data.params.niveau && !data.params.difficulte}
      <Empty title={m.games_empty_title()}>
        {m.games_empty_text()}
        {#snippet action()}<a href="/compte" class="btn btn-primary">{m.link_account()}</a
          >{/snippet}
      </Empty>
    {:else}
      <Empty title={m.games_none_title()}>{m.games_none_text()}</Empty>
    {/if}
  {:else if shelf}
    <GameShelf {games} {hrefOf} onpick={(id, cover) => (picked[id] = cover)} />
  {:else}
    <!-- Les ornements des cadres dépassent des cartes : il leur faut de la place autour. -->
    <div class="grid gap-x-9 gap-y-12 px-3 py-7 sm:grid-cols-2 lg:grid-cols-3">
      {#each games as game (game.id)}
        {@const card = {
          game,
          progress: game.progress,
          versions: game.versions,
          tier: game.tier,
          target: game.target,
          copies: game.copies,
          next: game.next,
          seasonEligible: game.seasonEligible,
          review: game.review,
          cover: game.cover,
          theme: game.theme,
          href: hrefOf(game),
        }}
        {#if data.params.filtre === 'non-possedes'}
          <!-- Un jeu à acheter : la carte qu'il donnera, et la boutique juste dessous. -->
          <div class="flex flex-col gap-5">
            <div class="min-w-0"><FramedGameCard {...card} /></div>
            {#if game.store}
              <a
                href={game.store}
                target="_blank"
                rel="noopener noreferrer"
                class="btn h-8 shrink-0 text-xs"
              >
                <ShoppingCart size={14} aria-hidden="true" />
                {m.games_buy({ platform: PLATFORM_LABELS[game.platform] })}
              </a>
            {/if}
          </div>
        {:else}
          <FramedGameCard {...card} />
        {/if}
      {/each}
    </div>
  {/if}

  {#if hasMore}
    <!-- Un vrai lien : sans JavaScript et pour les robots, il ouvre la page suivante. -->
    {#key nextPage}
      <div class="flex justify-center" use:whenNear>
        <a
          class="btn"
          href={hrefWith({ page: String(nextPage) })}
          data-sveltekit-preload-data="false"
          onclick={(event) => {
            event.preventDefault();
            loadMore();
          }}
        >
          {#if loading}{m.loading()}{:else if failed}{m.retry()}{:else}{m.show_more()}{/if}
        </a>
      </div>
    {/key}
  {/if}

  {#if !data.user && data.pages > 1}
    <nav class="flex flex-wrap justify-center gap-1" aria-label={m.games_pages()}>
      {#each pageLinks(data.params.page, data.pages) as number (number)}
        <a
          href={hrefWith({ page: number > 1 ? String(number) : null })}
          data-sveltekit-preload-data="false"
          aria-label={m.page_number({ page: number })}
          aria-current={number === data.params.page ? 'page' : undefined}
          class="tabular rounded px-2.5 py-1 text-sm transition-colors hover:bg-raised {number ===
          data.params.page
            ? 'bg-raised'
            : 'text-muted'}"
        >
          {number}
        </a>
      {/each}
    </nav>
  {/if}
</div>

{#if drawing}
  <GameDraw
    pool={games}
    draw={drawGame}
    {hrefOf}
    onpick={(id, cover) => (picked[id] = cover)}
    onclose={(problem) => {
      drawing = false;
      drawProblem = problem;
    }}
  />
{/if}

<style>
  .tier-filter:hover,
  .tier-filter[aria-current='true'] {
    background-color: rgb(var(--raised));
  }
  .tier-filter[aria-current='true'] {
    box-shadow: inset 0 -2px rgb(var(--ink));
  }
</style>
