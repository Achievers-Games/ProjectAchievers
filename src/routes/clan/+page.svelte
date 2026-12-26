<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance } from '$app/forms';
  import ActionButton from '#lib/components/ActionButton.svelte';
  import Avatar from '#lib/components/Avatar.svelte';
  import Empty from '#lib/components/Empty.svelte';
  import SocialNav from '#lib/components/SocialNav.svelte';
  import { submitWithToast } from '#lib/forms';
  import { artFallback, cssArt } from '#lib/art';

  let { data } = $props();
  const submit = submitWithToast();
  /** Les réglages gardent ce qui vient d'être enregistré, au lieu de vider le champ. */
  const keep = submitWithToast({ reset: false });

  const DESCRIPTION_MAX = 280;
  /** Repart de la présentation enregistrée à chaque rechargement de la page. */
  let description = $derived(data.membership?.clan.description ?? '');
</script>

<svelte:head><title>{m.nav_clan()} — Project Achievers</title></svelte:head>

<div class="mx-auto max-w-3xl space-y-6">
  {#if data.membership}
    {@const clan = data.membership.clan}
    <SocialNav />
    <header
      class="profile-banner"
      style:--art={data.banner ? cssArt(data.banner.images) : undefined}
      {@attach artFallback(data.banner?.images)}
      data-art={data.banner ? '' : undefined}
    >
      <Avatar name={clan.name} src={data.emblem} frame={clan.frame} size={88} play="always" />
      <div class="min-w-0">
        <p class="clan-spotlight-eyebrow">{m.clans_mine()}</p>
        <h1 class="truncate">{clan.name}</h1>
      </div>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
        <a class="btn" href="/clans/{clan.slug}">{m.clan_public_page()}</a>
        <form method="POST" action="?/discussion" use:enhance={submit}>
          <button class="btn btn-primary">{m.clan_discussion()}</button>
        </form>
      </div>
    </header>
  {:else}
    <div class="space-y-3">
      <h1>{m.nav_clan()}</h1>
      <SocialNav />
    </div>
  {/if}

  {#if data.invites.length}
    <section class="home-panel">
      <h2>{m.clan_invites()}</h2>
      <ul class="card divide-y divide-line">
        {#each data.invites as clan (clan.id)}
          <li class="flex flex-wrap items-center gap-2 p-3">
            <a href="/clans/{clan.slug}" class="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={36} />
              <span class="truncate text-sm font-medium">{clan.name}</span>
            </a>
            {#if data.membership}
              <!-- Déjà dans un clan : il faut le quitter avant d'en rejoindre un autre. -->
              <span class="text-xs text-muted">{m.clan_already()}</span>
            {:else}
              <ActionButton action="accept" id={clan.id} label={m.clan_join()} />
            {/if}
            <ActionButton action="decline" id={clan.id} label={m.friend_decline()} />
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if data.sent.length}
    <section class="home-panel">
      <h2>{m.clan_requests_sent()}</h2>
      <ul class="card divide-y divide-line">
        {#each data.sent as clan (clan.id)}
          <li class="flex flex-wrap items-center gap-2 p-3">
            <a href="/clans/{clan.slug}" class="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={clan.name} src={clan.image} frame={clan.frame} size={36} />
              <span class="truncate text-sm font-medium">{clan.name}</span>
            </a>
            <span class="text-xs text-muted">{m.clan_request_sent()}</span>
            <ActionButton action="cancelRequest" id={clan.id} label={m.clan_request_cancel()} />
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
    {#if data.membership.role === 'OWNER'}
      <section class="home-panel" data-testid="clan-settings">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2>{m.clan_settings_title()}</h2>
          <!-- L'emblème, son cadre, la bannière et le fond se choisissent sur la page du clan. -->
          <a class="btn h-8" href="/clans/{data.membership.clan.slug}?personnaliser">
            {m.customize()}
          </a>
        </div>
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
    {/if}

    {#if data.requests.length}
      <section class="home-panel scroll-mt-24" id="demandes">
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

    <section class="home-panel">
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
      <section class="home-panel">
        <h2>{m.clan_invite()}</h2>
        <ul class="card divide-y divide-line">
          {#each data.invitable as friend (friend.id)}
            <li class="flex items-center gap-2 p-3">
              <Avatar person={friend} size={36} />
              <span class="min-w-0 flex-1 truncate text-sm font-medium">{friend.displayName}</span>
              {#if data.invited.includes(friend.id)}
                <span class="text-xs text-muted">{m.clan_invite_pending()}</span>
                <ActionButton action="cancelInvite" id={friend.id} label={m.clan_invite_cancel()} />
              {:else}
                <ActionButton action="invite" id={friend.id} label={m.clan_invite_action()} />
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <!-- Quitter reste à l'écart des autres boutons : on ne le clique pas par mégarde. -->
    <form method="POST" action="?/leave" use:enhance={submit} class="flex justify-end">
      <button class="btn btn-danger">{m.clan_leave()}</button>
    </form>
  {:else}
    <section class="home-panel">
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
      <a href="/clans" class="block text-sm text-muted hover:text-ink">{m.clans_browse()}</a>
    </section>
  {/if}
</div>
