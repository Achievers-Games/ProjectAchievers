<script lang="ts">
  import { untrack } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { BOOSTER_PRICE, DAILY_MAX } from '#lib/boosters';
  import { formatNumber, shardMoveText } from '#lib/labels';
  import { m } from '#lib/paraglide/messages';
  import type { ShardMove } from '#lib/shards';
  import Shard from './Shard.svelte';

  /** Le solde d'éclats, toujours visible en haut ; un clic montre d'où il vient et à quoi il sert. */
  let { shards, daily }: { shards: number; daily: number } = $props();
  let open = $state(false);
  let root: HTMLElement;
  let moves = $state.raw<ShardMove[]>([]);
  let gain = $state.raw<{ shards: number } | null>(null);
  let last: number | null = null;

  // Un gain arrivé pendant la visite s'envole sous le solde.
  $effect(() => {
    const now = shards;
    untrack(() => {
      if (last !== null && now > last) gain = { shards: now - last };
      last = now;
    });
  });
  afterNavigate(() => (open = false));

  async function toggle() {
    open = !open;
    if (!open) return;
    const response = await fetch('/boosters/eclats').catch(() => null);
    if (response?.ok) moves = (await response.json()) as ShardMove[];
  }
</script>

<svelte:window
  onclick={(event) => {
    if (open && !root.contains(event.target as Node)) open = false;
  }}
  onkeydown={(event) => event.key === 'Escape' && (open = false)}
/>

<div class="wallet" bind:this={root} data-testid="wallet">
  <button type="button" class="pill" aria-expanded={open} onclick={toggle}>
    <Shard size={17} />
    <span class="sr-only"
      >{m.boosters_shards({ count: shards })} · {m.boosters_daily({
        count: daily,
        max: DAILY_MAX,
      })}</span
    >
    <b class="tabular" aria-hidden="true">{formatNumber(shards)}</b>
    {#if daily}<span class="dot" aria-hidden="true">{daily}</span>{/if}
  </button>
  {#key gain}{#if gain}<span class="gain" aria-hidden="true">+{formatNumber(gain.shards)}</span
      >{/if}{/key}
  {#if open}
    <div class="pop card">
      <p class="sum">
        <Shard size={30} /><b class="tabular">{m.boosters_shards({ count: shards })}</b>
      </p>
      <p class="can">
        {m.shards_afford({ count: Math.max(0, Math.floor(shards / BOOSTER_PRICE)) })}
        {m.boosters_daily({ count: daily, max: DAILY_MAX })}
      </p>
      <a class="btn btn-primary" href="/boosters">{m.collection_open()}</a>
      <ul>
        {#each moves as move (move.id)}
          {@const text = shardMoveText(move)}
          <li>
            <span
              >{text.title}{#if text.detail}<small>{text.detail}</small>{/if}</span
            ><b class="tabular">+{move.shards}</b>
          </li>
        {/each}
      </ul>
      <a class="all" href="/boosters/collection">{m.collection_link()}</a>
    </div>
  {/if}
</div>

<style>
  .wallet {
    position: relative;
  }
  .pill {
    display: flex;
    height: 36px;
    align-items: center;
    gap: 7px;
    padding: 0 12px 0 10px;
    border: 1px solid #6a55c9;
    border-radius: 6px;
    background: linear-gradient(120deg, #24235c, #38205f);
    font-size: 14px;
  }
  .pill:hover {
    background: linear-gradient(120deg, #2e2d78, #48297a);
  }
  .dot {
    position: absolute;
    top: -7px;
    right: -7px;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 9px;
    background: #fff;
    color: #24124f;
    font-size: 12px;
    font-weight: 700;
    line-height: 18px;
    text-align: center;
  }
  .gain {
    position: absolute;
    top: 40px;
    left: 0;
    right: 0;
    text-align: center;
    font-weight: 800;
    font-size: 17px;
    color: #d8c8ff;
    pointer-events: none;
    animation: up 1.7s ease-out both;
  }
  @keyframes up {
    0% {
      opacity: 0;
      transform: translateY(16px);
    }
    15%,
    65% {
      opacity: 1;
      transform: none;
    }
    100% {
      opacity: 0;
      transform: translateY(-12px);
    }
  }
  .pop {
    position: absolute;
    z-index: 60;
    top: 46px;
    right: 0;
    width: 310px;
    padding: 18px;
    box-shadow: 0 20px 50px rgb(0 0 0 / 0.6);
  }
  .sum {
    display: flex;
    align-items: center;
    gap: 9px;
    color: rgb(var(--muted));
  }
  .sum b {
    font-size: 24px;
    line-height: 1;
    color: rgb(var(--ink));
  }
  .can {
    margin: 10px 0 14px;
    font-size: 14px;
    color: rgb(var(--muted));
  }
  .btn {
    width: 100%;
    height: 42px;
  }
  ul {
    margin: 14px 0 8px;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 0;
    border-top: 1px solid rgb(var(--line));
    font-size: 14px;
  }
  small {
    display: block;
    font-size: 13px;
    line-height: 1.3;
    color: rgb(var(--muted));
  }
  .all {
    display: grid;
    width: 100%;
    height: 40px;
    place-items: center;
    font-size: 14px;
    font-weight: 600;
    color: #b9a4ff;
  }
  .all:hover {
    text-decoration: underline;
  }
  @media (prefers-reduced-motion: reduce) {
    .gain {
      display: none;
    }
  }
  @media (max-width: 560px) {
    .pop {
      position: fixed;
      top: 64px;
      left: 12px;
      right: 12px;
      width: auto;
    }
    .pill {
      padding: 0 9px 0 8px;
      gap: 5px;
    }
  }
</style>
