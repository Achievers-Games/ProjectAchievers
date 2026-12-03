<script lang="ts">
  import { enhance } from '$app/forms';
  import { m } from '#lib/paraglide/messages';
  import { TITLES } from '#lib/titles';
  import { submitWithToast } from '#lib/forms';
  import PlayerTitle from '../PlayerTitle.svelte';
  let { equipped, titles }: { equipped: string | null; titles: string[] } = $props();
  const submit = submitWithToast({ reset: false });
</script>

<section class="space-y-3" aria-labelledby="profile-titles">
  <h2 id="profile-titles">{m.titles_title()}</h2>
  <p class="text-sm text-muted">{m.titles_hint()}</p>
  <form method="POST" action="?/title" use:enhance={submit} class="card space-y-4 p-4">
    <label class="flex items-center gap-3 text-sm"
      ><input type="radio" name="title" value="" checked={!equipped} />{m.title_none()}</label
    >
    {#each TITLES as title (title)}
      {@const owned = titles.includes(title)}
      <label class="flex items-center gap-3 text-sm" class:opacity-50={!owned}>
        <input
          type="radio"
          name="title"
          value={title}
          checked={equipped === title}
          disabled={!owned}
        />
        <span
          ><PlayerTitle {title} />{#if !owned}<span class="mt-1 block text-xs text-muted"
              >{m.title_first_blood_hint()}</span
            >{/if}</span
        >
      </label>
    {/each}
    <button class="btn btn-primary">{m.save()}</button>
  </form>
</section>
