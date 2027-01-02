<script lang="ts">
  import { enhance } from '$app/forms';
  import { cardLabel, backImage, editionName } from '#lib/booster-reveal/reveal';
  import {
    BOOSTER_PRICE,
    DAILY_MAX,
    DUPLICATE_SHARDS,
    EDITIONS,
    GOLDEN_EVERY,
    MYTHIQUE_PITY,
    RATES,
  } from '#lib/boosters';
  import { KIND_COLORS } from '#lib/card-collection';
  import { cardTilt } from '#lib/card-tilt';
  import BoosterReveal from '#lib/components/BoosterReveal.svelte';
  import CardSheet from '#lib/components/collection/CardSheet.svelte';
  import CollectionTabs from '#lib/components/collection/CollectionTabs.svelte';
  import Pack from '#lib/components/collection/Pack.svelte';
  import Shard from '#lib/components/collection/Shard.svelte';
  import Empty from '#lib/components/Empty.svelte';
  import { submitWithToast } from '#lib/forms';
  import { formatRelative, formatShare, shardMoveText } from '#lib/labels';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import { COMPLETION_SHARDS, SHARD_STEPS } from '#lib/shards';
  import type { EditionKind } from '#prisma';

  let { data, form } = $props();

  const opened = $derived(form && 'opened' in form ? form.opened : null);
  const info = $derived(data.state);
  /** La dernière ouverture déjà révélée : la scène ne rejoue pas après sa fermeture. */
  let seen = $state<string | null>(null);
  /** Les images de boîte choisies depuis la fin d'un booster, par famille de jeu. */
  let covers = $state<Record<string, string>>({});
  let openForm = $state<HTMLFormElement>();
  let dailyButton = $state<HTMLButtonElement>();
  let shardsButton = $state<HTMLButtonElement>();

  const ready = $derived(info.canDraw && !info.playtimeHidden);
  const canDaily = $derived(ready && info.daily > 0);
  const canBuy = $derived(ready && info.shards >= BOOSTER_PRICE);
  const openDaily = () => openForm?.requestSubmit(dailyButton);
  const buy = () => openForm?.requestSubmit(shardsButton);
  /**
   * Le booster suivant, proposé à la fin d'une ouverture : un booster offert d'abord, sinon un
   * booster payé en éclats, dont le prix est alors affiché sur le bouton.
   */
  const next = $derived.by(() => {
    if (canDaily) return { label: m.booster_open_next(), open: openDaily };
    if (canBuy) return { label: m.booster_open_next_shards({ price: BOOSTER_PRICE }), open: buy };
    return null;
  });

  const golden = $derived(info.nextGolden);
  const done = $derived(info.opened % GOLDEN_EVERY);
  const left = $derived(GOLDEN_EVERY - 1 - done);
  const title = $derived(
    golden
      ? m.boosters_next_is_golden()
      : info.daily
        ? m.boosters_free({ count: info.daily })
        : m.boosters_none_left(),
  );
  const help = $derived(
    golden
      ? m.boosters_next_is_golden_help()
      : info.daily
        ? m.boosters_free_help({ max: DAILY_MAX })
        : m.boosters_none_left_help(),
  );
  const chance = (kind: EditionKind) =>
    kind === 'RELIEF' ? 1 - RATES.NORMAL.VIVANTE - RATES.NORMAL.MYTHIQUE : RATES.NORMAL[kind];
  const KIND_HELP = {
    RELIEF: m.edition_relief_help,
    VIVANTE: m.edition_vivante_help,
    MYTHIQUE: m.edition_mythique_help,
  };
  const MOST = SHARD_STEPS.at(-1)!.shards;
  function stepLabel(index: number) {
    const from = formatShare(SHARD_STEPS[index]!.from / 100);
    if (index === 0) return m.shards_step_over({ from });
    const to = formatShare(SHARD_STEPS[index - 1]!.from / 100);
    return index === SHARD_STEPS.length - 1
      ? m.shards_step_under({ to })
      : m.shards_step_between({ from, to });
  }
</script>

{#if opened && seen !== opened.id}
  {#key opened.id}
    <BoosterReveal
      cards={opened.cards}
      kind={opened.kind}
      {next}
      collectionHref="/boosters/collection"
      onclose={() => (seen = opened.id)}
    >
      {#snippet sheet({ card, position, total, onclose, onmove })}
        {@const found = opened.sheets.find((entry) => entry.editionId === card.editionId)}
        {#if found && data.user}
          <CardSheet
            slot={found.slot}
            universe={found.universe}
            kind={card.kind}
            status={card.duplicate
              ? m.boosters_duplicate({ count: card.shards })
              : m.collection_new_card()}
            count="{position} / {total}"
            person={data.user}
            bannerEditionId={data.bannerEditionId}
            coverId={covers[found.slot.familyKey] ?? found.slot.coverId}
            oncover={(editionId) => (covers[found.slot.familyKey] = editionId)}
            {onclose}
            {onmove}
          />
        {/if}
      {/snippet}
    </BoosterReveal>
  {/key}
{/if}

<svelte:head><title>{m.boosters_title()} — Project Achievers</title></svelte:head>

<CollectionTabs current="boosters" daily={info.daily} />

{#if info.playtimeHidden}<p class="warning">
    {m.boosters_playtime_hidden()}
    {m.steam_privacy_how()}
  </p>{/if}

{#if !info.canDraw}
  <Empty title={m.boosters_no_cards()} />
{:else}
  <section class="hero" class:golden>
    <button
      type="button"
      class="stack"
      onclick={canDaily ? openDaily : buy}
      disabled={!canDaily && !canBuy}
      aria-label={canDaily ? m.boosters_open_daily() : m.boosters_buy({ price: BOOSTER_PRICE })}
      use:cardTilt
    >
      {#if info.daily > 2}<span class="under two"><Pack still /></span>{/if}
      {#if info.daily > 1}<span class="under one"><Pack still /></span>{/if}
      <span class="front"><Pack {golden} /></span>
    </button>
    <div class="buy">
      <h2>{title}</h2>
      <p>{help}</p>
      <form
        class="acts"
        bind:this={openForm}
        method="POST"
        action="?/open"
        use:enhance={submitWithToast({ reset: false })}
      >
        <button
          bind:this={dailyButton}
          class="btn btn-primary"
          name="source"
          value="daily"
          disabled={!canDaily}>{m.boosters_open_daily()}</button
        >
        <button
          bind:this={shardsButton}
          class="btn price"
          name="source"
          value="shards"
          disabled={!canBuy}
          >{m.boosters_purchase()} <span><Shard size={17} /> {BOOSTER_PRICE}</span></button
        >
      </form>
      <p class="afford">
        <b>{m.boosters_shards({ count: info.shards })}</b> · {m.shards_afford({
          count: Math.max(0, Math.floor(info.shards / BOOSTER_PRICE)),
        })}
      </p>
    </div>
    <div class="luck">
      <div>
        <p>
          <b>{m.boosters_golden()}</b><span
            >{left ? m.boosters_golden_left({ count: left }) : m.boosters_golden_now()}</span
          >
        </p>
        <div
          class="stars"
          role="img"
          aria-label={m.boosters_opened_progress({ count: done, total: GOLDEN_EVERY })}
        >
          {#each { length: GOLDEN_EVERY } as _, i (i)}<svg
              viewBox="0 0 32 32"
              class:on={i < done}
              class:last={i === GOLDEN_EVERY - 1}
              ><path d="M16 1Q18 14 31 16Q18 18 16 31Q14 18 1 16Q14 14 16 1Z" /></svg
            >{/each}
        </div>
      </div>
      {#if info.eligible.MYTHIQUE}
        <div>
          <p>
            <b>{m.boosters_pity_title()}</b><span
              >{m.boosters_pity_left({ count: MYTHIQUE_PITY - info.pityMythique })}</span
            >
          </p>
          <div class="bar"><i style:width="{(info.pityMythique / MYTHIQUE_PITY) * 100}%"></i></div>
        </div>
      {/if}
    </div>
  </section>
{/if}

<div class="cols">
  <section>
    <h2>{m.shards_earn()}</h2>
    <p class="lead">{m.shards_earn_help()}</p>
    <ul class="steps">
      {#each SHARD_STEPS as step, i (step.from)}
        <li>
          <span>{stepLabel(i)}</span><i style:width="{(step.shards / MOST) * 100}%"></i><b
            class="tabular">{step.shards}</b
          >
        </li>
      {/each}
    </ul>
    <p class="bonus">
      {m.shards_completion_bonus({ min: COMPLETION_SHARDS[0], max: COMPLETION_SHARDS.at(-1)! })}
    </p>
  </section>
  <section>
    <h2>{m.shards_log()}</h2>
    <ul class="log">
      {#each data.moves as move (move.id)}
        {@const text = shardMoveText(move)}
        <li>
          <span
            ><b>{text.title}</b><small
              >{[text.detail, formatRelative(move.at)].filter(Boolean).join(' · ')}</small
            ></span
          >
          <strong class="tabular" class:minus={move.shards < 0}
            >{move.shards > 0 ? '+' : '−'}{Math.abs(move.shards)} <Shard size={14} /></strong
          >
        </li>
      {:else}<li class="lead">{m.shards_log_empty()}</li>{/each}
    </ul>
  </section>
  <section>
    <h2>{m.boosters_rates()}</h2>
    <ul class="rates">
      {#each EDITIONS as kind (kind)}
        <li style:--c={KIND_COLORS[kind]}>
          <img src={backImage(kind)} alt="" loading="lazy" />
          <span
            ><b>{editionName[kind]()}</b><small>{KIND_HELP[kind]()}</small><small
              >{m.boosters_duplicate({ count: DUPLICATE_SHARDS[kind] })}</small
            ></span
          >
          <strong class="tabular">{formatShare(chance(kind), 2)}</strong>
        </li>
      {/each}
    </ul>
  </section>
</div>

{#if data.history.length}
  <section class="history">
    <h2>{m.boosters_history()}</h2>
    <ul>
      {#each data.history as opening (opening.id)}
        <li>
          <time datetime={new Date(opening.createdAt).toISOString()}
            >{new Intl.DateTimeFormat(getLocale(), {
              dateStyle: 'short',
              timeStyle: 'short',
            }).format(new Date(opening.createdAt))}</time
          >
          {#each opening.cards as card, index (index)}<span style:--c={KIND_COLORS[card.kind]}
              >{cardLabel(card)}</span
            >{/each}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .hero {
    position: relative;
    display: grid;
    grid-template-columns: 224px minmax(0, 1fr) 280px;
    align-items: center;
    gap: 72px;
    padding: 34px 40px;
    border-radius: 14px;
    background:
      radial-gradient(circle at 15% 40%, #3c62dd, transparent 42%),
      linear-gradient(115deg, #24409f, #3b2290 52%, #5a2374);
  }
  .hero.golden {
    background:
      radial-gradient(circle at 15% 40%, #c98a25, transparent 42%),
      linear-gradient(115deg, #7a4a10, #4b2208 55%, #341447);
  }
  .stack {
    position: relative;
    display: block;
    width: 100%;
    perspective: 900px;
  }
  .stack:disabled {
    opacity: 0.5;
  }
  .front {
    position: relative;
    display: block;
    filter: drop-shadow(0 18px 24px rgb(0 0 0 / 0.45));
    transform: translateY(var(--hover-lift, 0px)) rotateX(var(--tilt-x, 0deg))
      rotateY(var(--tilt-y, 0deg));
  }
  .under {
    position: absolute;
    inset: 0;
    transform-origin: 50% 100%;
    filter: brightness(0.72);
  }
  .one {
    transform: rotate(5deg) translateX(3%);
  }
  .two {
    transform: rotate(10deg) translateX(6%);
  }
  .buy h2 {
    font-size: 34px;
    line-height: 1.08;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .buy p {
    margin-top: 10px;
    color: rgb(255 255 255 / 0.85);
  }
  .acts {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    margin-top: 22px;
  }
  .acts .btn {
    height: 46px;
    padding: 0 20px;
    font-size: 16px;
  }
  .acts .btn-primary {
    background: #fff;
    color: #24124f;
  }
  .price {
    border-color: rgb(255 255 255 / 0.4);
    background: rgb(10 5 40 / 0.35);
    color: #fff;
  }
  .price:hover {
    background: rgb(10 5 40 / 0.6);
  }
  .price span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-weight: 700;
  }
  .afford {
    font-size: 15px;
  }
  .afford b {
    color: #fff;
  }
  .luck {
    display: grid;
    gap: 26px;
    padding: 22px;
    border-radius: 10px;
    background: rgb(10 5 40 / 0.38);
  }
  .luck p {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 10px;
    margin-bottom: 9px;
    font-size: 14px;
  }
  .luck span {
    color: rgb(255 255 255 / 0.8);
  }
  .stars {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .stars svg {
    flex: 1 1 0;
    min-width: 0;
    fill: rgb(255 255 255 / 0.2);
  }
  .stars .on {
    fill: #fff;
  }
  .stars .last {
    flex-grow: 1.7;
    fill: #fbbf24;
  }
  .bar {
    height: 8px;
    overflow: hidden;
    border-radius: 9px;
    background: rgb(255 255 255 / 0.2);
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 9px;
    background: #fbbf24;
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 44px;
    margin-top: 40px;
  }
  .cols h2 {
    margin-bottom: 12px;
    font-size: 20px;
  }
  .lead,
  .bonus {
    font-size: 15px;
    color: rgb(var(--muted));
  }
  .steps {
    display: grid;
    gap: 9px;
    margin: 14px 0;
    font-size: 14px;
  }
  .steps li {
    display: grid;
    grid-template-columns: 118px minmax(0, 1fr) 24px;
    align-items: center;
    gap: 10px;
  }
  .steps i {
    display: block;
    height: 10px;
    border-radius: 3px;
    background: linear-gradient(90deg, #5b8cff, #a06bff);
  }
  .steps b {
    text-align: right;
  }
  .log li,
  .rates li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 0;
    border-bottom: 1px solid rgb(var(--line));
  }
  .log span,
  .rates span {
    min-width: 0;
    flex: 1;
  }
  .log b {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  small {
    display: block;
    font-size: 13px;
    line-height: 1.4;
    color: rgb(var(--muted));
  }
  .log strong {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
  }
  .minus {
    color: rgb(var(--muted));
  }
  .rates img {
    width: 84px;
    border-radius: 4px;
  }
  .rates b {
    color: var(--c);
  }
  .rates strong {
    font-size: 17px;
  }
  .warning {
    margin-bottom: 16px;
    padding: 12px 14px;
    border-radius: 8px;
    background: rgb(var(--surface));
    font-size: 14px;
  }
  .history {
    margin-top: 40px;
  }
  .history h2 {
    margin-bottom: 12px;
    font-size: 20px;
  }
  .history li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 14px;
    padding: 9px 0;
    border-bottom: 1px solid rgb(var(--line));
    font-size: 14px;
  }
  .history time {
    color: rgb(var(--muted));
  }
  .history span {
    color: var(--c);
  }
  @media (max-width: 1060px) {
    .hero {
      grid-template-columns: 200px minmax(0, 1fr);
      gap: 64px;
    }
    .luck {
      grid-column: 1 / -1;
      grid-template-columns: 1fr 1fr;
    }
    .cols {
      grid-template-columns: 1fr 1fr;
    }
  }
  @media (max-width: 640px) {
    .hero {
      grid-template-columns: 1fr;
      justify-items: center;
      gap: 24px;
      margin-inline: -16px;
      padding: 28px 16px;
      border-radius: 0;
      text-align: center;
    }
    .stack {
      width: 172px;
    }
    .buy {
      width: 100%;
    }
    .buy h2 {
      font-size: 28px;
    }
    .acts {
      align-items: stretch;
    }
    .luck {
      width: 100%;
      grid-template-columns: 1fr;
      gap: 20px;
    }
    .cols {
      grid-template-columns: 1fr;
      gap: 34px;
    }
  }
</style>
