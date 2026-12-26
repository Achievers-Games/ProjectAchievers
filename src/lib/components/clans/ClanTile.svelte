<script lang="ts">
  import type { Snippet } from 'svelte';
  import Avatar from '#lib/components/Avatar.svelte';
  import { artFallback, cssArt } from '#lib/art';
  import { formatNumber } from '#lib/labels';
  import { m } from '#lib/paraglide/messages';
  import type { ClanSummary } from '#lib/server/social';

  let {
    clan,
    rank,
    mine = false,
    children,
  }: {
    clan: Pick<ClanSummary, 'name' | 'slug' | 'image' | 'frame' | 'banner' | 'members' | 'points'>;
    rank: number;
    /** Le clan du joueur : il se repère d'un coup d'œil dans la liste. */
    mine?: boolean;
    /** Les boutons sous la carte (rejoindre…), hors du lien vers le clan. */
    children?: Snippet;
  } = $props();
</script>

<!-- Une carte de clan : sa bannière, son emblème dans son cadre, sa place et ses points. -->
<article class="clan-tile" data-mine={mine || undefined} data-podium={rank <= 3 ? rank : undefined}>
  <a href="/clans/{clan.slug}" class="clan-tile-link">
    <span
      class="clan-tile-art"
      style:--art={clan.banner ? cssArt(clan.banner) : undefined}
      {@attach artFallback(clan.banner)}
      aria-hidden="true"
    ></span>
    <span class="clan-tile-rank tabular">#{rank}</span>
    <span class="clan-tile-body">
      <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={52} />
      <span class="min-w-0 flex-1">
        <span class="block truncate font-semibold" data-testid="clan-name">{clan.name}</span>
        <span class="block text-xs text-muted">
          {m.clan_stat_members()} : {formatNumber(clan.members)}
        </span>
      </span>
      <span class="shrink-0 text-right">
        <span class="tabular block font-bold">{formatNumber(clan.points)}</span>
        <span class="block text-xs text-muted">{m.clans_points()}</span>
      </span>
    </span>
  </a>
  {#if children}
    <div class="clan-tile-actions">{@render children()}</div>
  {/if}
</article>
