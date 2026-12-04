<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { formatNumber } from '#lib/labels';
  import type { profitableGames } from '#lib/server/recommendations';
  import GameCard from './GameCard.svelte';
  import GameRail from './GameRail.svelte';

  type Profitable = Awaited<ReturnType<typeof profitableGames>>[number];

  /** Les jeux du joueur qui rapportent le plus de points par heure jusqu'au 100 %. */
  let { items }: { items: Profitable[] } = $props();
</script>

<section class="home-panel" aria-labelledby="rentables">
  <div class="space-y-1">
    <h2 id="rentables">{m.home_profitable()}</h2>
    <p class="text-sm text-muted">{m.home_profitable_help()}</p>
  </div>
  <GameRail {items} labelledby="rentables" key={(item) => item.game.id}>
    {#snippet item(entry)}
      <div class="space-y-1.5">
        <GameCard game={entry.game} progress={entry.progress} tier={entry.tier} />
        <p class="px-1 text-xs text-muted tabular">
          <span class="font-semibold text-ink">
            {m.profitable_points({ points: formatNumber(entry.points) })}
          </span>
          · {m.suggestion_hours({ hours: entry.hours })}
        </p>
      </div>
    {/snippet}
  </GameRail>
</section>
