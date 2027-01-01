<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import Avatar from '#lib/components/Avatar.svelte';

  interface Suggestion {
    onlineId: string;
    avatarUrl: string | null;
  }

  const listId = $props.id();
  let query = $state('');
  let results = $state<Suggestion[]>([]);
  let chosen = $state<Suggestion | null>(null);
  /** Rien n'est présélectionné : Entrée envoie ce qui est écrit, sauf choix aux flèches. */
  let active = $state(-1);
  let open = $state(false);

  const listed = $derived(open && results.length > 0);

  $effect(() => {
    const term = query.trim();
    if (chosen?.onlineId === term) return;
    chosen = null;
    active = -1;
    if (term.length < 3) {
      results = [];
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/compte/psn?q=${encodeURIComponent(term)}`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        results = await response.json();
        active = -1;
        open = true;
      } catch {
        // Une saisie plus récente a remplacé cette recherche.
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });

  function pick(suggestion: Suggestion) {
    chosen = suggestion;
    query = suggestion.onlineId;
    open = false;
  }

  function keydown(event: KeyboardEvent) {
    if (!listed) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active =
        active < 0 && step < 0
          ? results.length - 1
          : (active + step + results.length) % results.length;
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      pick(results[active]!);
    } else if (event.key === 'Escape') {
      open = false;
    }
  }
</script>

<div class="relative flex min-w-0 max-w-xs flex-1 items-center gap-2">
  {#if chosen}
    <Avatar name={chosen.onlineId} src={chosen.avatarUrl} size={36} />
  {/if}
  <input
    name="onlineId"
    required
    role="combobox"
    aria-label={m.psn_id()}
    aria-autocomplete="list"
    aria-expanded={listed}
    aria-controls={listId}
    aria-activedescendant={listed && active >= 0 ? `${listId}-${active}` : undefined}
    placeholder={m.psn_id_placeholder()}
    autocomplete="off"
    autocapitalize="none"
    spellcheck="false"
    class="input w-full min-w-0"
    bind:value={query}
    onkeydown={keydown}
    onfocus={() => (open = true)}
    onblur={() => setTimeout(() => (open = false), 150)}
  />
  {#if listed}
    <ul
      id={listId}
      role="listbox"
      aria-label={m.psn_id()}
      class="card absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto p-1 shadow-lg"
    >
      {#each results as result, index (result.onlineId)}
        <li
          id="{listId}-{index}"
          role="option"
          aria-selected={index === active}
          class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm {index ===
          active
            ? 'bg-line'
            : ''}"
          onmousedown={(event) => {
            event.preventDefault();
            pick(result);
          }}
          onmouseenter={() => (active = index)}
        >
          <Avatar name={result.onlineId} src={result.avatarUrl} size={32} />
          <span class="min-w-0 truncate">{result.onlineId}</span>
        </li>
      {/each}
    </ul>
  {/if}
</div>
