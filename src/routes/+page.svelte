<script lang="ts">
  import { untrack } from 'svelte';
  import { revealChildren } from '#lib/actions/reveal';
  import PageBackdrop from '#lib/components/PageBackdrop.svelte';
  import { m } from '#lib/paraglide/messages';
  import Seo from '#lib/components/Seo.svelte';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import Empty from '#lib/components/Empty.svelte';
  import GameCard from '#lib/components/GameCard.svelte';
  import FriendUnlocks from '#lib/components/FriendUnlocks.svelte';
  import FriendsPlaying from '#lib/components/FriendsPlaying.svelte';
  import GameRail from '#lib/components/GameRail.svelte';
  import HomeCarousel from '#lib/components/HomeCarousel.svelte';
  import HomeStats from '#lib/components/HomeStats.svelte';
  import HomeTabs from '#lib/components/HomeTabs.svelte';
  import HomeGuides from '#lib/components/HomeGuides.svelte';
  import LiveCards from '#lib/components/LiveCards.svelte';
  import MissingPlatforms from '#lib/components/MissingPlatforms.svelte';
  import Podium from '#lib/components/Podium.svelte';
  import ProfitableRail from '#lib/components/ProfitableRail.svelte';
  import ProviderIcon from '#lib/components/ProviderIcon.svelte';
  import SteamReviewBanner from '#lib/components/SteamReviewBanner.svelte';
  import SuggestionRail from '#lib/components/SuggestionRail.svelte';
  import UnlockDiscussion from '#lib/components/UnlockDiscussion.svelte';

  let { data } = $props();
  type Member = NonNullable<typeof data.member>;
  type Feed = NonNullable<Awaited<Member['feed']>>;
  /**
   * La suite de la page arrive après le carrousel. L'ancienne reste affichée pendant qu'une
   * synchronisation la relit : un bloc `await` la ferait disparaître à chaque fois.
   */
  let feed = $state.raw<Awaited<Member['feed']>>(null);
  let rails = $state.raw<Awaited<Member['rails']> | null>(null);
  $effect(() => {
    const member = data.member;
    if (!member) return;
    let current = true;
    void member.feed.then((value) => {
      if (current && value) feed = value;
    });
    void member.rails.then((value) => {
      if (current) rails = value;
    });
    return () => {
      current = false;
    };
  });
  /** Les rangées de jeux du joueur, de la plus utile à la simple mémoire ; les vides s'effacent. */
  const gameTabs = $derived(
    [
      rails?.suggested?.finish.length
        ? { id: 'finir', label: m.home_finish(), panel: finishing }
        : feed?.almost.length && { id: 'presque', label: m.home_almost(), panel: almost },
      rails?.suggested?.start.length && {
        id: 'commencer',
        label: m.home_start(),
        panel: starting,
      },
      rails?.profitable.length && {
        id: 'rentables',
        label: m.home_profitable(),
        panel: profitable,
      },
      feed?.recent.length && { id: 'derniers', label: m.home_recent(), panel: recent },
    ].filter((tab) => typeof tab === 'object'),
  );
  /**
   * Tiré une fois par visite : une synchronisation recharge les données de la page, et le fond
   * ne doit pas changer sous les yeux du joueur.
   */
  const backdrop = untrack(() => data.backdrop);
  let unlockDialog = $state<HTMLDialogElement>();
  const threadQuery = $derived(
    data.thread ? unlockQuery(data.thread.user.handle, data.thread.achievementId) : '',
  );

  function unlockQuery(handle: string, id: string) {
    return `ami=${encodeURIComponent(handle)}&deblocage=${encodeURIComponent(id)}`;
  }

  function openUnlock(event: MouseEvent, handle: string, id: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    void goto(`/?${unlockQuery(handle, id)}`, { replace: true, reset: false });
  }

  $effect(() => {
    if (data.thread && unlockDialog?.isConnected && !unlockDialog.open) unlockDialog.showModal();
  });
</script>

<Seo
  title="Project Achievers"
  description={m.site_description()}
  jsonLd={{
    '@type': 'WebSite',
    name: 'Project Achievers',
    url: page.url.origin,
  }}
/>

{#if backdrop}
  <PageBackdrop images={backdrop.images} fit={backdrop.cover ? 'cover' : 'band'} soft />
{/if}

{#if data.member && data.user}
  <div class="home-airy" use:revealChildren>
    <header class="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
      <h1 class="home-hello">{m.home_hello({ name: data.user.displayName })}</h1>
      {#if feed}
        <HomeStats
          games={feed.stats.games}
          unlocked={feed.stats.unlocked}
          cards={feed.stats.tiers.reduce((sum, count) => sum + count, 0)}
          points={feed.stats.points}
        />
      {:else}
        <div class="h-32 sm:h-15" aria-hidden="true"></div>
      {/if}
    </header>

    <SteamReviewBanner reviews={data.steamReviews} />

    {#if data.member.accounts === 0}
      <Empty title={m.home_no_account()}>
        {m.home_no_account_text()}
        {#snippet action()}<a href="/compte" class="btn btn-primary">{m.link_account()}</a
          >{/snippet}
      </Empty>
    {/if}

    {#if feed && rails}
      <HomeTabs id="mes-jeux" title={m.games_mine()} tabs={gameTabs} />
    {:else}
      <div class="home-frame min-h-96 space-y-5" aria-hidden="true">
        <div class="bone h-9 w-56"></div>
        <div class="grid gap-5 sm:grid-cols-3">
          {#each { length: 3 }, index (index)}<div class="bone h-64"></div>{/each}
        </div>
      </div>
    {/if}

    <HomeCarousel
      tagline={data.tagline}
      banners={data.banners}
      avatar={data.user.avatarUrl}
      avatarMotion={data.user.avatarMotionUrl}
      member
    />

    {#if feed}
      <HomeTabs
        id="mes-amis"
        title={m.nav_friends()}
        tabs={[
          { id: 'succes', label: m.stat_achievements(), panel: friendUnlocks },
          { id: 'jeux', label: m.stat_games(), panel: friendGames },
        ]}
      />
      <div class="home-frame"><LiveCards initial={feed.cards} signedIn /></div>
    {/if}

    <div class="grid gap-x-6 gap-y-10 lg:grid-cols-2">
      <div class="home-frame"><Podium collectors={data.podium} /></div>
      {#if feed}
        <div class="home-frame">
          <HomeGuides official={feed.guides.official} community={feed.guides.community} compact />
        </div>
      {/if}
    </div>

    {#if data.member.accounts}<MissingPlatforms platforms={data.member.unlinked} />{/if}

    {#if data.thread}
      <dialog
        bind:this={unlockDialog}
        aria-labelledby="unlock-dialog-title"
        onclose={() => void goto('/', { replace: true, reset: false })}
        class="card fixed inset-0 m-auto max-h-[85dvh] w-[min(42rem,calc(100%-1rem))] overflow-auto p-4 backdrop:bg-black/70"
      >
        <form method="dialog" class="mb-2 flex justify-end">
          <button class="btn">{m.reveal_close()}</button>
        </form>
        {#key threadQuery}
          <UnlockDiscussion thread={data.thread} actionQuery={threadQuery} modal />
        {/key}
      </dialog>
    {/if}
  </div>
{:else}
  <div class="home-airy" use:revealChildren>
    <section class="mx-auto max-w-3xl space-y-6 pt-10 text-center sm:pt-16">
      <h1 class="hero-title sm:text-6xl!">{m.hero_title()}</h1>
      <p class="text-lg text-muted">
        {m.hero_text()}
      </p>
      <div class="flex flex-wrap items-center justify-center gap-3">
        <a href="/connexion" class="btn btn-primary h-12 px-6 text-base">{m.hero_start()}</a>
        <a href="/jeux" class="btn h-12 px-6 text-base">{m.hero_browse()}</a>
      </div>
      <div class="flex justify-center gap-5 pt-2 text-muted">
        <ProviderIcon provider="STEAM" size={22} />
        <ProviderIcon provider="PSN" size={22} />
        <ProviderIcon provider="XBOX" size={22} />
        <ProviderIcon provider="DISCORD" size={22} />
      </div>
    </section>

    <div class="home-frame"><LiveCards initial={data.cards} /></div>

    <HomeCarousel tagline={data.tagline} banners={data.banners} member={false} />

    {#if data.popular?.length}
      <section class="home-frame space-y-5">
        <h2>{m.home_explore()}</h2>
        <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {#each data.popular.slice(0, 4) as game (game.id)}
            <GameCard {game} />
          {/each}
        </div>
      </section>
    {/if}

    <div class="grid gap-x-6 gap-y-10 lg:grid-cols-2">
      <div class="home-frame"><Podium collectors={data.podium} /></div>
      {#if data.guides}
        <div class="home-frame">
          <HomeGuides official={data.guides.official} community={data.guides.community} compact />
        </div>
      {/if}
    </div>
  </div>
{/if}

{#snippet finishing()}
  {#if rails?.suggested?.finish.length}
    <SuggestionRail id="a-finir" title={m.home_finish()} items={rails.suggested.finish} />
  {/if}
{/snippet}
{#snippet almost()}
  {#if feed}{@render rail('presque', m.home_almost(), feed.almost)}{/if}
{/snippet}
{#snippet starting()}
  {#if rails?.suggested}
    <SuggestionRail id="a-commencer" title={m.home_start()} items={rails.suggested.start} />
  {/if}
{/snippet}
{#snippet profitable()}
  {#if rails}<ProfitableRail items={rails.profitable} />{/if}
{/snippet}
{#snippet recent()}
  {#if feed}{@render rail('derniers', m.home_recent(), feed.recent)}{/if}
{/snippet}
{#snippet friendUnlocks()}
  {#if feed}<FriendUnlocks items={feed.unlocks} open={openUnlock} />{/if}
{/snippet}
{#snippet friendGames()}
  {#if feed}<FriendsPlaying items={feed.friends} />{/if}
{/snippet}

{#snippet rail(id: string, title: string, items: Feed['recent'] | Feed['almost'])}
  <section class="home-panel" aria-labelledby={id}>
    <h2 {id}>{title}</h2>
    <GameRail labelledby={id} {items} key={(row) => row.game.id}>
      {#snippet item(row)}
        <GameCard game={row.game} progress={row} tier={row.game.tier ?? 1} />
      {/snippet}
    </GameRail>
  </section>
{/snippet}
