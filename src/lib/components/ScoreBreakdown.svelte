<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { formatNumber, rarityClassLabel } from '#lib/labels';
  import {
    ACHIEVEMENT_POINTS,
    RARITY_CLASSES,
    achievementPointsOf,
    type ScoreBreakdown,
  } from '#lib/score';
  import HoverDetail from './HoverDetail.svelte';
  import PointsChip from './PointsChip.svelte';

  /**
   * Un score suivi d'un « ? » qui l'explique : d'abord deux lignes (succès, bonus de jeu) et
   * les jeux qui rapportent le plus ; le barème complet se déplie sur demande.
   */
  let {
    score,
    breakdown,
    label,
    testid,
  }: {
    score: number;
    breakdown: ScoreBreakdown;
    /** Ce qu'affiche le total ; par défaut, le nombre seul. */
    label?: string;
    testid?: string;
  } = $props();

  let detailed = $state(false);
  const earned = $derived(achievementPointsOf(breakdown));
  const steps = $derived(breakdown.steps.filter((step) => step.games > 0));
  const bonus = $derived(breakdown.steps.reduce((sum, step) => sum + step.bonus, 0));
</script>

<HoverDetail label={m.score_detail_title()} width={18} {testid}>
  {#snippet trigger()}{label ?? formatNumber(score)}{/snippet}
  <div class="score-detail">
    <p class="score-row">
      <span>{m.stat_achievements()}</span>
      <span class="tabular">{formatNumber(earned)}</span>
    </p>
    <p class="score-row">
      <span>{m.score_steps_title()}</span>
      <span class="tabular">+{formatNumber(bonus)}</span>
    </p>
    <p class="score-row score-total">
      <span>{m.score_total()}</span>
      <span class="tabular">{formatNumber(score)}</span>
    </p>

    {#if breakdown.best.length}
      <p class="score-heading">{m.score_best_title()}</p>
      <ol>
        {#each breakdown.best as game (game.slug)}
          <li>
            <a class="score-line score-game" href="/jeux/{game.slug}" title={game.name}>
              <span class="game-name">{game.name}</span>
              <span class="tabular text-ink">{formatNumber(game.points)}</span>
            </a>
          </li>
        {/each}
      </ol>
    {/if}

    <button
      type="button"
      class="score-toggle"
      aria-expanded={detailed}
      onclick={() => (detailed = !detailed)}
    >
      {detailed ? m.score_hide_detail() : m.score_show_detail()}
    </button>

    {#if detailed}
      <p class="score-heading">{m.stat_achievements()}</p>
      <ul>
        {#each RARITY_CLASSES as rarity (rarity)}
          <li class="score-line">
            <span class="flex items-center gap-1.5">
              <PointsChip {rarity} />
              {rarityClassLabel(rarity)}
            </span>
            <span class="tabular">
              {formatNumber(breakdown.achievements[rarity])} ×
              {ACHIEVEMENT_POINTS[rarity]} =
              <span class="text-ink">
                {formatNumber(breakdown.achievements[rarity] * ACHIEVEMENT_POINTS[rarity])}
              </span>
            </span>
          </li>
        {/each}
      </ul>
      <p class="score-heading">{m.score_steps_title()}</p>
      {#if steps.length}
        <ul>
          {#each steps as step (step.percent)}
            <li class="score-line">
              <span>
                {step.percent === 100
                  ? m.score_step_complete()
                  : m.score_step({ percent: step.percent })}
                · {m.count_games({ count: step.games })}
              </span>
              <span class="tabular text-ink">+{formatNumber(step.bonus)}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="score-line">{m.score_steps_none()}</p>
      {/if}
    {/if}
  </div>
</HoverDetail>

<style>
  .score-detail {
    display: grid;
    gap: 0.125rem;
    font-size: 0.8125rem;
    font-weight: 400;
    color: var(--color-muted);
  }
  .score-row,
  .score-line {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    padding: 0.125rem 0.5rem;
  }
  .score-row {
    padding-block: 0.25rem;
    font-weight: 600;
    color: var(--color-ink);
  }
  .score-total {
    border-top: 1px solid var(--color-line);
    padding-top: 0.375rem;
  }
  .score-heading {
    padding: 0.625rem 0.5rem 0.125rem;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .score-game {
    border-radius: 0.375rem;
  }
  /* Un nom long s'arrête sur deux lignes au lieu d'élargir le détail. */
  .game-name {
    min-width: 0;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .score-line > .tabular {
    flex-shrink: 0;
  }
  .score-game:hover,
  .score-game:focus-visible {
    background: var(--color-raised);
    color: var(--color-ink);
    outline: none;
  }
  .score-toggle {
    margin-top: 0.375rem;
    border-radius: 0.375rem;
    padding: 0.25rem 0.5rem;
    text-align: left;
    font-size: 0.75rem;
    color: var(--color-accent);
  }
  .score-toggle:hover,
  .score-toggle:focus-visible {
    background: var(--color-raised);
    outline: none;
  }
</style>
