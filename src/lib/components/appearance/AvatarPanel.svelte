<script lang="ts">
  import { enhance } from '$app/forms';
  import Check from '@lucide/svelte/icons/check';
  import { m } from '#lib/paraglide/messages';
  import Avatar from '#lib/components/Avatar.svelte';
  import { FRAMES, frameHint, frameLabel } from '#lib/frames';
  import { PROVIDER_LABELS } from '#lib/labels';
  import { submitWithToast } from '#lib/forms';
  import type { ProfileDressing } from '#lib/server/profile-dressing';

  let {
    data,
    reload,
  }: {
    data: Extract<ProfileDressing, { panel: 'avatar' }>;
    reload: () => Promise<void>;
  } = $props();

  const submit = submitWithToast({ reset: false, onSuccess: () => void reload() });
  const person = $derived(data.person);

  /** L'avatar du joueur sous un autre cadre, animation comprise. */
  const framed = (frame: string | null, frameMotionUrl: string | null = null) => ({
    ...person,
    frame,
    frameMotionUrl,
  });
</script>

<div class="space-y-6">
  <section class="space-y-3" aria-labelledby="panel-avatars">
    <h3 id="panel-avatars" class="label">{m.profile_avatar()}</h3>
    <form method="POST" action="?/avatar" use:enhance={submit} class="pick-grid">
      {#each data.avatars as avatar (avatar.url)}
        {@const current = person.avatarUrl === avatar.url}
        <button class="pick" name="avatar" value={avatar.url} aria-pressed={current}>
          <Avatar
            name={person.displayName}
            src={avatar.url}
            motion={avatar.motion}
            frame={null}
            play="always"
            size={56}
          />
          {PROVIDER_LABELS[avatar.provider]}
          {#if current}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
        </button>
      {/each}
      <button class="pick" name="avatar" value="" aria-pressed={!person.avatarUrl}>
        <Avatar name={person.displayName} src={null} frame={null} size={56} />
        {m.profile_initial()}
        {#if !person.avatarUrl}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
          >{/if}
      </button>
    </form>
  </section>

  <section class="space-y-3" aria-labelledby="panel-frames">
    <h3 id="panel-frames" class="label">{m.frames_title()}</h3>
    <form method="POST" action="?/frame" use:enhance={submit} class="pick-grid">
      <button class="pick" name="frame" value="" aria-pressed={!person.frame}>
        <Avatar person={framed(null)} play="always" size={56} />
        {m.frame_none()}
        {#if !person.frame}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
          >{/if}
      </button>
      {#each data.accountFrames as account (account.provider)}
        {@const current = person.frame === account.frameUrl}
        <button class="pick" name="frame" value="compte:{account.provider}" aria-pressed={current}>
          <Avatar
            person={framed(account.frameUrl, account.frameMotionUrl)}
            play="always"
            size={56}
          />
          {PROVIDER_LABELS[account.provider]}
          {#if current}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
        </button>
      {/each}
      {#each FRAMES as frame (frame)}
        {@const owned = data.frames.includes(frame)}
        {@const current = person.frame === frame}
        <button
          class="pick"
          name="frame"
          value={frame}
          aria-pressed={current}
          disabled={!owned}
          title={owned ? undefined : frameHint(frame)}
        >
          <Avatar person={framed(frame)} play="always" size={56} />
          <span>
            {frameLabel(frame)}
            {#if !owned}<span class="mt-0.5 block font-normal text-muted">{frameHint(frame)}</span
              >{/if}
          </span>
          {#if current}<span class="pick-check" aria-hidden="true"><Check size={12} /></span>{/if}
        </button>
      {/each}
    </form>
  </section>
</div>
