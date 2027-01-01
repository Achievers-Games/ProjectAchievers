<script lang="ts">
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import { m } from '#lib/paraglide/messages';
  import Seo from '#lib/components/Seo.svelte';
  import { editionLabel } from '#lib/labels';

  let { data } = $props();
</script>

<Seo title="{m.guides_title()} — Achievers" description={m.guides_text()} />

<div class="space-y-10">
  <section class="space-y-4">
    <div>
      <h1>{m.guides_title()}</h1>
      <p class="text-sm text-muted">{m.guides_text()}</p>
    </div>
    {#if data.guides.length}
      <ul class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {#each data.guides as guide (guide.id)}
          <li
            class="card relative flex min-w-0 items-center gap-3 p-2 transition-colors hover:bg-raised"
            data-testid="guide-link"
          >
            <span class="h-12 w-24 shrink-0 overflow-hidden rounded bg-raised">
              {#if guide.game.headerUrl}
                <img
                  src={guide.game.headerUrl}
                  alt=""
                  loading="lazy"
                  class="h-full w-full object-cover"
                />
              {:else}
                <span class="grid h-full place-items-center text-muted" aria-hidden="true">
                  <Gamepad2 size={18} />
                </span>
              {/if}
            </span>
            <span class="min-w-0 flex-1">
              <!-- Toute la carte mène au guide ; le nom du jeu mène à sa fiche. -->
              <a
                href="/jeux/{guide.game.slug}/guides/{guide.id}"
                class="block truncate font-medium after:absolute after:inset-0">{guide.title}</a
              >
              <a
                href="/jeux/{guide.game.slug}"
                title={m.guides_game_page()}
                class="relative z-10 block w-fit max-w-full truncate text-xs text-muted hover:text-ink hover:underline"
                >{guide.game.name}</a
              >
            </span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-sm text-muted">{m.game_guides_empty()}</p>
    {/if}
  </section>

  {#if data.byAchievement.length}
    <section class="space-y-4">
      <div>
        <h2>{m.guides_by_achievement()}</h2>
        <p class="text-sm text-muted">{m.guides_by_achievement_text()}</p>
      </div>
      <ul class="flex flex-wrap gap-2">
        {#each data.byAchievement as game (game.slug)}
          <li class="min-w-0">
            <a
              href="/jeux/{game.slug}"
              class="card flex items-center gap-2 px-3 py-1.5 text-sm transition-colors hover:bg-raised"
            >
              <span class="truncate">{game.name}</span>
              <span class="shrink-0 text-xs text-muted">{editionLabel(game)}</span>
              <span class="tabular shrink-0 text-xs font-medium text-accent">{game.guides}</span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
