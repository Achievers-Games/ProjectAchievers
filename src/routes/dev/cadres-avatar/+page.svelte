<script lang="ts">
  import Avatar from '#lib/components/Avatar.svelte';
  import Seo from '#lib/components/Seo.svelte';

  let replay = $state(0);
  let variant = $state<'animated' | 'static' | 'none'>('animated');
  const portrait = '/saison/frames/finish-them/portrait-demo.png';
  const cat = '/saison/frames/finish-them/demo-avatar.jpg';
  const players = [
    { name: 'Joueur Achievers', src: portrait, score: '12 850' },
    { name: 'Léa', src: cat, score: '10 420' },
    { name: 'Marco', src: portrait, score: '8 960' },
  ];
</script>

<Seo
  title="Cadres d’avatar — essai local"
  description="Vérification du cadre dans les mises en page du site."
/>

{#snippet picture(size: number, src: string, name: string)}
  <Avatar
    {size}
    {src}
    {name}
    frame={variant === 'animated' ? 'scorpion' : variant === 'static' ? 'scorpion-static' : null}
    play="always"
  />
{/snippet}

<div class="mx-auto max-w-4xl space-y-6" data-avatar-integration>
  <header class="flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="text-xs font-semibold uppercase tracking-widest text-muted">Atelier local</p>
      <h1>Cadres d’avatar dans le site</h1>
      <p class="mt-2 text-sm text-muted">
        Même emplacement, avec une marge de 11 % autour du portrait.
      </p>
    </div>
    <button class="btn" onclick={() => replay++}>Rejouer les captures</button>
  </header>
  <div class="flex flex-wrap gap-2" aria-label="Version du cadre">
    <button class="btn" aria-pressed={variant === 'animated'} onclick={() => (variant = 'animated')}
      >Animé</button
    >
    <button class="btn" aria-pressed={variant === 'static'} onclick={() => (variant = 'static')}
      >Fixe</button
    >
    <button class="btn" aria-pressed={variant === 'none'} onclick={() => (variant = 'none')}
      >Sans cadre</button
    >
  </div>

  {#key `${variant}-${replay}`}
    <section class="space-y-3" data-example="profile">
      <h2 class="text-sm text-muted">Profil · avatar de 112 px</h2>
      <header class="profile-banner">
        {@render picture(112, portrait, 'Joueur Achievers')}
        <div class="min-w-0 space-y-2" data-neighbor="profile-name">
          <h1>Joueur Achievers</h1>
          <p class="text-sm text-muted">Finish Them · Chasseur de succès</p>
          <div class="flex flex-wrap gap-3 text-xs">
            <span>12 850 points</span><span>42 jeux terminés</span>
          </div>
        </div>
      </header>
    </section>
    <div class="grid gap-6 md:grid-cols-2">
      <section class="space-y-3" data-example="ranking">
        <h2 class="text-sm text-muted">Classement · avatars de 28 px</h2>
        <ol class="card divide-y divide-line">
          {#each players as player, i (player.name)}
            <li class="flex items-center gap-3 p-3">
              <span class="tabular w-7 text-right text-xs text-muted">{i + 1}</span>
              {@render picture(28, player.src, player.name)}
              <span class="min-w-0 flex-1 truncate text-sm font-medium" data-neighbor="ranking-name"
                >{player.name}</span
              >
              <span class="tabular text-sm" data-neighbor="ranking-score">{player.score}</span>
            </li>
          {/each}
        </ol>
      </section>
      <section class="space-y-3" data-example="messages">
        <h2 class="text-sm text-muted">Messages · avatars de 36 px</h2>
        <div class="card divide-y divide-line">
          {#each players.slice(0, 2) as player (player.name)}
            <div class="flex items-center gap-3 p-3">
              {@render picture(36, player.src, player.name)}
              <div class="min-w-0" data-neighbor="message">
                <p class="truncate text-sm font-medium">{player.name}</p>
                <p class="truncate text-xs text-muted">À toi de jouer !</p>
              </div>
            </div>
          {/each}
        </div>
      </section>
    </div>
    <section
      class="card flex flex-wrap items-center justify-between gap-4 p-4"
      data-example="toolbar"
    >
      <div class="flex items-center gap-3">
        {@render picture(32, cat, 'Mon profil')}<span
          class="text-sm font-medium"
          data-neighbor="toolbar">Mon profil</span
        >
      </div>
      <span class="text-xs text-muted">Avatar de navigation · 32 px</span>
    </section>
  {/key}
</div>

<style>
  button[aria-pressed='true'] {
    outline: 1px solid rgb(var(--accent));
  }
</style>
