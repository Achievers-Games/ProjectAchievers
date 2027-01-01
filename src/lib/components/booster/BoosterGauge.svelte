<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { COLORS } from '#lib/booster-reveal/reveal';

  /**
   * Le logo qui se remplit de bas en haut quand on le maintient. Au-delà de 100 %, le violet des
   * Vivantes recouvre le bleu, puis l'or des Mythiques recouvre le violet.
   */
  let {
    holding,
    gone,
    verdict = null,
    absorbed = false,
    onhold,
    onrelease,
  }: {
    holding: boolean;
    gone: boolean;
    /** Le rang atteint, une fois le chiffre final posé. */
    verdict?: number | null;
    absorbed?: boolean;
    onhold: () => void;
    onrelease: () => void;
  } = $props();

  let logo = $state<HTMLElement>();
  let figure = $state<HTMLElement>();
  let percent = $state(0);
  let button = $state<HTMLButtonElement>();

  /** Dessine l'avancée, 1 pour 100 %. Appelée à chaque image : elle écrit les styles directement. */
  export function draw(level: number) {
    if (!logo || !figure) return;
    percent = Math.floor(level * 100 + 0.001);
    figure.style.setProperty(
      '--glow',
      `${COLORS[Math.min(2, Math.max(0, Math.ceil(level - 1.001)))]}aa`,
    );
    const top = (part: number) => (1 - Math.min(1, Math.max(0, part))) * 118;
    logo.querySelectorAll<HTMLElement>('.fill').forEach((fill, index) => {
      const y = top(level - index);
      fill.style.clipPath = `polygon(0 101%,100% 101%,100% ${y - 18}%,0 ${y}%)`;
    });
    const part = level <= 0 ? 0 : level - Math.ceil(level) + 1;
    const y = top(part);
    const edge = logo.querySelector<HTMLElement>('.edge')!;
    edge.style.clipPath = `polygon(0 ${y + 2.6}%,100% ${y - 15.4}%,100% ${y - 18}%,0 ${y}%)`;
    edge.style.opacity = part > 0 && part < 1 ? '1' : '0';
    logo.classList.toggle('full', level >= 1);
  }
  /** Le coup porté à chaque centaine atteinte. */
  export function hit() {
    const options = { duration: 500, easing: 'cubic-bezier(.16,1,.3,1)' };
    figure?.animate([{ transform: 'scale(1.38)' }, { transform: 'none' }], options);
    logo?.animate([{ transform: 'scale(1.16)' }, { transform: 'none' }], options);
  }
  /** L'étoile du logo, en pixels d'écran : toute la lumière part d'elle. */
  export function star(): [number, number] {
    const box = logo!.getBoundingClientRect();
    return [box.left + box.width * 0.678, box.top + box.height * 0.358];
  }
  export const focus = () => button?.focus({ preventScroll: true });

  const pressed = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter';
</script>

<button
  bind:this={button}
  type="button"
  class="gauge"
  class:holding
  class:gone
  class:verdict={verdict !== null}
  class:absorbed
  style:--c={verdict === null ? null : COLORS[verdict]}
  aria-label={m.booster_hold_open()}
  onpointerdown={(event) => {
    if (event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    onhold();
  }}
  onpointerup={onrelease}
  onpointercancel={onrelease}
  oncontextmenu={(event) => event.preventDefault()}
  onkeydown={(event) => {
    if (!pressed(event)) return;
    event.preventDefault();
    if (!event.repeat) onhold();
  }}
  onkeyup={(event) => pressed(event) && onrelease()}
  onblur={onrelease}
>
  <span class="logo" bind:this={logo} aria-hidden="true">
    <i class="empty"></i>
    <i class="fill blue"></i>
    <i class="fill violet"></i>
    <i class="fill gold"></i>
    <i class="edge"></i>
    <svg viewBox="0 0 885 854">
      <path d="M600 192Q612 294 698 306Q612 318 600 420Q588 318 502 306Q588 294 600 192Z" />
    </svg>
  </span>
  <span class="figure" bind:this={figure} aria-hidden="true">
    <b>{percent}</b><span class="unit">%</span>
  </span>
  <span class="hint" aria-hidden="true">{m.booster_hold_open()}</span>
</button>

<style>
  .gauge {
    position: absolute;
    top: 44%;
    left: 50%;
    display: grid;
    justify-items: center;
    padding: 10px 30px;
    border: 0;
    border-radius: 12px;
    background: none;
    color: inherit;
    cursor: pointer;
    translate: -50% -50%;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    transition:
      opacity 0.25s,
      transform 0.25s;
  }
  /* Tout l'écran se maintient, pas seulement le logo. */
  .gauge::before {
    position: absolute;
    inset: -50vh -50vw;
    content: '';
  }
  .gauge:focus-visible {
    outline: 2px solid #60a5fa88;
  }
  .gone {
    opacity: 0;
    transform: scale(1.5);
    pointer-events: none;
  }
  .logo {
    --size: min(46vh, 62vw, 470px);
    position: relative;
    display: block;
    width: var(--size);
    aspect-ratio: 885 / 854;
    margin-left: calc(var(--size) * -0.08);
  }
  .logo i {
    position: absolute;
    inset: 0;
    mask: url('/brand/achievers-mark.svg') center / 100% 100%;
  }
  .empty {
    background: linear-gradient(45deg, #1b2a4d, #26406a);
  }
  .blue {
    background: linear-gradient(45deg, #2878f0, #22c7da 55%, #62e8c1);
  }
  .violet {
    background: linear-gradient(45deg, #5b2ee6, #a06bff 55%, #e0b8ff);
  }
  .gold {
    background: linear-gradient(45deg, #f08a00, #ffc32e 55%, #fff0b0);
  }
  .fill {
    clip-path: inset(100% 0 0 0);
  }
  .edge {
    background: #fff;
    opacity: 0;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  path {
    fill: #fff;
    opacity: 0;
    transform: scale(0.3);
    transform-origin: 600px 306px;
    transition: 0.3s;
  }
  .logo:global(.full) path {
    opacity: 1;
    transform: none;
    animation: shine 0.5s ease-in-out infinite alternate;
  }
  .figure {
    display: flex;
    align-items: baseline;
    margin-top: 2vh;
    font:
      900 clamp(54px, 12.5vmin, 128px) / 0.9 'Sofia Sans Extra Condensed',
      var(--font-sans);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    text-shadow: 0 0 40px var(--glow, #60a5fa88);
  }
  .unit {
    margin-left: 0.06em;
    font-size: 0.5em;
    opacity: 0.75;
  }
  .hint {
    margin-top: 8px;
    font-size: 16px;
    font-weight: 550;
    color: #d3d8f5;
    transition: opacity 0.2s;
  }
  .holding .hint {
    opacity: 0;
  }
  /* Le chiffre final reste posé, puis la lumière l'aspire. */
  .verdict .figure {
    text-shadow:
      0 0 30px var(--c),
      0 0 90px var(--c);
    scale: 1.12;
    transition: scale 1s cubic-bezier(0.1, 0.8, 0.3, 1);
  }
  .absorbed .logo {
    filter: brightness(3);
    scale: 0.9;
    transition: 0.2s;
  }
  .absorbed .figure {
    opacity: 0;
    scale: 0;
    transition: 0.2s cubic-bezier(0.7, 0, 1, 0.5);
  }
  @keyframes shine {
    to {
      transform: scale(1.16);
    }
  }
  @media (max-height: 560px) {
    .logo {
      --size: 40vh;
    }
    .hint {
      margin-top: 2px;
      font-size: 14px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .logo:global(.full) path {
      animation: none;
    }
  }
</style>
