<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import { m } from '#lib/paraglide/messages';
  import Avatar from '#lib/components/Avatar.svelte';
  import { FRAMES, frameHint, frameLabel } from '#lib/frames';
  import { PROVIDER_LABELS } from '#lib/labels';
  import type { ProfileDraft } from '#lib/appearance-draft';
  import type { ProfileDressing } from '#lib/server/profile-dressing';

  let {
    data,
    show,
    draft,
    onpick,
  }: {
    data: Extract<ProfileDressing, { panel: 'avatar' }>;
    /** Les essais en cours ; les tuiles cochées les suivent, sinon le réglage enregistré. */
    draft: Pick<ProfileDraft, 'avatar' | 'frame'>;
    /** L'onglet affiché : l'image, ou les cadres. */
    show: 'avatar' | 'cadre';
    onpick: (change: Pick<ProfileDraft, 'avatar' | 'frame'>) => void;
  } = $props();

  const saved = $derived(data.person);
  /** Le cadre enregistré, sous la forme que l'enregistrement attend. */
  const savedFrame = $derived(
    data.accountFrames.find((account) => account.frameUrl === saved.frame)
      ? `compte:${data.accountFrames.find((account) => account.frameUrl === saved.frame)!.provider}`
      : (saved.frame ?? ''),
  );
  const avatarNow = $derived(draft.avatar ? draft.avatar.url : (saved.avatarUrl ?? ''));
  const frameNow = $derived(draft.frame ? draft.frame.value : savedFrame);
  const person = $derived({
    displayName: saved.displayName,
    avatarUrl: draft.avatar ? draft.avatar.url || null : saved.avatarUrl,
    avatarMotionUrl: draft.avatar ? draft.avatar.motion : saved.avatarMotionUrl,
  });

  /** L'avatar en cours d'essai sous un autre cadre, animation comprise. */
  const framed = (frame: string | null, frameMotionUrl: string | null = null) => ({
    ...person,
    frame,
    frameMotionUrl,
  });
</script>

{#snippet check(on: boolean)}
  {#if on}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
{/snippet}

<div>
  {#if show !== 'cadre'}
    <section class="space-y-3" aria-labelledby="panel-avatars">
      <h3 id="panel-avatars" class="label">{m.profile_avatar()}</h3>
      <div class="pick-grid">
        {#each data.avatars as avatar (avatar.url)}
          <button
            type="button"
            class="pick"
            aria-pressed={avatarNow === avatar.url}
            onclick={() => onpick({ avatar: { url: avatar.url, motion: avatar.motion } })}
          >
            <Avatar
              name={saved.displayName}
              src={avatar.url}
              motion={avatar.motion}
              frame={null}
              play="always"
              size={56}
            />
            {PROVIDER_LABELS[avatar.provider]}
            {@render check(avatarNow === avatar.url)}
          </button>
        {/each}
        <button
          type="button"
          class="pick"
          aria-pressed={!avatarNow}
          onclick={() => onpick({ avatar: { url: '', motion: null } })}
        >
          <Avatar name={saved.displayName} src={null} frame={null} size={56} />
          {m.profile_initial()}
          {@render check(!avatarNow)}
        </button>
      </div>
    </section>
  {:else}
    <section class="space-y-3" aria-labelledby="panel-frames">
      <h3 id="panel-frames" class="label">{m.frames_title()}</h3>
      <div class="pick-grid">
        <button
          type="button"
          class="pick"
          aria-pressed={!frameNow}
          onclick={() => onpick({ frame: { value: '', frame: null, motion: null } })}
        >
          <Avatar person={framed(null)} play="always" size={56} />
          {m.frame_none()}
          {@render check(!frameNow)}
        </button>
        {#each data.accountFrames as account (account.provider)}
          {@const value = `compte:${account.provider}`}
          <button
            type="button"
            class="pick"
            aria-pressed={frameNow === value}
            onclick={() =>
              onpick({
                frame: { value, frame: account.frameUrl, motion: account.frameMotionUrl },
              })}
          >
            <Avatar
              person={framed(account.frameUrl, account.frameMotionUrl)}
              play="always"
              size={56}
            />
            {PROVIDER_LABELS[account.provider]}
            {@render check(frameNow === value)}
          </button>
        {/each}
        {#each FRAMES as frame (frame)}
          {@const owned = data.frames.includes(frame)}
          <button
            type="button"
            class="pick"
            aria-pressed={frameNow === frame}
            disabled={!owned}
            title={owned ? undefined : frameHint(frame)}
            onclick={() => onpick({ frame: { value: frame, frame, motion: null } })}
          >
            <Avatar person={framed(frame)} play="always" size={56} />
            <span>
              {frameLabel(frame)}
              {#if !owned}<span class="mt-0.5 block font-normal text-muted">{frameHint(frame)}</span
                >{/if}
            </span>
            {@render check(frameNow === frame)}
          </button>
        {/each}
      </div>
    </section>
  {/if}
</div>
