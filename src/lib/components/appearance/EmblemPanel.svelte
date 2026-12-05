<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import { m } from '#lib/paraglide/messages';
  import Avatar from '#lib/components/Avatar.svelte';
  import { CLAN_FRAMES, frameHint, frameLabel } from '#lib/frames';
  import { shrinkEmblem } from '#lib/emblem';
  import type { ClanDraft } from '#lib/appearance-draft';

  let {
    data,
    show,
    draft,
    onpick,
  }: {
    data: {
      name: string;
      image: string | null;
      pending: boolean;
      choice: string | null;
      earned: string[];
    };
    draft: Pick<ClanDraft, 'emblem' | 'frame'>;
    /** L'onglet affiché : l'image, ou les cadres. */
    show: 'embleme' | 'cadre';
    onpick: (change: Pick<ClanDraft, 'emblem' | 'frame'>) => void;
  } = $props();

  const best = $derived(data.earned.at(-1) ?? null);
  /** L'emblème en cours d'essai : l'image choisie, aucune, ou celle enregistrée. */
  const image = $derived(
    draft.emblem ? ('preview' in draft.emblem ? draft.emblem.preview : null) : data.image,
  );
  const choice = $derived(draft.frame ? draft.frame.value : (data.choice ?? ''));
  const emblem = (frame: string | null) => ({ displayName: data.name, avatarUrl: image, frame });
  /** Le cadre que l'emblème porterait avec ce choix. */
  const shownFor = (value: string) => (value === 'none' ? null : value || best);

  /** L'image reste dans la page, réduite comme à l'envoi ; elle part à la validation. */
  async function pick(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const small = await shrinkEmblem(file).catch(() => file);
    // Une adresse `data:` : la politique de sécurité du site refuse les images `blob:`.
    const preview = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(small);
    });
    onpick({ emblem: { file: small, preview } });
  }
</script>

{#snippet check(on: boolean)}
  {#if on}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
{/snippet}

<div>
  {#if show !== 'cadre'}
    <section class="space-y-3" aria-labelledby="panel-emblem">
      <h3 id="panel-emblem" class="label">{m.clan_image_title()}</h3>
      <div class="flex items-center gap-4">
        <Avatar person={emblem(null)} size={72} />
        <div class="min-w-0 space-y-2">
          <p class="text-sm text-muted">{m.clan_image_help()}</p>
          {#if data.pending && !draft.emblem}
            <p class="text-sm text-muted">{m.clan_image_waiting()}</p>
          {/if}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="btn btn-primary">
          {m.clan_image_choose()}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            class="sr-only"
            onchange={pick}
          />
        </label>
        {#if image}
          <button
            type="button"
            class="btn btn-danger"
            onclick={() => onpick({ emblem: { remove: true } })}
          >
            {m.clan_image_remove()}
          </button>
        {/if}
      </div>
    </section>
  {:else}
    <section class="space-y-3" aria-labelledby="panel-clan-frames">
      <h3 id="panel-clan-frames" class="label">{m.frames_title()}</h3>
      <div class="pick-grid">
        <button
          type="button"
          class="pick"
          aria-pressed={!choice}
          onclick={() => onpick({ frame: { value: '', shown: best } })}
        >
          <Avatar person={emblem(best)} play="always" size={56} />
          {m.frame_clan_best()}
          {@render check(!choice)}
        </button>
        <button
          type="button"
          class="pick"
          aria-pressed={choice === 'none'}
          onclick={() => onpick({ frame: { value: 'none', shown: null } })}
        >
          <Avatar person={emblem(null)} size={56} />
          {m.frame_none()}
          {@render check(choice === 'none')}
        </button>
        {#each CLAN_FRAMES as { frame } (frame)}
          {@const owned = data.earned.includes(frame)}
          <button
            type="button"
            class="pick"
            aria-pressed={choice === frame}
            disabled={!owned}
            title={owned ? undefined : frameHint(frame)}
            onclick={() => onpick({ frame: { value: frame, shown: shownFor(frame) } })}
          >
            <Avatar person={emblem(frame)} play="always" size={56} />
            <span>
              {frameLabel(frame)}
              {#if !owned}<span class="mt-0.5 block font-normal text-muted">{frameHint(frame)}</span
                >{/if}
            </span>
            {@render check(choice === frame)}
          </button>
        {/each}
      </div>
    </section>
  {/if}
</div>
