<script lang="ts">
  import { enhance } from '$app/forms';
  import Avatar from '#lib/components/Avatar.svelte';
  import { artFallback, cssArt } from '#lib/art';
  import { formatNumber } from '#lib/labels';
  import { m } from '#lib/paraglide/messages';
  import { invites } from '#lib/stores/chat';
  import type { ClanSummary } from '#lib/server/social';
  import Shield from '@lucide/svelte/icons/shield';

  let {
    clan,
    browse = true,
  }: {
    /** Le clan du joueur avec sa place, ou rien : l'encart invite alors à en rejoindre un. */
    clan: (ClanSummary & { rank: number; role: 'OWNER' | 'OFFICER' | 'MEMBER' }) | null;
    /** Le lien vers la liste des clans, inutile sur cette liste même. */
    browse?: boolean;
  } = $props();
</script>

{#if clan}
  <section
    class="clan-spotlight"
    style:--art={clan.banner ? cssArt(clan.banner) : undefined}
    {@attach artFallback(clan.banner)}
    aria-labelledby="mon-clan"
    data-testid="my-clan"
  >
    <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={72} play="always" />
    <div class="min-w-0 flex-1 basis-56">
      <p class="clan-spotlight-eyebrow">{m.clans_mine()}</p>
      <h2 id="mon-clan" class="truncate">
        <a href="/clans/{clan.slug}" class="hover:underline">{clan.name}</a>
      </h2>
      <p class="clan-spotlight-stats">
        <span class="clan-spotlight-rank tabular">#{clan.rank}</span>
        <span class="tabular">{formatNumber(clan.points)} {m.clans_points()}</span>
        <span>{m.clan_stat_members()} : {formatNumber(clan.members)}</span>
      </p>
    </div>
    <div class="flex flex-wrap gap-2">
      <form method="POST" action="/clan?/discussion" use:enhance>
        <button class="btn">{m.clan_discussion()}</button>
      </form>
      <a href="/clan" class="btn btn-primary">
        {clan.role === 'MEMBER' ? m.clan_open() : m.clan_manage()}
      </a>
    </div>
  </section>
{:else}
  <section class="clan-spotlight" data-empty aria-labelledby="rejoindre-clan">
    <span class="clan-spotlight-icon" aria-hidden="true"><Shield size={30} /></span>
    <div class="min-w-0 flex-1 basis-56">
      <h2 id="rejoindre-clan">{m.clans_join_title()}</h2>
      <p class="text-sm text-muted">{m.clans_join_text()}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      {#if $invites.clans}
        <a href="/clan" class="btn">
          {m.clan_invites()}
          <span class="social-badge">{$invites.clans}</span>
        </a>
      {/if}
      {#if browse}
        <a href="/clans" class="btn">{m.clans_browse()}</a>
      {/if}
      <a href="/clan" class="btn btn-primary">{m.clans_create_own()}</a>
    </div>
  </section>
{/if}
