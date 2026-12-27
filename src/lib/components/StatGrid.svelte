<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { tierLabel } from '#lib/labels';
  import type { ScoreBreakdown as Breakdown } from '#lib/score';
  import CountUp from './CountUp.svelte';
  import ScoreBreakdown from './ScoreBreakdown.svelte';

  let {
    games,
    unlocked,
    tiers,
    points,
    breakdown,
  }: {
    games: number;
    unlocked: number;
    tiers: number[];
    points: number;
    /** Le détail des points, qui s'ouvre au survol du total. */
    breakdown?: Breakdown;
  } = $props();

  const stats = $derived<
    { label: string; value: number; tier?: number; points?: boolean; detail?: Breakdown }[]
  >([
    { label: m.stat_games(), value: games },
    { label: m.stat_achievements(), value: unlocked },
    ...tiers.map((value, index) => ({ label: tierLabel(index + 1), value, tier: index + 1 })),
    { label: m.stat_points(), value: points, points: true, detail: breakdown },
  ]);
</script>

<!--
  Les points ont la place de leur total : en tête et sur toute la ligne sur téléphone, sur deux
  colonnes (qui complètent la seconde ligne) sur tablette, à la largeur du nombre sur une ligne.
-->
<dl
  class="card grid grid-cols-3 sm:grid-cols-5 xl:grid-cols-[repeat(8,minmax(0,1fr))_auto] sm:divide-x sm:divide-line"
>
  {#each stats as stat (stat.label)}
    <div
      class={[
        'min-w-0 p-4',
        stat.points && 'order-first col-span-3 sm:order-none sm:col-span-2 xl:col-span-1',
      ]}
    >
      <!-- Le « ? » suit le libellé, toujours court : derrière un grand total, il sortait de la case. -->
      <dt class="label">
        {#if stat.detail}
          <ScoreBreakdown
            score={stat.value}
            breakdown={stat.detail}
            label={stat.label}
            testid="stat-points"
          />
        {:else}
          {stat.label}
        {/if}
      </dt>
      <dd class="stat-value tabular mt-1 whitespace-nowrap" data-tier={stat.tier}>
        <CountUp value={stat.value} />
      </dd>
    </div>
  {/each}
</dl>
