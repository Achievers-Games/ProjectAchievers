<script lang="ts">
  import { titleLabel } from '#lib/titles';
  let {
    title,
    showcase = false,
    compact = false,
  }: { title: string | null; showcase?: boolean; compact?: boolean } = $props();
  const label = $derived(title ? titleLabel(title) : null);
</script>

{#if label}<span class="player-title" class:showcase class:compact>{label}</span>{/if}

<style>
  .player-title {
    display: inline-block;
    max-width: 100%;
    padding: 0.3rem 0.6rem;
    border-left: 2px solid #e45b42;
    background: linear-gradient(90deg, #801e1b45, transparent);
    color: #ffb09c;
    font-size: 0.75rem;
    line-height: 1.4;
    font-weight: 800;
    font-style: italic;
    letter-spacing: 0.075em;
    text-transform: uppercase;
    text-shadow: 0 1px 5px #000;
    overflow-wrap: anywhere;
  }
  .showcase {
    padding: 0.65rem 0.7rem;
    font-size: clamp(0.85rem, 1.5vw, 1.15rem);
    border-left-width: 3px;
    color: #ffc9b4;
    background: linear-gradient(90deg, #a32b2266, #50150d1a);
    filter: drop-shadow(0 0 14px #f4432b33);
  }
  .compact {
    padding: 0.25rem 0.3rem;
    font-size: 0.55rem;
    letter-spacing: 0.04em;
    overflow-wrap: normal;
  }
</style>
