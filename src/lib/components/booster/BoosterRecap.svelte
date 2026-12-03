<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { editionName, type RevealCard } from '#lib/booster-reveal/reveal';

  /**
   * Le récapitulatif d'un booster ouvert : les nouvelles cartes rejoignent la collection, les
   * doublons fondent en éclats. Il propose le booster suivant, la collection, ou de fermer.
   */
  let {
    cards,
    next = null,
    collectionHref = null,
    onclose,
  }: {
    cards: RevealCard[];
    next?: { label: string; open: () => void } | null;
    collectionHref?: string | null;
    onclose: () => void;
  } = $props();
  let openingNext = $state(false);

  const gained = $derived(cards.reduce((sum, card) => sum + card.shards, 0));
  const fresh = $derived(cards.filter((card) => !card.duplicate).length);
  const duplicates = $derived(cards.filter((card) => card.duplicate));
</script>

<!-- Les nouvelles cartes rejoignent la collection ; les doublons fondent en éclats. -->
<section class="collection-recap" aria-live="polite">
  <div class="collection-tray">
    <h3 class="recap-label">{m.booster_recap_new({ count: fresh })}</h3>
    <ul class="collection-miniatures">
      {#each cards.filter((card) => !card.duplicate) as card, index (index)}
        <li
          class="collection-mini"
          data-edition={card.kind.toLowerCase()}
          style:--index={index}
          title="{card.game?.name ?? '—'} · {editionName[card.kind]()}"
        >
          {#if card.game?.headerUrl}<img
              src={card.game.headerUrl}
              alt="{card.game.name} · {editionName[card.kind]()}"
            />{:else}<span>✦</span>{/if}
        </li>
      {/each}
      {#if fresh === 0}<li class="empty-collection">—</li>{/if}
    </ul>
  </div>
  {#if duplicates.length}
    <div class="collection-tray duplicates">
      <h3 class="recap-label">
        {m.booster_recap_duplicates({ count: duplicates.length })}
      </h3>
      <ul class="collection-miniatures">
        {#each duplicates as card, index (index)}
          <li
            class="collection-mini is-duplicate"
            style:--index={fresh + index}
            title="{card.game?.name ?? '—'} · {m.boosters_duplicate({
              count: card.shards,
            })}"
          >
            {#if card.game?.headerUrl}<img
                src={card.game.headerUrl}
                alt="{card.game.name} · {m.boosters_duplicate({ count: card.shards })}"
              />{:else}<span>✦</span>{/if}
            <span class="mini-gain" aria-hidden="true">+{card.shards}</span>
          </li>
        {/each}
      </ul>
      <p class="shard-total">
        <span aria-hidden="true">◆</span>{m.booster_recap_recycled({ count: gained })}
      </p>
    </div>
  {/if}
</section>
<div class="recap-actions">
  {#if next}
    <button
      type="button"
      class="btn btn-primary"
      disabled={openingNext}
      onclick={() => {
        openingNext = true;
        next.open();
      }}>{next.label}</button
    >
  {/if}
  {#if collectionHref}
    <a href={collectionHref} class="btn" onclick={onclose}>{m.collection_link()}</a>
  {/if}
  <button type="button" class="btn" class:btn-primary={!next} onclick={onclose}
    >{m.booster_close()}</button
  >
</div>

<style>
  /* Le récapitulatif : les nouvelles cartes d'un côté, les doublons recyclés de l'autre. */
  .collection-recap {
    display: flex;
    align-items: stretch;
    justify-content: center;
    flex-wrap: wrap;
    gap: 1rem 1.75rem;
    width: min(680px, 100%);
    padding: 1rem 1.5rem;
    border: 1px solid #7ddbe638;
    border-radius: 1rem;
    background: linear-gradient(120deg, #0c1f2ee0, #0c131de0);
    box-shadow:
      inset 0 1px #c9f7ff18,
      0 12px 30px #0005;
    animation: rise-in 600ms ease both;
  }
  .collection-tray {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .collection-tray.duplicates {
    padding-left: 1.75rem;
    border-left: 1px solid #7ddbe626;
  }
  .recap-label {
    margin: 0;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.18em;
    color: #c9f2f7;
  }
  .duplicates .recap-label {
    color: #9db3bc;
  }
  .collection-miniatures {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .collection-mini {
    --edition: var(--relief);
    position: relative;
    display: grid;
    place-items: center;
    width: 56px;
    aspect-ratio: 920 / 600;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--edition) 75%, white);
    border-radius: 4px;
    animation: collect 800ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
    animation-delay: calc(var(--index) * 130ms);
    box-shadow: 0 0 10px color-mix(in srgb, var(--edition) 40%, transparent);
  }
  .collection-mini[data-edition='vivante'] {
    --edition: var(--vivante);
  }
  .collection-mini[data-edition='mythique'] {
    --edition: var(--mythique);
  }
  .collection-mini img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* Un doublon reste visible, éteint : on voit ce qui a été recyclé et ce que ça a rapporté. */
  .collection-mini.is-duplicate {
    border-color: #5d7480;
    box-shadow: none;
  }
  .collection-mini.is-duplicate img {
    filter: grayscale(1) brightness(0.55);
  }
  .mini-gain {
    position: absolute;
    inset: auto 2px 2px auto;
    padding: 0 4px;
    border-radius: 3px;
    background: #061017d9;
    color: #70e8e7;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.4;
  }
  .shard-total {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    color: #e8d8ab;
    font-size: 0.9rem;
    font-weight: 700;
  }
  .shard-total > span {
    color: #70e8e7;
    text-shadow: 0 0 14px #32d9ff;
  }
  .empty-collection {
    color: #66828e;
  }
  .recap-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.6rem;
  }
  @media (max-width: 640px) {
    .collection-recap {
      padding: 0.8rem;
      gap: 0.8rem;
    }
    .collection-mini {
      width: 42px;
    }
    .collection-tray.duplicates {
      padding: 0.8rem 0 0;
      border-left: 0;
      border-top: 1px solid #7ddbe626;
    }
  }
  @keyframes collect {
    from {
      opacity: 0;
      transform: translateY(-55px) scale(1.5) rotate(-8deg);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1) rotate(0);
    }
  }
  @keyframes rise-in {
    from {
      opacity: 0;
      transform: translateY(20px);
    }
  }

  :global(.booster-dialog.reduced) .collection-recap,
  :global(.booster-dialog.reduced) .recap-actions,
  :global(.booster-dialog.reduced) :is(.collection-recap, .recap-actions) *,
  :global(.booster-dialog.reduced) :is(.collection-recap, .recap-actions) *::before,
  :global(.booster-dialog.reduced) :is(.collection-recap, .recap-actions) *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
</style>
