<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import { onMount, type Snippet } from 'svelte';
  import CardInspection from '#lib/components/CardInspection.svelte';
  import BoosterPack from '#lib/components/booster/BoosterPack.svelte';
  import BoosterRecap from '#lib/components/booster/BoosterRecap.svelte';
  import MythiqueScene from '#lib/components/booster/MythiqueScene.svelte';
  import BoosterSlot from '#lib/components/booster/BoosterSlot.svelte';
  import { DEAL_DURATION, DEAL_STAGGER } from '#lib/deal-from-pack';
  import { RATES } from '#lib/boosters';
  import {
    loadManifest,
    soundUrl,
    type EditionManifest,
    type Focus,
    type Shot,
  } from '#lib/animated-card';
  import {
    AUTO_RELIEF_TURN,
    AUTO_SHOT_SCALE,
    AUTO_VIVANTE_CHARGE,
    AUTO_VIVANTE_TURN,
    bestEdition,
    CLUE_END,
    CLUE_GAP,
    CLUE_START,
    clueTexts,
    DEFAULT_SHOTS,
    FADE_IN,
    FADE_OUT,
    RANK,
    TEAR,
    VIVANTE_CHARGE,
    type MythiquePhase,
    type RevealCard,
    type RevealStage,
  } from '#lib/booster-reveal/reveal';
  import {
    createBoosterSound,
    savedSoundChoice,
    type BoosterEffect,
  } from '#lib/booster-reveal/sound';
  import type { BoosterKind, EditionKind } from '#prisma';

  /**
   * L'ouverture d'un booster. Le sachet annonce la meilleure carte par sa lueur, les cartes
   * tombent face cachée et brillent selon leur rareté, puis chacune se retourne. Une Mythique a
   * sa propre scène : un indice par clic, puis le retournement sur des gros plans de la carte
   * animée pendant que le son joue, et la carte entière seulement à la fin. C'est le moment le plus
   * rare du site.
   */
  let {
    cards,
    kind,
    onclose,
    next = null,
    collectionHref = null,
    inspectionActions,
  }: {
    cards: RevealCard[];
    kind: BoosterKind;
    onclose: () => void;
    /** Un autre booster est disponible : le récapitulatif propose de l'ouvrir aussitôt. */
    next?: { label: string; open: () => void } | null;
    /** La page de la collection, proposée dans le récapitulatif. */
    collectionHref?: string | null;
    inspectionActions?: Snippet<[RevealCard]>;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let stage = $state<RevealStage>('pack');
  let packNode = $state<HTMLButtonElement>();
  let packRect = $state<{ x: number; y: number; width: number; height: number } | null>(null);
  let phase = $state<MythiquePhase>('charge');
  let introPending = $state(false);
  /** Le moment où la Mythique animée est prête : son intro, et son filet, partent de là. */
  let mythiqueReadyAt: number | null = null;
  let teased = $state(0);
  /** Ce que montre la caméra (point visé et zoom), et la durée du mouvement en cours. */
  let view = $state<Focus | null>(null);
  let moving = $state(0);
  let blackout = $state(false);
  let revealed = $state<boolean[]>([]);
  let autoTurned = $state<boolean[]>([]);
  /** Les Vivantes en préparation, juste avant leur retournement. */
  let charging = $state<boolean[]>([]);
  let sound = $state(true);
  let reduced = $state(false);
  let manifest = $state<EditionManifest | null>(null);
  let dealing = $state(false);
  let settling = $state<boolean[]>([]);
  let animationKey = $state<number[]>([]);
  let cardNodes = $state<HTMLButtonElement[]>([]);
  let inspectedIndex = $state<number | null>(null);
  const inspectionIndices = $derived(cards.flatMap((_, index) => (revealed[index] ? [index] : [])));
  let autoIndex: number | null = null;
  let sceneId = 0;
  let mythiqueIndex = $state<number | null>(null);
  let spotlight = $state<number | null>(null);
  let pending = $state<number | null>(null);
  let autoReveal = $state(false);
  /**
   * « Tout retourner » va vite : ni montée des Vivantes, ni scène de la Mythique. Le joueur qui
   * veut le grand moment retourne la carte lui-même.
   */
  let quick = $state(false);
  let autoQueue: number[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (run: () => void, delay: number) => timers.push(setTimeout(run, delay));
  const cameraTimers: ReturnType<typeof setTimeout>[] = [];
  let cameraFrame = 0;
  const cameraLater = (run: () => void, delay: number) =>
    cameraTimers.push(
      setTimeout(() => {
        if (phase === 'focus') run();
      }, delay),
    );

  function stopCamera() {
    cameraTimers.splice(0).forEach(clearTimeout);
    cancelAnimationFrame(cameraFrame);
  }

  const best = $derived(bestEdition(cards));
  const mythique = $derived(
    mythiqueIndex === null ? cards.find((card) => card.kind === 'MYTHIQUE') : cards[mythiqueIndex],
  );
  /** Une carte qui déclare une intro la joue à la place des plans de caméra. */
  const revealInIntro = $derived(!reduced && Boolean(manifest?.intro));
  /** Le manifeste de chaque carte du booster : style du titre, cadre. */
  let cardManifests = $state<(EditionManifest | null)[]>([]);
  $effect(() => {
    const paths = cards.map((card) => card.assetPath ?? null);
    void Promise.all(paths.map((path) => (path ? loadManifest(path) : null))).then((loaded) => {
      if (paths.every((path, index) => path === (cards[index]?.assetPath ?? null)))
        cardManifests = loaded;
    });
  });

  function finishCardIntro() {
    if (!introPending || mythiqueIndex === null) return;
    revealed[mythiqueIndex] = true;
    introPending = false;
  }

  const percent = (value: number, digits = 2) =>
    new Intl.NumberFormat(getLocale(), {
      style: 'percent',
      maximumFractionDigits: digits,
    }).format(value);
  const odds = $derived(percent(RATES[kind].MYTHIQUE));
  /** Les indices d'une Mythique : le genre, le nombre de succès, le temps du 100 %. */
  const teasers = $derived(clueTexts(mythique?.clues));
  const shownTeasers = $derived(teasers.slice(0, teased));
  /** La montée de la Mythique dure le temps de lire ses indices, un par un. */
  const clueStart = $derived(autoReveal ? 260 : CLUE_START);
  const clueGap = $derived(autoReveal ? 520 : CLUE_GAP);
  const charge = $derived(
    clueStart + Math.max(0, teasers.length - 1) * clueGap + (autoReveal ? 380 : CLUE_END),
  );
  const vivanteCharge = $derived(autoReveal ? AUTO_VIVANTE_CHARGE : VIVANTE_CHARGE);
  const fadeIn = $derived(autoReveal ? 390 : FADE_IN);
  const fadeOut = $derived(autoReveal ? 240 : FADE_OUT);
  const shots = $derived(manifest?.shots?.length ? manifest.shots : DEFAULT_SHOTS);

  const sounds = createBoosterSound(() => ({
    reduced,
    autoReveal,
    teased,
    vivanteCharge,
    charge,
  }));
  const play = (effect: BoosterEffect) => sounds.play(effect);
  const stopGameSound = () => sounds.stopGameSound();

  /** Le son propre au jeu pendant les plans de caméra, s'il en a un ; sinon la fanfare. */
  function playReveal(withTravelling: boolean) {
    sounds.playReveal(
      withTravelling && mythique?.assetPath && manifest?.sound
        ? soundUrl(mythique.assetPath, manifest.sound)
        : null,
    );
  }

  function toggleSound() {
    sound = !sound;
    sounds.setEnabled(sound);
  }

  onMount(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    reduced = motion.matches;
    const updateMotion = () => (reduced = motion.matches);
    motion.addEventListener('change', updateMotion);
    sound = savedSoundChoice();
    sounds.setEnabled(sound, false);
    revealed = cards.map(() => false);
    autoTurned = cards.map(() => false);
    charging = cards.map(() => false);
    settling = cards.map(() => false);
    animationKey = cards.map(() => 0);
    if (mythique?.assetPath)
      void loadManifest(mythique.assetPath).then((loaded) => {
        if (mythiqueIndex === null) manifest = loaded;
      });
    // La page en dessous ne défile pas, et ses barres de défilement disparaissent pendant la scène.
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    dialog?.showModal();
    return () => {
      motion.removeEventListener('change', updateMotion);
      root.style.overflow = overflow;
      timers.forEach(clearTimeout);
      stopCamera();
      sounds.close();
    };
  });

  function tear() {
    if (stage !== 'pack') return;
    play('tear');
    stage = 'tearing';
    later(
      () => {
        const rect = packNode?.getBoundingClientRect();
        packRect = rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
        stage = reduced ? 'cards' : 'unpacking';
        dealing = !reduced;
        if (!reduced) {
          cards.forEach((_, index) =>
            later(() => play('deal'), DEAL_DURATION * 0.34 + index * DEAL_STAGGER),
          );
          later(
            () => {
              dealing = false;
              stage = 'cards';
              if (autoReveal) nextAuto();
            },
            DEAL_DURATION + (cards.length - 1) * DEAL_STAGGER + 100,
          );
        }
      },
      reduced ? 0 : TEAR,
    );
  }

  function selectCard(index: number) {
    if (dealing || charging[index] || settling[index] || pending === index) return;
    autoReveal = false;
    quick = false;
    autoIndex = null;
    autoQueue = [];
    spotlight = null;
    if (revealed[index]) {
      inspectedIndex = index;
      return;
    }
    flip(index);
  }

  function moveInspection(direction: number) {
    if (inspectedIndex === null || !inspectionIndices.length) return;
    const current = inspectionIndices.indexOf(inspectedIndex);
    inspectedIndex =
      inspectionIndices[
        (current + direction + inspectionIndices.length) % inspectionIndices.length
      ]!;
  }

  function replayInspectionReveal() {
    if (inspectedIndex === null) return;
    const index = inspectedIndex;
    inspectedIndex = null;
    flip(index);
  }

  function flip(index: number, automatic = false) {
    if (
      (stage !== 'cards' && stage !== 'done') ||
      dealing ||
      settling[index] ||
      pending === index ||
      charging[index]
    )
      return;
    if (
      automatic &&
      !reduced &&
      !quick &&
      cards[index]!.kind !== 'RELIEF' &&
      revealed.filter(Boolean).length === cards.length - 1
    ) {
      spotlight = index;
      pending = index;
      play('swell');
      later(() => {
        pending = null;
        if (stage === 'cards') beginFlip(index);
      }, 160);
      return;
    }
    beginFlip(index);
  }

  function beginFlip(index: number) {
    const card = cards[index]!;
    autoTurned[index] = autoReveal;
    if (autoReveal && quick) {
      turn(index);
      return;
    }
    if (card.kind === 'MYTHIQUE') {
      stopGameSound();
      mythiqueIndex = index;
      mythiqueReadyAt = null;
      settling[index] = true;
      const scene = ++sceneId;
      manifest = null;
      if (card.assetPath)
        void loadManifest(card.assetPath).then((loaded) => {
          if (mythiqueIndex === index) manifest = loaded;
        });
      stage = 'mythique';
      phase = 'charge';
      introPending = false;
      teased = 0;
      play('charge');
      // Les indices tombent seuls pendant que la carte grandit, puis elle se retourne.
      teasers.forEach((_, i) =>
        later(
          () => {
            if (scene !== sceneId || phase !== 'charge') return;
            teased = i + 1;
            play('clue');
          },
          clueStart + i * clueGap,
        ),
      );
      later(
        () => {
          if (scene === sceneId) revealMythique();
        },
        reduced ? 0 : charge,
      );
      return;
    }
    if (card.kind === 'VIVANTE' && !reduced) {
      charging[index] = true;
      play('swell');
      later(() => {
        charging[index] = false;
        turn(index);
      }, vivanteCharge);
      return;
    }
    turn(index);
  }

  function turn(index: number) {
    settling[index] = true;
    revealed[index] = true;
    animationKey[index]++;
    cardNodes[index]?.querySelector('canvas')?.dispatchEvent(new Event('achievers:card-replay'));
    const vivante = cards[index]!.kind === 'VIVANTE';
    play(vivante ? 'vivante' : 'flip');
    later(
      () => {
        settling[index] = false;
        if (spotlight === index) spotlight = null;
        finishCard(index);
      },
      reduced ? 0 : autoTurned[index] ? (vivante ? AUTO_VIVANTE_TURN : AUTO_RELIEF_TURN) : 900,
    );
  }

  function maybeFinish() {
    if (
      stage === 'cards' &&
      revealed.every(Boolean) &&
      !charging.some(Boolean) &&
      !settling.some(Boolean) &&
      pending === null
    ) {
      autoReveal = false;
      quick = false;
      autoIndex = null;
      stage = 'done';
    }
  }

  function finishCard(index: number) {
    if (autoIndex === index) {
      autoIndex = null;
      if (autoReveal && stage === 'cards') nextAuto();
    }
    maybeFinish();
  }

  /** Un clic pendant les indices ou les plans affiche directement la carte complète. */
  function advanceMythique() {
    if (phase === 'charge' || phase === 'focus') finishMythique();
  }

  /**
   * Le retournement ne montre pas encore la carte : elle se retourne déjà en gros plan, et le son
   * du jeu accompagne les plans de caméra. Chaque plan est un mouvement continu (travelling ou
   * dézoom), séparé du suivant par un fondu au noir. Le dernier finit sur la carte entière.
   */
  function revealMythique() {
    if (phase !== 'charge') return;
    if (reduced || revealInIntro) {
      finishMythique();
      return;
    }
    revealed[mythiqueIndex!] = true;
    // Le cadrage est posé dans le même rendu que le retournement : aucune frame en plan large.
    moving = 0;
    view = shots[0]!.from;
    blackout = true;
    phase = 'focus';
    playReveal(true);
    let at = 0;
    shots.forEach((plan, step) => {
      const shot = autoReveal
        ? { ...plan, duration: Math.round(plan.duration * AUTO_SHOT_SCALE) }
        : plan;
      if (step === 0) startShot(shot);
      else cameraLater(() => startShot(shot), at);
      cameraLater(() => (blackout = false), at + (step === 0 ? 120 : 40));
      at += shot.duration;
      // Le fondu commence pendant la fin du mouvement : la caméra bouge encore quand tout noircit.
      if (step < shots.length - 1) cameraLater(() => (blackout = true), Math.max(0, at - fadeIn));
    });
    cameraLater(finishMythique, at);
  }

  /** Pose la caméra au départ du plan sans transition, puis lance son mouvement. */
  function startShot(shot: Shot) {
    if (phase !== 'focus') return;
    moving = 0;
    view = shot.from;
    cameraFrame = requestAnimationFrame(() => {
      if (phase !== 'focus') return;
      cameraFrame = requestAnimationFrame(() => {
        if (phase !== 'focus') return;
        moving = shot.duration;
        view = shot.to;
      });
    });
  }

  function finishMythique() {
    stopCamera();
    stopGameSound();
    if (phase === 'burst') return;
    if (phase === 'charge') {
      const index = mythiqueIndex!;
      if (!revealInIntro) revealed[index] = true;
      playReveal(false);
    }
    moving = 0;
    view = null;
    blackout = false;
    if (revealInIntro) {
      introPending = true;
      const scene = sceneId;
      const startedAt = performance.now();
      const revealAt = manifest?.intro?.revealAt ?? 4000;
      // L'intro déclare quand elle dévoile la carte. Ce filet passe deux secondes après, compté
      // depuis le moment où la carte animée tourne vraiment : une carte longue à charger garde
      // son intro. Si elle ne charge pas du tout, le titre arrive quand même avec l'image fixe.
      const watch = () => {
        if (scene !== sceneId || !introPending) return;
        const now = performance.now();
        const from = mythiqueReadyAt === null ? null : Math.max(startedAt, mythiqueReadyAt);
        if ((from !== null && now - from >= revealAt + 2000) || now - startedAt >= revealAt + 8000)
          finishCardIntro();
        else later(watch, 250);
      };
      later(watch, 250);
    }
    phase = 'burst';
  }

  function leaveMythique() {
    if (phase !== 'burst') return;
    ++sceneId;
    settling[mythiqueIndex!] = false;
    stage = 'cards';
    spotlight = null;
    finishCard(mythiqueIndex!);
    if (autoReveal && autoIndex === null) nextAuto();
  }

  const hidden = (index: number) =>
    !revealed[index] && !charging[index] && !settling[index] && pending !== index;
  /** Des Relief et des cartes rares restent face cachée : on peut retourner les Relief seules. */
  const canRevealCommons = $derived(
    cards.some((card, index) => card.kind === 'RELIEF' && hidden(index)) &&
      cards.some((card, index) => card.kind !== 'RELIEF' && hidden(index)),
  );

  /**
   * Retourne vite le reste dans l'ordre de rareté, la meilleure carte en dernier. Avec `upTo`,
   * seulement les cartes de cette rareté ou en dessous : les rares restent à ouvrir à la main.
   */
  function revealAll(upTo: EditionKind = 'MYTHIQUE') {
    if (autoReveal) return;
    autoReveal = true;
    quick = true;
    autoQueue = cards
      .map((_, index) => index)
      .filter((index) => hidden(index) && RANK[cards[index]!.kind] <= RANK[upTo])
      .toSorted((a, b) => RANK[cards[a]!.kind] - RANK[cards[b]!.kind]);
    if (!dealing) nextAuto();
  }

  function nextAuto() {
    if (!autoReveal || stage !== 'cards' || autoIndex !== null) return;
    let index = autoQueue.shift();
    while (
      index !== undefined &&
      (revealed[index] || charging[index] || settling[index] || pending === index)
    )
      index = autoQueue.shift();
    if (index !== undefined) {
      autoIndex = index;
      flip(index, true);
    } else {
      autoReveal = false;
      quick = false;
      maybeFinish();
    }
  }

  function close() {
    dialog?.close();
    onclose();
  }

  function onCancel(event: Event) {
    event.preventDefault();
    if (inspectedIndex !== null) {
      inspectedIndex = null;
      return;
    }
    if (stage === 'pack') tear();
    else if (stage === 'cards') revealAll();
    else if (stage === 'mythique') {
      if (phase === 'burst' && !introPending) leaveMythique();
      else advanceMythique();
    } else if (stage === 'done') close();
  }
</script>

<dialog
  bind:this={dialog}
  oncancel={onCancel}
  aria-label={m.booster_dialog()}
  class="booster-dialog"
  class:reduced
  data-best={best.toLowerCase()}
  class:spotlit={spotlight !== null}
  class:auto-reveal={autoReveal}
  style:--vivante-charge="{vivanteCharge}ms"
>
  <div class="stage">
    <div class="stars" aria-hidden="true"></div>

    <button
      type="button"
      class="sound"
      onclick={toggleSound}
      aria-pressed={sound}
      aria-label={sound ? m.booster_sound_off() : m.booster_sound_on()}
    >
      {sound ? '♪' : '✕'}
    </button>

    {#if stage === 'pack' || stage === 'tearing' || stage === 'unpacking'}
      <BoosterPack
        bind:node={packNode}
        {kind}
        count={cards.length}
        {stage}
        {reduced}
        rect={packRect}
        ontear={tear}
      />
      {#if stage !== 'unpacking'}<p class="hint">{m.booster_drag_open()}</p>{/if}
    {/if}
    {#if stage !== 'pack' && stage !== 'tearing'}
      <ul
        class="cards"
        data-card-suspended={inspectedIndex !== null ? '' : undefined}
        class:dealing
        class:five={cards.length === 5}
        class:dim={stage === 'mythique'}
        class:has-spotlight={spotlight !== null}
      >
        {#each cards as card, index (index)}
          <BoosterSlot
            bind:node={cardNodes[index]}
            {card}
            {index}
            count={cards.length}
            {stage}
            {reduced}
            {packRect}
            {dealing}
            inspecting={inspectedIndex !== null}
            spotlight={spotlight === index}
            revealed={revealed[index] === true}
            charging={charging[index] === true}
            fast={autoTurned[index] === true}
            settling={settling[index] === true}
            pending={pending === index}
            {autoReveal}
            replay={animationKey[index] ?? 0}
            fantasyTitle={cardManifests[index]?.title === 'fantasy'}
            onselect={() => selectCard(index)}
          />
        {/each}
      </ul>

      {#if stage === 'cards' || stage === 'unpacking'}
        <p class="hint" class:waiting={stage === 'unpacking'}>{m.booster_tap_card()}</p>
        <span class="reveal-actions">
          {#if canRevealCommons}
            <button
              type="button"
              class="btn"
              class:waiting={stage === 'unpacking'}
              disabled={stage === 'unpacking' || autoReveal}
              onclick={() => revealAll('RELIEF')}>{m.booster_reveal_commons()}</button
            >
          {/if}
          <button
            type="button"
            class="btn"
            class:waiting={stage === 'unpacking'}
            disabled={stage === 'unpacking' || autoReveal}
            onclick={() => revealAll()}>{m.booster_reveal_all()}</button
          >
        </span>
      {:else if stage === 'done'}
        <BoosterRecap {cards} {next} {collectionHref} onclose={close} />
      {/if}
    {/if}

    {#if stage === 'mythique' && mythique}
      <MythiqueScene
        card={mythique}
        {phase}
        {manifest}
        clues={shownTeasers}
        {charge}
        {view}
        {moving}
        {blackout}
        {fadeIn}
        {fadeOut}
        {reduced}
        {introPending}
        {revealInIntro}
        {odds}
        onadvance={advanceMythique}
        onskip={finishMythique}
        oncontinue={leaveMythique}
        onready={() => (mythiqueReadyAt = performance.now())}
        onintroreveal={finishCardIntro}
      />
    {/if}
    {#if inspectedIndex !== null}
      <CardInspection
        card={cards[inspectedIndex]!}
        position={inspectionIndices.indexOf(inspectedIndex) + 1}
        total={inspectionIndices.length}
        status={cards[inspectedIndex]!.duplicate
          ? m.boosters_duplicate({ count: cards[inspectedIndex]!.shards })
          : m.boosters_new()}
        introOnOpen
        onclose={() => (inspectedIndex = null)}
        onprevious={() => moveInspection(-1)}
        onnext={() => moveInspection(1)}
        onreplay={() =>
          play(
            cards[inspectedIndex!]!.kind === 'MYTHIQUE'
              ? 'mythique'
              : cards[inspectedIndex!]!.kind === 'VIVANTE'
                ? 'vivante'
                : 'flip',
          )}
        onreveal={replayInspectionReveal}
      >
        {#snippet actions()}
          {@render inspectionActions?.(cards[inspectedIndex!]!)}
        {/snippet}
      </CardInspection>
    {/if}
  </div>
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
    border: 0;
    color: white;
    background: radial-gradient(ellipse at 50% 45%, #1b1533 0%, #07060c 70%);
    overflow-x: hidden;
    overflow-y: auto;
  }
  .booster-dialog::backdrop {
    background: rgb(0 0 0 / 0.85);
  }
  .stage {
    position: relative;
    display: flex;
    min-height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.25rem;
    padding: 2rem 1rem;
  }
  .stars {
    position: absolute;
    inset: 0;
    background-image:
      radial-gradient(1px 1px at 20% 30%, white 50%, transparent 51%),
      radial-gradient(1px 1px at 70% 20%, white 50%, transparent 51%),
      radial-gradient(1.5px 1.5px at 40% 80%, white 50%, transparent 51%),
      radial-gradient(1px 1px at 85% 65%, white 50%, transparent 51%),
      radial-gradient(1px 1px at 10% 75%, white 50%, transparent 51%),
      radial-gradient(1.5px 1.5px at 55% 50%, white 50%, transparent 51%);
    opacity: 0.45;
    animation: twinkle 4s ease-in-out infinite alternate;
    pointer-events: none;
  }
  .sound {
    position: absolute;
    top: 1rem;
    right: 1rem;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 999px;
    border: 1px solid rgb(255 255 255 / 0.25);
    background: rgb(255 255 255 / 0.06);
    color: white;
    z-index: 20;
  }
  .hint {
    position: relative;
    margin: 0;
    font-size: 0.9rem;
    color: rgb(255 255 255 / 0.75);
  }
  .reveal-actions {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem;
  }
  .waiting {
    visibility: hidden;
  }
  /* Les cartes : l'illustration garde le format des cartes animées (920 × 430). */
  .cards {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: clamp(0.5rem, 2vw, 1.25rem);
    width: min(980px, 100%);
    margin: 0;
    padding: 0;
    list-style: none;
    transition:
      opacity 0.4s,
      filter 0.4s;
  }
  .cards.dim {
    opacity: 0.15;
    filter: blur(3px);
  }
  .cards.five {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
  .cards.five > :global(.slot) {
    grid-column: span 2;
  }
  .cards.five > :global(.slot:nth-child(4)) {
    grid-column: 2 / span 2;
  }
  .cards.five > :global(.slot:nth-child(5)) {
    grid-column: 4 / span 2;
  }
  .cards.dealing {
    pointer-events: none;
  }
  .cards.has-spotlight :global(.slot:not(.spotlight)) {
    filter: brightness(0.25) blur(1px);
    opacity: 0.5;
  }
  .spotlit {
    background: radial-gradient(ellipse at 50% 45%, #132833 0%, #030409 70%);
  }
  /* Partagé avec les sous-composants : sachet et Mythique s'inclinent de même. */
  :global(.booster-dialog .tilt-surface) {
    display: block;
    transform-style: preserve-3d;
    transform: translateY(var(--hover-lift, 0px)) rotateX(var(--tilt-x, 0deg))
      rotateY(var(--tilt-y, 0deg));
  }
  :global([data-tilting] > .tilt-surface) {
    will-change: transform;
  }
  /* Les faces de carte, communes à la grille et à la Mythique (MythiqueScene). */
  :global(.booster-dialog .back),
  :global(.booster-dialog .front) {
    position: absolute;
    inset: 0;
    border-radius: 0.9rem;
    backface-visibility: hidden;
    overflow: hidden;
  }
  :global(.booster-dialog .back) {
    display: grid;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--edition) 70%, white);
    background: #101017;
    box-shadow: 0 0 18px color-mix(in srgb, var(--edition) 45%, transparent);
  }
  :global(.booster-dialog .front) {
    display: flex;
    flex-direction: column;
    transform: rotateY(180deg);
    border: 1px solid #b9cddf;
    background: linear-gradient(140deg, #d5e5ed, #273d50 3%, #080e16 9% 88%, #668491 96%, #b4ccdb);
    box-shadow: 0 0 30px color-mix(in srgb, var(--edition) 55%, transparent);
    text-align: left;
  }
  :global(.booster-dialog .front::before) {
    content: '';
    position: absolute;
    inset: 4px;
    z-index: 2;
    border: 1px solid #7bafc3;
    border-radius: 0.6rem;
    pointer-events: none;
    box-shadow: inset 0 0 0 3px #02080bb3;
  }
  :global(.booster-dialog .front::after) {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 3;
    background:
      linear-gradient(135deg, #d9f5ff 0%, #638b9d 48%, transparent 50%) top left,
      linear-gradient(225deg, #d9f5ff 0%, #638b9d 48%, transparent 50%) top right,
      linear-gradient(315deg, #d9f5ff 0%, #638b9d 48%, transparent 50%) bottom right,
      linear-gradient(45deg, #d9f5ff 0%, #638b9d 48%, transparent 50%) bottom left;
    background-size: 9% 14%;
    background-repeat: no-repeat;
    pointer-events: none;
  }
  :global(.booster-dialog .front-ornament) {
    position: absolute;
    z-index: 4;
    top: -0.25em;
    left: 50%;
    transform: translateX(-50%);
    color: #d1f8ff;
    font-size: clamp(14px, 2vw, 23px);
    text-shadow: 0 0 8px #34cce9;
    pointer-events: none;
  }
  :global(.booster-dialog .frame-light) {
    position: absolute;
    inset: 0;
    z-index: 5;
    border-radius: inherit;
    padding: 10px;
    background: radial-gradient(
      ellipse at var(--light-x, 50%) var(--light-y, 50%),
      #fff 0%,
      #85e4ff 18%,
      transparent 60%
    );
    mask:
      linear-gradient(#fff 0 0) content-box,
      linear-gradient(#fff 0 0);
    mask-composite: exclude;
    opacity: var(--shine, 0);
    mix-blend-mode: color-dodge;
    transition: opacity 300ms ease;
    pointer-events: none;
  }
  :global(.booster-dialog .badge) {
    font-size: clamp(7px, 0.7vw, 10px);
    letter-spacing: 0.18em;
    text-transform: uppercase;
    font-weight: 700;
    color: #a9dce4;
  }
  :global(.booster-dialog .plaque) {
    position: absolute;
    z-index: 4;
    inset: auto 10% 5%;
    min-height: 17%;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 3px;
    padding: 4px 8px;
    border: 1px solid #84a2b780;
    background: linear-gradient(120deg, #142431, #080f19 48%, #243e4c);
    box-shadow:
      0 2px 6px #000b,
      inset 0 1px #d5f1ff40;
    clip-path: polygon(5% 0, 95% 0, 100% 50%, 95% 100%, 5% 100%, 0 50%);
  }
  :global(.booster-dialog .name) {
    display: block;
    max-width: 100%;
    font-size: clamp(9px, 1vw, 15px);
    font-weight: 600;
    color: #edfaff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* La gerbe sert aussi à la Mythique. */
  :global(.booster-dialog .burst) {
    position: absolute;
    left: 50%;
    top: 50%;
    pointer-events: none;
  }
  :global(.booster-dialog .burst i) {
    position: absolute;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    background: var(--vivante);
    box-shadow: 0 0 8px var(--vivante);
    animation: shoot 0.9s ease-out var(--delay) forwards;
  }
  @media (max-width: 640px) {
    .stage {
      padding: 3.5rem 0.75rem 1.5rem;
      gap: 1rem;
    }
    .cards,
    .cards.five {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
    }
    .cards.five > :global(.slot),
    .cards.five > :global(.slot:nth-child(4)) {
      grid-column: auto;
    }
    .cards.five > :global(.slot:last-child) {
      grid-column: 1 / -1;
      width: calc(50% - 0.25rem);
      justify-self: center;
    }
    :global(.booster-dialog .front::before) {
      inset: 3px;
    }
    :global(.booster-dialog .plaque) {
      inset-inline: 8%;
      padding: 3px 5px;
      gap: 1px;
    }
  }
  @keyframes twinkle {
    to {
      opacity: 0.8;
    }
  }
  @keyframes shoot {
    from {
      transform: rotate(var(--angle)) translateX(0);
      opacity: 1;
    }
    to {
      transform: rotate(var(--angle)) translateX(var(--distance));
      opacity: 0;
    }
  }

  /* Réduction des mouvements : pas de tremblement, de secousse ni de particules, des fondus. */
  .reduced *,
  .reduced *::before,
  .reduced *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
</style>
