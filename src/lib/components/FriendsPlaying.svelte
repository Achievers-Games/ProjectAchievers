<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { formatRelative } from '#lib/labels';
  import type { friendsPlaying } from '#lib/server/queries';
  import Avatar from './Avatar.svelte';
  import GameCard from './GameCard.svelte';
  import GameRail from './GameRail.svelte';

  let { items }: { items: Awaited<ReturnType<typeof friendsPlaying>> } = $props();
</script>

<section class="home-panel" aria-labelledby="amis-jouent">
  <div class="flex items-baseline justify-between gap-4">
    <h2 id="amis-jouent">{m.home_friends_playing()}</h2>
    <a href="/amis" class="text-sm text-muted hover:text-ink">{m.nav_friends()}</a>
  </div>
  {#if items.length}
    <GameRail {items} labelledby="amis-jouent" key={(row) => `${row.user.handle}-${row.game.id}`}>
      {#snippet item(row)}
        <div class="space-y-1.5">
          <a
            href="/u/{row.user.handle}"
            class="flex min-w-0 items-center gap-1.5 text-xs hover:text-ink"
          >
            <Avatar person={row.user} size={20} />
            <span class="truncate font-semibold">{row.user.displayName}</span>
            {#if row.lastPlayedAt}
              <span class="ml-auto shrink-0 text-muted">{formatRelative(row.lastPlayedAt)}</span>
            {/if}
          </a>
          <GameCard
            game={row.game}
            progress={row}
            tier={row.game.tier ?? 1}
            href="/jeux/{row.game.slug}?joueur={encodeURIComponent(row.user.handle)}"
          />
        </div>
      {/snippet}
    </GameRail>
  {:else}
    <p class="text-sm text-muted">{m.home_friends_playing_empty()}</p>
  {/if}
</section>
