<script lang="ts" module>
  import type { Provider } from '#prisma';

  export interface PlaytimeLine {
    key: string;
    provider: Provider;
    /** La console, quand un compte en couvre plusieurs (PS4, PS5). */
    console: string | null;
    hours: string;
    href: string | null;
    name: string;
  }
</script>

<script lang="ts">
  import HoverDetail from './HoverDetail.svelte';
  import ProviderIcon from './ProviderIcon.svelte';

  /** Le temps de jeu total et ses heures par plateforme ; chaque ligne mène au compte. */
  let { total, lines }: { total: string; lines: PlaytimeLine[] } = $props();
</script>

<HoverDetail label={total} testid="profile-playtime">
  {#snippet trigger()}<span class="text-sm font-semibold text-ink">{total}</span>{/snippet}
  <ul>
    {#each lines as line (line.key)}
      <li>
        <svelte:element
          this={line.href ? 'a' : 'span'}
          href={line.href ?? undefined}
          target={line.href ? '_blank' : undefined}
          rel={line.href ? 'noopener noreferrer' : undefined}
          class="playtime-line"
          aria-label={line.href ? `${line.name} : ${line.hours}` : undefined}
        >
          <ProviderIcon provider={line.provider} />
          {#if line.console}<span class="text-xs font-semibold">{line.console}</span>{/if}
          <span class="tabular ml-auto pl-6 text-ink">{line.hours}</span>
        </svelte:element>
      </li>
    {/each}
  </ul>
</HoverDetail>

<style>
  .playtime-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding: 0.375rem 0.5rem;
    font-size: 0.875rem;
    color: var(--color-muted);
  }
  a.playtime-line:hover,
  a.playtime-line:focus-visible {
    background: var(--color-raised);
    color: var(--color-ink);
    outline: none;
  }
</style>
