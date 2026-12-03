<script lang="ts">
  import SeasonOpeningPrompt from '#lib/components/SeasonOpeningPrompt.svelte';
  let { data } = $props();
  let replay = $state(0);
</script>

<svelte:head><title>Annonce Finish Them — aperçu</title></svelte:head>
<div class="mx-auto max-w-3xl space-y-4 py-8">
  <h1>Annonce Finish Them</h1>
  <p class="text-muted">Aperçu de la popup d’ouverture de saison.</p>
  <button class="btn btn-primary" onclick={() => replay++}>Rejouer l’annonce</button>
  <a class="btn" href="/saison">Voir la saison</a>
</div>
{#key replay}
  <SeasonOpeningPrompt announcement={data.seasonAnnouncement} user={data.user} preview />
{/key}
