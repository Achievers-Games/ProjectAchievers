<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import HorizontalRail from './HorizontalRail.svelte';

  /** Une rangée de cartes qui défile à la souris comme au doigt, comme le direct. */
  let {
    items,
    key,
    item,
    labelledby,
  }: {
    items: T[];
    key: (entry: T) => string;
    item: Snippet<[T]>;
    labelledby: string;
  } = $props();
</script>

<HorizontalRail {labelledby} class="game-rail">
  {#each items as entry (key(entry))}
    <li>{@render item(entry)}</li>
  {/each}
</HorizontalRail>
