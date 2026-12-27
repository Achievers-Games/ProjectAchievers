<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import CountUp from './CountUp.svelte';

  /** L'essentiel du joueur en quatre grands nombres ; le détail par niveau reste sur le profil. */
  let {
    games,
    unlocked,
    cards,
    points,
  }: { games: number; unlocked: number; cards: number; points: number } = $props();
  const stats = $derived([
    { label: m.stat_games(), value: games },
    { label: m.stat_achievements(), value: unlocked },
    { label: '100 %', value: cards },
    { label: m.stat_points(), value: points },
  ]);
</script>

<dl class="grid grid-cols-2 gap-x-10 gap-y-4 sm:flex">
  {#each stats as stat (stat.label)}
    <div class="flex flex-col-reverse">
      <dt class="text-sm text-muted">{stat.label}</dt>
      <dd class="tabular text-3xl font-extrabold tracking-tight sm:text-4xl">
        <CountUp value={stat.value} />
      </dd>
    </div>
  {/each}
</dl>
