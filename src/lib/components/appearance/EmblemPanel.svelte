<script lang="ts">
  import { enhance } from '$app/forms';
  import Check from '@lucide/svelte/icons/check';
  import { m } from '#lib/paraglide/messages';
  import Avatar from '#lib/components/Avatar.svelte';
  import { CLAN_FRAMES, frameHint, frameLabel } from '#lib/frames';
  import { pickEmblem } from '#lib/emblem';
  import { submitWithToast } from '#lib/forms';

  let {
    data,
    reload,
  }: {
    data: {
      name: string;
      image: string | null;
      pending: boolean;
      choice: string | null;
      earned: string[];
    };
    reload: () => Promise<void>;
  } = $props();

  const submit = submitWithToast({ reset: false, onSuccess: () => void reload() });
  const emblem = (frame: string | null) => ({
    displayName: data.name,
    avatarUrl: data.image,
    frame,
  });
  const best = $derived(data.earned.at(-1) ?? null);
</script>

<div class="space-y-6">
  <section class="space-y-3" aria-labelledby="panel-emblem">
    <h3 id="panel-emblem" class="label">{m.clan_image_title()}</h3>
    <div class="flex items-center gap-4">
      <Avatar person={emblem(null)} size={72} />
      <div class="min-w-0 space-y-2">
        <p class="text-sm text-muted">{m.clan_image_help()}</p>
        {#if data.pending}<p class="text-sm text-muted">{m.clan_image_waiting()}</p>{/if}
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <form method="POST" action="?/emblem" enctype="multipart/form-data" use:enhance={submit}>
        <label class="btn btn-primary">
          {m.clan_image_choose()}
          <input
            type="file"
            name="image"
            accept="image/png,image/jpeg,image/webp,image/gif"
            class="sr-only"
            onchange={pickEmblem}
          />
        </label>
      </form>
      {#if data.image}
        <form method="POST" action="?/emblemRemove" use:enhance={submit}>
          <button class="btn btn-danger">{m.clan_image_remove()}</button>
        </form>
      {/if}
    </div>
  </section>

  <section class="space-y-3" aria-labelledby="panel-clan-frames">
    <h3 id="panel-clan-frames" class="label">{m.frames_title()}</h3>
    <form method="POST" action="?/clanFrame" use:enhance={submit} class="pick-grid">
      <button class="pick" name="frame" value="" aria-pressed={!data.choice}>
        <Avatar person={emblem(best)} play="always" size={56} />
        {m.frame_clan_best()}
        {#if !data.choice}<span class="pick-check" aria-hidden="true"><Check size={12} /></span
          >{/if}
      </button>
      <button class="pick" name="frame" value="none" aria-pressed={data.choice === 'none'}>
        <Avatar person={emblem(null)} size={56} />
        {m.frame_none()}
        {#if data.choice === 'none'}<span class="pick-check" aria-hidden="true"
            ><Check size={12} /></span
          >{/if}
      </button>
      {#each CLAN_FRAMES as { frame } (frame)}
        {@const owned = data.earned.includes(frame)}
        {@const current = data.choice === frame}
        <button
          class="pick"
          name="frame"
          value={frame}
          aria-pressed={current}
          disabled={!owned}
          title={owned ? undefined : frameHint(frame)}
        >
          <Avatar person={emblem(frame)} play="always" size={56} />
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
