<script lang="ts">
  import { m } from '#lib/paraglide/messages';

  /** L'en-tête commun de la collection et des boosters : le titre, et de quoi passer de l'une à l'autre. */
  let { current, daily }: { current: 'collection' | 'boosters'; daily: number } = $props();
</script>

<div class="head">
  <h1>{current === 'collection' ? m.collection_title() : m.boosters_title()}</h1>
  <nav class="tabs" aria-label={m.nav_collection()}>
    <a href="/boosters/collection" aria-current={current === 'collection' ? 'page' : undefined}
      >{m.collection_title()}</a
    >
    <a href="/boosters" aria-current={current === 'boosters' ? 'page' : undefined}
      >{m.boosters_title()}{#if daily}<span>{daily}</span>{/if}</a
    >
  </nav>
</div>

<style>
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 22px;
  }
  h1 {
    font-size: 30px;
    line-height: 1.1;
  }
  .tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: 9px;
    background: rgb(var(--surface));
  }
  a {
    display: flex;
    height: 36px;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    border-radius: 6px;
    font-weight: 600;
    color: rgb(var(--muted));
  }
  a:hover {
    color: rgb(var(--ink));
  }
  a[aria-current] {
    background: rgb(var(--accent));
    color: #fff;
  }
  span {
    min-width: 19px;
    margin-left: 7px;
    border-radius: 9px;
    background: #fff;
    color: #24124f;
    font-size: 12px;
    line-height: 19px;
    text-align: center;
  }
  @media (max-width: 560px) {
    .tabs {
      width: 100%;
    }
    a {
      flex: 1;
      height: 42px;
    }
  }
</style>
