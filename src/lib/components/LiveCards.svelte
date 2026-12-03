<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { flip } from 'svelte/animate';
  import { fly } from 'svelte/transition';
  import Avatar from './Avatar.svelte';
  import ActivityReactions from './ActivityReactions.svelte';
  import CardFx from './CardFx.svelte';
  import CompleteBadge from './CompleteBadge.svelte';
  import { dragScroll } from '#lib/actions/drag-scroll';
  import { pauseEffects } from '#lib/actions/pause-effects';
  import RailArrows from './RailArrows.svelte';
  import { subscribeJson } from '#lib/sse';
  import type { CardDrop } from '#lib/collection';
  import type { ActivityReactions as ReactionSummary } from '#lib/activity';
  import { formatRelative } from '#lib/labels';

  const MAX_DROPS = 12;

  type LiveDrop = CardDrop & { reactions?: ReactionSummary };
  let { initial, signedIn = false }: { initial: LiveDrop[]; signedIn?: boolean } = $props();

  let rail = $state<HTMLUListElement | null>(null);

  let live = $state<LiveDrop[]>([]);

  const keyOf = (drop: CardDrop) => `${drop.user.handle}-${drop.game.slug}`;
  /** Une carte diffusée sans niveau (ancien flux encore ouvert) reste une carte Bronze. */
  const tierOf = (drop: CardDrop) => drop.game.tier ?? 1;
  const copiesOf = (drop: CardDrop) => drop.copies ?? 1;

  // Une carte reçue en direct passe devant celles déjà connues, sans doublon.
  const drops = $derived(
    [...new Map([...live, ...initial].map((drop) => [keyOf(drop), drop])).values()].slice(
      0,
      MAX_DROPS,
    ),
  );

  $effect(() =>
    subscribeJson<CardDrop>('/api/cartes', (drop) => {
      live = [drop, ...live].slice(0, MAX_DROPS);
    }),
  );
</script>

<section class="space-y-3" aria-labelledby="direct">
  <h2 id="direct" class="flex items-center gap-2">
    <span class="live-dot" aria-hidden="true"></span>
    {m.live_title()}
    <span class="text-sm font-normal text-muted">{m.live_subtitle()}</span>
  </h2>

  {#if drops.length === 0}
    <p class="text-sm text-muted">{m.live_empty()}</p>
  {:else}
    <div class="relative min-w-0">
      <ul class="live-rail" aria-live="polite" bind:this={rail} use:dragScroll>
        {#each drops as drop (keyOf(drop))}
          <li animate:flip={{ duration: 250 }} in:fly={{ x: -40, duration: 300 }}>
            <a
              href="/jeux/{drop.game.slug}"
              class="drop-tile"
              use:pauseEffects
              data-tier={tierOf(drop)}
              data-copies={copiesOf(drop) > 1 ? copiesOf(drop) : undefined}
            >
              {#if drop.game.headerUrl}
                <img src={drop.game.headerUrl} alt="" loading="lazy" class="drop-image" />
              {/if}
              {#if copiesOf(drop) > 1}
                <CardFx copies={copiesOf(drop)} image={drop.game.headerUrl} />
              {/if}
              <span class="drop-body">
                <span class="flex items-center gap-1.5">
                  <Avatar person={drop.user} size={18} />
                  <span class="truncate text-xs font-semibold">{drop.user.displayName}</span>
                </span>
                <span class="drop-title block truncate text-sm font-bold">{drop.game.name}</span>
                <span class="flex items-center justify-between gap-2">
                  <CompleteBadge tier={tierOf(drop)} copies={copiesOf(drop)} />
                  <span class="text-xs text-muted">{formatRelative(drop.unlockedAt)}</span>
                </span>
              </span>
            </a>
            <div class="mt-1 px-1">
              <ActivityReactions
                kind="card"
                handle={drop.user.handle}
                id={drop.game.slug}
                summary={drop.reactions}
                {signedIn}
              />
            </div>
          </li>
        {/each}
      </ul>
      <RailArrows {rail} />
    </div>
  {/if}
</section>
