<script module lang="ts">
  import type { CardProgress } from '#lib/collection';
  import type { BoxGame, EditionCover } from '#lib/game-box';
  import type { Floor } from '#lib/shelf-floors';

  export interface ShelfGame extends BoxGame {
    /** L'étage où la boîte est rangée : son étiquette s'affiche pendant un défilement rapide. */
    floor?: Floor;
    id: string;
    totalAchievements: number;
    progress: CardProgress | null;
    lastUnlockedAt?: Date | string | null;
    tier?: number;
    copies?: number;
    review?: { rating: number } | null;
    /** Les images des boosters que le joueur peut donner à ce jeu. */
    covers?: EditionCover[];
  }
</script>

<script lang="ts">
  import { cardPosition } from '#lib/card-art';
  import { onMount, tick } from 'svelte';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Dices from '@lucide/svelte/icons/dices';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import X from '@lucide/svelte/icons/x';
  import { m } from '#lib/paraglide/messages';
  import { isComplete } from '#lib/collection';
  import { editionThumb } from '#lib/animated-card';
  import { cardTilt } from '#lib/card-tilt';
  import { boxArt, boxBrand, colorShare } from '#lib/game-box';
  import { holdScroll } from '#lib/hold-scroll';
  import { floorLabel } from '#lib/shelf-floors';
  import { postAction } from '#lib/forms';
  import {
    editionLabel,
    formatNumber,
    formatPercent,
    formatRelative,
    formatScore,
  } from '#lib/labels';
  import AnimatedCover from './AnimatedCover.svelte';
  import ColorFill from './ColorFill.svelte';
  import CompleteBadge from './CompleteBadge.svelte';
  import GameBoxSide from './GameBoxSide.svelte';
  import GameLogo from './GameLogo.svelte';

  /** La boîte sortie de l'étagère : elle se lève, se centre, puis s'ouvre sur sa notice. */
  let {
    games,
    start,
    hrefOf,
    elementOf,
    onclose,
    onmove,
    onpick,
    onagain,
    onmore,
  }: {
    games: ShelfGame[];
    start: number;
    hrefOf: (game: ShelfGame) => string;
    /** La place d'une boîte sur l'étagère : elle en part et y retourne. */
    elementOf: (slug: string) => HTMLElement | null;
    onclose: (slug: string) => void;
    onmove: (index: number) => void;
    onpick: (gameId: string, cover: EditionCover) => void;
    /** Tirée au sort, la boîte propose d'en tirer une autre, une fois rangée. */
    onagain?: () => void;
    /** Charge la suite de la liste ; absent quand tout est là. */
    onmore?: () => void;
  } = $props();

  // L'étagère suit `index` par `onmove` : `start` ne sert qu'à l'ouverture.
  // svelte-ignore state_referenced_locally
  let index = $state(start);
  // svelte-ignore state_referenced_locally
  let game = $state.raw(games[start] as ShelfGame);
  let dialog = $state<HTMLDialogElement>();
  let box = $state<HTMLElement>();
  let lid = $state<HTMLElement>();
  let disc = $state<HTMLElement>();
  let shown = $state(false);
  let open = $state(false);
  /** Retournée, la boîte montre sa jaquette dépliée. */
  let turned = $state(false);
  let turning = $state(false);
  let saving = $state(false);
  let failed = $state(false);
  let unit = $state(1);
  let busy = true;
  let closing = false;
  let queued: 1 | -1 | null = null;
  /** Flèche tenue : les jeux défilent, sans leurs grandes images. */
  let racing = $state(false);
  /** La suite se demande quand il reste moins de jeux que cela devant. */
  const AHEAD = 40;

  const art = $derived(boxArt(game));
  const label = $derived(game.floor && floorLabel(game.floor));
  /** Le fond garde son image pendant un défilement : il suit le dernier jeu regardé à l'arrêt. */
  // svelte-ignore state_referenced_locally
  let rested = $state.raw(game);
  const rest = $derived(boxArt(rested));
  const backdrop = $derived(rest.hero ?? rest.header);
  const share = $derived(colorShare(game));
  const complete = $derived(isComplete(game.progress));
  const focus = $derived(art.hero ? `${art.focus}%` : '50%');
  /** Au-delà, une case par succès ne se lit plus : la barre prend le relais. */
  const MAX_CELLS = 120;

  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = () => matchMedia('(max-width: 820px)').matches;
  const pose = (x: number, y: number, scale: number, turn: number, tip = 0) =>
    `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, ${scale}) rotateX(${tip}deg) rotateY(${turn}deg)`;
  const hinge = (angle: number) => `translateZ(${7 * unit}px) rotateY(${angle}deg)`;
  const CLOSED = 0;
  const OPEN = -172;

  async function play(
    node: HTMLElement | undefined,
    frames: Keyframe[],
    duration: number,
    easing = 'ease',
  ) {
    const animation = node?.animate(frames, {
      duration: still() ? 1 : duration,
      easing,
      fill: 'forwards',
    });
    // Fermée en cours de route, la boîte disparaît avec son animation.
    await animation?.finished.catch(() => undefined);
  }

  function measure() {
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    unit = narrow()
      ? Math.min((width - 24) / 287, (Math.max(height * 0.44, 270) - 104) / 171)
      : Math.min((height - 90) / 171, (width - 170) / 289, 4.2);
  }

  /** La pose exacte de la boîte sur l'étagère, vue depuis le centre de l'écran. */
  function shelved() {
    const slot = elementOf(game.slug);
    const scene = box?.parentElement?.getBoundingClientRect();
    if (!slot || !scene) return { x: 0, y: 0, scale: 0.5 };
    const rect = slot.getBoundingClientRect();
    const shift = parseFloat(slot.style.getPropertyValue('--shift')) || 0;
    return {
      x: rect.x + rect.width / 2 + shift - (scene.x + scene.width / 2),
      y: rect.y + rect.height / 2 - (scene.y + scene.height / 2),
      scale: rect.height / (171 * unit),
    };
  }

  const FRONT = pose(0, 0, 0.94, 0);
  /** La boîte ouverte tourne autour de sa charnière, au milieu de l'écran. */
  const spread = (turn = 0, scale = 1, tip = 0) =>
    `scale3d(${scale}, ${scale}, ${scale}) rotateX(${tip}deg) rotateY(${turn}deg) translate3d(${67.5 * unit}px, 0, 0)`;
  /** De profil, la boîte vient vers l'écran : elle recule un peu, pour ne pas déborder. */
  const held = (turn: number, tip = 0) =>
    spread(turn, 1 - 0.16 * Math.sin((turn * Math.PI) / 180) ** 2, tip);
  const SWING = 'cubic-bezier(.4, 0, .15, 1)';

  async function unfold() {
    open = true;
    void play(
      disc,
      [{ transform: 'rotate(-220deg)' }, { transform: 'rotate(0deg)' }],
      1500,
      'cubic-bezier(.1, .7, .2, 1)',
    );
    void play(lid, [{ transform: hinge(CLOSED) }, { transform: hinge(OPEN) }], 850, SWING);
    await play(box, [{ transform: FRONT }, { transform: spread() }], 850, SWING);
  }

  async function turn(duration = 900) {
    const [from, to] = turned ? [180, 0] : [0, 180];
    turning = true;
    turned = !turned;
    await tick();
    await play(
      box,
      [{ transform: spread(from) }, { transform: spread(90, 0.84) }, { transform: spread(to) }],
      duration,
      SWING,
    );
    turning = false;
  }

  async function flip() {
    if (busy) return;
    busy = true;
    await turn();
    free();
  }

  /** La boîte suit le doigt ou la souris : un petit geste l'incline, un grand la retourne. */
  const SLOP = 8;
  const TURN_AT = 70;
  /** En pixels par milliseconde : au-delà, c'est un coup sec. */
  const FLICK = 0.4;
  const HINT_KEY = 'achievers:box-turned';
  let grip: {
    id: number;
    x: number;
    y: number;
    /** Les positions des 100 dernières millisecondes, pour mesurer l'élan au lâcher. */
    trail: { at: number; x: number }[];
  } | null = null;
  let dragging = $state(false);
  let hinted = $state(false);
  /** Le clic qui suit un glissé ne doit rien ouvrir ni ranger. */
  let dragged = false;
  let angle = 0;
  let tip = 0;

  function grab(event: PointerEvent) {
    dragged = false;
    if (!event.isPrimary || event.button !== 0 || !open) return;
    if (!(event.target instanceof Element) || !event.target.closest('.scene')) return;
    grip = { id: event.pointerId, x: event.clientX, y: event.clientY, trail: [] };
  }
  function drag(event: PointerEvent) {
    if (!grip || event.pointerId !== grip.id || !box) return;
    // Un bouton relâché hors de la fenêtre n'a pas prévenu.
    if (!event.buttons) return void release();
    if (!dragging) {
      // La boîte finit son mouvement : le geste repart d'ici.
      if (busy) return void Object.assign(grip, { x: event.clientX, y: event.clientY });
      if (Math.hypot(event.clientX - grip.x, event.clientY - grip.y) < SLOP) return;
      Object.assign(grip, { x: event.clientX, y: event.clientY });
      grip.trail = [{ at: event.timeStamp, x: event.clientX }];
      busy = dragging = dragged = turning = true;
      angle = tip = 0;
      const scene = box.parentElement!;
      scene.dataset.grabbed = '';
      scene.setPointerCapture(event.pointerId);
      // Une animation terminée garde la main sur la pose : elle la rend au geste.
      box.style.transform = held(turned ? 180 : 0);
      for (const animation of box.getAnimations()) animation.cancel();
      return;
    }
    angle = Math.max(-180, Math.min(180, ((event.clientX - grip.x) / (170 * unit)) * 180));
    grip.trail = [
      ...grip.trail.filter(({ at }) => event.timeStamp - at < 100),
      { at: event.timeStamp, x: event.clientX },
    ];
    tip = Math.max(-14, Math.min(14, (grip.y - event.clientY) * 0.08));
    box.style.transform = held((turned ? 180 : 0) + angle, tip);
  }
  async function release(event?: PointerEvent) {
    if (!grip || (event && event.pointerId !== grip.id)) return;
    const { trail } = grip;
    grip = null;
    if (!dragging) return;
    dragging = false;
    delete box?.parentElement?.dataset.grabbed;
    // L'élan décide en premier : vers l'avant il retourne la boîte, vers l'arrière il la ramène.
    const now = event?.timeStamp ?? 0;
    const first = trail.find(({ at }) => now - at < 100);
    const speed = first ? (trail.at(-1)!.x - first.x) / Math.max(16, now - first.at) : 0;
    const flick = Math.abs(speed) > FLICK ? Math.sign(speed * angle) : 0;
    const over =
      event?.type === 'pointerup' &&
      (flick ? flick > 0 && Math.abs(angle) > 20 : Math.abs(angle) > TURN_AT);
    const from = turned ? 180 : 0;
    const to = over ? 180 * Math.sign(angle) : 0;
    if (over) {
      turned = !turned;
      hinted = false;
      try {
        localStorage.setItem(HINT_KEY, '1');
      } catch {
        // Stockage refusé : le conseil reviendra.
      }
    }
    await play(
      box,
      Array.from({ length: 17 }, (_, step) => {
        const left = (1 - step / 16) ** 3;
        return { transform: held(from + to + (angle - to) * left, tip * left) };
      }),
      260 + Math.abs(to - angle) * 2.4,
      'linear',
    );
    turning = false;
    free();
  }

  const editionName = (kind: EditionCover['kind']) =>
    ({
      RELIEF: m.edition_relief,
      VIVANTE: m.edition_vivante,
      MYTHIQUE: m.edition_mythique,
    })[kind]();

  async function pick(cover: EditionCover) {
    if (saving || cover.editionId === game.cover?.editionId) return;
    saving = true;
    failed = false;
    const { id } = game;
    try {
      const result = await postAction('image', { editionId: cover.editionId });
      if (result.type !== 'success') throw new Error(result.type);
      if (game.id === id) rested = game = { ...game, cover };
      onpick(id, cover);
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }

  async function fold(duration = 480) {
    if (turned) await turn(420);
    open = false;
    void play(lid, [{ transform: hinge(OPEN) }, { transform: hinge(CLOSED) }], duration, SWING);
    await play(box, [{ transform: spread() }, { transform: FRONT }], duration, SWING);
  }

  async function close(done = onclose) {
    if (busy) return;
    arrows.release();
    busy = closing = true;
    await fold();
    elementOf(game.slug)?.scrollIntoView({ block: 'nearest' });
    const { x, y, scale } = shelved();
    shown = false;
    await play(
      box,
      [
        { transform: FRONT, easing: 'cubic-bezier(.4, 0, .3, 1)' },
        { transform: pose(x, y - 40, scale * 1.15, 29), offset: 0.7, easing: 'ease-in' },
        { transform: pose(x, y, scale * 1.08, 29) },
      ],
      620,
    );
    done(game.slug);
  }

  /** Pose tout de suite la boîte ouverte et de face, d'où qu'elle vienne. */
  function faceOn() {
    grip = null;
    turned = false;
    for (const node of [box, lid]) for (const old of node?.getAnimations() ?? []) old.cancel();
    if (box) box.style.transform = spread();
    if (lid) lid.style.transform = hinge(OPEN);
  }

  function show(next: number) {
    index = next;
    game = games[index] as ShelfGame;
    failed = false;
    if (games.length - index < AHEAD) onmore?.();
  }

  /** La boîte d'à côté arrive déjà ouverte ; un appui n'attend pas la fin du précédent. */
  function step(direction: 1 | -1) {
    if (games.length < 2 || closing) return;
    // La boîte s'ouvre ou se retourne encore : le pas se fera juste après.
    if (busy) return void (queued = direction);
    const next = index + direction;
    // La suite n'est pas chargée : on ne fait pas encore le tour.
    if (onmore && (next < 0 || next >= games.length)) return void onmore();
    show((next + games.length) % games.length);
    rested = game;
    onmove(index);
    faceOn();
    const scene = box?.parentElement ?? undefined;
    for (const old of scene?.getAnimations() ?? []) old.cancel();
    void play(
      scene,
      [
        {
          transform: `translateX(${direction * Math.min(160, window.innerWidth * 0.12)}px)`,
          opacity: 0.2,
        },
        { transform: 'none', opacity: 1 },
      ],
      240,
      'cubic-bezier(.16, 1, .3, 1)',
    );
    preload();
  }

  const arrows = holdScroll({
    onstep: step,
    onstart: () => {
      if (busy || closing) return;
      faceOn();
      racing = true;
    },
    onscroll: (direction, count) => {
      if (closing) return false;
      if (!racing) return true;
      const end = direction > 0 ? games.length - 1 : 0;
      const next = Math.max(0, Math.min(games.length - 1, index + direction * count));
      if (next !== index) show(next);
      // Au bout de ce qui est chargé, on attend la suite sans lâcher.
      return index !== end || (direction > 0 && Boolean(onmore));
    },
    onstop: () => {
      if (!racing) return;
      racing = false;
      rested = game;
      onmove(index);
      preload();
    },
  });

  /** Les grandes images des deux voisines, pour qu'elles soient là au prochain appui. */
  function preload() {
    for (const near of [games[index + 1], games[index - 1]]) {
      const hero = near && boxArt(near).hero;
      if (hero) new Image().src = hero;
    }
  }

  /** La boîte est prête : un appui arrivé trop tôt passe maintenant. */
  function free() {
    busy = false;
    const direction = queued;
    queued = null;
    if (direction) step(direction);
  }

  onMount(() => {
    measure();
    dialog?.showModal();
    try {
      hinted = !localStorage.getItem(HINT_KEY);
    } catch {
      hinted = true;
    }
    dialog?.focus({ preventScroll: true });
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = 'hidden';
    void (async () => {
      await tick();
      shown = true;
      const { x, y, scale } = shelved();
      const rise = Math.min(120, window.innerHeight * 0.14);
      await play(
        box,
        [
          { transform: pose(x, y, scale * 1.08, 29), easing: 'cubic-bezier(.3, 0, .3, 1)' },
          {
            transform: pose(x * 0.9, y - rise, scale * 1.2, 24, -4),
            offset: 0.36,
            easing: 'cubic-bezier(.45, 0, .2, 1)',
          },
          { transform: FRONT },
        ],
        950,
      );
      await unfold();
      free();
    })();
    return () => {
      arrows.release();
      document.documentElement.style.overflow = overflow;
    };
  });

  async function onresize() {
    measure();
    await tick();
    if (!open || busy) return;
    void play(lid, [{ transform: hinge(OPEN) }], 1);
    void play(box, [{ transform: spread(turned ? 180 : 0) }], 1);
  }
  function onkeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    // Le clavier répète la touche tenue : c'est `holdScroll` qui mesure le temps.
    if (!event.repeat) arrows.press(event.key === 'ArrowRight' ? 1 : -1);
  }
  const arrowButton = (direction: 1 | -1) => ({
    onpointerdown: (event: PointerEvent) => {
      if (event.isPrimary && event.button === 0) arrows.press(direction);
    },
    // Au clavier, un clic ne suit aucun geste : son `detail` vaut 0.
    onclick: (event: MouseEvent) => {
      if (!event.detail) step(direction);
    },
    // Un doigt qui reste posé ouvrirait le menu du navigateur.
    oncontextmenu: (event: Event) => event.preventDefault(),
  });
  /** Un clic dans le vide range la boîte. */
  function onclick(event: MouseEvent) {
    if (event.target instanceof Element && !event.target.closest('.box, .sheet, button, a'))
      void close();
  }
</script>

<svelte:window
  {onresize}
  onkeyup={(event) => event.key.startsWith('Arrow') && arrows.release()}
  onpointerup={arrows.release}
  onpointercancel={arrows.release}
  onblur={arrows.release}
/>

{#snippet notice()}
  <div class="notice" class:complete>
    <h2>{game.name}</h2>
    {#if game.progress && game.totalAchievements}
      <p class="score">
        <b>{formatPercent(Math.floor(game.progress.completion))}</b>
        <span>
          {m.box_achievements({
            count: formatNumber(game.progress.unlockedCount),
            total: formatNumber(game.totalAchievements),
          })}
        </span>
      </p>
      {#if game.totalAchievements <= MAX_CELLS}
        <p class="cells" aria-hidden="true">
          {#each { length: game.totalAchievements }, cell (cell)}
            <i class:done={cell < game.progress.unlockedCount}></i>
          {/each}
        </p>
      {:else}
        <p class="bar" aria-hidden="true"><i style:width="{game.progress.completion}%"></i></p>
      {/if}
    {:else}
      <p class="score"><span>{m.count_achievements({ count: game.totalAchievements })}</span></p>
    {/if}
    <dl>
      {#if complete && game.tier}
        <dt>{m.box_card()}</dt>
        <dd><CompleteBadge tier={game.tier} copies={game.copies} /></dd>
      {/if}
      {#if game.lastUnlockedAt}
        <dt>{m.box_last_unlock()}</dt>
        <dd>{formatRelative(game.lastUnlockedAt)}</dd>
      {/if}
      <dt>{m.box_platform()}</dt>
      <dd>{game.platform === 'XBOX' && game.console ? 'Xbox ' : ''}{editionLabel(game)}</dd>
      {#if game.review}
        <dt>{m.box_reviews()}</dt>
        <dd>{formatScore(game.review.rating)}/20</dd>
      {/if}
    </dl>
    {#if game.covers && game.covers.length > 1}
      <div class="images" role="group" aria-label={m.box_images()}>
        <span>{m.box_images()}</span>
        {#each game.covers as cover (cover.editionId)}
          {@const name = [editionName(cover.kind), cover.artwork].filter(Boolean).join(' · ')}
          <button
            type="button"
            data-edition={cover.kind}
            aria-label={name}
            title={name}
            aria-pressed={cover.editionId === game.cover?.editionId}
            disabled={saving}
            onclick={() => pick(cover)}
          >
            <img
              src={editionThumb(cover.assetPath, null)}
              alt=""
              style:object-position="{cardPosition(cover.assetPath)}% 50%"
            />
          </button>
        {/each}
      </div>
    {/if}
    {#if failed}<p class="failure" role="alert">{m.action_failed()}</p>{/if}
    <div class="actions">
      <a href={hrefOf(game)}>{m.box_open_game()}</a>
      <button type="button" onclick={() => close()}>{m.box_put_away()}</button>
    </div>
  </div>
{/snippet}

<!-- L'en-tête, léger et souvent déjà chargé, tient la place de la grande image. -->
{#snippet artwork(top: string)}
  {#key game.id}
    {#if art.header}<img src={art.header} alt="" style:object-position="50% {top}" />{/if}
    {#if art.hero && !racing}
      <img class="large" src={art.hero} alt="" style:object-position="{focus} {top}" />
    {/if}
  {/key}
{/snippet}

<!-- Le clic dans le vide double la croix et Échap. -->
<dialog
  bind:this={dialog}
  aria-label={game.name}
  tabindex="-1"
  class:shown
  class:open
  class:turned
  class:racing
  oncancel={(event) => {
    event.preventDefault();
    void close();
  }}
  {onkeydown}
  {onclick}
  onclickcapture={(event) => {
    // Au clavier, un clic ne suit aucun geste : son `detail` vaut 0.
    if (!dragged || !event.detail) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  }}
  onpointerdown={grab}
  onpointermove={drag}
  onpointerup={release}
  onpointercancel={release}
  ondragstart={(event) => event.preventDefault()}
>
  <div class="backdrop" aria-hidden="true">
    {#if backdrop}
      <img src={backdrop} alt="" style:object-position="{rest.hero ? rest.focus : 50}% 50%" />{/if}
  </div>
  <!-- Les calques de la jaquette suivent la souris ; sans hôte, rien ne leur parvient sous les reflets. -->
  <div class="scene" use:cardTilt>
    <div class="box" bind:this={box} data-brand={boxBrand(game)} style:--u="{unit}px">
      <div class="tray">
        <div class="disc" bind:this={disc} aria-hidden="true">
          <span class="print">
            {@render artwork('50%')}
            <ColorFill percent={share} />
          </span>
          <span class="disc-logo"><GameLogo {game} detailed={!racing} /></span>
          <span class="hub"></span>
        </div>
      </div>
      <div class="wall top"></div>
      <div class="wall bottom"></div>
      <div class="wall right"></div>
      <div class="back-spine">
        {#if !racing}{#key game.id}
            <GameBoxSide {game} side="spine" detailed {complete} />
          {/key}{/if}
      </div>
      <div class="lid" bind:this={lid}>
        {#if !racing}{#key game.id}<GameBoxSide {game} side="cover" detailed />{/key}{/if}
        <div class="inside">
          <i class="clip high"></i>
          <i class="clip low"></i>
          <div class="paper">
            <div class="strip" aria-hidden="true">
              {@render artwork('30%')}
              {#if game.cover && shown && !turned && !racing}
                {#key game.id}<AnimatedCover cover={game.cover} position={art.focus} />{/key}
              {/if}
              <ColorFill percent={share} />
              <span class="strip-logo"><GameLogo {game} detailed={!racing} align="start" /></span>
            </div>
            <div class="wide" inert={turned}>{@render notice()}</div>
          </div>
        </div>
      </div>
      {#if turned || turning}
        <div class="outside"><GameBoxSide {game} side="jacket" detailed live={turned} /></div>
      {/if}
    </div>
  </div>
  <div class="sheet">{@render notice()}</div>
  {#if games.length > 1}
    <button type="button" class="round previous" aria-label={m.box_previous()} {...arrowButton(-1)}>
      <ChevronLeft size={20} aria-hidden="true" />
    </button>
    <button type="button" class="round next" aria-label={m.box_next()} {...arrowButton(1)}>
      <ChevronRight size={20} aria-hidden="true" />
    </button>
  {/if}
  {#if label}
    <p class="letter" class:word={label.length > 3} aria-hidden="true"><span>{label}</span></p>
  {/if}
  {#if onagain}
    <button type="button" class="round again" onclick={() => close(onagain)}>
      <Dices size={18} aria-hidden="true" />
      {m.draw_again()}
    </button>
  {/if}
  {#if hinted}<p class="hint" aria-hidden="true">{m.box_drag_hint()}</p>{/if}
  <!-- La boîte se tourne en la faisant glisser : ce bouton n'apparaît qu'au clavier. -->
  <button type="button" class="round flip" aria-pressed={turned} onclick={flip}>
    <RotateCw size={18} aria-hidden="true" />
    {turned ? m.box_flip_back() : m.box_flip()}
  </button>
  <button type="button" class="round close" aria-label={m.box_put_away()} onclick={() => close()}>
    <X size={20} aria-hidden="true" />
  </button>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    outline: 0;
    background: none;
    color: #eeecf8;
  }
  dialog::backdrop {
    background: none;
  }
  .backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #0c0b16;
    opacity: 0;
    transition: opacity 0.5s;
  }
  .shown .backdrop {
    opacity: 1;
  }
  .backdrop img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .backdrop::after {
    content: '';
    position: absolute;
    inset: 0;
    background: radial-gradient(90% 90% at 50% 50%, rgb(12 11 22 / 0.6), rgb(12 11 22 / 0.9));
  }
  .scene {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    perspective: 2200px;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    /* Rien ne défile ici : tout le geste revient à la boîte. */
    touch-action: pinch-zoom;
  }
  .open .box {
    cursor: grab;
  }
  .scene:global([data-grabbed]),
  .scene:global([data-grabbed]) :global(*) {
    cursor: grabbing !important;
  }
  .hint {
    position: absolute;
    bottom: 14px;
    left: 50%;
    padding: 6px 14px;
    border-radius: 22px;
    background: rgb(12 11 22 / 0.8);
    font-size: 14px;
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    transform: translateX(-50%);
    transition: opacity 0.4s;
  }
  .open .hint {
    opacity: 1;
  }
  .box {
    --plastic: #20232c;
    position: relative;
    width: calc(135 * var(--u));
    height: calc(171 * var(--u));
    transform-style: preserve-3d;
  }
  .box[data-brand='ps5'] {
    --plastic: #1d5fd6;
  }
  .box[data-brand='ps4'],
  .box[data-brand='psvita'] {
    --plastic: #0b57d0;
  }
  .box[data-brand='ps3'] {
    --plastic: #a9b0bd;
  }
  .box[data-brand='xbox'] {
    --plastic: #1c8f1c;
  }
  .box[data-brand='x360'] {
    --plastic: #6fae1c;
  }
  .box[data-brand='blizzard'] {
    --plastic: #12305f;
  }
  .box[data-brand='retro'] {
    --plastic: #2b2620;
  }
  .tray {
    position: absolute;
    inset: 0;
    border-radius: calc(2.5 * var(--u));
    background: var(--plastic);
    transform: translateZ(calc(-7 * var(--u)));
  }
  .tray::before {
    content: '';
    position: absolute;
    inset: calc(3.5 * var(--u));
    border-radius: calc(2 * var(--u));
    background: linear-gradient(rgb(255 255 255 / 0.08), rgb(0 0 0 / 0.28));
    box-shadow: inset 0 0 calc(5 * var(--u)) rgb(0 0 0 / 0.6);
  }
  .wall {
    position: absolute;
    background: linear-gradient(rgb(255 255 255 / 0.18), rgb(0 0 0 / 0.2)) var(--plastic);
  }
  .top,
  .bottom {
    left: 0;
    width: 100%;
    height: calc(14 * var(--u));
    transform: rotateX(90deg);
  }
  .top {
    top: calc(-7 * var(--u));
  }
  .bottom {
    bottom: calc(-7 * var(--u));
  }
  .right {
    top: 0;
    right: calc(-7 * var(--u));
    width: calc(14 * var(--u));
    height: 100%;
    transform: rotateY(90deg);
  }
  .back-spine {
    position: absolute;
    top: 0;
    left: calc(-7 * var(--u));
    width: calc(14 * var(--u));
    height: 100%;
    transform: rotateY(-90deg);
    transform-style: preserve-3d;
  }
  /* Derrière le plateau et le couvercle ouvert, face au dos. */
  .outside {
    position: absolute;
    top: 0;
    left: calc(-141.5 * var(--u));
    width: calc(283 * var(--u));
    height: 100%;
    transform: translateZ(calc(-8 * var(--u))) rotateY(180deg);
    transform-style: preserve-3d;
  }
  .lid {
    position: absolute;
    inset: 0;
    /* Seul l'intérieur reçoit les clics : le couvercle, dans le même plan, en prendrait une partie. */
    pointer-events: none;
    transform: translateZ(calc(7 * var(--u)));
    transform-origin: 0 50%;
    transform-style: preserve-3d;
  }
  .inside {
    position: absolute;
    inset: 0;
    padding: calc(5 * var(--u));
    border-radius: calc(2.5 * var(--u)) 0 0 calc(2.5 * var(--u));
    background: var(--plastic);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.24);
    pointer-events: auto;
    backface-visibility: hidden;
    transform: rotateY(180deg) translateZ(0.5px);
  }
  .clip {
    position: absolute;
    z-index: 2;
    right: calc(2.4 * var(--u));
    width: calc(7 * var(--u));
    height: calc(13 * var(--u));
    border-radius: calc(3 * var(--u)) 0 0 calc(3 * var(--u));
    background: var(--plastic);
    box-shadow:
      -1px 1px 3px rgb(0 0 0 / 0.5),
      inset 1px 1px 0 rgb(255 255 255 / 0.25);
  }
  .high {
    top: 18%;
  }
  .low {
    bottom: 18%;
  }
  .paper {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    border-radius: 2px;
    background: #f3f1fa;
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.45);
  }
  .strip {
    position: relative;
    flex: none;
    height: 37%;
    overflow: hidden;
    isolation: isolate;
    background: #17142a;
  }
  .strip img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .strip::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(transparent 20%, rgb(11 10 22 / 0.7));
  }
  .strip-logo {
    position: absolute;
    z-index: 1;
    left: 24px;
    right: 35%;
    bottom: 14px;
    height: 62%;
    --title: 34px;
  }
  .wide {
    flex: 1;
    min-height: 0;
  }
  .notice {
    display: flex;
    flex-direction: column;
    gap: clamp(8px, 2vh, 18px);
    height: 100%;
    padding: clamp(12px, 3.2vh, 26px) clamp(18px, 8%, 34px) clamp(12px, 3vh, 24px) 24px;
    color: #1a162c;
  }
  .wide h2 {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .sheet h2 {
    font-size: 22px;
    line-height: 1.2;
  }
  .score {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 12px;
  }
  .score b {
    font:
      900 clamp(56px, 10vh, 92px) / 0.8 'Sofia Sans Extra Condensed',
      var(--font-sans);
    font-variant-numeric: tabular-nums;
  }
  .score span {
    color: #5c5676;
  }
  .cells {
    --cell: clamp(9px, 1.9vh, 18px);
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .cells i {
    width: var(--cell);
    height: var(--cell);
    border-radius: 2px;
    background: #d9d4ea;
  }
  .bar {
    height: 12px;
    overflow: hidden;
    border-radius: 3px;
    background: #d9d4ea;
  }
  .bar i {
    display: block;
    height: 100%;
  }
  .done,
  .bar i {
    background: #623ee2 !important;
  }
  .complete .done,
  .complete .bar i {
    background: #c9921a !important;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 7px 18px;
    align-items: center;
  }
  dt {
    color: #5c5676;
  }
  dd {
    font-weight: 600;
    text-align: end;
  }
  .images {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .images > span {
    margin-right: auto;
    color: #5c5676;
  }
  .images button {
    flex: 0 1 84px;
    min-width: 0;
    aspect-ratio: 274 / 143;
    overflow: hidden;
    border-radius: 5px;
    outline: 2px solid transparent;
    outline-offset: 2px;
  }
  .images button[data-edition='RELIEF'] {
    --edition: #2f7fe0;
  }
  .images button[data-edition='VIVANTE'] {
    --edition: #7a4fe8;
  }
  .images button[data-edition='MYTHIQUE'] {
    --edition: #c9921a;
  }
  .images button:hover {
    outline-color: color-mix(in srgb, var(--edition) 45%, transparent);
  }
  .images button[aria-pressed='true'],
  .images button:focus-visible {
    outline-color: var(--edition);
  }
  .images img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .failure {
    color: #b3261e;
    font-size: 14px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: auto;
  }
  .actions > * {
    display: grid;
    place-items: center;
    min-height: 42px;
    padding: 0 16px;
    border-radius: 6px;
    background: #623ee2;
    color: #fff;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
  }
  .actions a:hover {
    background: #5231c9;
  }
  .actions button {
    background: #e2ddf2;
    color: #1a162c;
  }
  .actions button:hover {
    background: #d3cce9;
  }
  .disc {
    position: absolute;
    top: 50%;
    left: 50%;
    width: calc(119 * var(--u));
    height: calc(119 * var(--u));
    margin: calc(-59.5 * var(--u));
    border-radius: 50%;
    background: #dfe2ec;
    box-shadow: 0 calc(1.5 * var(--u)) calc(4 * var(--u)) rgb(0 0 0 / 0.65);
  }
  .print {
    position: absolute;
    inset: calc(1.6 * var(--u));
    overflow: hidden;
    border-radius: 50%;
    isolation: isolate;
  }
  .print img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .disc-logo {
    position: absolute;
    left: 24%;
    right: 24%;
    bottom: 14%;
    height: 18%;
    --title: calc(11 * var(--u));
  }
  .disc::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: conic-gradient(
      from 20deg,
      transparent,
      rgb(255 255 255 / 0.3) 22deg,
      transparent 46deg 180deg,
      rgb(255 255 255 / 0.25) 205deg,
      transparent 232deg
    );
    mix-blend-mode: screen;
  }
  .hub {
    position: absolute;
    z-index: 1;
    top: 50%;
    left: 50%;
    width: calc(33 * var(--u));
    height: calc(33 * var(--u));
    margin: calc(-16.5 * var(--u));
    border-radius: 50%;
    background:
      radial-gradient(circle, rgb(0 0 0 / 0.4) 0 12%, transparent 13%),
      radial-gradient(
        circle,
        var(--plastic) 0 45%,
        rgb(196 200 214 / 0.8) 46% 68%,
        rgb(238 240 247 / 0.69) 69%
      );
  }
  .round {
    position: absolute;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 1px solid rgb(255 255 255 / 0.23);
    border-radius: 50%;
    background: rgb(12 11 22 / 0.7);
    color: #eeecf8;
    opacity: 0;
    transition:
      opacity 0.3s,
      background-color 0.15s;
  }
  .open .round {
    opacity: 1;
  }
  .round:hover {
    background: #322f4e;
  }
  .close {
    top: 20px;
    right: 20px;
  }
  .flip {
    top: 20px;
    right: 76px;
    grid-auto-flow: column;
    gap: 8px;
    width: auto;
    padding: 0 16px;
    border-radius: 22px;
    font-size: 14px;
    font-weight: 600;
  }
  .open .flip:not(:focus-visible) {
    opacity: 0;
    pointer-events: none;
  }
  .again {
    top: 20px;
    left: 20px;
    grid-auto-flow: column;
    gap: 8px;
    width: auto;
    padding: 0 18px;
    border-color: transparent;
    border-radius: 22px;
    background: #623ee2;
    color: #fff;
    font-size: 14px;
    font-weight: 600;
  }
  .again:hover {
    background: #5231c9;
  }
  .previous {
    top: calc(50% - 22px);
    left: 20px;
  }
  .next {
    top: calc(50% - 22px);
    right: 20px;
  }
  .previous,
  .next {
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  /* Le repère d'un défilement rapide : la lettre, ou le palier du tri. */
  .letter {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.45s 0.25s;
  }
  .racing .letter {
    opacity: 1;
    transition: opacity 0.1s;
  }
  .letter span {
    min-width: 1.35em;
    padding: 0.1em 0.2em 0.14em;
    border-radius: 0.14em;
    background: rgb(12 11 22 / 0.88);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.6);
    color: #fff;
    font:
      900 clamp(130px, 30vmin, 260px) / 1 'Sofia Sans Extra Condensed',
      var(--font-sans);
    text-align: center;
  }
  .letter.word span {
    max-width: 90vw;
    padding: 0.35em 0.7em;
    font-size: clamp(30px, 7vmin, 60px);
  }
  .sheet {
    display: none;
  }
  @media (max-width: 820px) {
    .scene {
      inset: 0 0 auto;
      height: max(44dvh, 270px);
    }
    .wide {
      display: none;
    }
    /* Dans les coins, sous la boîte : à portée de pouce. */
    .previous,
    .next {
      top: calc(max(44dvh, 270px) - 52px);
    }
    .previous {
      left: 12px;
    }
    .next {
      right: 12px;
    }
    .letter {
      inset: 0 0 auto;
      height: max(44dvh, 270px);
    }
    .strip {
      height: 100%;
    }
    .strip-logo {
      left: 10%;
      right: 10%;
      bottom: 12%;
      height: 40%;
      --title: 22px;
    }
    .sheet {
      position: absolute;
      inset: max(44dvh, 270px) 0 0;
      display: block;
      overflow: auto;
      border-radius: 14px 14px 0 0;
      background: #f3f1fa;
      transform: translateY(102%);
      visibility: hidden;
      transition:
        transform 0.5s cubic-bezier(0.16, 1, 0.3, 1),
        visibility 0.5s;
    }
    .open .sheet {
      transform: none;
      visibility: visible;
    }
    .sheet .notice {
      min-height: 100%;
      height: auto;
      gap: 16px;
      padding: 20px 20px 24px;
    }
    .actions > * {
      flex: 1;
      min-height: 46px;
    }
    .close {
      top: 12px;
      right: 12px;
    }
    .flip {
      top: 12px;
      right: 66px;
    }
    .again {
      top: 12px;
      left: 12px;
    }
    .hint {
      top: calc(max(44dvh, 270px) - 38px);
      bottom: auto;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .backdrop,
    .round,
    .hint,
    .sheet {
      transition: none;
    }
  }
</style>
