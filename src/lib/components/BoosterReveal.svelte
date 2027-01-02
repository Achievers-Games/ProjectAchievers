<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { onMount, tick, type Snippet } from 'svelte';
  import Volume2 from '@lucide/svelte/icons/volume-2';
  import VolumeX from '@lucide/svelte/icons/volume-x';
  import CardInspection from '#lib/components/CardInspection.svelte';
  import BoosterGauge from '#lib/components/booster/BoosterGauge.svelte';
  import BoosterRecap from '#lib/components/booster/BoosterRecap.svelte';
  import RevealScene from '#lib/components/booster/RevealScene.svelte';
  import { editionStill, loadManifest, preloadCard, soundUrl } from '#lib/animated-card';
  import { createParticles, type Particles } from '#lib/booster-reveal/particles';
  import {
    backImage,
    bestEdition,
    cardLabel,
    clueTexts,
    COLORS,
    RANK,
    TINTS,
    type RevealCard,
  } from '#lib/booster-reveal/reveal';
  import { createSky, type Sky } from '#lib/booster-reveal/sky';
  import { createBoosterSound } from '#lib/booster-reveal/sound';
  import { createTimeline, Skipped, smooth } from '#lib/booster-reveal/timeline';
  import type { BoosterKind } from '#prisma';

  /**
   * L'ouverture d'un booster. Le joueur maintient le logo, qui se remplit jusqu'à 100 % pour des
   * Relief, 200 % si une Vivante l'attend, 300 % pour une Mythique. Cinq lumières identiques se
   * posent ensuite : on sait ce qu'il y a, pas où. Chaque carte en sort, entière dans son cadre.
   */
  let {
    cards,
    kind,
    onclose,
    next = null,
    collectionHref = null,
    sheet,
  }: {
    cards: RevealCard[];
    kind: BoosterKind;
    onclose: () => void;
    /** Un autre booster est disponible : le récapitulatif propose de l'ouvrir aussitôt. */
    next?: { label: string; open: () => void } | null;
    /** La page de la collection, proposée dans le récapitulatif. */
    collectionHref?: string | null;
    /** La fiche d'une carte touchée dans le récapitulatif ; sans elle, la carte s'inspecte seule. */
    sheet?: Snippet<
      [
        {
          card: RevealCard;
          position: number;
          total: number;
          onclose: () => void;
          onmove: (direction: -1 | 1) => void;
        },
      ]
    >;
  } = $props();

  type Stage = 'waiting' | 'rising' | 'dealing' | 'cards' | 'recap';
  type Point = { left: number; right: number; top: number; bottom: number };

  let dialog = $state<HTMLDialogElement>();
  let gauge = $state<BoosterGauge>();
  let skyCanvas = $state<HTMLCanvasElement>();
  let sparkCanvas = $state<HTMLCanvasElement>();
  let blackout = $state<HTMLElement>();
  let glare = $state<HTMLElement>();
  let theatre = $state<HTMLElement>();
  let slitNodes = $state<HTMLElement[]>([]);

  let stage = $state<Stage>('waiting');
  let holding = $state(false);
  let verdict = $state<number | null>(null);
  let absorbed = $state(false);
  let slits = $state<('dark' | 'lit' | 'spent')[]>([]);
  let slitsHidden = $state(false);
  let trackShown = $state(false);
  let current = $state(-1);
  let turned = $state(0);
  /** Les cartes à l'écran : la suivante s'ouvre par-dessus la précédente, retirée ensuite. */
  let onStage = $state<number[]>([]);
  let scenes = $state<Record<number, RevealScene | undefined>>({});
  let announced = $state('');
  let soundOn = $state(true);
  let inspected = $state<number | null>(null);
  let reduced = $state(false);
  /** Téléphone : toiles plus petites et moitié moins d'étincelles. */
  let light = $state(false);

  const best = $derived(RANK[bestEdition(cards)]);
  /** Le récapitulatif range la meilleure carte en tête. */
  const sorted = $derived(cards.toSorted((a, b) => RANK[b.kind] - RANK[a.kind]));
  const still = (card: RevealCard) => editionStill(card.assetPath, card.game?.headerUrl ?? null);

  const line = createTimeline(() => reduced);
  const sounds = createBoosterSound();
  let sky: Sky;
  let sparks: Particles;

  const diagonal = () => Math.hypot(innerWidth, innerHeight);
  const vibrate = (pattern: number | number[]) => navigator.vibrate?.(pattern);
  const glow = (color: string, strength: number, ms: number) => {
    if (!glare) return;
    glare.style.background = color;
    glare.animate([{ opacity: reduced ? strength * 0.15 : strength }, { opacity: 0 }], {
      duration: ms,
      easing: 'ease-out',
    });
  };
  const shake = (node: Element | undefined) => {
    if (reduced) return;
    const steps = ['0,0', '-8px,5px', '7px,-6px', '-5px,-4px', '4px,3px', '-2px,2px', '0,0'];
    node?.animate(
      steps.map((step) => ({ transform: `translate(${step})` })),
      { duration: 450 },
    );
  };
  const darken = (opacity: number, ms: number) =>
    blackout &&
    line.play(blackout, [{ opacity: getComputedStyle(blackout).opacity }, { opacity }], ms);
  const ripple = (ms = 900) => void line.tween(ms, (value) => (sky.state.onde = value));
  const aim = (x: number, y: number) => (sky.state.centre = [x / innerWidth, 1 - y / innerHeight]);
  function tint(rank: number, ms: number) {
    const from = sky.state.teinte;
    const to = TINTS[rank]!;
    void line.tween(ms, (value) => {
      sky.state.teinte = [0, 1, 2].map(
        (i) => from[i]! + (to[i]! - from[i]!) * value,
      ) as typeof from;
    });
  }

  // --- Le logo se remplit ---
  let heldSince = 0;
  let auto = false;
  let rising = 0;
  let lastFrame = 0;
  let notch = 0;

  function hold() {
    if (stage !== 'waiting' || holding) return;
    holding = true;
    heldSince = performance.now();
    if (!rising) {
      lastFrame = heldSince;
      rising = requestAnimationFrame(rise);
    }
  }
  /** Un simple clic suffit aussi : la jauge finit alors de monter seule. */
  function release() {
    if (!holding || stage !== 'waiting') return;
    holding = false;
    if (performance.now() - heldSince < 320) auto = true;
  }
  function rise(now: number) {
    if (line.closed) return;
    rising = 0;
    const dt = Math.min(50, now - lastFrame) / 1000;
    lastFrame = now;
    const { state } = sky;
    if (holding || auto) state.p += (dt / (reduced ? 0.3 : 1.55)) * (0.55 + state.p * 0.9);
    else state.p -= dt * 1.6;
    if (state.p > 0.94) auto = true;
    state.p = Math.min(1, Math.max(0, state.p));
    state.charge = state.p * 0.5;
    state.secousse = state.p ** 3 * 0.5;
    gauge?.draw(state.p);
    sounds.charge(state.p);
    const step = Math.floor(state.p * 50);
    if (step > notch) sounds.tick(step);
    notch = step;
    if (state.p >= 1) return void perform(open);
    if (state.p <= 0 && !holding && !auto) return sounds.silence();
    rising = requestAnimationFrame(rise);
  }

  /** Joue la scène jusqu'au récapitulatif, que le joueur la regarde ou la passe. */
  async function perform(play: () => Promise<void>) {
    stage = 'rising';
    holding = true;
    try {
      await play();
    } catch (reason) {
      // Une scène cassée ne doit jamais cacher les cartes : elles sont déjà au joueur.
      if (!(reason instanceof Skipped)) console.error(reason);
    }
    recap();
  }

  function milestone(rank: number) {
    const color = COLORS[rank]!;
    const [x, y] = gauge!.star();
    gauge!.hit();
    ripple();
    glow(color, 0.45, 420);
    sounds.milestone(rank + 1);
    vibrate((rank + 1) * 30);
    sparks.burst(x, y, 50 * (rank + 1), color, 1.05 + rank * 0.25);
    sparks.star(x, y, color, diagonal() * 0.5, 800);
  }

  /** « Ouvrir d'un coup » : le logo file à son chiffre, puis les cinq cartes. */
  async function openAtOnce() {
    tint(best, 500);
    sky.state.charge = 0.8;
    await line.after(
      line.tween(
        430 + best * 170,
        (value) => {
          sky.state.p = (best + 1) * value;
          gauge?.draw(sky.state.p);
          sounds.charge(sky.state.p);
        },
        smooth,
      ),
    );
    sounds.silence();
    milestone(best);
    await line.wait(420, true);
  }

  async function open() {
    const { state } = sky;
    milestone(0);
    // À chaque centaine, la même attente : rien ne dit d'avance si ça va continuer.
    await line.wait(550, true);
    for (let rank = 1; rank <= best; rank++) {
      if (rank === 2) {
        // Le silence avant l'or.
        sounds.silence();
        state.secousse = 0;
        void line.tween(500, (value) => {
          state.trou = value;
          state.charge = 0.75 * (1 - value);
        });
        await line.wait(780, true);
        sounds.heartbeat();
        await line.wait(620, true);
        state.trou = 0;
      }
      tint(rank, 500);
      state.secousse = 0.5 + rank * 0.4;
      await line.after(
        line.tween(
          rank === 1 ? 820 : 620,
          (value) => {
            state.p = rank + value;
            state.charge = 0.5 + rank * 0.22 * value;
            gauge?.draw(state.p);
            sounds.charge(state.p);
          },
          smooth,
        ),
      );
      milestone(rank);
      await line.wait(550, true);
    }
    // Le chiffre final reste à l'écran, sans deuxième coup.
    sounds.silence();
    state.secousse = 0;
    verdict = best;
    await line.wait(900, true);
    absorbed = true;
    await line.wait(220, true);
    await dealLights();
    for (let index = 0; index < cards.length; index++) await reveal(index);
  }

  /** Cinq lumières partent de l'étoile du logo et se plantent en fentes. */
  async function dealLights() {
    const { state } = sky;
    const star = gauge!.star();
    sparks.star(...star, '#fff', diagonal() * 0.7, 900);
    ripple();
    glow('#fff', 0.85, 500);
    sounds.crash();
    sounds.whoosh();
    stage = 'dealing';
    const level = state.p;
    void line.tween(700, (value) => {
      state.fond = 1 - 0.55 * value;
      state.p = level * (1 - value);
      state.charge = 0.3;
    });
    tint(0, 900);
    slits = cards.map(() => (reduced ? 'lit' : 'dark'));
    await tick();
    if (!reduced) {
      cards.forEach((_, index) => {
        const box = slitNodes[index]!.getBoundingClientRect();
        const target = [(box.left + box.right) / 2, innerHeight / 2] as const;
        void line
          .tween(Math.max(1, index * 95), () => {})
          .then(() => {
            if (line.skipped || line.closed) return;
            const side = index - (cards.length - 1) / 2 || 0.4;
            sparks.comet(star, target, side, 640, () => {
              slits[index] = 'lit';
              sounds.slit(index);
            });
          });
      });
      await line.wait(1650, true);
    }
    stage = 'cards';
  }

  // --- Les cartes, une à une ---
  /** La fente s'ouvre en biais sur tout l'écran, à la couleur de la carte. */
  function unfold(scene: RevealScene, from: Point, ms: number) {
    const lean = (from.bottom - from.top) * 0.176;
    const wide = innerHeight * 0.176;
    const shape = (...points: [number, number][]) => ({
      clipPath: `polygon(${points.map(([x, y]) => `${x}px ${y}px`).join()})`,
    });
    return line.play(
      scene.element(),
      [
        shape(
          [from.left + lean, from.top],
          [from.right, from.top],
          [from.right - lean, from.bottom],
          [from.left, from.bottom],
        ),
        shape([-5, 0], [innerWidth + wide, 0], [innerWidth + 5, innerHeight], [-wide, innerHeight]),
      ],
      ms,
      'cubic-bezier(.7,0,.15,1)',
    );
  }
  const fadeBlade = (scene: RevealScene, ms: number) =>
    void line.play(scene.blade(), [{ opacity: 1 }, { opacity: 0 }], ms, 'ease-out');
  /** La carte tombe vers l'écran et se pose. */
  async function land(scene: RevealScene, scale: number, ms: number) {
    const node = scene.holder();
    await line.play(
      node,
      [
        { transform: `scale(${scale})`, opacity: 0 },
        { opacity: 1, offset: 0.45 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      ms,
      'cubic-bezier(.16,1,.3,1)',
    );
    node.getAnimations().forEach((animation) => animation.cancel());
  }
  /** Le fond reprend vie derrière le dos d'une carte rare, à sa couleur. */
  function wakeSky(rank: number, force: number) {
    const { state } = sky;
    const { fond, charge } = state;
    sky.pause(false);
    state.teinte = [...TINTS[rank]!];
    state.p = rank + 1;
    aim(innerWidth / 2, innerHeight * 0.44);
    void line.tween(500, (value) => {
      state.fond = fond + (1 - fond) * value;
      state.charge = charge + (force - charge) * value;
    });
  }
  /** Trois coups, chacun fêle un peu plus le dos. */
  async function strike(scene: RevealScene, rank: number, clues: string[] | null, ms: number) {
    const color = COLORS[rank]!;
    for (let step = 0; step < 3; step++) {
      const text = clues?.[step] ?? '';
      if (text) sounds.clue(step);
      else sounds.heartbeat();
      scene.crack(text);
      vibrate(25 + step * 20);
      shake(scene.holder());
      ripple(700);
      sparks.edge(scene.box(), (20 + step * 20) * rank, color, 0.8 + step * 0.2);
      glow(color, 0.12 + step * 0.08, 320);
      sky.state.charge = 0.7 + step * 0.25;
      await line.wait(ms);
    }
    scene.squeeze();
    sounds.whoosh();
    await line.wait(420);
  }
  function show(scene: RevealScene, card: RevealCard, index: number) {
    const rank = RANK[card.kind];
    const color = COLORS[rank]!;
    scene.show(index === 0 ? m.booster_tap_next() : '');
    announced = cardLabel(card);
    const box = scene.box();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    sounds.reveal(rank);
    if (rank === 0) {
      glow('#cfe3ff', 0.5, 300);
      sparks.edge(box, 46, color);
    } else {
      shake(theatre);
      sparks.edge(box, rank === 1 ? 190 : 360, color, rank === 1 ? 1.5 : 2);
      sparks.star(x, y, color, diagonal() * 0.62, 950);
      sparks.embers(rank === 1 ? 60 : 170, rank === 1 ? '#c4b0ff' : '#ffce6a');
      glow(rank === 1 ? '#efe6ff' : '#fff3cf', 1, rank === 1 ? 620 : 1100);
      vibrate(rank === 1 ? 60 : [80, 40, 160]);
    }
    // Le décor du jeu recouvre le fond : inutile de continuer à le dessiner.
    void line.tween(320, () => {}).then(() => onStage.at(-1) === index && sky.pause(true));
  }
  /** Attend la carte animée, mais pas indéfiniment : sans elle, l'image fixe suffit. */
  const readyWithin = (scene: RevealScene, ms: number) =>
    reduced ? Promise.resolve(null) : Promise.race([scene.ready, line.wait(ms).then(() => null)]);

  async function reveal(index: number) {
    const card = cards[index]!;
    const rank = RANK[card.kind];
    const previous = onStage.map((shown) => scenes[shown]!);
    const slit = slitNodes[index]!.getBoundingClientRect();
    current = index;
    onStage = [...onStage, index];
    await tick();
    const scene = scenes[index]!;
    const clear = () => (onStage = [index]);

    if (rank === 0) {
      scene.lightBackdrop();
      sounds.unfold();
      await line.after(unfold(scene, slit, 440));
      clear();
      sky.pause(true);
      fadeBlade(scene, 380);
      show(scene, card, index);
      void land(scene, 1.55, 420);
    } else if (rank === 1) {
      // Vivante : la lumière est violette, le dos tombe, trois indices le fêlent, il éclate.
      trackShown = false;
      sounds.unfold();
      sounds.turn(1);
      await line.after(unfold(scene, slit, 440));
      clear();
      slitsHidden = true;
      wakeSky(1, 0.7);
      fadeBlade(scene, 500);
      await line.after(land(scene, 2.3, 420));
      impact(scene, rank);
      await line.wait(620);
      await strike(scene, rank, clueTexts(card.clues), 950);
      if (await readyWithin(scene, 1200)) {
        scene.wake();
        await line.wait(50, true);
      } else void scene.ready.then(() => scene.wake());
      scene.breakBack(1);
      scene.lightBackdrop();
      show(scene, card, index);
    } else await revealMythique(scene, card, index, previous, clear);

    trackShown = true;
    turned = index + 1;
    slits[index] = 'spent';
    await line.pause();
    slitsHidden = false;
  }

  function impact(scene: RevealScene, rank: number) {
    const box = scene.box();
    const color = COLORS[rank]!;
    sounds.heartbeat();
    shake(theatre);
    sparks.star(box.left + box.width / 2, box.top + box.height / 2, color, box.width * 0.9, 800);
    sparks.edge(box, rank === 1 ? 70 : 200, color, 0.6 + rank * 0.5);
    ripple();
  }

  /** Tout s'éteint, le noir se déchire en or, le dos éclate, et la carte joue sa propre intro. */
  async function revealMythique(
    scene: RevealScene,
    card: RevealCard,
    index: number,
    previous: RevealScene[],
    clear: () => void,
  ) {
    const node = scene.element();
    const gold = COLORS[2];
    const [width, height] = [innerWidth, innerHeight];
    node.style.visibility = 'hidden';
    void darken(1, 380);
    for (const old of previous)
      void line.play(old.element(), [{ opacity: 1 }, { opacity: 0 }], 380);
    trackShown = false;
    await line.wait(430);
    clear();
    slitsHidden = true;
    sounds.heartbeat();
    await line.wait(560);

    const tear = (half: number, tall: number) => {
      const lean = tall * 0.088;
      const [top, bottom] = [(height - tall) / 2, (height + tall) / 2];
      const x = width / 2;
      return {
        clipPath: `polygon(${x - half + lean}px ${top}px,${x + half + lean}px ${top}px,${x + half - lean}px ${bottom}px,${x - half - lean}px ${bottom}px)`,
      };
    };
    const thin = Math.max(3, width * 0.004);
    const tall = height * 1.02;
    node.style.visibility = '';
    sounds.turn(2);
    vibrate(60);
    await line.after(
      line.play(node, [tear(1, 0), tear(thin, tall)], 260, 'cubic-bezier(.7,0,.2,1)'),
    );
    shake(theatre);
    sparks.burst(width / 2, height / 2, 160, gold, 1.4);
    sounds.heartbeat();
    await line.after(line.play(node, [tear(thin, tall), tear(thin * 4, tall)], 520, 'ease-out'));
    void darken(0, 200);
    wakeSky(2, 1);
    sounds.crash();
    await line.after(
      line.play(node, [tear(thin * 4, tall), tear(width, tall)], 300, 'cubic-bezier(.7,0,.15,1)'),
    );
    fadeBlade(scene, 700);
    await line.after(land(scene, 3, 480));
    impact(scene, 2);
    sparks.embers(60, '#ffce6a');
    await line.wait(520);
    await strike(scene, 2, null, 620);

    const [canvas, manifest] = await Promise.all([
      readyWithin(scene, 4000),
      card.assetPath ? loadManifest(card.assetPath) : null,
    ]);
    if (canvas && manifest?.intro) {
      // Ni cadre ni nom avant que la carte se dévoile elle-même ; sa lumière baigne déjà l'écran.
      scene.veil();
      canvas.dataset.cardIntro = '';
      sky.state.charge = 0;
      sky.pause(true);
      scene.lightBackdrop();
      scene.breakBack(1.5);
      glow('#fff3cf', 0.8, 500);
      sounds.crash();
      if (manifest.sound && card.assetPath)
        sounds.playGame(soundUrl(card.assetPath, manifest.sound));
      sparks.edge(scene.box(), 160, gold, 1.4);
      await Promise.race([
        line.after(
          new Promise((resolve) =>
            canvas.addEventListener('card-intro-reveal', resolve, { once: true }),
          ),
        ),
        line.wait(manifest.intro.revealAt + 4000),
      ]);
      delete canvas.dataset.cardIntro;
    } else {
      if (canvas) scene.wake();
      else void scene.ready.then(() => scene.wake());
      scene.breakBack(1.5);
      scene.lightBackdrop();
    }
    show(scene, card, index);
    void land(scene, 1.25, 500);
  }

  function recap() {
    if (line.closed || stage === 'recap') return;
    stage = 'recap';
    sounds.silence();
    sky.pause(true);
    onStage = [];
    announced = cards.map(cardLabel).join(', ');
    if (blackout) {
      blackout.getAnimations().forEach((animation) => animation.cancel());
    }
    glow('#fff', 0.5, 350);
    sounds.reveal(best);
  }

  function move(step: number) {
    if (inspected !== null) inspected = (inspected + step + sorted.length) % sorted.length;
  }
  function toggleSound() {
    soundOn = !soundOn;
    sounds.setEnabled(soundOn);
  }

  onMount(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const readMotion = () => (reduced = motion.matches);
    readMotion();
    motion.addEventListener('change', readMotion);
    light = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
    soundOn = sounds.enabled;
    sky = createSky(skyCanvas!, light);
    sparks = createParticles(sparkCanvas!, light);
    // Tout se charge pendant que le joueur maintient le logo, rien pendant les animations.
    for (const card of cards) {
      const source = still(card);
      if (source) new Image().src = source;
      if (card.kind === 'RELIEF') continue;
      new Image().src = backImage(card.kind);
      if (card.assetPath && !reduced) void preloadCard(card.assetPath);
    }
    // La page en dessous ne défile pas, et ses barres de défilement disparaissent pendant la scène.
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    dialog?.showModal();
    gauge?.focus();
    const center = () => stage === 'waiting' && aim(...gauge!.star());
    center();
    addEventListener('resize', center);
    return () => {
      line.close();
      cancelAnimationFrame(rising);
      removeEventListener('resize', center);
      motion.removeEventListener('change', readMotion);
      root.style.overflow = overflow;
      sounds.close();
      sparks.destroy();
      sky.destroy();
    };
  });
</script>

<svelte:window
  onkeydown={(event) => {
    if (stage !== 'cards' || (event.key !== ' ' && event.key !== 'Enter')) return;
    if (event.target instanceof Element && event.target.closest('.controls')) return;
    event.preventDefault();
    if (!event.repeat) line.next();
  }}
/>

<dialog
  bind:this={dialog}
  class="booster-dialog"
  aria-label={m.booster_dialog()}
  data-booster={kind.toLowerCase()}
  data-stage={stage}
  oncancel={(event) => {
    event.preventDefault();
    if (stage === 'waiting' || stage === 'recap') onclose();
    else line.skip();
  }}
>
  <canvas class="layer" bind:this={skyCanvas} aria-hidden="true"></canvas>
  {#if stage === 'waiting' || stage === 'rising' || stage === 'dealing'}
    <BoosterGauge
      bind:this={gauge}
      {holding}
      {verdict}
      {absorbed}
      gone={stage === 'dealing'}
      onhold={hold}
      onrelease={release}
    />
  {/if}
  {#if stage === 'dealing' || stage === 'cards'}
    <div class="slits" class:hidden={slitsHidden} aria-hidden="true">
      {#each slits as state, index (index)}
        <i
          bind:this={slitNodes[index]}
          class={state}
          style:--offset={index - (slits.length - 1) / 2}
        ></i>
      {/each}
    </div>
  {/if}
  <div class="layer black" bind:this={blackout} aria-hidden="true"></div>
  {#if stage === 'cards'}
    <!-- Au clavier, Entrée et Espace font la même chose : voir `svelte:window`. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="layer theatre" bind:this={theatre} onclick={line.next}>
      {#each onStage as index (index)}
        <RevealScene bind:this={scenes[index]} card={cards[index]!} {light} {reduced} />
      {/each}
    </div>
  {/if}
  <canvas class="layer passive" bind:this={sparkCanvas} aria-hidden="true"></canvas>
  <div class="layer passive glare" bind:this={glare} aria-hidden="true"></div>
  {#if stage === 'cards'}
    <ol class="track" class:shown={trackShown} aria-hidden="true">
      {#each cards as card, index (index)}
        <li
          data-kind={card.kind.toLowerCase()}
          class:here={index === current}
          class:turned={index < turned}
          style:background-image={index < turned && still(card) ? `url("${still(card)}")` : null}
        ></li>
      {/each}
    </ol>
  {:else if stage === 'recap'}
    <BoosterRecap
      cards={sorted}
      {light}
      {reduced}
      {next}
      {collectionHref}
      {onclose}
      suspended={inspected !== null}
      oninspect={(index) => (inspected = index)}
      onburst={(box) => sparks.edge(box, best === 2 ? 260 : 120, COLORS[best]!, 1.3)}
    />
  {/if}

  <div class="controls">
    <button
      type="button"
      class="control icon"
      onclick={toggleSound}
      aria-label={soundOn ? m.booster_sound_off() : m.booster_sound_on()}
    >
      {#if soundOn}<Volume2 size={19} aria-hidden="true" />{:else}<VolumeX
          size={19}
          aria-hidden="true"
        />{/if}
    </button>
    {#if stage === 'rising' || stage === 'dealing' || stage === 'cards'}
      <button type="button" class="control" onclick={line.skip}>{m.booster_open_all()}</button>
    {/if}
  </div>
  {#if stage === 'waiting' && !holding}
    <button type="button" class="control at-once" onclick={() => perform(openAtOnce)}>
      {m.booster_open_at_once()}
    </button>
  {/if}
  <p class="sr-only" aria-live="polite">{announced}</p>

  {#if inspected !== null}
    {@const card = sorted[inspected]!}
    {#if sheet}
      {@render sheet({
        card,
        position: inspected + 1,
        total: sorted.length,
        onclose: () => (inspected = null),
        onmove: move,
      })}
    {:else}
      <CardInspection
        {card}
        position={inspected + 1}
        total={sorted.length}
        status={card.duplicate ? m.boosters_duplicate({ count: card.shards }) : m.boosters_new()}
        introOnOpen
        onclose={() => (inspected = null)}
        onprevious={() => move(-1)}
        onnext={() => move(1)}
        onreplay={() => sounds.reveal(RANK[card.kind])}
      />
    {/if}
  {/if}
</dialog>

<style>
  .booster-dialog {
    --relief: #60a5fa;
    --vivante: #a78bfa;
    --mythique: #fbbf24;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    background: #07060f;
    color: #f4f1ff;
  }
  .booster-dialog::backdrop {
    background: #07060f;
  }
  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .passive,
  .black {
    pointer-events: none;
  }
  /* Les étincelles passent devant les cartes, jusque dans le récapitulatif. */
  .passive {
    z-index: 4;
  }
  .black {
    background: #000;
    opacity: 0;
  }
  .glare {
    opacity: 0;
  }
  .theatre {
    pointer-events: none;
  }
  .theatre > :global(*) {
    pointer-events: auto;
  }
  .slits {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .slits.hidden {
    opacity: 0;
  }
  .slits i {
    --slit: min(64px, 4.5vw);
    position: absolute;
    top: 18%;
    bottom: 18%;
    left: calc(50% + var(--offset) * min(150px, 17vw) - var(--slit) / 2);
    width: var(--slit);
    border-radius: 3px;
    background: linear-gradient(90deg, #9db7ff00, #eef3ff 30%, #fff 50%, #eef3ff 70%, #9db7ff00);
    box-shadow: 0 0 40px 4px #88a5ff66;
    transform: skewX(-10deg);
    transition: transform 0.38s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .slits .dark {
    transform: skewX(-10deg) scaleY(0);
  }
  .slits .spent {
    opacity: 0;
  }
  .track {
    position: absolute;
    right: 0;
    bottom: 30px;
    left: 0;
    display: flex;
    gap: 9px;
    justify-content: center;
    margin: 0;
    padding: 0;
    list-style: none;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.3s;
  }
  .track.shown {
    opacity: 1;
  }
  .track li {
    --c: var(--relief);
    width: 36px;
    height: 44px;
    border-radius: 3px;
    background: #ffffff2e center / cover;
    transform: skewX(-10deg);
    transition: width 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .track [data-kind='vivante'] {
    --c: var(--vivante);
  }
  .track [data-kind='mythique'] {
    --c: var(--mythique);
  }
  .track .turned {
    box-shadow: inset 0 -4px 0 var(--c);
  }
  .track .here {
    width: 64px;
  }
  .controls {
    position: absolute;
    top: 16px;
    right: 16px;
    z-index: 5;
    display: flex;
    gap: 8px;
  }
  .control {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 17px;
    border: 1px solid #ffffff3d;
    border-radius: 7px;
    background: #0d0b16b3;
    color: inherit;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
  }
  .control.icon {
    width: 44px;
    padding: 0;
  }
  .control:hover {
    background: #26223c;
  }
  .control:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }
  .at-once {
    position: absolute;
    bottom: 72px;
    left: 50%;
    padding: 0 22px;
    font-size: 16px;
    translate: -50% 0;
  }
</style>
