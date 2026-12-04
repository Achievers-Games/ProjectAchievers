<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import Seo from '#lib/components/Seo.svelte';
  import { enhance } from '$app/forms';
  import Avatar from '#lib/components/Avatar.svelte';
  import Progress from '#lib/components/Progress.svelte';
  import SiteBadge from '#lib/components/SiteBadge.svelte';
  import StepDots from '#lib/components/StepDots.svelte';
  import { formatDate, formatDateTime, formatNumber } from '#lib/labels';
  import { page } from '$app/state';
  import { replaceState } from '$app/navigation';
  import Palette from '@lucide/svelte/icons/palette';
  import Pencil from '@lucide/svelte/icons/pencil';
  import PageBackdrop from '#lib/components/PageBackdrop.svelte';
  import SidePanel from '#lib/components/appearance/SidePanel.svelte';
  import ArtPanel from '#lib/components/appearance/ArtPanel.svelte';
  import EmblemPanel from '#lib/components/appearance/EmblemPanel.svelte';
  import { cssArt } from '#lib/art';
  import type { clanDressing } from '#lib/server/clan-appearance';

  let { data } = $props();
  const clan = $derived(data.clan);
  const achievements = $derived(data.achievements);
  const owner = $derived(data.role === 'OWNER');

  type ClanPanel = 'embleme' | 'banniere' | 'fond';
  type Dressing = NonNullable<Awaited<ReturnType<typeof clanDressing>>>;
  /** Le chef personnalise son clan sur place : emblème, cadre, bannière et fond. */
  let editing = $state(false);
  let panel = $state<ClanPanel | null>(null);
  $effect(() => {
    const asked = page.url.searchParams.get('personnaliser');
    if (asked === null || !owner) return;
    editing = true;
    if (asked === 'embleme' || asked === 'banniere' || asked === 'fond') panel = asked;
  });
  const PANEL_TITLES = {
    embleme: m.customize_emblem,
    banniere: m.banner_title,
    fond: m.background_page,
  } satisfies Record<ClanPanel, () => string>;
  const open = (which: ClanPanel) => () => (panel = which);
  function closePanel() {
    panel = null;
    if (page.url.searchParams.has('personnaliser')) {
      const url = new URL(page.url.href);
      url.searchParams.delete('personnaliser');
      replaceState(url, page.state);
    }
  }
</script>

<Seo
  title="{clan.name} — Project Achievers"
  description="{clan.name} : {m.count_achievements({ count: clan.achievements })}"
  breadcrumbs={[
    { name: m.clans_title(), path: '/clans' },
    { name: clan.name, path: `/clans/${clan.slug}` },
  ]}
/>

{#if data.art.background}
  <PageBackdrop
    images={data.art.background.images}
    fit={data.art.background.cover ? 'cover' : 'band'}
  />
{/if}

<div
  class="profile-page mx-auto max-w-3xl space-y-6"
  data-backdrop={data.art.background ? '' : undefined}
>
  <a href="/clans" class="text-sm text-muted hover:text-ink">{m.clans_title()}</a>
  {#if owner && editing}
    <div class="customize-bar card" role="region" aria-label={m.customize()}>
      <p class="text-sm">
        <Pencil size={14} class="mr-1 inline" aria-hidden="true" />{m.customize_hint()}
      </p>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn h-8" onclick={open('embleme')}>
          {m.customize_emblem()}
        </button>
        <button type="button" class="btn h-8" onclick={open('banniere')}>
          {m.banner_title()}
        </button>
        <button type="button" class="btn h-8" onclick={open('fond')}>
          {m.background_page()}
        </button>
        <button type="button" class="btn btn-primary h-8" onclick={() => (editing = false)}>
          {m.customize_done()}
        </button>
      </div>
    </div>
  {/if}
  <header
    class="profile-banner isolate"
    style:--art={data.art.banner ? cssArt(data.art.banner.images) : undefined}
    data-art={data.art.banner ? '' : undefined}
  >
    {#if owner && editing}
      <button
        type="button"
        class="edit-spot absolute left-4 top-4 z-10"
        onclick={open('banniere')}
        aria-label={m.customize_change({ element: m.banner_title() })}
      >
        <Pencil size={13} aria-hidden="true" />{m.banner_title()}
      </button>
      <button
        type="button"
        class="edit-avatar"
        onclick={open('embleme')}
        aria-label={m.customize_change({ element: m.customize_emblem() })}
      >
        <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={96} play="always" />
        <span class="edit-avatar-badge" aria-hidden="true"><Pencil size={14} /></span>
      </button>
    {:else}
      <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={96} play="always" />
    {/if}
    <div class="min-w-0">
      <h1>{clan.name}</h1>
      <p class="text-sm text-muted">{m.clan_founded({ date: formatDate(clan.createdAt) })}</p>
    </div>
    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      {#if owner}
        <button
          type="button"
          class="btn"
          aria-pressed={editing}
          onclick={() => (editing = !editing)}
        >
          <Palette size={14} aria-hidden="true" />
          {editing ? m.customize_done() : m.customize()}
        </button>
      {/if}
      {#if data.role}
        <a href="/clan" class="btn btn-primary" data-testid="clan-manage">
          {data.role === 'MEMBER' ? m.clan_open() : m.clan_manage()}
        </a>
      {/if}
    </div>
  </header>

  {#if owner && panel}
    {@const which = panel}
    {#key which}
      <SidePanel
        title={PANEL_TITLES[which]()}
        source="/clans/{clan.slug}/apparence?panneau={which}"
        onclose={closePanel}
      >
        {#snippet children(dressing: Dressing, reload)}
          {#if dressing.panel === 'embleme'}
            <EmblemPanel data={dressing} {reload} />
          {:else}
            <ArtPanel
              target={dressing.panel}
              data={dressing}
              source="/clans/{clan.slug}/apparence?panneau={which}"
              {reload}
              clan
            />
          {/if}
        {/snippet}
      </SidePanel>
    {/key}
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
  /* Les retours à la ligne du chef restent visibles ; un mot trop long ne déborde pas. */
  .clan-description {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
</style>
