<script lang="ts">
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
  import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
  import { m } from '#lib/paraglide/messages';
  import { formatRelative } from '#lib/labels';

  interface HomeGuide {
    id: string;
    title: string | null;
    score: number;
    createdAt: Date | string;
    author: { handle: string; displayName: string };
    game: { slug: string; name: string; headerUrl: string | null } | null;
  }

  /** Les derniers guides de jeu : les officiels, et ceux que la communauté a jugés utiles. */
  let {
    official,
    community,
    popular = [],
    compact = false,
  }: {
    official: HomeGuide[];
    community: HomeGuide[];
    /** Les jeux les plus joués qui ont un guide complet. */
    popular?: { slug: string; name: string }[];
    compact?: boolean;
  } = $props();
  /** Le texte autour du pseudo, qui devient un lien vers le profil : l'ordre change selon la langue. */
  const [byBefore, byAfter] = $derived(m.home_guides_by({ name: '{name}' }).split('{name}'));
</script>

{#snippet column(title: string, guides: HomeGuide[], empty: string, showScore: boolean)}
  <div class="min-w-0 space-y-2">
    <h3 class="text-sm font-semibold text-muted">{title}</h3>
    {#if guides.length}
      <ul class="space-y-2">
        {#each guides as guide (guide.id)}
          {#if guide.game}
            <li>
              <!-- Toute la carte mène au guide ; seul le pseudo de l'auteur mène ailleurs. -->
              <div
                class="card relative flex items-center gap-3 p-2 transition-colors hover:bg-raised"
              >
                <span class="h-10 w-20 shrink-0 overflow-hidden rounded bg-raised">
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
                  <a
                    href="/jeux/{guide.game.slug}/guides/{guide.id}"
                    class="block truncate font-medium after:absolute after:inset-0"
                    >{guide.title ?? guide.game.name}</a
                  >
                  <span class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                    <span class="truncate">{guide.game.name}</span>
                    {#if showScore}
                      <span class="tabular flex items-center gap-1" title={m.game_guide_score()}>
                        <ThumbsUp size={12} aria-hidden="true" />{guide.score}
                      </span>
                    {/if}
                    <span>{formatRelative(guide.createdAt)}</span>
                    {#if showScore}
                      <span
                        >{byBefore}<a
                          href="/u/{guide.author.handle}"
                          class="relative z-10 font-medium text-ink hover:underline"
                          >{guide.author.displayName}</a
                        >{byAfter}</span
                      >
                    {/if}
                  </span>
                </span>
              </div>
            </li>
          {/if}
        {/each}
      </ul>
    {:else}
      <p class="text-sm text-muted">{empty}</p>
    {/if}
  </div>
{/snippet}

<section class="space-y-3" aria-labelledby="derniers-guides">
  <h2 id="derniers-guides" class="flex items-center gap-2">
    <BookOpen size={18} aria-hidden="true" />{m.home_guides()}
  </h2>
  <div class={['grid gap-6', !compact && 'md:grid-cols-2']}>
    {@render column(
      m.home_guides_official(),
      compact ? official.slice(0, community.length ? 3 : 4) : official,
      m.home_guides_official_empty(),
      false,
    )}
    {#if !compact || community.length}
      {@render column(
        m.home_guides_community(),
        compact ? community.slice(0, 2) : community,
        m.home_guides_community_empty(),
        true,
      )}
    {/if}
  </div>
  {#if popular.length}
    <div class="space-y-2">
      <h3 class="text-sm font-semibold text-muted">{m.guides_popular()}</h3>
      <ul class="flex flex-wrap gap-2">
        {#each popular as game (game.slug)}
          <li class="min-w-0">
            <a
              href="/jeux/{game.slug}"
              class="card block truncate px-3 py-1.5 text-sm transition-colors hover:bg-raised"
              >{game.name}</a
            >
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  <a href="/guides" class="btn">{m.guides_all()}</a>
</section>
