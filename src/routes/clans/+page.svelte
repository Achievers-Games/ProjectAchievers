<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import Seo from '#lib/components/Seo.svelte';
  import ActionButton from '#lib/components/ActionButton.svelte';
  import Empty from '#lib/components/Empty.svelte';
  import SocialNav from '#lib/components/SocialNav.svelte';
  import ClanSpotlight from '#lib/components/clans/ClanSpotlight.svelte';
  import ClanTile from '#lib/components/clans/ClanTile.svelte';

  let { data } = $props();
</script>

<Seo title="{m.clans_title()} — Project Achievers" description={m.clans_ranking_rules()} />

<div class="space-y-6">
  <div class="space-y-3">
    <div>
      <h1>{m.clans_title()}</h1>
      <p class="text-sm text-muted">{m.clans_ranking_rules()}</p>
    </div>
    {#if data.user}<SocialNav />{/if}
  </div>

  {#if data.user}<ClanSpotlight clan={data.myClan} browse={false} />{/if}

  {#if data.clans.length}
    <ol class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {#each data.clans as clan, index (clan.slug)}
        <li>
          <ClanTile {clan} rank={index + 1} mine={clan.id === data.myClan?.id}>
            <!-- Sans clan, on demande à rejoindre ceux qui ont de la place. -->
            {#if data.myClan}
              <!-- Déjà dans un clan : rien à demander. -->
            {:else if data.invited.includes(clan.id)}
              <!-- Invité : la demande vaut acceptation, le joueur entre aussitôt. -->
              <span class="text-xs text-muted">{m.clan_invite_received()}</span>
              <ActionButton action="request" id={clan.id} label={m.clan_join()} />
            {:else if data.requested.includes(clan.id)}
              <span class="text-xs text-muted">{m.clan_request_sent()}</span>
              <ActionButton action="cancelRequest" id={clan.id} label={m.clan_request_cancel()} />
            {:else if clan.open && data.user}
              <ActionButton action="request" id={clan.id} label={m.clan_request_join()} />
            {/if}
          </ClanTile>
        </li>
      {/each}
    </ol>
  {:else}
    <Empty title={m.clans_empty()} />
  {/if}
</div>
