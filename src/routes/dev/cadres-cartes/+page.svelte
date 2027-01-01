<script lang="ts">
  import { FRAME_THEMES } from '#lib/card-frame';
  import { FRAME_KINDS, FRAME_SAMPLES } from '#lib/card-frame-samples';
  import FramedGameCard from '#lib/components/FramedGameCard.svelte';
</script>

<svelte:head>
  <title>Cadres des cartes — Project Achievers</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto max-w-6xl space-y-12 pb-16">
  <h1>Cadres des cartes</h1>
  {#each FRAME_THEMES as theme (theme)}
    <section class="space-y-10" data-sample={theme}>
      <h2 class="text-base">{FRAME_SAMPLES[theme].label}</h2>
      <div class="grid gap-14 sm:grid-cols-2 lg:grid-cols-3">
        {#each FRAME_SAMPLES[theme].games as [id, name, completion], index (id)}
          <FramedGameCard
            {theme}
            kind={FRAME_KINDS[index]}
            href="/jeux"
            tier={4}
            target={4}
            progress={{
              completion,
              unlockedCount: Math.round(completion / 2),
              platinum: false,
            }}
            game={{
              name,
              slug: `${id}`,
              platform: 'STEAM',
              headerUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`,
              totalAchievements: 50,
            }}
          />
        {/each}
      </div>
    </section>
  {/each}
</div>
