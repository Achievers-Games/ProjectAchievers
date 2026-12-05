<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Shield from '@lucide/svelte/icons/shield';
  import { m } from '#lib/paraglide/messages';
  import { submitWithToast } from '#lib/forms';
  import type { ClanStanding } from '#lib/server/social';

  /**
   * Sur la page d'un clan, ce que le visiteur peut y faire : accepter ou refuser l'invitation
   * reçue, demander à entrer, ou retirer sa demande. Rien pour ses membres.
   */
  let { standing, clan }: { standing: ClanStanding | null; clan: string } = $props();

  const submit = submitWithToast();
  const signIn = $derived(`/connexion?retour=${encodeURIComponent(page.url.pathname)}`);
</script>

{#snippet action(name: string, label: string, primary = false)}
  <form method="POST" action="?/{name}" use:enhance={submit}>
    <button class="btn h-9" class:btn-primary={primary}>{label}</button>
  </form>
{/snippet}

{#if !standing}
  <div class="clan-join" data-testid="clan-join">
    <p class="flex-1 text-sm">{m.clan_join_signin({ clan })}</p>
    <a class="btn btn-primary h-9" href={signIn}>{m.login_required()}</a>
  </div>
{:else if standing.member}
  <!-- Déjà membre : la page « Mon clan » s'ouvre depuis l'en-tête. -->
{:else if standing.invited}
  <div class="clan-join" data-invited="" data-testid="clan-join">
    <Shield size={20} class="shrink-0 text-accent" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="font-medium">{m.clan_invited_title({ clan })}</p>
      {#if standing.elsewhere}
        <p class="text-sm text-muted">
          {m.clan_invited_elsewhere({ clan: standing.elsewhere.name })}
        </p>
      {:else if standing.full}
        <p class="text-sm text-muted">{m.clan_full()}</p>
      {/if}
    </div>
    <div class="flex flex-wrap gap-2">
      {#if !standing.elsewhere && !standing.full}
        {@render action('join', m.clan_join(), true)}
      {/if}
      {@render action('decline', m.friend_decline())}
    </div>
  </div>
{:else if standing.requested}
  <div class="clan-join" data-testid="clan-join">
    <p class="min-w-0 flex-1 text-sm">{m.clan_request_pending()}</p>
    {@render action('cancelRequest', m.clan_request_cancel())}
  </div>
{:else if standing.elsewhere}
  <!-- Dans un autre clan : rien à demander ici. -->
{:else if standing.full}
  <div class="clan-join" data-testid="clan-join">
    <p class="text-sm text-muted">{m.clan_full()}</p>
  </div>
{:else}
  <div class="clan-join" data-testid="clan-join">
    <p class="min-w-0 flex-1 text-sm">{m.clan_join_pitch({ clan })}</p>
    {@render action('request', m.clan_request_join(), true)}
  </div>
{/if}

<style>
  .clan-join {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    border: 1px solid var(--color-line);
    border-radius: var(--radius-lg, 0.75rem);
    background: var(--color-surface);
  }
  /* Une invitation attend une réponse : elle se remarque. */
  .clan-join[data-invited] {
    border-color: color-mix(in oklab, var(--color-accent) 60%, transparent);
    background: color-mix(in oklab, var(--color-accent) 10%, var(--color-surface));
  }
</style>
