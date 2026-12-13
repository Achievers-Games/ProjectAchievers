<script lang="ts">
  import { onMount } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import PlayerTitle from './PlayerTitle.svelte';
  import { SEASON_TITLE_REWARD } from '#lib/season';
  import { m } from '#lib/paraglide/messages';
  import { formatDate, formatNumber } from '#lib/labels';
  import Avatar from './Avatar.svelte';
  import FinishThemBanner from './FinishThemBanner.svelte';

  let {
    announcement,
    user,
    preview = false,
  }: {
    announcement: { id: string; tiers: readonly number[]; goal: number; endsAt: Date } | null;
    user: { id: string; displayName: string; avatarUrl: string | null } | null;
    preview?: boolean;
  } = $props();
  let dialog = $state<HTMLDialogElement>();
  let showing = $state(false);
  let rewardReveal = $state(false);
  const embers = Array.from({ length: 24 }, (_, i) => ({
    x: (i * 43) % 100,
    delay: -((i * 673) % 6000),
    duration: 3500 + ((i * 137) % 2600),
  }));
  let dismissedKey: string | null = null;
  const key = $derived(
    announcement ? `season-opening:${announcement.id}:${user?.id ?? 'guest'}` : null,
  );
  const steps = $derived([
    { points: announcement?.tiers[0] ?? 100, text: m.season_reward_1(), frame: null },
    { points: announcement?.tiers[1] ?? 500, text: m.season_reward_2(), frame: 'scorpion-static' },
    { points: announcement?.tiers[2] ?? 2000, text: m.season_reward_3(), frame: 'scorpion' },
  ]);

  $effect(() => {
    const storageKey = key;
    const target = dialog;
    let revealTimer: ReturnType<typeof setTimeout>;
    if (!storageKey || !target) return;
    try {
      if (!preview && localStorage.getItem(storageKey) === 'seen') return;
    } catch {
      /* Storage is optional. */
    }
    // Let account/reward dialogs finish first; never put two modal dialogs on top of each other.
    const timer = setInterval(() => {
      if (dismissedKey === storageKey || document.hidden || document.querySelector('dialog[open]'))
        return;
      showing = true;
      rewardReveal = false;
      target.showModal();
      revealTimer = setTimeout(() => {
        rewardReveal = true;
      }, 500);
      clearInterval(timer);
    }, 500);
    return () => {
      clearInterval(timer);
      clearTimeout(revealTimer);
      target.close();
    };
  });
  function acknowledge() {
    dismissedKey = key;
    if (key && !preview)
      try {
        localStorage.setItem(key, 'seen');
      } catch {
        /* Storage is optional. */
      }
    showing = false;
    rewardReveal = false;
    dialog?.close();
  }
  onMount(() => () => dialog?.close());
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="season-opening-title"
  aria-describedby="season-opening-intro"
  oncancel={(event) => {
    event.preventDefault();
    acknowledge();
  }}
  class="season-opening"
>
  {#if announcement && showing}
    <!-- La croix et l'appel restent hors de la zone qui défile : visibles sur tous les écrans. -->
    <button
      type="button"
      class="season-close"
      aria-label={m.season_opening_close()}
      onclick={acknowledge}><X size={20} /></button
    >
    <div class="season-stage">
      <div class="stage-embers" aria-hidden="true">
        {#each embers as ember, i (i)}
          <i
            style:left="{ember.x}%"
            style:animation-delay="{ember.delay}ms"
            style:animation-duration="{ember.duration}ms"
          ></i>
        {/each}
      </div>
      <header class="season-hero">
        <img src="/saison/finish-them.webp" alt="Finish Them" width="1536" height="640" />
        <div class="hero-copy">
          <p class="season-kicker"><span></span>{m.season_opening_eyebrow()}</p>
          <h2 id="season-opening-title">{m.season_opening_title()}</h2>
          <p id="season-opening-intro">{m.season_opening_intro()}</p>
        </div>
      </header>

      <ol class="reward-stage" aria-label={m.season_tiers_title()}>
        {#each steps as step, index (step.points)}
          <li
            class="reward"
            class:reward-ultimate={index === 2}
            style:--reveal-delay="{150 + index * 140}ms"
          >
            <div class="reward-light" aria-hidden="true"></div>
            <div class="reward-visual" aria-hidden="true">
              {#if step.frame}
                {#if index !== 2 || rewardReveal}
                  <Avatar
                    name={user?.displayName ?? 'Achievers'}
                    src={user?.avatarUrl ?? '/saison/frames/finish-them/portrait-demo.webp'}
                    frame={step.frame}
                    size={index === 2 ? 124 : 88}
                    play="always"
                  />
                {/if}
              {:else}
                <div class="title-plinth"><PlayerTitle title={SEASON_TITLE_REWARD} showcase /></div>
              {/if}
            </div>
            <div class="reward-caption">
              <span class="reward-points">{formatNumber(step.points)}</span>
              <span class="reward-unit">{m.stat_points()}</span>
              <h3>{step.text}</h3>
            </div>
          </li>
        {/each}
      </ol>

      <section class="coop-reward" data-banner-replay aria-label={m.season_goal_title()}>
        <div class="coop-art"><FinishThemBanner /></div>
        <div class="coop-copy">
          <p class="season-kicker">{m.season_goal_title()}</p>
          <h3>{m.season_banner_name()}</h3>
          <p>{m.season_opening_coop_goal({ goal: formatNumber(announcement.goal) })}</p>
        </div>
      </section>
    </div>
    <footer class="season-actions">
      <div>
        <p>{m.season_opening_until({ date: formatDate(announcement.endsAt) })}</p>
        <button onclick={acknowledge}>{m.season_opening_later()}</button>
      </div>
      <a href="/saison" onclick={acknowledge}
        >{m.season_opening_view()} <span aria-hidden="true">↗</span></a
      >
    </footer>
  {/if}
</dialog>

<style>
  /*
   * La fenêtre ne dépasse jamais l'écran : seul son contenu défile. `vh` d'abord, pour les
   * navigateurs intégrés aux applications qui ignorent `dvh` : sans hauteur maximale, la
   * fenêtre centrée débordait en haut et en bas, croix et bouton hors d'atteinte.
   */
  .season-opening {
    margin: auto;
    width: min(64rem, calc(100vw - 2rem));
    max-height: 92vh;
    max-height: 92dvh;
    overflow: hidden;
    border: 1px solid #77412e;
    border-radius: 1rem;
    color: #fff3e6;
    background: #0c0b0c;
    padding: 0;
    box-shadow:
      0 0 100px #a8291229,
      0 40px 130px #000b;
  }
  /* Fermée, la fenêtre garde l'affichage du navigateur : `display` la montrerait. */
  .season-opening[open] {
    display: flex;
    flex-direction: column;
  }
  .season-opening::backdrop {
    background: #020204dc;
    backdrop-filter: blur(7px);
  }
  .season-stage {
    position: relative;
    isolation: isolate;
    flex: 1 1 auto;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: #78402d #0c0b0c;
    background: radial-gradient(ellipse at 75% 37%, #7a211825, transparent 53%), #0c0b0c;
  }
  .season-close {
    position: absolute;
    z-index: 5;
    right: 1rem;
    top: 1rem;
    display: grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    border: 1px solid #e6a78350;
    border-radius: 50%;
    background: #080808c9;
    color: #fff3e6;
    cursor: pointer;
  }
  .season-close:hover {
    background: #713320;
  }
  .season-hero {
    position: relative;
    min-height: 17.5rem;
    display: flex;
    align-items: flex-end;
    padding: 0 2.5rem 1rem;
  }
  .season-hero > img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 40%;
    z-index: -2;
    mask-image: linear-gradient(#000 45%, transparent 98%);
  }
  .season-hero::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background: linear-gradient(0deg, #0c0b0c 0%, #0c0b0c06 80%);
  }
  .hero-copy {
    padding-top: 11rem;
    animation: copy-enter 0.65s ease-out both;
  }
  .season-kicker {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-size: 0.65rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.22em;
    color: #edac70;
  }
  .season-kicker > span {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 50%;
    background: #ff6a30;
    box-shadow: 0 0 12px #ff5c24;
  }
  .hero-copy h2 {
    margin: 0.4rem 0;
    color: #fff3e6;
    font-size: clamp(1.3rem, 3vw, 1.8rem);
    font-weight: 800;
    letter-spacing: -0.025em;
  }
  .hero-copy > p:last-child {
    max-width: 40rem;
    color: #c3b4aa;
    font-size: 0.875rem;
    line-height: 1.5;
  }
  .reward-stage {
    position: relative;
    display: grid;
    grid-template-columns: 0.8fr 1fr 1.2fr;
    align-items: end;
    gap: 1rem;
    padding: 0.5rem 2.5rem 1.75rem;
    margin: 0;
    list-style: none;
  }
  .reward-stage::after {
    content: '';
    position: absolute;
    left: 8%;
    right: 8%;
    bottom: 0.8rem;
    height: 1px;
    background: linear-gradient(90deg, transparent, #704631, #db7f43, #704631, transparent);
    box-shadow: 0 0 18px #fe75384d;
  }
  .reward {
    position: relative;
    text-align: center;
    padding: 1rem 0.5rem 0.75rem;
    animation: reward-enter 0.6s cubic-bezier(0.16, 1, 0.3, 1) var(--reveal-delay) both;
  }
  .reward-light {
    pointer-events: none;
    position: absolute;
    inset: -1rem -1rem 0;
    z-index: -1;
    background: radial-gradient(ellipse at 50% 50%, #e8983726, transparent 65%);
  }
  .reward-ultimate .reward-light {
    background: radial-gradient(ellipse at 50% 46%, #ff471b40, transparent 65%);
  }
  .reward-ultimate::before,
  .reward-ultimate::after {
    content: '';
    position: absolute;
    width: 1px;
    height: 11rem;
    top: 0.5rem;
    left: 50%;
    z-index: -1;
    background: linear-gradient(transparent, #f28d57a6, transparent);
    transform: rotate(38deg);
    box-shadow: 0 0 20px #ff5127;
    opacity: 0.7;
  }
  .reward-ultimate::after {
    transform: rotate(-38deg);
  }
  .reward-visual {
    position: relative;
    height: 9.5rem;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .reward-ultimate .reward-visual {
    height: 11rem;
  }
  .title-plinth {
    display: grid;
    place-items: center;
    max-width: 100%;
    height: 6rem;
  }
  .reward-caption {
    position: relative;
  }
  .reward-points {
    display: inline-block;
    font-size: clamp(2.2rem, 4vw, 3rem);
    line-height: 1;
    font-weight: 950;
    font-style: italic;
    letter-spacing: -0.065em;
    color: #edc58b;
    text-shadow: 0 2px 0 #4e291c;
  }
  .reward-ultimate .reward-points {
    color: #ffca9b;
    font-size: clamp(2.8rem, 5vw, 3.8rem);
    text-shadow:
      0 0 30px #ff5b2640,
      0 2px 0 #75301c;
  }
  .reward-unit {
    display: block;
    margin-top: 0.2rem;
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.22em;
    color: #a98d79;
  }
  .reward h3 {
    margin-top: 0.65rem;
    color: #dfcfc4;
    font-size: 0.8rem;
    font-weight: 500;
  }
  .reward-ultimate h3 {
    color: #fff0df;
  }
  .coop-reward {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    margin: 0 2.5rem;
    min-height: 10rem;
    border-top: 1px solid #815139;
    border-bottom: 1px solid #4d3023;
    background: #11100e;
    display: flex;
    align-items: center;
  }
  .coop-art {
    position: absolute;
    inset: 0;
    z-index: -2;
  }
  .coop-reward::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background: linear-gradient(90deg, #090909ee 0%, #090909b0 42%, #09090900 75%);
  }
  .coop-copy {
    max-width: 60%;
    padding: 1.25rem 1.5rem;
  }
  .coop-copy h3 {
    font-weight: 800;
    font-size: 1.2rem;
    line-height: 1.2;
    margin: 0.5rem 0;
    color: #fff1de;
  }
  .coop-copy > p:last-child {
    font-size: 0.75rem;
    line-height: 1.5;
    color: #c8b7a8;
  }
  .season-actions {
    position: relative;
    z-index: 2;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.3rem 2.5rem 1.5rem;
    border-top: 1px solid #2c1d17;
    background: #0c0b0c;
  }
  .season-actions p {
    font-size: 0.7rem;
    color: #9e8e82;
  }
  .season-actions button {
    padding: 0.2rem 0;
    font-size: 0.75rem;
    color: #c8b7a8;
    cursor: pointer;
  }
  .season-actions button:hover {
    color: #fff;
    text-decoration: underline;
  }
  .season-actions a {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1.5rem;
    padding: 0.9rem 1.3rem;
    border: 1px solid #ffc38c;
    border-radius: 0.3rem;
    background: linear-gradient(110deg, #ffcb88, #ec8b42);
    color: #211007;
    font-size: 0.85rem;
    font-weight: 850;
    box-shadow: 0 0 24px #f78d3226;
  }
  .season-actions a:hover {
    background: #ffce95;
    box-shadow: 0 0 28px #f78d324d;
  }
  .stage-embers {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    overflow: hidden;
  }
  .stage-embers i {
    position: absolute;
    bottom: 4%;
    width: 2px;
    height: 3px;
    background: #fa9d56;
    border-radius: 50%;
    box-shadow: 0 0 7px #ff732b;
    animation: ember-rise 5s linear infinite;
  }
  @keyframes ember-rise {
    0% {
      opacity: 0;
      transform: translate(0, 0);
    }
    15% {
      opacity: 0.65;
    }
    80% {
      opacity: 0.35;
    }
    100% {
      opacity: 0;
      transform: translate(25px, -420px);
    }
  }
  @keyframes copy-enter {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  @keyframes reward-enter {
    from {
      opacity: 0;
      transform: translateY(28px);
      filter: blur(5px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
      filter: blur(0);
    }
  }
  @media (max-width: 640px) {
    .season-opening {
      width: calc(100vw - 1rem);
      max-height: 94vh;
      max-height: 94dvh;
      border-radius: 0.75rem;
    }
    .season-hero {
      padding: 0 1.25rem 0.25rem;
      min-height: 14rem;
    }
    .season-hero > img {
      height: 11rem;
      object-position: center 35%;
      mask-image: linear-gradient(#000 55%, transparent 100%);
    }
    .hero-copy {
      padding-top: 9rem;
    }
    .hero-copy h2 {
      font-size: 1.4rem;
    }
    .hero-copy > p:last-child {
      font-size: 0.8rem;
    }
    .reward-stage {
      grid-template-columns: 1fr 1fr;
      gap: 0 0.75rem;
      padding: 0 1rem 1.5rem;
    }
    .reward-ultimate {
      grid-column: 1 / -1;
      grid-row: 1;
      display: grid;
      grid-template-columns: 1fr 1fr;
      align-items: center;
      padding: 1rem;
    }
    .reward-ultimate .reward-visual {
      height: 11rem;
    }
    .reward-ultimate::before,
    .reward-ultimate::after {
      left: 25%;
      top: 1rem;
    }
    .reward-ultimate .reward-light {
      background: radial-gradient(ellipse at 25% 50%, #ff471b35, transparent 70%);
    }
    .reward {
      padding: 0.25rem 0.25rem 0.5rem;
    }
    .reward-visual {
      height: 7rem;
    }
    .reward h3 {
      font-size: 0.75rem;
    }
    .reward-points {
      font-size: 2.25rem;
    }
    .reward-ultimate .reward-points {
      font-size: 3.2rem;
    }
    .coop-reward {
      margin: 0 1rem;
      min-height: 11rem;
    }
    .coop-copy {
      max-width: 85%;
      padding: 1rem;
    }
    .coop-copy h3 {
      font-size: 1rem;
    }
    .coop-copy > p:last-child {
      font-size: 0.7rem;
    }
    .season-actions {
      padding: 0.75rem 1rem;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .season-actions a {
      width: 100%;
      order: -1;
    }
    .season-actions > div {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .season-close {
      right: 0.6rem;
      top: 0.6rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hero-copy,
    .reward,
    .stage-embers i {
      animation: none;
    }
    .stage-embers {
      display: none;
    }
  }
</style>
