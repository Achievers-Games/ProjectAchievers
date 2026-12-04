<script lang="ts">
  import { ACHIEVEMENT_POINTS, type RarityClass } from '#lib/score';
  import { rarityClassLabel } from '#lib/labels';

  /** Ce que rapporte un succès, coloré selon sa difficulté : la même pastille partout sur le site. */
  let { rarity, label = false }: { rarity: RarityClass; label?: boolean } = $props();
</script>

<span
  class="points-chip"
  data-rarity={rarity}
  title={label ? undefined : `${rarityClassLabel(rarity)} · +${ACHIEVEMENT_POINTS[rarity]}`}
>
  {#if label}{rarityClassLabel(rarity)}{/if}
  +{ACHIEVEMENT_POINTS[rarity]}
</span>

<style>
  .points-chip {
    --chip: var(--color-muted);
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
    flex-shrink: 0;
    border-radius: 9999px;
    border: 1px solid color-mix(in srgb, var(--chip) 45%, transparent);
    background: color-mix(in srgb, var(--chip) 14%, transparent);
    padding: 0 0.45em;
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 1.5;
    color: var(--chip);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .points-chip[data-rarity='uncommon'] {
    --chip: var(--color-success);
  }
  .points-chip[data-rarity='rare'] {
    --chip: #4b9cf0;
  }
  .points-chip[data-rarity='epic'] {
    --chip: #e5ac24;
  }
</style>
