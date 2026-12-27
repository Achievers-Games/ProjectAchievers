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
  import HomeGuides from '#lib/components/HomeGuides.svelte';
  import LiveCards from '#lib/components/LiveCards.svelte';
  import MissingPlatforms from '#lib/components/MissingPlatforms.svelte';
  import Podium from '#lib/components/Podium.svelte';
  import ProfitableRail from '#lib/components/ProfitableRail.svelte';
  import ProviderIcon from '#lib/components/ProviderIcon.svelte';
  import StatGrid from '#lib/components/StatGrid.svelte';
  import SteamReviewBanner from '#lib/components/SteamReviewBanner.svelte';
  import SuggestionRail from '#lib/components/SuggestionRail.svelte';
  import UnlockDiscussion from '#lib/components/UnlockDiscussion.svelte';

  let { data } = $props();
  type Member = NonNullable<typeof data.member>;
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
  <div class="space-y-8" use:revealChildren>
    <h1>{m.home_hello({ name: data.user.displayName })}</h1>

    <SteamReviewBanner reviews={data.steamReviews} />

    <HomeCarousel
      tagline={data.tagline}
      banners={data.banners}
      avatar={data.user.avatarUrl}
      avatarMotion={data.user.avatarMotionUrl}
      member
    />

    {#if data.member.accounts === 0}
      <Empty title={m.home_no_account()}>
        {m.home_no_account_text()}
        {#snippet action()}<a href="/compte" class="btn btn-primary">{m.link_account()}</a
          >{/snippet}
      </Empty>
    {:else}
      <MissingPlatforms platforms={data.member.unlinked} />
    {/if}

    {#if feed}
      <div class="home-panel"><LiveCards initial={feed.cards} signedIn /></div>
      <FriendsPlaying items={feed.friends} />
      <FriendUnlocks items={feed.unlocks} open={openUnlock} />
    {:else}
      <div class="home-panel min-h-72" aria-hidden="true"></div>
    {/if}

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

    {#if rails?.suggested?.finish.length}
      <SuggestionRail id="a-finir" title={m.home_finish()} items={rails.suggested.finish} />
    {:else if rails && feed?.almost.length}
      <section class="home-panel" aria-labelledby="presque">
        <h2 id="presque">{m.home_almost()}</h2>
        <GameRail labelledby="presque" items={feed.almost} key={(row) => row.game.id}>
          {#snippet item(row)}
            <GameCard game={row.game} progress={row} tier={row.game.tier ?? 1} />
          {/snippet}
        </GameRail>
      </section>
    {/if}

    {#if rails?.suggested?.start.length}
      <SuggestionRail id="a-commencer" title={m.home_start()} items={rails.suggested.start} />
    {/if}

    {#if rails?.profitable.length}
      <ProfitableRail items={rails.profitable} />
    {/if}

    {#if feed?.recent.length}
      <section class="home-panel" aria-labelledby="derniers">
        <h2 id="derniers">{m.home_recent()}</h2>
        <GameRail labelledby="derniers" items={feed.recent} key={(row) => row.game.id}>
          {#snippet item(row)}
            <GameCard game={row.game} progress={row} tier={row.game.tier ?? 1} />
          {/snippet}
        </GameRail>
      </section>
    {/if}

    {#if feed}
      <div class="home-panel">
        <HomeGuides official={feed.guides.official} community={feed.guides.community} />
      </div>
    {/if}

    <div class="home-panel"><Podium collectors={data.podium} /></div>

    {#if feed}
      <StatGrid
        games={feed.stats.games}
        unlocked={feed.stats.unlocked}
        tiers={feed.stats.tiers}
        points={feed.stats.points}
        breakdown={feed.stats.breakdown}
      />
    {/if}
  </div>
{:else}
  <div class="space-y-10" use:revealChildren>
    <HomeCarousel tagline={data.tagline} banners={data.banners} member={false} />

    <section class="max-w-2xl space-y-4">
      <h1 class="hero-title">{m.hero_title()}</h1>
      <p class="text-muted">
        {m.hero_text()}
      </p>
      <div class="flex flex-wrap items-center gap-3">
        <a href="/connexion" class="btn btn-primary">{m.hero_start()}</a>
        <a href="/jeux" class="btn">{m.hero_browse()}</a>
      </div>
      <div class="flex gap-4 pt-2 text-muted">
        <ProviderIcon provider="STEAM" size={20} />
        <ProviderIcon provider="PSN" size={20} />
        <ProviderIcon provider="XBOX" size={20} />
        <ProviderIcon provider="DISCORD" size={20} />
      </div>
    </section>

    <div class="home-panel"><LiveCards initial={data.cards} /></div>

    <div class="home-panel"><Podium collectors={data.podium} /></div>

    {#if data.guides}
      <div class="home-panel">
        <HomeGuides official={data.guides.official} community={data.guides.community} />
      </div>
    {/if}

    {#if data.popular?.length}
      <section class="home-panel">
        <h2>{m.home_explore()}</h2>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {#each data.popular as game (game.id)}
            <GameCard {game} />
          {/each}
        </div>
      </section>
    {/if}
  </div>
{/if}
