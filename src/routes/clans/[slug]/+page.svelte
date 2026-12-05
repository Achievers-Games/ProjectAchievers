<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { m } from '#lib/paraglide/messages';
  import Seo from '#lib/components/Seo.svelte';
  import { deserialize, enhance } from '$app/forms';
  import Avatar from '#lib/components/Avatar.svelte';
  import Progress from '#lib/components/Progress.svelte';
  import SiteBadge from '#lib/components/SiteBadge.svelte';
  import StepDots from '#lib/components/StepDots.svelte';
  import { formatDate, formatDateTime, formatNumber } from '#lib/labels';
  import { page } from '$app/state';
  import { beforeNavigate, invalidateAll, replaceState } from '$app/navigation';
  import Palette from '@lucide/svelte/icons/palette';
  import { toast } from '#lib/stores/toast';
  import {
    editClick,
    editKey,
    pointedZone,
    revealZone,
    type ArtChoice,
    type ClanDraft,
    CLAN_TABS,
    tabZone,
    type ClanTab,
  } from '#lib/appearance-draft';
  import EditActions from '#lib/components/appearance/EditActions.svelte';
  import PageBackdrop from '#lib/components/PageBackdrop.svelte';
  import SidePanel from '#lib/components/appearance/SidePanel.svelte';
  import EditSpotlight from '#lib/components/appearance/EditSpotlight.svelte';
  import ArtPanel from '#lib/components/appearance/ArtPanel.svelte';
  import EmblemPanel from '#lib/components/appearance/EmblemPanel.svelte';
  import { cssArt } from '#lib/art';
  import ClanJoin from '#lib/components/clans/ClanJoin.svelte';
  import type { clanDressing } from '#lib/server/clan-appearance';

  let { data } = $props();
  const clan = $derived(data.clan);
  const achievements = $derived(data.achievements);
  const owner = $derived(data.role === 'OWNER');

  type Dressing = NonNullable<Awaited<ReturnType<typeof clanDressing>>>;
  /**
   * Le chef personnalise son clan sur place : emblème, cadre, bannière et fond. Chaque choix ne
   * change que l'aperçu (`draft`) ; tout part au serveur en une fois, à « Valider ».
   */
  let editing = $state(false);
  /** L'onglet ouvert du panneau ; fermé, le mode reste actif et la page reste cliquable. */
  let panel = $state<ClanTab | null>(null);
  let draft = $state<ClanDraft>({});
  let saving = $state(false);
  /** Ce que pointent la souris et le clavier : le projecteur y passe avant l'onglet ouvert. */
  let hovered = $state<string | null>(null);
  let focused = $state<string | null>(null);
  const spot = $derived(hovered ?? focused ?? (panel ? tabZone(panel, 'embleme') : null));
  /** Sans survol (téléphone) et sans rien de désigné, tout ce qui se change reste éclairé. */
  const touch = new MediaQuery('(hover: none)');
  const lit = $derived(
    spot ? (spot === 'fond' ? [] : [spot]) : touch.current ? ['banniere', 'embleme'] : [],
  );
  $effect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-edit-background', hovered === 'fond');
    return () => root.removeAttribute('data-edit-background');
  });
  // Ce que les panneaux ont déjà lu pendant cette personnalisation : un simple aide-mémoire,
  // rien ne s'affiche d'après lui, il n'a pas à être réactif.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const cache = new Map<string, Dressing>();
  const dirty = $derived(Object.keys(draft).length > 0);
  $effect(() => {
    const asked = page.url.searchParams.get('personnaliser');
    if (asked === null || !owner) return;
    editing = true;
    panel = CLAN_TABS.find((tab) => tab === asked) ?? 'embleme';
  });
  const TAB_LABELS = {
    embleme: m.customize_tab_emblem,
    cadre: m.customize_tab_frame,
    banniere: m.customize_tab_banner,
    fond: m.customize_tab_background,
  } satisfies Record<ClanTab, () => string>;

  type Art = { images: string[]; cover: boolean } | null;
  /** Ce que dessine un jeu essayé, sans repasser par le serveur. */
  const preview = (choice: ArtChoice, use: 'banner' | 'background'): Art =>
    choice.kind === 'game' ? { images: [choice.image], cover: use === 'background' } : null;
  /** L'aperçu : le brouillon par-dessus ce qui est enregistré. */
  const image = $derived(
    draft.emblem ? ('preview' in draft.emblem ? draft.emblem.preview : null) : clan.image,
  );
  const frame = $derived(draft.frame ? draft.frame.shown : clan.frame);
  const banner = $derived<Art>(
    draft.banniere ? preview(draft.banniere, 'banner') : data.art.banner,
  );
  const background = $derived<Art>(
    draft.fond ? preview(draft.fond, 'background') : data.art.background,
  );

  function openPanel(which: string) {
    // L'emblème garde l'onglet Cadre s'il est ouvert.
    if (!panel || tabZone(panel, 'embleme') !== which) {
      panel = CLAN_TABS.find((tab) => tab === which) ?? 'embleme';
    }
    revealZone(which);
  }
  /** Un onglet du panneau s'ouvre tel quel : Emblème aussi quand Cadre est ouvert. */
  function showTab(tab: ClanTab) {
    panel = tab;
    revealZone(tabZone(tab, 'embleme'));
  }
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
  function leave() {
    editing = false;
    panel = null;
    draft = {};
    cache.clear();
    forgetAsked();
  }
  /** La valeur qu'attend l'enregistrement : l'identifiant du jeu, ou rien pour aucune image. */
  const gameOf = (choice: ArtChoice) => (choice.kind === 'game' ? choice.id : '');
  async function save() {
    if (!dirty) return leave();
    saving = true;
    const body = new FormData();
    if (draft.emblem) {
      if ('file' in draft.emblem) body.set('image', draft.emblem.file);
      else body.set('removeImage', '1');
    }
    if (draft.frame) body.set('frame', draft.frame.value);
    if (draft.banniere) body.set('banner', gameOf(draft.banniere));
    if (draft.fond) body.set('background', gameOf(draft.fond));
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
  const zone = (which: ClanTab, label?: string) =>
    owner && editing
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
</script>

<Seo
  title="{clan.name} — Project Achievers"
  description="{clan.name} : {m.count_achievements({ count: clan.achievements })}"
  breadcrumbs={[
    { name: m.clans_title(), path: '/clans' },
    { name: clan.name, path: `/clans/${clan.slug}` },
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
    <PageBackdrop images={background.images} fit={background.cover ? 'cover' : 'band'} />
  {/key}
{/if}

{#if owner && editing}
  <!-- Le fond se choisit d'un clic à côté des blocs ; au clavier, par ce bouton. -->
  <div
    class="edit-backdrop"
    data-active={spot === 'fond' ? '' : undefined}
    aria-hidden="true"
  ></div>
  <EditSpotlight zones={lit} />
  <button type="button" class="sr-only" data-edit="fond">
    {m.customize_change({ element: m.background_page() })}
  </button>
{/if}

<div
  class="profile-page mx-auto max-w-3xl space-y-6"
  data-backdrop={background ? '' : undefined}
  data-editing={owner && editing ? '' : undefined}
  data-spot={owner && editing ? spot : undefined}
>
  <a href="/clans" class="text-sm text-muted hover:text-ink">{m.clans_title()}</a>
  <header
    class="profile-banner isolate"
    style:--art={banner ? cssArt(banner.images) : undefined}
    data-art={banner ? '' : undefined}
    {...zone('banniere')}
  >
    {#if owner && editing}
      <button type="button" class="sr-only" data-edit="banniere">
        {m.customize_change({ element: m.banner_title() })}
      </button>
    {/if}
    {#if owner && editing}
      <div class="edit-avatar" {...zone('embleme', m.customize_emblem())}>
        <Avatar name={clan.name} src={image} {frame} size={96} play="always" />
      </div>
    {:else}
      <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={96} play="always" />
    {/if}
    <div class="min-w-0">
      <h1>{clan.name}</h1>
      <p class="text-sm text-muted">{m.clan_founded({ date: formatDate(clan.createdAt) })}</p>
    </div>
    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      {#if owner && !editing}
        <button
          type="button"
          class="btn"
          onclick={() => {
            editing = true;
            panel = 'embleme';
          }}
        >
          <Palette size={14} aria-hidden="true" />
          {m.customize()}
        </button>
      {/if}
      {#if data.role}
        <a
          href={data.requests ? '/clan#demandes' : '/clan'}
          class="btn btn-primary"
          data-testid="clan-manage"
        >
          {data.role === 'MEMBER' ? m.clan_open() : m.clan_manage()}
          {#if data.requests}
            <span class="clan-requests-count tabular" title={m.clan_requests()}>
              {data.requests}
            </span>
          {/if}
        </a>
      {/if}
    </div>
  </header>

  <ClanJoin standing={data.standing} clan={clan.name} />

  {#snippet actions(inline: boolean)}
    <EditActions
      {saving}
      changes={Object.keys(draft).length}
      {inline}
      beside={!inline && Boolean(panel)}
      onsave={save}
      onreset={leave}
    />
  {/snippet}
  {#if owner && editing}
    {@render actions(false)}
    {#if panel}
      {@const tab = panel}
      {@const which = tab === 'cadre' ? 'embleme' : tab}
      {@const source = `/clans/${clan.slug}/apparence?panneau=${which}`}
      <SidePanel title={m.customize()} view={tab} {source} {cache} onclose={closePanel}>
        {#snippet tabs()}
          <div class="panel-tabs" role="tablist" aria-label={m.customize()}>
            {#each CLAN_TABS as each (each)}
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
        {#snippet children(dressing: Dressing, reload)}
          {#if dressing.panel === 'embleme'}
            <EmblemPanel
              show={tab === 'cadre' ? 'cadre' : 'embleme'}
              data={dressing}
              {draft}
              onpick={(change) => Object.assign(draft, change)}
            />
          {:else}
            {@const target = dressing.panel}
            <ArtPanel
              {target}
              data={dressing}
              {source}
              {reload}
              clan
              value={draft[target]}
              onpick={(choice) => (draft[target] = choice)}
            />
          {/if}
        {/snippet}
        {#snippet footer()}{@render actions(true)}{/snippet}
      </SidePanel>
    {/if}
  {/if}

  {#if clan.description || data.moderator}<div class="profile-panel space-y-2">
      {#if clan.description}
        <p class="clan-description text-sm" data-testid="clan-description">
          {clan.description}
        </p>
      {/if}
      {#if data.moderator}
        <div class="flex flex-wrap gap-2">
          <form method="POST" action="?/flagName" use:enhance>
            <button class="btn btn-danger text-xs" title={m.clan_flag_help()}>
              {m.clan_flag()}
            </button>
          </form>
          {#if clan.image}
            <form method="POST" action="?/removeImage" use:enhance>
              <button class="btn btn-danger text-xs">{m.clan_image_remove_mod()}</button>
            </form>
          {/if}
          {#if clan.description}
            <form method="POST" action="?/removeDescription" use:enhance>
              <button class="btn btn-danger text-xs">{m.clan_description_remove_mod()}</button>
            </form>
          {/if}
        </div>
      {/if}
    </div>{/if}

  <dl class="card grid grid-cols-2 divide-x divide-line">
    <div class="p-4">
      <dt class="label">{m.clan_stat_members()}</dt>
      <dd class="stat-value tabular mt-1">{formatNumber(clan.members.length)}</dd>
    </div>
    <div class="p-4">
      <dt class="label">{m.clan_stat_achievements()}</dt>
      <dd class="stat-value tabular mt-1">{formatNumber(clan.achievements)}</dd>
    </div>
  </dl>

  <section class="space-y-2">
    <h2>{m.clan_members()}</h2>
    <ol class="card divide-y divide-line">
      {#each clan.members as member (member.user.handle)}
        <li>
          <a href="/u/{member.user.handle}" class="flex items-center gap-3 p-3 hover:bg-raised">
            <Avatar person={member.user} size={36} />
            <span class="min-w-0 flex-1 truncate text-sm font-medium">
              {member.user.displayName}
            </span>
            {#if member.role === 'OWNER'}
              <span class="text-xs text-muted">{m.clan_role_owner()}</span>
            {:else if member.role === 'OFFICER'}
              <span class="text-xs text-muted">{m.clan_role_officer()}</span>
            {/if}
            <span class="tabular text-sm">{formatNumber(member.achievements)}</span>
          </a>
        </li>
      {/each}
    </ol>
  </section>

  <section class="space-y-2" data-testid="clan-achievements">
    <h2>
      {m.clan_ach_title()}
      <span class="tabular text-sm text-muted">
        {achievements.earned}/{achievements.total}
      </span>
    </h2>
    <p class="text-sm text-muted">{m.clan_ach_note()}</p>
    <ul class="grid gap-2 sm:grid-cols-2">
      {#each achievements.items as item (item.code)}
        <li
          class="card site-card flex gap-3 p-3"
          class:opacity-70={!item.unlockedAt}
          data-tier={item.tier || undefined}
          data-achievers={item.unlockedAt && !item.tier ? '' : undefined}
        >
          <SiteBadge
            icon={achievements.icons[item.icon] ?? ''}
            category={item.secret ? 'secret' : 'clan'}
            unlocked={item.unlockedAt !== null}
            tier={item.tier}
          />
          <div class="min-w-0 flex-1">
            <p class="site-card-title font-medium">{item.title}</p>
            <p class="text-sm text-muted">{item.text}</p>
            {#if item.steps.length}
              <StepDots steps={item.steps} />
            {/if}
            {#if item.next}
              <p class="mt-1 text-xs text-muted">
                {m.ach_next_step({ text: item.next })}
              </p>
            {/if}
            {#if item.progress}
              <div class="mt-1.5">
                <Progress value={item.progress.value} max={item.progress.goal} label={item.title} />
              </div>
              <p class="tabular mt-0.5 text-xs text-muted">
                {formatNumber(Math.min(item.progress.value, item.progress.goal))} / {formatNumber(
                  item.progress.goal,
                )}
              </p>
            {:else if item.unlockedAt}
              <p class="mt-1 text-xs text-muted">{formatDateTime(item.unlockedAt)}</p>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </section>
</div>

<style>
  /* Les demandes d'adhésion qui attendent le chef ou un officier. */
  .clan-requests-count {
    min-width: 1.25rem;
    padding: 0 0.375rem;
    border-radius: 999px;
    background: rgb(var(--danger));
    color: white;
    font-size: 0.75rem;
    line-height: 1.25rem;
    text-align: center;
  }
  /* Les retours à la ligne du chef restent visibles ; un mot trop long ne déborde pas. */
  .clan-description {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
</style>
