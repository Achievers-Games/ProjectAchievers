<script lang="ts">
  import FinishThemBanner from '#lib/components/FinishThemBanner.svelte';
  import Avatar from '#lib/components/Avatar.svelte';
  import Seo from '#lib/components/Seo.svelte';
  let replay = $state(0);
  let frame = $state('scorpion-static');
  const portrait = '/saison/frames/finish-them/portrait-demo.png';
</script>

<Seo
  title="Bannière animée Finish Them — essai de bannière"
  description="Prototype de récompense collective Finish Them."
/>
<div class="mx-auto max-w-6xl space-y-6">
  <header class="flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="text-xs font-semibold uppercase tracking-widest text-muted">
        Récompense collective · essai
      </p>
      <h1>Bannière animée Finish Them</h1>
      <p class="mt-2 text-sm text-muted">
        Les portes s’ouvrent sur l’arène, puis les braises et la fumée prennent le relais.
      </p>
    </div>
    <button class="btn" onclick={() => replay++}>Rejouer l’ouverture</button>
  </header>
  <section class="space-y-3">
    <h2 class="text-sm text-muted">Dans le profil</h2>
    <header class="profile-banner isolate" data-arena-profile>
      {#key replay}<FinishThemBanner />{/key}
      <Avatar src={portrait} name="Joueur Achievers" {frame} size={112} play="always" />
      <div class="min-w-0 space-y-2" data-arena-name>
        <h1>Joueur Achievers</h1>
        <p class="text-sm text-muted">Finish Them · Bannière animée Finish Them</p>
        <div class="flex flex-wrap gap-3 text-xs">
          <span>12 850 points</span><span>42 jeux terminés</span>
        </div>
      </div>
    </header>
    <div class="flex flex-wrap gap-2">
      <button
        class="btn"
        aria-pressed={frame === 'scorpion-static'}
        onclick={() => (frame = 'scorpion-static')}>Cadre fixe</button
      >
      <button class="btn" aria-pressed={frame === 'scorpion'} onclick={() => (frame = 'scorpion')}
        >Cadre animé</button
      >
    </div>
  </section>
  <section class="space-y-3">
    <h2 class="text-sm text-muted">Bannière seule</h2>
    <div
      class="arena-stage isolate relative overflow-hidden rounded-lg border border-line"
      aria-label="Bannière animée de l’arène"
    >
      {#key replay}<FinishThemBanner />{/key}
    </div>
  </section>
  <p class="text-sm text-muted">
    Essai pour l’objectif commun : une ouverture jouée une fois, puis une boucle calme. L’avatar et
    le pseudo restent à gauche. Les animations réduites affichent directement l’arène ouverte.
  </p>
</div>

<style>
  .arena-stage {
    aspect-ratio: 3 / 1;
  }
  button[aria-pressed='true'] {
    outline: 1px solid rgb(var(--accent));
  }
</style>
