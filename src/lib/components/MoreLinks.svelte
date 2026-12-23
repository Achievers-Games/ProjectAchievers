<script lang="ts">
  interface Props {
    title: string;
    links: { href: string; name: string; note?: string }[];
  }

  let { title, links }: Props = $props();
</script>

<!-- Des liens vers les pages voisines : sans eux, les moteurs ne trouvent pas les moins connues. -->
{#if links.length}
  <nav class="space-y-3" aria-label={title}>
    <h2 class="text-base">{title}</h2>
    <ul class="grid gap-2 sm:grid-cols-2">
      {#each links as link (link.href)}
        <li class="min-w-0">
          <a
            href={link.href}
            data-sveltekit-preload-data="false"
            class="card flex items-baseline gap-2 px-3 py-2 text-sm transition-colors hover:bg-raised"
          >
            <span class="min-w-0 truncate">{link.name}</span>
            {#if link.note}<span class="ml-auto shrink-0 text-xs text-muted">{link.note}</span>{/if}
          </a>
        </li>
      {/each}
    </ul>
  </nav>
{/if}
