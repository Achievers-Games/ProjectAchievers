<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance } from '$app/forms';
  import ActionButton from '#lib/components/ActionButton.svelte';
  import Avatar from '#lib/components/Avatar.svelte';
  import { frameLabel, isFrame } from '#lib/frames';
  import Empty from '#lib/components/Empty.svelte';
  import SocialNav from '#lib/components/SocialNav.svelte';
  import { submitWithToast } from '#lib/forms';

  let { data } = $props();
  const submit = submitWithToast();
  /** Les réglages gardent ce qui vient d'être enregistré, au lieu de vider le champ. */
  const keep = submitWithToast({ reset: false });

  const DESCRIPTION_MAX = 280;
  /** Repart de la présentation enregistrée à chaque rechargement de la page. */
  let description = $derived(data.membership?.clan.description ?? '');

  const EMBLEM_SIZE = 256;
  /** Le navigateur recadre et réduit l'image : le serveur ne reçoit qu'un petit carré. */
  async function shrink(file: File) {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = EMBLEM_SIZE;
    canvas.height = EMBLEM_SIZE;
    canvas
      .getContext('2d')
      ?.drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        (bitmap.height - side) / 2,
        side,
        side,
        0,
        0,
        EMBLEM_SIZE,
        EMBLEM_SIZE,
      );
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.85));
    return blob ? new File([blob], 'emblem', { type: blob.type }) : file;
  }

  async function pick(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const small = await shrink(file).catch(() => file);
    const transfer = new DataTransfer();
    transfer.items.add(small);
    input.files = transfer.files;
    input.form?.requestSubmit();
  }
</script>

<svelte:head><title>{m.nav_clan()} — Project Achievers</title></svelte:head>

<div class="mx-auto max-w-2xl space-y-6">
  <div class="flex items-center gap-3">
    {#if data.membership}
      <Avatar
        name={data.membership.clan.name}
        src={data.emblem}
        frame={data.membership.clan.frame}
        size={56}
        play="always"
      />
    {/if}
    <h1>{data.membership?.clan.name ?? m.nav_clan()}</h1>
  </div>
  <SocialNav />
  <a href="/clans" class="text-sm text-muted hover:text-ink">{m.clans_all()}</a>

  {#if data.invites.length}
    <section class="space-y-2">
      <h2>{m.clan_invites()}</h2>
      <ul class="card divide-y divide-line">
        {#each data.invites as clan (clan.id)}
          <li class="flex flex-wrap items-center gap-2 p-3">
            <span class="min-w-0 flex-1 truncate text-sm font-medium">{clan.name}</span>
            <ActionButton action="accept" id={clan.id} label={m.clan_join()} />
            <ActionButton action="decline" id={clan.id} label={m.friend_decline()} />
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if data.membership?.clan.flaggedName}
    {#if data.membership.role === 'OWNER'}
      <section class="card space-y-3 border-danger/60 p-4" data-testid="clan-rename">
        <h2 class="text-base">{m.clan_rename_title()}</h2>
        <p class="text-sm text-muted">
          {m.clan_rename_text({ name: data.membership.clan.flaggedName })}
        </p>
        <form method="POST" action="?/rename" use:enhance={submit} class="flex gap-2">
          <!-- svelte-ignore a11y_autofocus -->
          <input
            name="name"
            required
            minlength="3"
            maxlength="32"
            autofocus
            aria-label={m.clan_rename_label()}
            placeholder={m.clan_rename_label()}
            class="input flex-1"
          />
          <button class="btn btn-primary">{m.clan_rename_action()}</button>
        </form>
      </section>
    {:else}
      <p class="card p-3 text-sm text-muted">{m.clan_rename_waiting()}</p>
    {/if}
  {/if}

  {#if data.membership}
    <div class="flex flex-wrap gap-2">
      <a class="btn" href="/clans/{data.membership.clan.slug}">{m.clan_public_page()}</a>
      <form method="POST" action="?/discussion" use:enhance={submit}>
        <button class="btn btn-primary">{m.clan_discussion()}</button>
      </form>
      <form method="POST" action="?/leave" use:enhance={submit}>
        <button class="btn btn-danger">{m.clan_leave()}</button>
      </form>
    </div>

    {#if data.membership.role === 'OWNER'}
      <section class="card space-y-4 p-4" data-testid="clan-settings">
        <h2 class="text-base">{m.clan_settings_title()}</h2>
        {#if !data.membership.clan.flaggedName}
          <form method="POST" action="?/rename" use:enhance={keep} class="space-y-1.5">
            <label for="clan-name" class="text-sm font-medium">{m.clan_name_label()}</label>
            <div class="flex gap-2">
              <input
                id="clan-name"
                name="name"
                required
                minlength="3"
                maxlength="32"
                value={data.membership.clan.name}
                class="input min-w-0 flex-1"
              />
              <button class="btn">{m.clan_rename_action()}</button>
            </div>
            <p class="text-xs text-muted">{m.clan_name_help()}</p>
          </form>
        {/if}
        <form method="POST" action="?/describe" use:enhance={keep} class="space-y-1.5">
          <label for="clan-description" class="text-sm font-medium">
            {m.clan_description_label()}
          </label>
          <textarea
            id="clan-description"
            name="description"
            rows="3"
            maxlength={DESCRIPTION_MAX}
            placeholder={m.clan_description_placeholder()}
            bind:value={description}
            class="input w-full resize-y"></textarea>
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-muted tabular-nums">
              {description.length} / {DESCRIPTION_MAX}
            </span>
            <button class="btn btn-primary">{m.clan_description_save()}</button>
          </div>
        </form>
      </section>

      <section class="card space-y-2 p-4" data-testid="clan-emblem">
        <h2 class="text-base">{m.clan_image_title()}</h2>
        <p class="text-sm text-muted">{m.clan_image_help()}</p>
        {#if data.membership.clan.imagePending}
          <p class="text-sm text-muted">{m.clan_image_waiting()}</p>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          <form method="POST" action="?/image" enctype="multipart/form-data" use:enhance={submit}>
            <label class="btn">
              {m.clan_image_choose()}
              <input
                type="file"
                name="image"
                accept="image/png,image/jpeg,image/webp,image/gif"
                class="sr-only"
                onchange={pick}
              />
            </label>
          </form>
          {#if data.emblem}
            <form method="POST" action="?/removeImage" use:enhance={submit}>
              <button class="btn btn-danger">{m.clan_image_remove()}</button>
            </form>
          {/if}
        </div>
        {#if data.membership.clan.frame && isFrame(data.membership.clan.frame)}
          <p class="text-xs text-muted">
            {m.clan_frame_current({ frame: frameLabel(data.membership.clan.frame) })}
          </p>
        {:else}
          <p class="text-xs text-muted">{m.clan_frame_none()}</p>
        {/if}
      </section>
    {/if}

    {#if data.requests.length}
      <section class="space-y-2">
        <h2>{m.clan_requests()}</h2>
        <ul class="card divide-y divide-line">
          {#each data.requests as request (request.user.id)}
            <li class="flex flex-wrap items-center gap-2 p-3">
              <a href="/u/{request.user.handle}" class="flex min-w-0 flex-1 items-center gap-3">
                <Avatar person={request.user} size={36} />
                <span class="truncate text-sm font-medium">{request.user.displayName}</span>
              </a>
              <ActionButton
                action="acceptRequest"
                id={request.user.id}
                label={m.clan_request_accept()}
              />
              <ActionButton
                action="declineRequest"
                id={request.user.id}
                label={m.clan_request_decline()}
              />
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class="space-y-2">
      <h2>{m.clan_members()}</h2>
      <ul class="card divide-y divide-line">
        {#each data.membership.clan.members as member (member.user.id)}
          <li class="flex flex-wrap items-center gap-2 p-3">
            <a href="/u/{member.user.handle}" class="flex min-w-0 flex-1 items-center gap-3">
              <Avatar person={member.user} size={36} />
              <span class="truncate text-sm font-medium">{member.user.displayName}</span>
            </a>
            {#if member.role === 'OWNER'}
              <span class="text-xs text-muted">{m.clan_role_owner()}</span>
            {:else}
              {#if member.role === 'OFFICER'}
                <span class="text-xs text-muted">{m.clan_role_officer()}</span>
              {/if}
              {#if member.user.id !== data.user?.id}
                {#if data.membership.role === 'OWNER'}
                  {#if member.role === 'OFFICER'}
                    <ActionButton action="demote" id={member.user.id} label={m.clan_demote()} />
                  {:else}
                    <ActionButton action="promote" id={member.user.id} label={m.clan_promote()} />
                  {/if}
                {/if}
                {#if data.membership.role === 'OWNER' || member.role === 'MEMBER'}
                  <ActionButton action="kick" id={member.user.id} label={m.clan_kick()} danger />
                {/if}
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
    </section>

    {#if data.invitable.length}
      <section class="space-y-2">
        <h2>{m.clan_invite()}</h2>
        <ul class="card divide-y divide-line">
          {#each data.invitable as friend (friend.id)}
            <li class="flex items-center gap-2 p-3">
              <Avatar person={friend} size={36} />
              <span class="min-w-0 flex-1 truncate text-sm font-medium">{friend.displayName}</span>
              <ActionButton action="invite" id={friend.id} label={m.clan_invite_action()} />
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {:else}
    <Empty title={m.clan_none()}>{m.clan_none_text()}</Empty>
    <form method="POST" action="?/create" use:enhance={submit} class="flex gap-2">
      <input
        name="name"
        required
        minlength="3"
        maxlength="32"
        aria-label={m.clan_name()}
        placeholder={m.clan_name()}
        class="input flex-1"
      />
      <button class="btn btn-primary">{m.clan_create()}</button>
    </form>
  {/if}
</div>
