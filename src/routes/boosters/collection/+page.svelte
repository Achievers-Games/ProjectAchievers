<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import { editionName } from '#lib/booster-reveal/reveal';
  import { EDITIONS } from '#lib/boosters';
  import {
    bestOwned,
    collectionFloors,
    countCards,
    filterSlots,
    KIND_COLORS,
    ownedEdition,
    type CollectionFloorKey,
    type CollectionShow,
    type CollectionSort,
  } from '#lib/card-collection';
  import CardSheet from '#lib/components/collection/CardSheet.svelte';
  import CollectionCard from '#lib/components/collection/CollectionCard.svelte';
  import CollectionTabs from '#lib/components/collection/CollectionTabs.svelte';
  import MissingCard from '#lib/components/collection/MissingCard.svelte';
  import Pack from '#lib/components/collection/Pack.svelte';
  import { formatNumber, universeLabel } from '#lib/labels';
  import { m } from '#lib/paraglide/messages';
  import type { EditionKind } from '#prisma';

  let { data } = $props();

  let sort = $state<CollectionSort>('univers');
  let show = $state<CollectionShow>('all');
  let only = $state<EditionKind | null>(null);
  let q = $state('');
  let opened = $state<string | null>(null);

  const daily = $derived(data.cards?.daily ?? 0);
  const total = $derived(countCards(data.slots));
  const floors = $derived(collectionFloors(filterSlots(data.slots, { q, show, only }), sort));
  const order = $derived(floors.flatMap((floor) => floor.slots));
  const sheet = $derived(data.slots.find((slot) => slot.id === opened) ?? null);

  function move(direction: -1 | 1) {
    const index = order.findIndex((slot) => slot.id === opened);
    opened = order.at((index + direction) % order.length)?.id ?? opened;
  }

  const SHOWS = [
    ['all', m.collection_show_all],
    ['owned', m.collection_show_owned],
    ['missing', m.collection_show_missing],
  ] as const;
  const SORTS = [
    ['univers', m.collection_sort_universe],
    ['rarete', m.collection_sort_rarity],
    ['date', m.collection_sort_date],
    ['nom', m.collection_sort_name],
  ] as const;
  const PERIODS = {
    day: m.collection_today,
    week: m.floor_week,
    month: m.floor_month,
    older: m.floor_older,
  };
  function floorTitle(key: CollectionFloorKey) {
    if (key.by === 'univers') return universeLabel(key.theme);
    if (key.by === 'rarete')
      return key.kind ? editionName[key.kind]() : m.collection_show_missing();
    return key.by === 'date' ? PERIODS[key.period]() : key.letter;
  }
</script>

<svelte:head><title>{m.collection_title()} — Project Achievers</title></svelte:head>

{#if sheet && data.user}
  <CardSheet
    slot={sheet}
    person={data.user}
    bannerEditionId={data.bannerEditionId}
    onclose={() => (opened = null)}
    onmove={move}
  />
{/if}

<CollectionTabs current="collection" {daily} />

<section class="top">
  <div class="sum">
    <p class="total">
      <b>{formatNumber(total.have)}</b>
      {m.collection_of({ total: formatNumber(total.all) })}
    </p>
    <div class="kinds">
      {#each EDITIONS.toReversed() as kind (kind)}
        {@const count = countCards(data.slots, kind)}
        <button
          type="button"
          style:--c={KIND_COLORS[kind]}
          aria-pressed={only === kind}
          onclick={() => (only = only === kind ? null : kind)}
        >
          <span>{editionName[kind]()}</span><b class="tabular">{count.have} / {count.all}</b>
          <i><i style:width="{count.all ? (count.have / count.all) * 100 : 0}%"></i></i>
        </button>
      {/each}
    </div>
  </div>
  <a class="offer" href="/boosters">
    <span class="minis" aria-hidden="true"
      >{#each { length: Math.max(1, Math.min(3, daily)) } as _, i (i)}<span style:--i={i}
          ><Pack still /></span
        >{/each}</span
    >
    <span
      ><b>{daily ? m.boosters_free({ count: daily }) : m.collection_open()}</b><small
        >{daily ? m.collection_offer_now() : m.collection_offer_shards()}</small
      ></span
    >
  </a>
</section>

<div class="tools">
  <label class="find"
    ><Search size={15} aria-hidden="true" /><input
      class="input"
      type="search"
      placeholder={m.collection_search()}
      aria-label={m.collection_search()}
      bind:value={q}
    /></label
  >
  <div class="seg" role="group" aria-label={m.collection_show()}>
    {#each SHOWS as [id, name] (id)}<button
        type="button"
        aria-pressed={show === id}
        onclick={() => (show = id)}>{name()}</button
      >{/each}
  </div>
  <div class="seg sort" role="group" aria-label={m.collection_sort()}>
    {#each SORTS as [id, name] (id)}<button
        type="button"
        aria-pressed={sort === id}
        onclick={() => (sort = id)}>{name()}</button
      >{/each}
  </div>
</div>

<!-- Les effets des cadres dépassent des cartes : sans cette coupe, la page glisserait de côté. -->
<div class="-mx-4 px-4 max-[1200px]:overflow-x-clip">
  {#each floors as floor (floor.id)}
    <section class="floor" id={floor.id}>
      <header>
        <h2>{floorTitle(floor.key)}</h2>
        <span class="tabular">{floor.have} / {floor.all}</span>
      </header>
      <ul>
        {#each floor.slots as slot (slot.id)}
          {@const edition = ownedEdition(slot, only) ?? ownedEdition(slot, bestOwned(slot))}
          <li>
            <button
              type="button"
              class="tile-btn"
              onclick={() => (opened = slot.id)}
              aria-label={m.booster_inspect({
                name: [slot.name, slot.artwork].filter(Boolean).join(', '),
              })}
            >
              {#if edition}<CollectionCard {slot} {edition} />{:else}<MissingCard {slot} />{/if}
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <p class="none">
      {m.collection_no_match()}
      <button
        type="button"
        onclick={() => {
          q = '';
          show = 'all';
          only = null;
        }}>{m.collection_reset()}</button
      >
    </p>
  {/each}
</div>

<style>
  .top {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 16px;
    margin-bottom: 24px;
  }
  .sum {
    display: grid;
    gap: 14px;
    align-content: space-between;
  }
  .total {
    font-size: 17px;
    color: rgb(var(--muted));
  }
  .total b {
    margin-right: 4px;
    font-size: 46px;
    line-height: 1;
    letter-spacing: -0.03em;
    color: rgb(var(--ink));
  }
  .kinds {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .kinds button {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 8px 6px;
    padding: 10px 12px;
    border: 1px solid rgb(var(--line));
    border-radius: 8px;
    background: rgb(var(--surface));
    text-align: left;
    font-size: 14px;
  }
  .kinds button:hover {
    background: rgb(var(--raised));
  }
  .kinds button[aria-pressed='true'] {
    border-color: var(--c);
    box-shadow: inset 0 0 0 1px var(--c);
  }
  .kinds span {
    font-weight: 600;
    color: var(--c);
  }
  .kinds > button > i {
    grid-column: 1 / -1;
    display: block;
    height: 4px;
    overflow: hidden;
    border-radius: 9px;
    background: rgb(var(--raised));
  }
  .kinds i i {
    display: block;
    height: 100%;
    border-radius: 9px;
    background: var(--c);
  }
  .offer {
    position: relative;
    display: flex;
    align-items: center;
    gap: 18px;
    overflow: hidden;
    padding: 12px 18px;
    border-radius: 10px;
    background: linear-gradient(120deg, #2453c4, #5b34c8 60%, #a33a94);
    text-align: left;
    color: #fff;
  }
  .offer:hover {
    filter: brightness(1.1);
  }
  .offer b {
    display: block;
    font-size: 18px;
    line-height: 1.25;
  }
  .offer small {
    font-size: 14px;
    opacity: 0.88;
  }
  .minis {
    position: relative;
    flex: none;
    width: 92px;
    height: 104px;
  }
  .minis span {
    position: absolute;
    top: 2px;
    left: 12px;
    width: 66px;
    transform-origin: 50% 120%;
    transform: rotate(calc((var(--i) - 1) * 12deg));
    filter: drop-shadow(0 4px 8px rgb(0 0 0 / 0.4));
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 26px;
  }
  .find {
    position: relative;
    width: 220px;
  }
  .find :global(svg) {
    position: absolute;
    left: 11px;
    top: 11px;
    color: rgb(var(--muted));
  }
  .find input {
    padding-left: 34px;
  }
  .seg {
    display: flex;
    border: 1px solid rgb(var(--line));
    border-radius: 6px;
    background: rgb(var(--surface));
  }
  .seg button {
    height: 34px;
    padding: 0 12px;
    border-radius: 5px;
    font-size: 14px;
    color: rgb(var(--muted));
    white-space: nowrap;
  }
  .seg button:hover {
    color: rgb(var(--ink));
  }
  .seg button[aria-pressed='true'] {
    background: rgb(var(--raised));
    color: rgb(var(--ink));
  }
  .sort {
    margin-left: auto;
  }
  .floor {
    margin-bottom: 38px;
    scroll-margin-top: 76px;
  }
  .floor header {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 18px;
  }
  .floor header::after {
    content: '';
    order: 1;
    flex: 1;
    height: 1px;
    background: rgb(var(--line));
  }
  .floor h2 {
    font-size: 20px;
    line-height: 1.2;
  }
  .floor header span {
    order: 2;
    font-size: 14px;
    color: rgb(var(--muted));
  }
  ul {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 24px 20px;
  }
  .tile-btn {
    display: block;
    width: 100%;
    border-radius: 8px;
    text-align: left;
  }
  .none {
    padding: 50px 0;
    text-align: center;
    color: rgb(var(--muted));
  }
  .none button {
    color: rgb(var(--ink));
    text-decoration: underline;
  }
  @media (max-width: 860px) {
    ul {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .top {
      grid-template-columns: 1fr;
    }
    .sort {
      margin-left: 0;
    }
  }
  @media (max-width: 560px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px 14px;
    }
    .kinds {
      gap: 8px;
    }
    .kinds button {
      grid-template-columns: 1fr;
      gap: 3px;
      padding: 9px 10px;
    }
    .kinds i {
      margin-top: 4px;
    }
    .kinds i i {
      margin: 0;
    }
    .find {
      width: 100%;
    }
    .seg {
      flex: 1 1 100%;
    }
    .seg button {
      flex: 1;
      height: 40px;
      padding: 0 6px;
    }
    .minis {
      width: 78px;
      height: 78px;
    }
    .minis span {
      width: 50px;
    }
  }
</style>
