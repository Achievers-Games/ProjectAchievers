<script lang="ts">
  import { TIERS } from '#lib/collection';
  import Seo from '#lib/components/Seo.svelte';
  import RankingPrivacyNotice from '#lib/components/RankingPrivacyNotice.svelte';
  import { m } from '#lib/paraglide/messages';
  import Avatar from '#lib/components/Avatar.svelte';
  import Empty from '#lib/components/Empty.svelte';
  import Podium from '#lib/components/Podium.svelte';
  import ScoreBreakdown from '#lib/components/ScoreBreakdown.svelte';
  import PointsChip from '#lib/components/PointsChip.svelte';
  import { RARITY_CLASSES, type RarityClass } from '#lib/score';
  import { tierLabel } from '#lib/labels';

  let { data } = $props();

  const others = $derived(data.ranking.slice(3));
  const hint: Record<RarityClass, () => string> = {
    common: m.score_rarity_common_hint,
    uncommon: m.score_rarity_uncommon_hint,
    rare: m.score_rarity_rare_hint,
    epic: m.score_rarity_epic_hint,
  };
</script>

<Seo title="{m.ranking()} — Project Achievers" description={m.ranking_rules()} />

<div class="mx-auto max-w-3xl space-y-6">
  <div class="space-y-1">
    <h1>{m.ranking()}</h1>
    <p class="text-sm text-muted">{m.ranking_example()}</p>
    <!-- Le barème complet, déplié sur demande : l'exemple suffit pour commencer. -->
    <details class="text-sm">
      <summary class="cursor-pointer text-accent">{m.ranking_how()}</summary>
      <div class="card mt-2 space-y-3 p-3 text-muted">
        <p>{m.ranking_rules()}</p>
        <ul class="space-y-1.5">
          {#each RARITY_CLASSES as rarity (rarity)}
            <li class="flex items-center gap-2">
              <PointsChip {rarity} label />
              <span>{hint[rarity]()}</span>
            </li>
          {/each}
        </ul>
        <p>{m.ranking_steps_rule()}</p>
      </div>
    </details>
    <a href="/clans" class="text-sm text-muted hover:text-ink">{m.clans_title()} →</a>
  </div>
  <RankingPrivacyNotice />

  {#if data.ranking.length === 0}
    <Empty title={m.ranking_collectors_empty()} />
  {:else}
    <Podium collectors={data.ranking.slice(0, 3)} more={false} />
  {/if}

  {#if others.length}
    <ol class="card divide-y divide-line" start="4">
      {#each others as row, index (row.handle)}
        <!-- Le score reste hors du lien : il ouvre son détail sans quitter la page. -->
        <li
          class="flex items-center gap-3 pr-3 transition-colors hover:bg-raised"
          class:bg-raised={row.handle === data.user?.handle}
        >
          <a
            href="/u/{row.handle}"
            aria-current={row.handle === data.user?.handle ? 'true' : undefined}
            class="flex min-w-0 flex-1 items-center gap-3 p-3"
          >
            <span class="tabular w-7 text-right text-xs text-muted">{index + 4}</span>
            <Avatar person={row} size={28} />
            <span class="min-w-0 flex-1 truncate text-sm font-medium">{row.displayName}</span>
            <span class="hidden gap-3 text-xs sm:flex">
              {#each TIERS as tier (tier)}
                {#if row.tiers[tier - 1]}
                  <span class="stat-value !text-xs" data-tier={tier} title={tierLabel(tier)}>
                    {row.tiers[tier - 1]}
                  </span>
                {/if}
              {/each}
            </span>
          </a>
          <span class="tabular text-sm">
            <ScoreBreakdown score={row.score} breakdown={row.breakdown} />
          </span>
        </li>
      {/each}
    </ol>
  {/if}
</div>
