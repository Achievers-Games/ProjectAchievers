<script lang="ts">
  import Lock from '@lucide/svelte/icons/lock';
  import { m } from '#lib/paraglide/messages';
  import { unlockHref } from '#lib/activity';
  import { formatRarity, formatRelative } from '#lib/labels';
  import type { friendUnlocks } from '#lib/server/activity';
  import ActivityReactions from './ActivityReactions.svelte';
  import AchievementIcon from './AchievementIcon.svelte';
  import Avatar from './Avatar.svelte';
  import HorizontalRail from './HorizontalRail.svelte';
  import UnlockComments from './UnlockComments.svelte';

  let {
    items,
    open,
  }: {
    items: Awaited<ReturnType<typeof friendUnlocks>>;
    open: (event: MouseEvent, handle: string, id: string) => void;
  } = $props();
</script>

<section class="home-panel space-y-3" aria-labelledby="amis-succes">
  <h2 id="amis-succes">{m.home_friend_unlocks()}</h2>
  {#if items.length}
    <HorizontalRail labelledby="amis-succes">
      {#each items as row (`${row.user.handle}/${row.achievementId}`)}
        <li class="unlock-item">
          <a
            href={unlockHref(row.user.handle, row.achievementId)}
            onclick={(event) => open(event, row.user.handle, row.achievementId)}
            class="unlock-tile"
          >
            <span class="flex items-center gap-1.5">
              <Avatar person={row.user} size={18} />
              <span class="truncate text-xs font-semibold">{row.user.displayName}</span>
              <span class="ml-auto shrink-0 text-xs text-muted"
                >{formatRelative(row.unlockedAt)}</span
              >
            </span>
            <span class="flex items-center gap-2">
              {#if row.iconUrl}
                <AchievementIcon src={row.iconUrl} size={40} />
              {:else}
                <span class="unlock-secret" aria-hidden="true"><Lock size={16} /></span>
              {/if}
              <span class="min-w-0">
                <span class="block truncate text-sm font-semibold"
                  >{row.name ?? m.achievement_hidden()}</span
                >
                <span class="block truncate text-xs text-muted">{row.game.name}</span>
              </span>
            </span>
            {#if row.rarity != null}
              <span class="tabular text-xs text-muted"
                >{m.achievement_rarity({ value: formatRarity(row.rarity) })}</span
              >
            {/if}
          </a>
          <div class="mt-1 flex items-center gap-2 px-1">
            <ActivityReactions
              kind="unlock"
              handle={row.user.handle}
              id={row.achievementId}
              summary={row.reactions}
              signedIn
            />
            <div class="ml-auto">
              <UnlockComments
                handle={row.user.handle}
                id={row.achievementId}
                count={row.count}
                onclick={(event) => open(event, row.user.handle, row.achievementId)}
              />
            </div>
          </div>
        </li>
      {/each}
    </HorizontalRail>
  {:else}
    <p class="text-sm text-muted">{m.home_friend_unlocks_empty()}</p>
  {/if}
</section>
