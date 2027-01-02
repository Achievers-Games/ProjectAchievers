<script lang="ts">
  import { KIND_COLORS, ownedEdition, type CollectionSlot } from '#lib/card-collection';
  import { editionName } from '#lib/booster-reveal/reveal';
  import { m } from '#lib/paraglide/messages';

  /** Une étoile par édition qui existe : pleine si elle est gagnée, creuse sinon. */
  let { slot }: { slot: CollectionSlot } = $props();
  const label = $derived(
    slot.kinds
      .map((kind) => {
        const state = ownedEdition(slot, kind) ? m.collection_won() : m.collection_show_missing();
        return `${editionName[kind]()} : ${state}`;
      })
      .join(', '),
  );
</script>

<span class="stars" role="img" aria-label={label} title={label}>
  {#each slot.kinds as kind (kind)}
    {@const won = ownedEdition(slot, kind) !== null}
    <svg viewBox="0 0 32 32">
      <path
        d="M16 2Q18 14 30 16Q18 18 16 30Q14 18 2 16Q14 14 16 2Z"
        fill={won ? KIND_COLORS[kind] : 'none'}
        stroke={KIND_COLORS[kind]}
        stroke-width="2.4"
        opacity={won ? 1 : 0.5}
      />
    </svg>
  {/each}
</span>

<style>
  .stars {
    display: inline-flex;
    gap: 3px;
  }
  svg {
    width: clamp(11px, 5.2cqw, 17px);
    height: auto;
  }
</style>
