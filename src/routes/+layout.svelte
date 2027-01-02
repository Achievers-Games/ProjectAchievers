<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import '../app.css';
  import { onMount } from 'svelte';
  import { afterNavigate, beforeNavigate, invalidate, onNavigate } from '$app/navigation';
  import { navigating, page } from '$app/state';
  import Compass from '@lucide/svelte/icons/compass';
  import Flame from '@lucide/svelte/icons/flame';
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import Layers from '@lucide/svelte/icons/layers';
  import Languages from '@lucide/svelte/icons/languages';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
  import Trophy from '@lucide/svelte/icons/trophy';
  import User from '@lucide/svelte/icons/user';
  import Avatar from '#lib/components/Avatar.svelte';
  import BrandLogo from '#lib/components/BrandLogo.svelte';
  import ChatDock from '#lib/components/ChatDock.svelte';
  import CommandPalette from '#lib/components/CommandPalette.svelte';
  import NotificationBell from '#lib/components/NotificationBell.svelte';
  import ShardWallet from '#lib/components/collection/ShardWallet.svelte';
  import PageSkeleton, { previewOf, type PagePreview } from '#lib/components/PageSkeleton.svelte';
  import PushPrompt from '#lib/components/PushPrompt.svelte';
  import SteamPrivacyPrompt from '#lib/components/SteamPrivacyPrompt.svelte';
  import SteamReviewPrompt from '#lib/components/SteamReviewPrompt.svelte';
  import SeasonOpeningPrompt from '#lib/components/SeasonOpeningPrompt.svelte';
  import RewardReveal from '#lib/components/RewardReveal.svelte';
  import Toasts from '#lib/components/Toasts.svelte';
  import AchievementPop from '#lib/components/AchievementPop.svelte';
  import { celebrate, celebrateOnce, type SitePop } from '#lib/stores/achievement-pop';
  import { LOCALE_LABELS, PROVIDER_LABELS, syncErrorText } from '#lib/labels';
  import { getLocale, locales, setLocale, type Locale } from '#lib/paraglide/runtime';
  import { withoutLocale } from '#lib/localized-path';
  import { restorePush } from '#lib/push';
  import { subscribeJson } from '#lib/sse';
  import { hasDock, incoming, invites, isChatOpen, unread } from '#lib/stores/chat';
  import { refreshPresence, watchPresence } from '#lib/stores/presence';
  import { addRewards, syncState, type SyncProgress } from '#lib/stores/sync';
  import { toast } from '#lib/stores/toast';
  import { batchRefresh } from '#lib/refresh';
  import type { ChatEvent, InviteEvent, LiveEvent } from '#lib/server/sync/events';

  let { data, children } = $props();
  let paletteOpen = $state(false);

  const links = $derived([
    { href: '/', label: m.nav_home(), icon: Compass, exact: true },
    { href: '/jeux', label: m.nav_games(), icon: Gamepad2, exact: false },
    { href: '/communaute', label: m.nav_community(), icon: Trophy, exact: false },
    {
      href: data.user ? `/u/${data.user.handle}` : '/connexion',
      label: m.nav_profile(),
      icon: User,
      exact: false,
    },
  ]);

  const collection = $derived({
    href: '/boosters/collection',
    label: m.nav_collection(),
    icon: Layers,
    exact: false,
  });
  /** La collection n'apparaît que pour ceux qui voient les cartes : le serveur le décide. */
  const mainLinks = $derived([
    ...links.slice(0, 2),
    ...(data.cards ? [collection] : []),
    ...links.slice(2, 3),
  ]);
  /** Cinq places en bas du téléphone : la collection prend celle du profil, que l'avatar ouvre déjà. */
  const mobileLinks = $derived([
    ...links.slice(0, 2),
    { href: '/saison', label: m.nav_season(), icon: Flame, exact: false },
    ...(data.cards ? [collection, ...links.slice(2, 3)] : links.slice(2)),
  ]);

  const inSocial = $derived(withoutLocale(page.url.pathname).startsWith('/messages'));

  $effect(() => {
    unread.set(data.unread);
  });

  $effect(() => {
    invites.set(data.invites);
  });

  /** Ces pages marquent leurs invitations comme vues : les compteurs sont à relire une fois chargées. */
  afterNavigate(({ to }) => {
    const path = to && withoutLocale(to.url.pathname);
    if (path === '/amis' || path === '/clan') {
      void invalidate('app:invites');
    }
  });

  /** Tout ce qui attend le joueur, en un seul compteur : le badge de la cloche. */
  const noticeCount = $derived($unread + $invites.friends + $invites.clans + data.notices.unseen);

  const userId = $derived(data.user?.id);
  const syncing = $derived(
    Object.values($syncState).some((s) => s.status === 'QUEUED' || s.status === 'SYNCING'),
  );

  /** Un message arrive : il s'ajoute aux non-lus, sauf si sa discussion est déjà ouverte. */
  function receive(event: ChatEvent) {
    incoming.set(event);
    incoming.set(null);
    if (event.message.author.id === userId) return;
    if (withoutLocale(page.url.pathname) === `/messages/${event.conversationId}`) return;
    if (hasDock() && !inSocial && isChatOpen(event.conversationId)) return;
    unread.update((count) => count + 1);
  }

  function receiveInvite({ from, invite }: InviteEvent) {
    const friend = invite === 'ami';
    invites.update((count) => ({
      friends: count.friends + (friend ? 1 : 0),
      clans: count.clans + (friend ? 0 : 1),
    }));
    toast(`${from} ${friend ? m.push_friend_request() : m.push_clan_invite()}`);
  }

  /** Les textes restent sur le serveur : ils sont nombreux, et les secrets doivent le rester. */
  async function announceAchievements(codes: string[]) {
    const response = await fetch(`/api/succes?codes=${codes.join(',')}`).catch(() => null);
    if (!response?.ok) return;
    celebrate((await response.json()) as SitePop[]);
  }

  async function refresh() {
    const response = await fetch('/api/sync', { method: 'POST' }).catch(() => null);
    if (!response?.ok) {
      toast(m.action_failed(), 'error');
      return;
    }
    const { started } = (await response.json()) as { started: number };
    toast(started > 0 ? m.refresh_started() : m.refresh_wait());
  }

  /** Communauté regroupe ces pages : l'entrée reste allumée sur chacune. */
  const COMMUNITY = ['/communaute', '/messages', '/amis', '/clan', '/retours'];

  /** L'entrée du menu s'allume dès le clic, sans attendre la page. */
  const currentPath = $derived(withoutLocale(navigating.to?.url.pathname ?? page.url.pathname));
  const isActive = (href: string, exact: boolean) => {
    if (href === '/communaute') return COMMUNITY.some((path) => currentPath.startsWith(path));
    // Les boosters et la collection ne font qu'une entrée.
    if (href === collection.href) return currentPath.startsWith('/boosters');
    return exact ? currentPath === href : currentPath.startsWith(href);
  };

  onMount(() => {
    document.documentElement.dataset.ready = 'true';
    if (data.user) void restorePush().catch(() => {});
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (data.user && data.user.timeZone !== timeZone) {
      void fetch('/api/succes', { method: 'POST', body: timeZone }).catch(() => {});
    }
    return watchPresence();
  });

  // Progression des synchronisations : suivie partout, pour notifier la fin sur toute page.
  $effect(() => {
    if (!userId) return;
    const refreshData = batchRefresh(() => invalidate('app:sync'));
    // Le joueur apparaît en ligne dès que ce flux est ouvert.
    const stop = subscribeJson<SyncProgress | LiveEvent>(
      '/api/sync/events',
      (event) => {
        if ('type' in event) {
          if (event.type === 'chat') receive(event);
          else if (event.type === 'invite') receiveInvite(event);
          else if (event.type === 'unlocks') celebrateOnce(event.achievements);
          else if (event.type === 'cards') addRewards(event.rewards);
          else if (event.type === 'steam-review') {
            void invalidate('app:notices');
            void invalidate('app:steam-review');
            refreshData.request();
          } else void announceAchievements(event.codes);
          return;
        }
        syncState.update((state) => ({ ...state, [event.provider]: event }));
        if (event.status === 'COMPLETED') {
          const gained = event.achievements ?? 0;
          if (event.quiet && gained === 0 && !event.rewards?.length) return;
          // Un succès tombé en jouant : la page le fête tout de suite, sans rechargement.
          if (event.unlocks?.length) celebrateOnce(event.unlocks);
          toast(
            gained > 0
              ? m.sync_gained({ count: gained, platform: PROVIDER_LABELS[event.provider] })
              : m.sync_done({ platform: PROVIDER_LABELS[event.provider] }),
          );
          if (event.rewards?.length) addRewards(event.rewards, event.moreRewards ?? 0);
          refreshData.request();
        } else if (event.quiet) {
          return;
        } else if (event.status === 'FAILED' || event.status === 'NEEDS_RELINK') {
          toast(syncErrorText(event.error) ?? m.sync_failed(), 'error');
          refreshData.request();
        }
      },
      () => void refreshPresence(),
    );
    return () => {
      stop();
      refreshData.cancel();
    };
  });

  /**
   * Au clic, le cadre de la page demandée remplace l'ancienne sans attendre le serveur. Une page
   * prête en moins de 100 ms, souvent grâce au survol, s'affiche directement : rien ne clignote.
   */
  const SKELETON_DELAY = 100;
  let preview = $state.raw<PagePreview | null>(null);
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  /** Ce qui a été cliqué : `navigating` ne le dit pas. */
  let clicked: EventTarget | null = null;
  beforeNavigate((navigation) => {
    clicked = navigation.type === 'link' ? navigation.event.target : null;
  });
  $effect(() => {
    const { from, to } = navigating;
    const route = to?.route.id;
    // Un filtre, un tri ou une autre discussion change la page en place : elle reste affichée.
    if (!route || from?.url.pathname === to.url.pathname) return;
    if (route.startsWith('/messages') && from?.route.id?.startsWith('/messages')) return;
    const next = previewOf(route, clicked);
    previewTimer = setTimeout(() => (preview = next), SKELETON_DELAY);
    return () => {
      clearTimeout(previewTimer);
      preview = null;
    };
  });

  onNavigate((navigation) => {
    clearTimeout(previewTimer);
    // Le retour arrière n'attend pas : une transition en cours pourrait le bloquer.
    if (!document.startViewTransition || navigation.type === 'popstate') return;
    return new Promise((resolve) => {
      const transition = document.startViewTransition(async () => {
        // L'image de départ est prise : le cadre cède la place à la page.
        preview = null;
        resolve();
        await navigation.complete.catch(() => {});
      });
      // Une navigation plus récente annule la transition : ce n'est pas une erreur.
      transition.ready.catch(() => {});
      transition.finished.catch(() => {});
    });
  });
</script>

<svelte:head>
  <!-- Les pages publiques donnent leur description via `Seo` : une seule balise par page. -->
  <title>Project Achievers</title>
  <meta property="og:site_name" content="Project Achievers" />
</svelte:head>

<a
  href="#contenu"
  class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50"
>
  {m.skip_to_content()}
</a>

{#if navigating.to}
  <div class="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-accent" aria-hidden="true"></div>
{/if}

<header class="sticky top-0 z-40 border-b border-line bg-bg">
  <div class="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-4">
    <a href="/" class="inline-flex shrink-0 rounded text-ink" aria-label="Achievers"
      ><BrandLogo /></a
    >

    <nav
      aria-label={m.nav_main()}
      class="hidden items-center gap-1 md:flex {data.cards
        ? 'shrink-0 whitespace-nowrap lg:ml-4'
        : 'ml-4'}"
    >
      {#each mainLinks as link (link.href)}
        <a
          href={link.href}
          aria-current={isActive(link.href, link.exact) ? 'page' : undefined}
          class="rounded py-1.5 text-sm transition-colors hover:text-ink {data.cards
            ? 'px-1.5 lg:px-3'
            : 'px-3'}"
          class:text-muted={!isActive(link.href, link.exact)}
          class:bg-raised={isActive(link.href, link.exact)}
        >
          {link.label}
        </a>
      {/each}
      <a
        href="/saison"
        aria-label={m.nav_season()}
        aria-current={isActive('/saison', false) ? 'page' : undefined}
        class="season-tab"
      >
        <Flame size={14} aria-hidden="true" />
        <span class="hidden lg:inline">{m.nav_season()}</span>
      </a>
    </nav>

    <div class="ml-auto flex items-center gap-1 sm:gap-2 {data.cards ? 'min-w-0' : ''}">
      {#if data.cards}<ShardWallet {...data.cards} />{/if}
      <button
        type="button"
        class="btn w-9 px-0 text-muted {data.cards
          ? 'min-w-9 xl:w-40 xl:justify-start xl:px-3'
          : 'lg:w-56 lg:justify-start lg:px-3'}"
        onclick={() => (paletteOpen = true)}
        aria-label={`${m.search_game()} Ctrl K`}
      >
        <Search size={15} aria-hidden="true" />
        <!-- Le texte visible fait partie du nom accessible : c'est ce que les lecteurs d'écran
             annoncent, et un nom qui le masquerait ferait mentir le bouton. -->
        <span class="hidden truncate {data.cards ? 'xl:inline' : 'lg:inline'}"
          >{m.search_game()}</span
        >
        <kbd class="ml-auto hidden text-xs {data.cards ? '' : 'lg:inline'}" aria-hidden="true"
          >Ctrl K</kbd
        >
      </button>

      <!-- Le solde d'éclats prend de la place : la langue et l'actualisation la lui laissent sur petit écran. -->
      <span class="btn relative w-9 px-0 text-muted {data.cards ? 'max-lg:hidden' : ''}">
        <Languages size={15} aria-hidden="true" />
        <select
          class="absolute inset-0 cursor-pointer opacity-0"
          aria-label={m.language_label()}
          value={getLocale()}
          onchange={(event) => setLocale(event.currentTarget.value as Locale)}
        >
          {#each locales as locale (locale)}
            <option value={locale}>{LOCALE_LABELS[locale]}</option>
          {/each}
        </select>
      </span>

      {#if data.user}
        {#if data.user.role !== 'USER'}
          <a
            href="/moderation"
            class="btn w-9 px-0 text-muted"
            aria-label={m.moderation()}
            title={m.moderation()}
            aria-current={isActive('/moderation', false) ? 'page' : undefined}
          >
            <ShieldCheck size={15} aria-hidden="true" />
          </a>
        {/if}
        <NotificationBell count={noticeCount} />
        <button
          type="button"
          class="btn w-9 px-0 text-muted {data.cards ? 'max-lg:hidden' : ''}"
          onclick={refresh}
          disabled={syncing}
          aria-label={m.refresh_label()}
          title={m.refresh_label()}
        >
          <RefreshCw
            size={15}
            class={syncing ? 'motion-safe:animate-spin' : ''}
            aria-hidden="true"
          />
        </button>
        <a
          href="/u/{data.user.handle}"
          class="flex items-center gap-2 rounded"
          aria-label={m.nav_profile()}
        >
          <Avatar person={data.user} />
        </a>
      {:else}
        <a href="/connexion" class="btn btn-primary">{m.sign_in()}</a>
      {/if}
    </div>
  </div>
</header>

<main
  id="contenu"
  aria-busy={preview ? true : undefined}
  class="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-12"
>
  {@render children()}
</main>
{#if preview}<PageSkeleton page={preview} />{/if}

<footer class="mx-auto flex max-w-6xl flex-wrap gap-4 px-4 pb-20 text-xs text-muted md:pb-8">
  <a href="/" class="inline-flex rounded hover:text-ink" aria-label="Achievers"
    ><BrandLogo footer /></a
  >
  <a href="/guides" class="hover:text-ink">{m.guides_title()}</a>
  <a href="/confidentialite" class="hover:text-ink">{m.privacy()}</a>
  <a href="/contact" class="hover:text-ink">{m.contact_title()}</a>
  <a href="/developpeurs" class="hover:text-ink">{m.nav_developers()}</a>
  {#if data.user}<a href="/retours" class="hover:text-ink">{m.feedback_title()}</a>{/if}
</footer>

<nav
  aria-label={m.nav_mobile()}
  class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-bg md:hidden"
>
  {#each mobileLinks as link (link.href)}
    {@const Icon = link.icon}
    <a
      href={link.href}
      aria-current={isActive(link.href, link.exact) ? 'page' : undefined}
      class="flex h-14 flex-col items-center justify-center gap-0.5 text-[11px]"
      class:text-accent={isActive(link.href, link.exact)}
      class:text-muted={!isActive(link.href, link.exact)}
    >
      <span class="relative">
        <Icon size={18} aria-hidden="true" />
      </span>
      {link.label}
    </a>
  {/each}
</nav>

{#if data.user && !inSocial}<ChatDock me={data.user.id} />{/if}
{#if data.user}<PushPrompt publicKey={data.pushKey} />{/if}
{#if data.user}
  <SteamPrivacyPrompt userId={data.user.id} issue={data.steamPrivacy} />
  <SteamReviewPrompt userId={data.user.id} reviews={data.steamReviews} />
{/if}
<CommandPalette bind:open={paletteOpen} />
{#if withoutLocale(page.url.pathname) !== '/dev/annonce-saison'}
  <SeasonOpeningPrompt announcement={data.seasonAnnouncement} user={data.user} />
{/if}
<RewardReveal />
<Toasts />
<AchievementPop />
