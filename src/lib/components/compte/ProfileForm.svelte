<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { enhance } from '$app/forms';
  import { submitWithToast } from '#lib/forms';

  let { profile }: { profile: { displayName: string; handle: string } } = $props();

  const submit = submitWithToast({ reset: false });
</script>

<section class="space-y-3">
  <div class="flex flex-wrap items-baseline justify-between gap-2">
    <h2>{m.profile()}</h2>
    <div class="flex gap-2">
      <a href="/compte/vitrine" class="btn h-8">{m.showcase_edit()}</a>
      <!-- Avatar, cadre, titre, bannière et fond se choisissent sur le profil lui-même. -->
      <a href="/u/{profile.handle}?personnaliser" class="btn h-8">{m.customize()}</a>
    </div>
  </div>
  <form method="POST" action="?/profile" use:enhance={submit} class="card space-y-4 p-4">
    <div class="space-y-1">
      <label for="displayName" class="label block">{m.profile_name()}</label>
      <input
        id="displayName"
        name="displayName"
        value={profile.displayName}
        required
        minlength="2"
        maxlength="32"
        autocomplete="off"
        class="input max-w-xs"
      />
    </div>

    <div class="space-y-1">
      <label for="handle" class="label block">{m.profile_handle()}</label>
      <input
        id="handle"
        name="handle"
        value={profile.handle}
        required
        minlength="3"
        maxlength="24"
        autocomplete="off"
        spellcheck="false"
        class="input max-w-xs"
      />
      <p class="text-xs text-muted">
        {m.profile_handle_help({ handle: profile.handle })}
      </p>
    </div>

    <button class="btn btn-primary">{m.save()}</button>
  </form>
</section>
