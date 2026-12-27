<script lang="ts">
  import { subscribeJson } from '#lib/sse';
  import { deserialize, enhance } from '$app/forms';
  import { revealChildren } from '#lib/actions/reveal';
  import { submitWithToast } from '#lib/forms';
  import { m } from '#lib/paraglide/messages';
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import Trophy from '@lucide/svelte/icons/trophy';
  import Scale from '@lucide/svelte/icons/scale';
  import Palette from '@lucide/svelte/icons/palette';
  import { page } from '$app/state';
  import { beforeNavigate, invalidateAll, replaceState } from '$app/navigation';
  import { toast } from '#lib/stores/toast';
  import {
    artValue,
    PROFILE_TABS,
    tabZone,
    type ProfileTab,
    editClick,
    pointedZone,
    revealZone,
    editKey,
    type ArtChoice,
    type ProfileDraft,
  } from '#lib/appearance-draft';
  import EditActions from '#lib/components/appearance/EditActions.svelte';
  import SidePanel from '#lib/components/appearance/SidePanel.svelte';
  import EditChip from '#lib/components/appearance/EditChip.svelte';
  import AvatarPanel from '#lib/components/appearance/AvatarPanel.svelte';
  import TitlePanel from '#lib/components/appearance/TitlePanel.svelte';
  import ArtPanel from '#lib/components/appearance/ArtPanel.svelte';
  import type { ProfileDressing } from '#lib/server/profile-dressing';
  import Avatar from '#lib/components/Avatar.svelte';
  import Discussion from '#lib/components/Discussion.svelte';
  import ProfileShare from '#lib/components/ProfileShare.svelte';
  import ProfileCardArt from '#lib/components/ProfileCardArt.svelte';
  import FinishThemBanner from '#lib/components/FinishThemBanner.svelte';
  import PlayerTitle from '#lib/components/PlayerTitle.svelte';
  import { SEASON_BANNER_REWARD } from '#lib/season';
  import CardInspection from '#lib/components/CardInspection.svelte';
  import PlaytimeBreakdown, { type PlaytimeLine } from '#lib/components/PlaytimeBreakdown.svelte';
  import PageBackdrop from '#lib/components/PageBackdrop.svelte';
  import { artFallback, cssArt } from '#lib/art';
  import Empty from '#lib/components/Empty.svelte';
  import Seo from '#lib/components/Seo.svelte';
  import GameCard from '#lib/components/GameCard.svelte';
  import ProviderIcon from '#lib/components/ProviderIcon.svelte';
  import UnlockComments from '#lib/components/UnlockComments.svelte';
  import RarityBadge from '#lib/components/RarityBadge.svelte';
  import StatGrid from '#lib/components/StatGrid.svelte';
  import { formatDate, formatNumber, formatRelative, PROVIDER_LABELS } from '#lib/labels';
  import { SITE_TOTAL } from '#lib/site-achievements';

  let { data } = $props();
  let inspectBanner = $state(false);
  /**
   * Le mode personnalisation : chaque élément modifiable ouvre son panneau, et chaque choix ne
   * change que l'aperçu (`draft`). Tout part au serveur en une fois, à « Valider ».
   */
  let editing = $state(false);
  /** L'onglet ouvert du panneau ; fermé, le mode reste actif et la page reste cliquable. */
  let panel = $state<ProfileTab | null>(null);
  let draft = $state<ProfileDraft>({});
  let saving = $state(false);
  /** Ce que pointent la souris et le clavier : son contour passe avant celui de l'onglet ouvert. */
  let hovered = $state<string | null>(null);
  let focused = $state<string | null>(null);
  const spot = $derived(hovered ?? focused ?? (panel ? tabZone(panel, 'avatar') : null));
  $effect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-edit-background', hovered === 'fond');
    return () => root.removeAttribute('data-edit-background');
  });
  // Ce que les panneaux ont déjà lu pendant cette personnalisation : un simple aide-mémoire,
  // rien ne s'affiche d'après lui, il n'a pas à être réactif.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const cache = new Map<string, ProfileDressing>();
  const dirty = $derived(Object.keys(draft).length > 0);
  const friendSubmit = submitWithToast();

  const profile = $derived(data.profile);
  let playing = $state<{ name: string; slug: string; platform?: 'PSN' | 'RETRO' } | null>(null);
  $effect(() => {
    const handle = profile.user.handle;
    playing = null;
    let stop: (() => void) | undefined;
    function updateSubscription() {
      stop?.();
      stop = undefined;
      if (document.hidden) return;
      playing = null;
      stop = subscribeJson<typeof playing>(
        `/u/${encodeURIComponent(handle)}/jeu-en-cours`,
        (game) => {
          playing = game;
        },
      );
    }
    updateSubscription();
    document.addEventListener('visibilitychange', updateSubscription);
    return () => {
      stop?.();
      document.removeEventListener('visibilitychange', updateSubscription);
    };
  });
  type Art = typeof profile.banner;
  /** Ce que dessine un choix d'image essayé, sans repasser par le serveur. */
  function preview(choice: ArtChoice, auto: Art, use: 'banner' | 'background'): Art {
    if (choice.kind === 'auto') return auto;
    if (choice.kind === 'steam')
      return { kind: 'steam', images: [choice.url], motion: choice.motion };
    if (choice.kind === 'game') {
      const images = [choice.image];
      return {
        kind: 'game',
        name: choice.name,
        slug: '',
        images,
        completion: null,
        cover: use === 'background',
      };
    }
    return null;
  }
  /** L'aperçu : le brouillon par-dessus ce qui est enregistré. */
  const person = $derived({
    ...profile.user,
    ...(draft.avatar
      ? { avatarUrl: draft.avatar.url || null, avatarMotionUrl: draft.avatar.motion }
      : {}),
    ...(draft.frame ? { frame: draft.frame.frame, frameMotionUrl: draft.frame.motion } : {}),
  });
  const shownTitle = $derived(
    draft.title === undefined ? profile.user.profileTitle : draft.title || null,
  );
  const banner = $derived(
    draft.banniere ? preview(draft.banniere, profile.auto.banner, 'banner') : profile.banner,
  );
  const rewardShown = $derived(
    draft.banniere
      ? draft.banniere.kind === 'reward'
      : profile.rewardBanner === SEASON_BANNER_REWARD,
  );
  const cardBanner = $derived(draft.banniere ? null : data.cardBanner);
  const background = $derived(
    draft.fond ? preview(draft.fond, profile.auto.background, 'background') : profile.background,
  );
  /** La grande image d'abord, les suivantes en secours si elle n'existe pas. */
  const bannerArt = $derived(
    cardBanner?.game.headerUrl ? [cardBanner.game.headerUrl] : (banner?.images ?? []),
  );
  const isMe = $derived(data.user?.id === profile.user.id);
  // `?personnaliser` ouvre le mode personnalisation, `?personnaliser=banniere` son panneau.
  $effect(() => {
    const asked = page.url.searchParams.get('personnaliser');
    if (asked === null || !isMe) return;
    editing = true;
    panel = PROFILE_TABS.find((tab) => tab === asked) ?? 'avatar';
  });
  const TAB_LABELS = {
    avatar: m.customize_tab_avatar,
    cadre: m.customize_tab_frame,
    titre: m.customize_tab_title,
    banniere: m.customize_tab_banner,
    fond: m.customize_tab_background,
  } satisfies Record<ProfileTab, () => string>;
  /** Un onglet, ou l'élément de la page cliqué : l'avatar garde l'onglet Cadre s'il est ouvert. */
  function openPanel(which: string) {
    if (!panel || tabZone(panel, 'avatar') !== which) {
      panel = PROFILE_TABS.find((tab) => tab === which) ?? 'avatar';
    }
    revealZone(which);
  }
  /** Un onglet du panneau s'ouvre tel quel : Avatar aussi quand Cadre est ouvert. */
  function showTab(tab: ProfileTab) {
    panel = tab;
    revealZone(tabZone(tab, 'avatar'));
  }
  /** Le panneau ou le mode ne doivent pas se rouvrir au prochain chargement de la page. */
  function forgetAsked() {
    if (!page.url.searchParams.has('personnaliser')) return;
    const url = new URL(page.url.href);
    url.searchParams.delete('personnaliser');
    replaceState(url, page.state);
  }
  function closePanel() {
    panel = null;
    forgetAsked();
  }
  /** Sortir du mode personnalisation : l'aperçu revient à ce qui est enregistré. */
  function leave() {
    editing = false;
    panel = null;
    draft = {};
    cache.clear();
    forgetAsked();
  }
  async function save() {
    if (!dirty) return leave();
    saving = true;
    const body = new FormData();
    if (draft.avatar) body.set('avatar', draft.avatar.url);
    if (draft.frame) body.set('frame', draft.frame.value);
    if (draft.title !== undefined) body.set('title', draft.title);
    if (draft.banniere) body.set('banner', artValue(draft.banniere));
    if (draft.fond) body.set('background', artValue(draft.fond));
    try {
      const response = await fetch('?/save', {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true' },
      });
      const result = deserialize(await response.text());
      if (result.type === 'success') {
        await invalidateAll();
        leave();
        toast(String(result.data?.success ?? m.customize_saved()));
      } else {
        const message = result.type === 'failure' ? result.data?.error : null;
        toast(String(message ?? m.action_failed()), 'error');
      }
    } catch {
      toast(m.action_failed(), 'error');
    } finally {
      saving = false;
    }
  }
  beforeNavigate((navigation) => {
    if (!editing || !dirty) return;
    // En quittant le site, le navigateur pose lui-même la question.
    if (navigation.willUnload || !confirm(m.customize_leave())) navigation.cancel();
  });
  /** Ce qui fait d'un élément un endroit modifiable, en mode personnalisation seulement. */
  const zone = (which: ProfileTab, label?: string) =>
    isMe && editing
      ? {
          'data-edit': which,
          'data-spot': spot === which ? '' : undefined,
          // Sans libellé, l'élément contient ses propres boutons : un bouton caché le remplace
          // au clavier, plutôt que d'imbriquer des boutons dans un bouton.
          ...(label
            ? { role: 'button', tabindex: 0, 'aria-label': m.customize_change({ element: label }) }
            : {}),
        }
      : {};
  /** L'image de partage n'existe que pour un profil public : sinon, l'avatar seul. */
  const shareImage = $derived(
    profile.user.isPublic ? `/u/${profile.user.handle}/partage.png` : profile.user.avatarUrl,
  );

  /** Depuis un profil, une carte ouvre le jeu tel que ce joueur l'a fait : ses succès, son temps. */
  const gameHref = (card: { slug: string }) =>
    isMe ? undefined : `/jeux/${card.slug}?joueur=${profile.user.handle}`;
  const playedHours = $derived(Math.round(profile.stats.playtimeMinutes / 60));
  /**
   * Le temps de jeu rangé sous le compte qui l'a compté, une ligne par plateforme : PS4 et PS5
   * tiennent toutes deux au compte PlayStation, chacune sur sa ligne. Moins d'une heure ne
   * s'affiche pas.
   */
  const accountRows = $derived(
    profile.user.accounts.map((account) => ({
      account,
      rows: profile.stats.playtimeByPlatform.filter(
        (row) =>
          row.minutes >= 30 &&
          (account.provider === 'PSN'
            ? ['PSN', 'PS4', 'PS5'].includes(row.platform)
            : row.platform === account.provider),
      ),
    })),
  );
  const playtimeLines = $derived<PlaytimeLine[]>(
    accountRows.flatMap(({ account, rows }) =>
      rows.map((row) => ({
        key: row.platform,
        provider: account.provider,
        console: row.platform === 'PS4' || row.platform === 'PS5' ? row.platform : null,
        hours: m.playtime_short({ hours: formatNumber(Math.round(row.minutes / 60)) }),
        href: account.profileUrl,
        name: `${PROVIDER_LABELS[account.provider]} : ${account.displayName}`,
      })),
    ),
  );
  /** Steam est la seule source de temps de jeu : s'il le garde privé, il n'y a rien à additionner. */
  const playtimePrivate = $derived(
    playedHours === 0 && profile.user.accounts.some((account) => account.playtimeHidden),
  );
</script>

<Seo
  title="{profile.user.displayName} — Project Achievers"
  description={m.profile_description({
    achievements: m.count_achievements({ count: profile.stats.unlocked }),
    cards: profile.stats.tiers.reduce((sum, count) => sum + count, 0),
  })}
  shareTitle={m.profile_og_title({ name: profile.user.displayName })}
  shareDescription={m.profile_og_description({
    achievements: m.count_achievements({ count: profile.stats.unlocked }),
    games: m.count_games({ count: profile.stats.games }),
  })}
  image={shareImage}
  imageSize={profile.user.isPublic
    ? {
        width: 1200,
        height: 630,
        alt: m.player_card_alt({ name: profile.user.displayName }),
      }
    : null}
  type="profile"
  jsonLd={{
    '@type': 'ProfilePage',
    mainEntity: {
      '@type': 'Person',
      name: profile.user.displayName,
      alternateName: profile.user.handle,
      ...(profile.user.avatarUrl ? { image: profile.user.avatarUrl } : {}),
    },
  }}
  breadcrumbs={[
    { name: m.nav_community(), path: '/communaute' },
    { name: profile.user.displayName, path: `/u/${profile.user.handle}` },
  ]}
/>

<svelte:window
  onclickcapture={(event) => editing && editClick(event, openPanel)}
  onkeydowncapture={(event) => editing && editKey(event, openPanel)}
  onpointerover={(event) =>
    (hovered = editing && event.pointerType === 'mouse' ? pointedZone(event.target) : null)}
  onfocusin={(event) =>
    (focused =
      editing && event.target instanceof Element && event.target.matches(':focus-visible')
        ? pointedZone(event.target)
        : null)}
  onfocusout={() => (focused = null)}
/>
<svelte:document onpointerleave={() => (hovered = null)} />

{#if background}
  {#key background.images[0]}
    <PageBackdrop
      images={background.images}
      motion={background.kind === 'steam' ? background.motion : null}
      fit={background.kind === 'steam' || background.cover ? 'cover' : 'band'}
    />
  {/key}
{/if}

{#if isMe && editing}
  <!-- Le fond se choisit d'un clic à côté des blocs ; au clavier, par ce bouton. -->
  <div
    class="edit-backdrop"
    data-active={spot === 'fond' ? '' : undefined}
    aria-hidden="true"
  ></div>
  <button type="button" class="sr-only" data-edit="fond">
    {m.customize_change({ element: m.background_page() })}
  </button>
{/if}

<div
  class="profile-page space-y-8"
  use:revealChildren
  data-backdrop={background ? '' : undefined}
  data-editing={isMe && editing ? '' : undefined}
  data-spot={isMe && editing ? spot : undefined}
>
  <header
    class="profile-banner isolate"
    style:--art={cssArt(bannerArt)}
    {@attach artFallback(bannerArt)}
    data-art={cardBanner || banner ? '' : undefined}
    data-card-banner={cardBanner ? '' : undefined}
    {...zone('banniere')}
  >
    {#if isMe && editing}
      <button type="button" class="sr-only" data-edit="banniere">
        {m.customize_change({ element: m.banner_title() })}
      </button>
      <EditChip label={m.customize_tab_banner()} />
    {/if}
    {#if rewardShown}
      <FinishThemBanner />
    {:else if cardBanner}
      {#key cardBanner.assetPath}
        <ProfileCardArt assetPath={cardBanner.assetPath} kind={cardBanner.kind} />
      {/key}
      <button
        type="button"
        class="profile-banner-game"
        aria-label={m.booster_inspect({ name: cardBanner.game.name })}
        aria-haspopup="dialog"
        onclick={() => (inspectBanner = true)}>{cardBanner.game.name}</button
      >
    {:else if banner?.kind === 'game' && banner.slug}
      <a
        href={gameHref(banner) ?? `/jeux/${banner.slug}`}
        class="profile-banner-game"
        title={m.profile_banner_game({ game: banner.name })}
      >
        {banner.name}
      </a>
    {/if}
    {#if isMe && editing}
      <div class="edit-avatar" {...zone('avatar', m.customize_avatar())}>
        <Avatar {person} play="always" size={112} />
        <EditChip label="{m.customize_tab_avatar()} · {m.customize_tab_frame()}" place="below" />
      </div>
    {:else}
      <Avatar person={profile.user} play="always" size={112} />
    {/if}
    <div class="min-w-0">
      <!-- Les succès du site à côté du nom : ce que le joueur regarde en premier sur un profil. -->
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1>{profile.user.displayName}</h1>
        <a class="profile-ach-link" href="/u/{profile.user.handle}/succes">
          <Trophy size={16} aria-hidden="true" />
          {m.ach_profile_link({ count: data.siteAchievements, total: SITE_TOTAL })}
        </a>
      </div>
      {#if isMe && editing}
        <div class="my-2">
          <div class="edit-title" {...zone('titre', m.titles_title())}>
            {#if shownTitle}<PlayerTitle title={shownTitle} />{:else}<span class="edit-title-empty"
                >{m.customize_add_title()}</span
              >{/if}
            {#if shownTitle}<EditChip label={m.customize_tab_title()} place="end" />{/if}
          </div>
        </div>
      {:else if profile.user.profileTitle}<div class="my-2">
          <PlayerTitle title={profile.user.profileTitle} />
        </div>{/if}
      {#if playing}
        <a
          href="/jeux/{playing.slug}"
          class="inline-flex max-w-full items-center gap-2 text-sm text-ink hover:underline"
        >
          <Gamepad2 size={16} class="shrink-0" aria-hidden="true" />
          <span
            >{playing.platform === 'PSN'
              ? m.profile_playing_playstation({ game: playing.name })
              : playing.platform === 'RETRO'
                ? m.profile_playing_retro({ game: playing.name })
                : m.profile_playing_steam({ game: playing.name })}</span
          >
        </a>
      {/if}
      <p class="text-muted">
        {m.member_since({ date: formatDate(profile.user.createdAt) })}
        {#if !profile.user.isPublic}· {m.private_profile()}{/if}
        {#if profile.user.clanMember}
          ·
          <a href="/clans/{profile.user.clanMember.clan.slug}" class="hover:text-ink">
            {profile.user.clanMember.clan.name}
          </a>
        {/if}
      </p>
      <!-- Le total seul ; son détail par plateforme s'ouvre au survol ou d'un clic. -->
      {#if playtimePrivate}
        <p class="text-sm text-muted" data-testid="profile-playtime">{m.playtime_private()}</p>
      {:else if playedHours > 0}
        <PlaytimeBreakdown
          total={m.playtime_overall({ hours: formatNumber(playedHours) })}
          lines={playtimeLines}
        />
      {/if}
      <!-- Les comptes, toujours là : chaque icône mène au profil sur sa plateforme. -->
      <ul class="mt-1 flex flex-wrap items-center gap-3 text-muted">
        {#each profile.user.accounts as account (account.provider)}
          <li>
            <a
              href={account.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="hover:text-ink"
              aria-label="{PROVIDER_LABELS[account.provider]} : {account.displayName}"
            >
              <ProviderIcon provider={account.provider} />
            </a>
          </li>
        {/each}
      </ul>
    </div>
    <!-- Les réglages ou la comparaison, le partage en icônes, l'action principale à droite. -->
    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      {#if data.user && !isMe}
        <a class="btn" href="/comparer?a={data.user.handle}&b={profile.user.handle}">
          <Scale size={14} aria-hidden="true" />
          {m.compare()}
        </a>
      {/if}
      {#if isMe && !editing}
        <button
          type="button"
          class="btn"
          onclick={() => {
            editing = true;
            panel = 'avatar';
          }}
        >
          <Palette size={14} aria-hidden="true" />
          {m.customize()}
        </button>
      {/if}
      <ProfileShare
        handle={profile.user.handle}
        origin={data.origin}
        isPublic={profile.user.isPublic}
      />
      {#if isMe}
        <a class="btn btn-primary" href="/compte">{m.profile_edit()}</a>
      {/if}
      {#if data.relation === 'none'}
        <form method="POST" action="/amis?/add" use:enhance={friendSubmit}>
          <input type="hidden" name="handle" value={profile.user.handle} />
          <button class="btn btn-primary">{m.friend_add()}</button>
        </form>
      {:else if data.relation === 'friends'}
        <form method="POST" action="/amis?/message" use:enhance>
          <input type="hidden" name="id" value={profile.user.id} />
          <button class="btn btn-primary">{m.friend_message()}</button>
        </form>
      {:else if data.relation === 'sent' || data.relation === 'received'}
        <a class="btn" href="/amis">{m.friends_pending()}</a>
      {/if}
    </div>
  </header>
  {#snippet actions(inline: boolean)}
    <EditActions
      {saving}
      changes={Object.keys(draft).length}
      {inline}
      beside={!inline && Boolean(panel)}
      onsave={save}
      onreset={leave}
      background={panel === 'fond'}
      onbackground={() => showTab('fond')}
    />
  {/snippet}
  {#if isMe && editing}
    {@render actions(false)}
    {#if panel}
      {@const tab = panel}
      {@const which = tab === 'cadre' ? 'avatar' : tab}
      {@const source = `/u/${profile.user.handle}/apparence?panneau=${which}`}
      <SidePanel title={m.customize()} view={tab} {source} {cache} onclose={closePanel}>
        {#snippet tabs()}
          <div class="panel-tabs" role="tablist" aria-label={m.customize()}>
            {#each PROFILE_TABS as each (each)}
              <button
                type="button"
                role="tab"
                class="panel-tab"
                aria-selected={tab === each}
                onclick={() => showTab(each)}>{TAB_LABELS[each]()}</button
              >
            {/each}
          </div>
        {/snippet}
        {#snippet children(dressing: ProfileDressing, reload)}
          {#if dressing.panel === 'avatar'}
            <AvatarPanel
              data={dressing}
              show={tab === 'cadre' ? 'cadre' : 'avatar'}
              {draft}
              onpick={(change) => Object.assign(draft, change)}
            />
          {:else if dressing.panel === 'titre'}
            <TitlePanel
              data={dressing}
              value={draft.title}
              onpick={(title) => (draft.title = title)}
            />
          {:else}
            {@const target = dressing.panel}
            <ArtPanel
              {target}
              data={dressing}
              {source}
              {reload}
              value={draft[target]}
              onpick={(choice) => (draft[target] = choice)}
            />
          {/if}
        {/snippet}
        {#snippet footer()}{@render actions(true)}{/snippet}
      </SidePanel>
    {/if}
  {/if}
  {#if inspectBanner && data.cardBanner}
    {@const banner = data.cardBanner}
    <CardInspection card={banner} position={1} total={1} onclose={() => (inspectBanner = false)}>
      {#snippet actions()}
        <a class="btn" href={gameHref(banner.game) ?? `/jeux/${banner.game.slug}`}>
          {m.collection_banner_game_page()}
        </a>
      {/snippet}
    </CardInspection>
  {/if}

  <StatGrid
    games={profile.stats.games}
    unlocked={profile.stats.unlocked}
    tiers={profile.stats.tiers}
    points={profile.stats.points}
    breakdown={profile.stats.breakdown}
  />

  {#if profile.showcase.length}
    <section class="profile-panel space-y-3" aria-labelledby="vitrine">
      <div class="flex items-baseline justify-between gap-4">
        <h2 id="vitrine">{m.showcase_title()}</h2>
        {#if isMe}
          <a href="/compte/vitrine" class="text-sm text-muted hover:text-ink">
            {m.showcase_edit()}
          </a>
        {/if}
      </div>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {#each profile.showcase as card (card.id)}
          <GameCard
            game={card}
            progress={card.progress}
            versions={card.versions}
            tier={card.tier}
            copies={card.copies}
            next={card.next}
            href={gameHref(card)}
            live
          />
        {/each}
      </div>
    </section>
  {/if}

  {#if profile.games.length === 0}
    <Empty title={m.profile_empty()}>
      {isMe ? m.profile_empty_mine() : m.profile_empty_other()}
      {#snippet action()}
        {#if isMe}<a href="/compte" class="btn btn-primary">{m.link_account()}</a>{/if}
      {/snippet}
    </Empty>
  {:else}
    <div class="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section class="profile-panel space-y-3">
        <div class="flex items-baseline justify-between gap-4">
          <h2>{m.stat_games()}</h2>
          <a
            href="/jeux?joueur={profile.user.handle}&tri=progression"
            class="text-sm text-muted hover:text-ink"
          >
            {m.games_see_all({ count: profile.stats.games })}
          </a>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          {#each profile.games as card (card.id)}
            <GameCard
              game={card}
              progress={card.progress}
              versions={card.versions}
              tier={card.tier}
              target={card.target}
              copies={card.copies}
              next={card.next}
              href={gameHref(card)}
            />
          {/each}
        </div>
      </section>

      <section class="profile-panel space-y-3">
        <h2>{m.recent_achievements()}</h2>
        <ul class="card divide-y divide-line">
          {#each profile.recent as item (item.achievement.id)}
            <li class="flex items-center gap-1 transition-colors hover:bg-raised">
              <a href="/succes/{item.achievement.id}" class="block min-w-0 flex-1 p-3">
                <p class="truncate text-sm font-medium">{item.achievement.name}</p>
                <p class="flex justify-between gap-2 text-xs text-muted">
                  <span class="truncate">{item.achievement.game.name}</span>
                  <span class="shrink-0">{formatRelative(item.unlockedAt)}</span>
                </p>
                <RarityBadge rarity={item.achievement.globalRarity} />
              </a>
              {#if data.relation === 'friends' || data.relation === 'self'}
                <div class="pr-2">
                  <UnlockComments
                    handle={profile.user.handle}
                    id={item.achievement.id}
                    count={data.unlockComments.get(item.achievement.id) ?? 0}
                  />
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    </div>
  {/if}
  {#if data.comments}
    <div id="discussion" class="profile-panel scroll-mt-24">
      <Discussion
        comments={data.comments}
        signedIn={Boolean(data.user)}
        signInHref="/connexion?retour=/u/{profile.user.handle}"
        canTranslate={data.canTranslate}
      />
    </div>
  {/if}
</div>
