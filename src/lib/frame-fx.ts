import type { Action } from 'svelte/action';
import type { EditionKind } from '#prisma';
import { CARD_HEIGHT, CARD_WIDTH, type CardFrameTheme } from './card-frame';
import { FRAME_DESIGNS } from './card-frame-designs';

/**
 * Les effets des cadres : flammes, feuilles, bulles, fumée… Deux toiles entourent la carte, l'une
 * derrière elle et l'autre devant. Rien ne tourne au repos : la boucle démarre au survol et s'arrête
 * une fois la dernière particule éteinte.
 */

// Le repère des effets : la carte, et les toiles qui débordent de ces marges.
const W = CARD_WIDTH;
const H = CARD_HEIGHT;
export const FX_MARGIN_X = 150;
export const FX_MARGIN_Y = 170;
/** Ce que chaque niveau de carte donne à l'effet : sa force, le nombre et la taille des particules. */
const LEVELS: Record<EditionKind, { power: number; rate: number; size: number; max: number }> = {
  RELIEF: { power: 0.42, rate: 0.22, size: 0.7, max: 70 },
  VIVANTE: { power: 0.85, rate: 0.75, size: 0.92, max: 200 },
  MYTHIQUE: { power: 1, rate: 1.35, size: 1.16, max: 340 },
};

type Layer = 'back' | 'front';
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Accélération verticale, et balancement de côté. */
  gravity: number;
  sway: number;
  age: number;
  life: number;
  size: number;
  /** Taille finale, en part de la taille de départ. */
  grow: number;
  angle: number;
  spin: number;
  alpha: number;
  additive: boolean;
  seed: number;
  draw: (ctx: CanvasRenderingContext2D, particle: Particle, progress: number) => void;
}
type Seed = Partial<Particle> & Pick<Particle, 'x' | 'y' | 'life' | 'size' | 'draw'>;

interface Scene {
  time: number;
  dt: number;
  /** De 0 à 1 : l'effet monte au survol et retombe en sortant. */
  power: number;
  back: CanvasRenderingContext2D;
  front: CanvasRenderingContext2D;
  emit: (layer: Layer, seed: Seed) => void;
  /** Vrai en moyenne `rate` fois par seconde. */
  every: (rate: number) => boolean;
  /** Combien de particules faire naître à cette image, pour `rate` par seconde. */
  times: (rate: number) => number;
}
type Effect = (scene: Scene) => void;

const random = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
const TAU = Math.PI * 2;

/** Un point du contour, `t` de 0 à 1 dans le sens des aiguilles depuis le coin haut gauche. */
function edge(t: number) {
  let way = (((t % 1) + 1) % 1) * 2 * (W + H);
  if (way < W) return { x: way, y: 0, nx: 0, ny: -1 };
  way -= W;
  if (way < H) return { x: W, y: way, nx: 1, ny: 0 };
  way -= H;
  if (way < W) return { x: W - way, y: H, nx: 0, ny: 1 };
  return { x: 0, y: H - (way - W), nx: -1, ny: 0 };
}

const sprites = new Map<string, HTMLCanvasElement>();
/** Un dessin préparé une fois : le redessiner à chaque image coûterait bien plus. */
function sprite(key: string, paint: (ctx: CanvasRenderingContext2D) => void) {
  let canvas = sprites.get(key);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.translate(64, 64);
      paint(ctx);
    }
    sprites.set(key, canvas);
  }
  return canvas;
}
const glowSprite = (color: string) =>
  sprite(`glow${color}`, (ctx) => {
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 64);
    light.addColorStop(0, `rgb(${color})`);
    light.addColorStop(0.25, `rgb(${color} / 0.62)`);
    light.addColorStop(0.6, `rgb(${color} / 0.16)`);
    light.addColorStop(1, `rgb(${color} / 0)`);
    ctx.fillStyle = light;
    ctx.fillRect(-64, -64, 128, 128);
  });
/** Une bouffée irrégulière : des ronds doux décalés, pour que la fumée ne soit pas un disque. */
const puffSprite = (color: string, variant: number) =>
  sprite(`puff${color}${variant}`, (ctx) => {
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4 + variant * 1.7;
      const away = 8 + ((i * 13 + variant * 7) % 24);
      const r = 20 + ((i * 7 + variant * 5) % 14);
      const x = Math.cos(angle) * away;
      const y = Math.sin(angle) * away;
      const light = ctx.createRadialGradient(x, y, 0, x, y, r);
      light.addColorStop(0, `rgb(${color} / 0.36)`);
      light.addColorStop(1, `rgb(${color} / 0)`);
      ctx.fillStyle = light;
      ctx.fillRect(-64, -64, 128, 128);
    }
  });

function stamp(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, p: Particle, size: number) {
  ctx.drawImage(image, -size, -size, size * 2, size * 2);
}
const glow =
  (color: string): Particle['draw'] =>
  (ctx, p) =>
    stamp(ctx, glowSprite(color), p, p.size);
const puff =
  (color: string): Particle['draw'] =>
  (ctx, p) =>
    stamp(ctx, puffSprite(color, Math.floor(p.seed * 4)), p, p.size);

/** Une flamme : blanche à la base, puis jaune, orange et rouge, étirée vers le haut. */
const FIRE = ['255 244 200', '255 204 96', '255 138 42', '236 66 22', '120 18 16'] as const;
const flame: Particle['draw'] = (ctx, p, progress) => {
  ctx.scale(0.62, 1.35);
  stamp(ctx, glowSprite(FIRE[Math.min(4, Math.floor(progress * 5.4))]!), p, p.size);
};
/** Une braise : un cœur vif et un halo, qui scintille. */
const spark =
  (core: string, halo: string): Particle['draw'] =>
  (ctx, p) => {
    ctx.globalAlpha *= 0.65 + 0.35 * Math.sin(p.age * 21 + p.seed * TAU);
    stamp(ctx, glowSprite(halo), p, p.size * 3);
    ctx.fillStyle = `rgb(${core})`;
    ctx.beginPath();
    ctx.arc(0, 0, p.size * 0.55, 0, TAU);
    ctx.fill();
  };
/** Un trait lumineux étiré dans le sens de la marche. */
const streak =
  (core: string, halo: string, length: number): Particle['draw'] =>
  (ctx, p) => {
    ctx.rotate(Math.atan2(p.vy, p.vx) - p.angle);
    ctx.drawImage(glowSprite(halo), -length, -p.size * 2.4, length * 1.3, p.size * 4.8);
    ctx.drawImage(glowSprite(core), -length * 0.55, -p.size, length * 0.7, p.size * 2);
  };
const leaf =
  (fill: string, vein: string): Particle['draw'] =>
  (ctx, p) => {
    // La feuille se retourne en tombant.
    ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.age * 2.6 + p.seed * TAU)));
    const s = p.size;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(-s, 0);
    ctx.quadraticCurveTo(-s * 0.2, -s * 0.8, s, 0);
    ctx.quadraticCurveTo(-s * 0.2, s * 0.8, -s, 0);
    ctx.fill();
    ctx.strokeStyle = vein;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-s * 1.25, 0);
    ctx.lineTo(s * 0.7, 0);
    ctx.stroke();
  };
const MAPLE =
  'M0 24L-2 9L-15 14L-12 6L-25 1L-18-4L-22-14L-11-11L-7-16L0-28L7-16L11-11L22-14L18-4L25 1L12 6L15 14L2 9Z';
let maplePath: Path2D | undefined;
const mapleLeaf =
  (fill: string): Particle['draw'] =>
  (ctx, p) => {
    maplePath ??= new Path2D(MAPLE);
    ctx.scale(
      (p.size / 25) * (0.3 + 0.7 * Math.abs(Math.cos(p.age * 2.2 + p.seed * TAU))),
      p.size / 25,
    );
    ctx.fillStyle = fill;
    ctx.fill(maplePath);
  };
const bubble: Particle['draw'] = (ctx, p) => {
  const s = p.size;
  ctx.fillStyle = 'rgb(120 235 255 / 0.12)';
  ctx.strokeStyle = 'rgb(200 252 255 / 0.85)';
  ctx.lineWidth = Math.max(1.4, s * 0.1);
  ctx.beginPath();
  ctx.arc(0, 0, s, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(-s * 0.38, -s * 0.42, s * 0.24, s * 0.13, -0.7, 0, TAU);
  ctx.fill();
};
const twinkle =
  (core: string, halo: string): Particle['draw'] =>
  (ctx, p) => {
    const s = p.size * (0.65 + 0.35 * Math.sin(p.age * 6 + p.seed * TAU));
    stamp(ctx, glowSprite(halo), p, s * 1.8);
    ctx.fillStyle = `rgb(${core})`;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? s * 0.16 : s;
      ctx.lineTo(Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r);
    }
    ctx.fill();
  };
const pixel =
  (color: string): Particle['draw'] =>
  (ctx, p) => {
    // Comme sur une vieille console : la position saute de case en case.
    ctx.fillStyle = color;
    ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
    ctx.fillStyle = 'rgb(255 255 255 / 0.5)';
    ctx.fillRect(-p.size / 2, -p.size / 2, p.size / 3, p.size / 3);
  };
const RUNES = [
  'M0-10V10M0-10L7-4L0 2',
  'M-5-10V10M5-10V10M-5-4L5 4',
  'M0-10V10M0-4L7-10M0 2L7-4',
  'M-6 10L0-10L6 10M-3 2H3',
  'M0-10L7 0L0 10L-7 0Z',
  'M-5-10L5 0L-5 10M5-10V10',
];
const rune: Particle['draw'] = (ctx, p, progress) => {
  ctx.scale(p.size / 10, p.size / 10);
  ctx.globalAlpha *= Math.sin(progress * Math.PI);
  const path = new Path2D(RUNES[Math.floor(p.seed * RUNES.length)]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgb(80 150 255 / 0.5)';
  ctx.lineWidth = 6;
  ctx.stroke(path);
  ctx.strokeStyle = 'rgb(226 242 255)';
  ctx.lineWidth = 2;
  ctx.stroke(path);
};
const eyes: Particle['draw'] = (ctx, p, progress) => {
  // Deux yeux s'ouvrent dans la fumée, clignent, puis se referment.
  const open =
    Math.min(1, Math.sin(progress * Math.PI) * 2.4) * (Math.abs(progress - 0.55) < 0.03 ? 0.08 : 1);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * p.size * 1.15, 0);
    ctx.drawImage(
      glowSprite('255 24 48'),
      -p.size * 1.7,
      -p.size * 1.3,
      p.size * 3.4,
      p.size * 2.6,
    );
    ctx.rotate(side * 0.28);
    ctx.scale(1, Math.max(0.05, open));
    ctx.fillStyle = '#ffd9cf';
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size * 0.82, p.size * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#3a0008';
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size * 0.13, p.size * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
};

/** Une lumière qui court le long du cadre, suivie de sa traîne. */
function comet(
  ctx: CanvasRenderingContext2D,
  head: number,
  tail: number,
  color: string,
  size: number,
  alpha: number,
) {
  ctx.globalCompositeOperation = 'lighter';
  const steps = 60;
  for (let i = 0; i < steps; i++) {
    const { x, y } = edge(head - (tail * i) / steps);
    const left = 1 - i / steps;
    const r = size * (0.35 + 0.65 * left);
    ctx.globalAlpha = alpha * 0.6 * left * left;
    ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}
/** Un éclair entre deux points, redessiné à chaque image. */
function bolt(
  ctx: CanvasRenderingContext2D,
  from: number,
  span: number,
  color: string,
  alpha: number,
  reach: number,
) {
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  const path = new Path2D();
  const steps = Math.max(5, Math.round(span * 90));
  for (let i = 0; i <= steps; i++) {
    const at = edge(from + (span * i) / steps);
    const off = i === 0 || i === steps ? 0 : random(-reach * 0.35, reach);
    path.lineTo(at.x + at.nx * off + random(-4, 4), at.y + at.ny * off + random(-4, 4));
  }
  for (const [width, paint, a] of [
    [13, `rgb(${color})`, 0.16],
    [5, `rgb(${color})`, 0.55],
    [1.8, '#fff', 1],
  ] as const) {
    ctx.globalAlpha = alpha * a;
    ctx.strokeStyle = paint;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }
  ctx.globalAlpha = 1;
}
/** Une gerbe d'étincelles sur le cadre, pour un impact ou un choc. */
function burst(
  scene: Scene,
  at: { x: number; y: number; nx: number; ny: number },
  count: number,
  core: string,
  halo: string,
) {
  for (let i = 0; i < count; i++) {
    const angle = Math.atan2(at.ny, at.nx) + random(-1.15, 1.15);
    const speed = random(160, 620);
    scene.emit('front', {
      x: at.x,
      y: at.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: 720,
      life: random(0.25, 0.7),
      size: random(2.5, 5),
      draw: streak(core, halo, random(20, 44)),
    });
  }
}
/** La lueur du cadre sur ce qui l'entoure : un halo qui suit le contour et respire. */
function aura({ back, power, time }: Scene, color: string, strength: number) {
  const halo = sprite(`aura${color}`, (ctx) => {
    // Seule l'ombre du rectangle tombe dans l'image : elle donne un halo à la forme de la carte.
    ctx.shadowColor = `rgb(${color})`;
    ctx.shadowBlur = 15;
    ctx.shadowOffsetX = 500;
    ctx.fillRect(-500 - 64 + 15.7, -64 + 23.1, 96.6, 81.8);
  });
  back.globalCompositeOperation = 'lighter';
  back.globalAlpha = Math.min(1, power * strength * (0.85 + 0.15 * Math.sin(time * 2.6)));
  back.drawImage(halo, -FX_MARGIN_X, -FX_MARGIN_Y, W + 2 * FX_MARGIN_X, H + 2 * FX_MARGIN_Y);
  back.globalAlpha = 1;
}

const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(' ');
/** Le privilège des Mythiques : une onde de choc, une gerbe d'étincelles, puis des rayons qui tournent. */
function finale(s: Scene, theme: CardFrameTheme, since: number) {
  const [core, vivid] = FRAME_DESIGNS[theme].accent.map(rgb) as [string, string, string];
  const { back, front } = s;
  back.save();
  back.globalCompositeOperation = 'lighter';
  back.translate(W / 2, H / 2);
  back.scale(W / 2 + FX_MARGIN_X, H / 2 + FX_MARGIN_Y);
  const light = back.createRadialGradient(0, 0, 0.5, 0, 0, 1);
  light.addColorStop(0, `rgb(${vivid} / 0.95)`);
  light.addColorStop(1, `rgb(${vivid} / 0)`);
  back.fillStyle = light;
  back.globalAlpha = s.power * 0.6;
  back.beginPath();
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * TAU + s.time * (i % 2 ? 0.16 : 0.24);
    const wide = 0.045 + 0.035 * Math.sin(s.time * 1.7 + i * 2.1);
    back.moveTo(0, 0);
    back.lineTo(Math.cos(angle - wide) * 1.1, Math.sin(angle - wide) * 1.1);
    back.lineTo(Math.cos(angle + wide) * 1.1, Math.sin(angle + wide) * 1.1);
  }
  back.fill();
  back.restore();
  comet(front, s.time * 0.33 + 0.25, 0.3, vivid, 26, s.power * 0.9);
  comet(front, s.time * 0.33 + 0.75, 0.3, vivid, 26, s.power * 0.9);

  for (const delay of [0, 0.16]) {
    const progress = (since - delay) / 0.7;
    if (progress <= 0 || progress >= 1) continue;
    const away = 125 * (1 - Math.pow(1 - progress, 3));
    front.globalCompositeOperation = 'lighter';
    for (const [width, color, alpha] of [
      [34, vivid, 0.32],
      [7, core, 0.9],
    ] as const) {
      front.globalAlpha = alpha * Math.pow(1 - progress, 1.5);
      front.strokeStyle = `rgb(${color})`;
      front.lineWidth = width * (1 - progress * 0.6);
      front.beginPath();
      front.roundRect(-away, -away, W + 2 * away, H + 2 * away, 20 + away);
      front.stroke();
    }
    front.globalAlpha = 1;
  }
  if (since - s.dt < 0.3 && since >= 0.3) {
    burst(s, { x: W / 2, y: -30, nx: 0, ny: -1 }, 34, core, vivid);
    for (const [x, nx] of [
      [0, -1],
      [W, 1],
    ] as const)
      for (const [y, ny] of [
        [0, -1],
        [H, 1],
      ] as const)
        burst(s, { x, y, nx, ny }, 12, core, vivid);
  }
}

const EFFECTS: Record<CardFrameTheme, Effect> = {
  underworld: (s) => {
    aura(s, '255 70 20', 1);
    // Le feu prend tout autour de la carte, plus haut dans les coins et au milieu du bord.
    for (let i = s.times(150); i > 0; i--) {
      const roll = Math.random();
      const top = roll < 0.6;
      const x = top ? random(-14, W + 14) : roll < 0.8 ? random(-22, 8) : random(W - 8, W + 22);
      const tall = top ? 0.75 + 0.5 * Math.pow(Math.abs(Math.cos((x / W) * TAU)), 2) : 0.85;
      s.emit('back', {
        x,
        y: top ? random(2, 34) : random(40, H + 14),
        vx: top ? random(-16, 16) : x < 50 ? random(-34, 2) : random(-2, 34),
        vy: random(-250, -130) * tall,
        sway: 34,
        life: random(0.45, 0.95),
        size: random(44, 84) * tall,
        grow: 0.16,
        alpha: 0.62,
        draw: flame,
      });
    }
    for (let i = s.times(60); i > 0; i--) {
      // Devant, le feu couve dans les coins du bas et court le long du bord.
      const corner = Math.random() < 0.7;
      const x = corner ? pick([random(-14, 130), random(W - 130, W + 14)]) : random(0, W);
      s.emit('front', {
        x,
        y: H + random(0, 20),
        vx: random(-12, 12),
        vy: corner ? random(-190, -90) : random(-80, -40),
        sway: 22,
        life: random(0.35, 0.75),
        size: corner ? random(22, 50) : random(14, 26),
        grow: 0.15,
        alpha: 0.55,
        draw: flame,
      });
    }
    for (let i = s.times(20); i > 0; i--)
      s.emit('front', {
        x: random(-20, W + 20),
        y: Math.random() < 0.6 ? H + random(-10, 20) : random(80, H),
        vx: random(-30, 30),
        vy: random(-240, -110),
        sway: 46,
        life: random(1.2, 2.6),
        size: random(3, 7),
        grow: 0.3,
        draw: spark('255 236 180', '255 110 30'),
      });
  },

  forest: (s) => {
    aura(s, '90 220 160', 0.57);
    comet(s.front, s.time * 0.11, 0.16, '190 255 190', 20, s.power * 0.7);
    for (let i = s.times(11); i > 0; i--)
      s.emit(Math.random() < 0.45 ? 'back' : 'front', {
        x: random(-90, W + 40),
        y: random(-120, 60),
        vx: random(20, 90),
        vy: random(50, 120),
        sway: 60,
        life: random(2.6, 4.4),
        size: random(11, 21),
        grow: 0.9,
        angle: random(0, TAU),
        spin: random(-2, 2),
        additive: false,
        draw: pick([
          leaf('#5fae6a', '#d9f2b0'),
          leaf('#2f7f63', '#9fe0b8'),
          leaf('#c9c25a', '#fff3b8'),
        ]),
      });
    for (let i = s.times(18); i > 0; i--) {
      const at = edge(Math.random());
      s.emit('front', {
        x: at.x + random(-30, 30),
        y: at.y + random(-20, 20),
        vx: random(-18, 18),
        vy: random(-60, -14),
        sway: 40,
        life: random(1.6, 3.2),
        size: random(3, 6),
        draw: spark('255 255 214', '190 255 120'),
      });
    }
  },

  maple: (s) => {
    aura(s, '255 60 50', 0.53);
    // Le vent emporte les feuilles d'un bord à l'autre.
    const gust = 1 + 0.6 * Math.sin(s.time * 1.3);
    for (let i = s.times(15); i > 0; i--)
      s.emit(Math.random() < 0.5 ? 'back' : 'front', {
        x: -130,
        y: random(-120, H * 0.85),
        vx: random(230, 420) * gust,
        vy: random(14, 90),
        sway: 90,
        life: random(2.4, 4),
        size: random(13, 27),
        grow: 0.95,
        angle: random(0, TAU),
        spin: random(-4, 4),
        additive: false,
        draw: mapleLeaf(pick(['#ff5138', '#d8232f', '#ff8a3c', '#a81430'])),
      });
    // Un coup de sabre traverse le cadre de temps en temps.
    const slash = s.time % 2.8;
    if (slash < 0.5) {
      const reach = Math.min(1, slash / 0.13);
      const ctx = s.front;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = s.power * (1 - slash / 0.5);
      ctx.translate(-70, H + 50);
      ctx.rotate(-Math.atan2(H + 100, W + 140));
      const long = Math.hypot(W + 140, H + 100) * reach;
      ctx.drawImage(glowSprite('255 90 80'), -long * 0.1, -26, long * 1.2, 52);
      ctx.drawImage(glowSprite('255 255 255'), -long * 0.1, -5, long * 1.2, 10);
      ctx.restore();
    }
  },

  laboratory: (s) => {
    aura(s, '60 190 255', 0.65);
    comet(s.front, s.time * 0.26, 0.2, '70 210 255', 22, s.power * 0.9);
    comet(s.front, s.time * 0.26 + 0.5, 0.2, '255 150 50', 22, s.power * 0.9);
    // Les arcs électriques durent quelques images, puis sautent ailleurs.
    const beat = Math.floor(s.time * 7);
    const place = (beat * 0.618) % 1;
    if (beat % 3 !== 2)
      bolt(s.front, place, 0.07 + 0.05 * (beat % 2), '90 200 255', s.power * 0.9, 34);
    if (s.every(2.2)) burst(s, edge(place), 9, '240 252 255', '80 200 255');
  },

  neon: (s) => {
    const flicker = Math.sin(s.time * 47) > 0.93 ? 0.35 : 1;
    aura(s, '200 50 255', 0.8 * flicker);
    comet(s.front, s.time * 0.42, 0.28, '30 235 255', 24, s.power);
    comet(s.front, -s.time * 0.34, 0.28, '255 60 220', 24, s.power);
    // Des éclats d'image décalés, comme un signal qui saute.
    const glitch = Math.floor(s.time * 11);
    if (glitch % 7 < 3) {
      const ctx = s.front;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 6; i++) {
        const n = Math.abs(Math.sin(glitch * 12.9 + i * 78.2)) % 1;
        const m = Math.abs(Math.sin(glitch * 39.3 + i * 11.1)) % 1;
        ctx.globalAlpha = s.power * 0.72;
        ctx.fillStyle = i % 2 ? '#ff2bd6' : '#16e9ff';
        ctx.fillRect(i % 3 ? n * W : n > 0.5 ? W - 20 : -60, m * H, 40 + n * 150, 3 + m * 9);
      }
      ctx.globalAlpha = 1;
    }
    for (let i = s.times(16); i > 0; i--) {
      const top = Math.random() < 0.5;
      s.emit('back', {
        x: top ? random(0, W) : pick([-20, W + 20]),
        y: top ? 0 : random(0, H),
        vx: 0,
        vy: random(-420, -190),
        life: random(0.35, 0.8),
        size: random(3, 5),
        draw: streak('255 255 255', pick(['30 235 255', '255 60 220']), random(50, 110)),
      });
    }
  },

  kingdom: (s) => {
    aura(s, '90 150 255', 0.61);
    comet(s.front, s.time * 0.1, 0.22, '255 214 120', 22, s.power * 0.85);
    comet(s.front, s.time * 0.1 + 0.5, 0.22, '255 214 120', 22, s.power * 0.85);
    if (s.every(7)) {
      const at = edge(Math.random());
      s.emit('front', {
        x: at.x + at.nx * random(8, 50),
        y: at.y + at.ny * random(8, 50),
        vy: random(-34, -12),
        life: random(1.5, 2.6),
        size: random(15, 25),
        draw: rune,
      });
    }
    for (let i = s.times(24); i > 0; i--)
      s.emit(Math.random() < 0.5 ? 'back' : 'front', {
        x: random(-40, W + 40),
        y: pick([random(-20, 20), H + random(-16, 20), random(0, H)]),
        vx: random(-16, 16),
        vy: random(-80, -22),
        sway: 24,
        life: random(1.2, 2.6),
        size: random(2.5, 5),
        draw: spark('255 250 220', '255 190 70'),
      });
  },

  shadow: (s) => {
    aura(s, '190 0 30', 0.57);
    // La fumée noire rampe depuis les bords et mange le cadre.
    for (let i = s.times(44); i > 0; i--) {
      const at = edge(Math.random());
      s.emit(Math.random() < 0.55 ? 'back' : 'front', {
        x: at.x + at.nx * 8,
        y: at.y + at.ny * 8,
        vx: at.nx * random(4, 40) + random(-22, 22),
        vy: at.ny * random(4, 30) + random(-50, -8),
        sway: 30,
        life: random(1.3, 2.5),
        size: random(40, 78),
        grow: 1.7,
        alpha: 0.62,
        angle: random(0, TAU),
        spin: random(-0.5, 0.5),
        additive: false,
        draw: puff(pick(['12 6 12', '58 22 36', '96 16 38'])),
      });
    }
    if (s.every(1.8)) {
      const at = edge(Math.random());
      s.emit('front', {
        x: Math.min(W - 60, Math.max(60, at.x + at.nx * 22)),
        y: Math.min(H + 20, Math.max(-20, at.y + at.ny * 22)),
        life: random(1.4, 2.2),
        size: random(11, 19),
        draw: eyes,
      });
    }
    if (s.every(7))
      s.emit('front', {
        x: random(-20, W + 20),
        y: random(H * 0.3, H + 20),
        vx: random(-16, 16),
        vy: random(-70, -24),
        sway: 30,
        life: random(1.4, 2.8),
        size: random(2, 4.5),
        draw: spark('255 190 180', '220 10 40'),
      });
  },

  tactical: (s) => {
    aura(s, '255 170 50', 0.46);
    // Les balles traçantes passent derrière la carte ; d'autres frappent le cadre.
    if (s.every(6)) {
      const right = Math.random() < 0.5;
      s.emit('back', {
        x: right ? -140 : W + 140,
        y: random(-90, H + 90),
        vx: (right ? 1 : -1) * random(1900, 2700),
        vy: random(-130, 130),
        life: 0.62,
        size: 7,
        draw: streak('255 252 226', '255 160 40', 210),
      });
    }
    if (s.every(3.4)) {
      const at = edge(Math.random());
      burst(s, at, 13, '255 250 214', '255 150 40');
      s.emit('front', {
        x: at.x,
        y: at.y,
        life: 0.13,
        size: 62,
        grow: 1.2,
        draw: glow('255 226 160'),
      });
      for (let i = 0; i < 3; i++)
        s.emit('front', {
          x: at.x,
          y: at.y,
          vx: at.nx * 40 + random(-26, 26),
          vy: at.ny * 30 + random(-60, -16),
          life: random(0.7, 1.4),
          size: random(20, 36),
          grow: 2,
          alpha: 0.5,
          additive: false,
          angle: random(0, TAU),
          draw: puff('128 124 108'),
        });
    }
    comet(s.front, s.time * 0.2, 0.1, '255 186 60', 15, s.power * 0.75);
  },

  abyss: (s) => {
    // Deux houles se croisent derrière et devant le bas de la carte.
    for (const [ctx, lift, speed, alpha] of [
      [s.back, 54, 1.7, 0.75],
      [s.front, 8, -2.2, 0.55],
    ] as const) {
      const level = H + 70 - (lift + 24) * s.power;
      const fade = ctx.createLinearGradient(0, level - 18, 0, level + 125);
      fade.addColorStop(0, 'rgb(120 250 250 / 0.9)');
      fade.addColorStop(0.16, 'rgb(20 150 190 / 0.65)');
      fade.addColorStop(1, 'rgb(4 50 90 / 0)');
      ctx.globalAlpha = s.power * alpha;
      ctx.beginPath();
      ctx.moveTo(-FX_MARGIN_X, level + 130);
      for (let x = -FX_MARGIN_X; x <= W + FX_MARGIN_X; x += 14)
        ctx.lineTo(
          x,
          level +
            Math.sin(x / 92 + s.time * speed) * 15 +
            Math.sin(x / 41 - s.time * speed * 1.4) * 6,
        );
      ctx.lineTo(W + FX_MARGIN_X, level + 130);
      ctx.fillStyle = fade;
      ctx.fill();
      // L'eau se perd sur les côtés : la houle est la première chose peinte, rien d'autre n'y passe.
      const sides = ctx.createLinearGradient(-FX_MARGIN_X, 0, W + FX_MARGIN_X, 0);
      sides.addColorStop(0, 'transparent');
      sides.addColorStop(0.16, '#000');
      sides.addColorStop(0.84, '#000');
      sides.addColorStop(1, 'transparent');
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = sides;
      ctx.fillRect(-FX_MARGIN_X, -FX_MARGIN_Y, W + 2 * FX_MARGIN_X, H + 2 * FX_MARGIN_Y);
      ctx.globalCompositeOperation = 'source-over';
    }
    aura(s, '30 190 220', 0.72);
    for (let i = s.times(20); i > 0; i--) {
      const side = Math.random() < 0.72;
      s.emit(Math.random() < 0.4 ? 'back' : 'front', {
        x: side ? pick([random(-60, 30), random(W - 30, W + 60)]) : random(0, W),
        y: H + random(0, 50),
        vx: random(-12, 12),
        vy: random(-210, -90),
        sway: 46,
        life: random(2, 3.9),
        size: random(4, 17),
        grow: 1.25,
        additive: false,
        draw: bubble,
      });
    }
  },

  cosmos: (s) => {
    aura(s, '130 80 255', 0.95);
    // Des astres tournent autour de la carte : devant en bas, derrière en haut.
    for (let i = 0; i < 26; i++) {
      const angle = s.time * (0.55 + (i % 4) * 0.07) + i * 2.4;
      const depth = Math.sin(angle);
      const ctx = depth > 0 ? s.front : s.back;
      const wide = W * 0.55 + (i % 5) * 12;
      const x = W / 2 + Math.cos(angle) * wide;
      const y = H / 2 + depth * (130 + (i % 6) * 34) + Math.cos(angle) * -110;
      const size = (i % 7 ? 6 + (i % 3) * 3 : 24) * (1 + depth * 0.35);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = s.power * (0.66 + 0.34 * depth);
      ctx.drawImage(
        glowSprite(i % 3 ? '205 180 255' : '150 225 255'),
        x - size * 1.6,
        y - size * 1.6,
        size * 3.2,
        size * 3.2,
      );
      ctx.drawImage(glowSprite('255 255 255'), x - size / 2, y - size / 2, size, size);
      ctx.globalAlpha = 1;
    }
    for (let i = s.times(13); i > 0; i--) {
      const at = edge(Math.random());
      s.emit(Math.random() < 0.5 ? 'back' : 'front', {
        x: at.x + at.nx * random(-10, 90),
        y: at.y + at.ny * random(-10, 90),
        vx: random(-8, 8),
        vy: random(-8, 8),
        life: random(0.9, 2),
        size: random(8, 19),
        draw: twinkle('255 255 255', '170 130 255'),
      });
    }
    if (s.every(0.8))
      s.emit(pick(['back', 'front']), {
        x: random(W * 0.3, W + 100),
        y: -130,
        vx: random(-1250, -850),
        vy: random(520, 760),
        life: 0.9,
        size: 7,
        draw: streak('255 255 255', '170 140 255', 210),
      });
  },

  arcade: (s) => {
    aura(s, '90 110 255', 0.57);
    // Un serpent de pixels fait le tour du cadre.
    const head = Math.floor(s.time * 26) / 190;
    const colors = ['#fff6a8', '#ffb52b', '#ff5d9e', '#a35bff', '#4d8dff', '#37e0c8'];
    for (const start of [0, 0.5])
      for (let i = 0; i < 18; i++) {
        const { x, y } = edge(head + start - i / 190);
        s.front.globalCompositeOperation = 'source-over';
        s.front.globalAlpha = s.power * (1 - i / 20);
        s.front.fillStyle = colors[Math.floor(i / 3)]!;
        s.front.fillRect(Math.round(x / 16) * 16 - 8, Math.round(y / 16) * 16 - 8, 15, 15);
      }
    s.front.globalAlpha = 1;
    if (s.every(3)) {
      const x = random(40, W - 40);
      const color = pick(colors);
      for (let i = 0; i < 9; i++)
        s.emit('front', {
          x,
          y: 0,
          vx: random(-230, 230),
          vy: random(-430, -180),
          gravity: 900,
          life: random(0.6, 1.1),
          size: pick([8, 12, 16]),
          additive: false,
          draw: pixel(color),
        });
    }
    if (s.every(8))
      s.emit('back', {
        x: pick([random(-90, 0), random(W, W + 90), random(0, W)]),
        y: H + 40,
        vy: random(-380, -210),
        life: random(1.2, 2),
        size: pick([8, 12, 16]),
        additive: false,
        draw: pixel(pick(colors)),
      });
  },

  frontier: (s) => {
    aura(s, '255 140 50', 0.65);
    // Le vent de sable : des bouffées basses et des grains rapides.
    for (let i = s.times(20); i > 0; i--)
      s.emit(Math.random() < 0.6 ? 'back' : 'front', {
        x: random(-150, W * 0.6),
        y: pick([random(H * 0.72, H + 60), random(-50, 40)]),
        vx: random(190, 430),
        vy: random(-26, 10),
        sway: 20,
        life: random(1, 2),
        size: random(38, 84),
        grow: 1.6,
        alpha: 0.42,
        angle: random(0, TAU),
        spin: random(-0.8, 0.8),
        additive: false,
        draw: puff(pick(['214 160 98', '178 118 66', '236 190 130'])),
      });
    for (let i = s.times(70); i > 0; i--)
      s.emit(Math.random() < 0.4 ? 'front' : 'back', {
        x: -140,
        y: random(-120, H + 130),
        vx: random(900, 1700),
        vy: random(-50, 70),
        life: random(0.7, 1.3),
        size: random(1.8, 3.4),
        alpha: 0.85,
        draw: streak('255 232 190', '240 160 80', random(26, 70)),
      });
    if (s.every(9))
      s.emit('front', {
        x: random(-20, W),
        y: random(H * 0.5, H + 20),
        vx: random(60, 200),
        vy: random(-120, -40),
        sway: 40,
        life: random(1, 2),
        size: random(3, 5.5),
        draw: spark('255 244 200', '255 130 40'),
      });
  },

  classic: (s) => {
    aura(s, '140 100 255', 0.76);
    comet(s.front, s.time * 0.2, 0.24, '180 140 255', 24, s.power);
    comet(s.front, s.time * 0.2 + 0.5, 0.24, '255 200 90', 24, s.power);
    for (let i = s.times(16); i > 0; i--) {
      const at = edge(Math.random());
      s.emit('front', {
        x: at.x + at.nx * random(-6, 50),
        y: at.y + at.ny * random(-6, 50),
        vy: random(-40, -8),
        life: random(0.8, 1.7),
        size: random(7, 15),
        draw: twinkle('255 255 255', pick(['180 140 255', '255 200 90'])),
      });
    }
  },
};

export interface FrameFxParams {
  theme: CardFrameTheme;
  kind: EditionKind;
  /** La révélation d'un booster : l'effet part tout seul, sans survol. */
  auto?: boolean;
}

/**
 * À poser sur le conteneur des deux toiles (`canvas` du fond, puis celui de devant). L'effet suit le
 * survol et le focus du plus proche `[data-fx-host]`. Sans survol possible (téléphone), il joue sur la
 * carte qui passe au milieu de l'écran.
 */
export const frameFx: Action<HTMLElement, FrameFxParams> = (node, initial) => {
  let params = initial;
  const host = node.closest<HTMLElement>('[data-fx-host]') ?? node;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const canvases = [...node.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement];
  const particles: Record<Layer, Particle[]> = { back: [], front: [] };
  let on = false;
  let power = 0;
  let time = 0;
  /** Depuis quand la carte est survolée, en secondes. */
  let since = 0;
  let last = 0;
  let frame = 0;
  let scene: Scene | undefined;

  const emit: Scene['emit'] = (layer, seed) => {
    const level = LEVELS[params.kind];
    if (particles.back.length + particles.front.length >= level.max) return;
    particles[layer].push({
      vx: 0,
      vy: 0,
      gravity: 0,
      sway: 0,
      age: 0,
      grow: 1,
      angle: 0,
      spin: 0,
      alpha: 1,
      additive: true,
      seed: Math.random(),
      ...seed,
      size: seed.size * level.size,
    });
  };

  function prepare(): Scene | undefined {
    const box = node.getBoundingClientRect();
    // `offsetWidth` ignore l'inclinaison de la carte, `getBoundingClientRect` non.
    const width = node.offsetWidth || box.width;
    const height = node.offsetHeight || box.height;
    if (!width || !height) return;
    const ratio = Math.min(1.5, devicePixelRatio || 1);
    const contexts = canvases.map((canvas) => {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const ctx = canvas.getContext('2d');
      ctx?.setTransform(
        canvas.width / (W + 2 * FX_MARGIN_X),
        0,
        0,
        canvas.height / (H + 2 * FX_MARGIN_Y),
        (canvas.width * FX_MARGIN_X) / (W + 2 * FX_MARGIN_X),
        (canvas.height * FX_MARGIN_Y) / (H + 2 * FX_MARGIN_Y),
      );
      return ctx;
    });
    const [back, front] = contexts;
    if (!back || !front) return;
    const made: Scene = {
      time: 0,
      dt: 0,
      power: 0,
      back,
      front,
      emit,
      every: (rate) => on && Math.random() < rate * LEVELS[params.kind].rate * made.dt,
      times: (rate) =>
        on ? Math.floor(rate * LEVELS[params.kind].rate * made.dt + Math.random()) : 0,
    };
    return made;
  }

  function paint(ctx: CanvasRenderingContext2D, list: Particle[], dt: number) {
    let kept = 0;
    for (const p of list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      list[kept++] = p;
      p.vy += p.gravity * dt;
      p.x += (p.vx + Math.sin(p.age * 3 + p.seed * TAU) * p.sway) * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      const progress = p.age / p.life;
      const size = p.size;
      ctx.save();
      ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
      ctx.globalAlpha = p.alpha * Math.min(1, progress * 8) * Math.min(1, (1 - progress) * 2.2);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      p.size = size * (1 + (p.grow - 1) * progress);
      p.draw(ctx, p, progress);
      p.size = size;
      ctx.restore();
    }
    list.length = kept;
  }

  const wipe = (ctx: CanvasRenderingContext2D) => {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(-FX_MARGIN_X, -FX_MARGIN_Y, W + 2 * FX_MARGIN_X, H + 2 * FX_MARGIN_Y);
  };

  function tick(now: number) {
    frame = 0;
    if (!scene) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    time += dt;
    since += dt;
    power += ((on ? 1 : 0) - power) * (1 - Math.exp(-dt * (on ? 5 : 7)));
    Object.assign(scene, { time, dt, power: power * LEVELS[params.kind].power });
    wipe(scene.back);
    wipe(scene.front);
    if (on || power > 0.01) {
      EFFECTS[params.theme](scene);
      if (params.kind === 'MYTHIQUE') finale(scene, params.theme, since);
    }
    paint(scene.back, particles.back, dt);
    paint(scene.front, particles.front, dt);
    if (on || power > 0.01 || particles.back.length || particles.front.length) {
      frame = requestAnimationFrame(tick);
    } else rest();
  }

  /** Rend la mémoire des toiles : une page peut montrer des dizaines de cadres. */
  function rest() {
    cancelAnimationFrame(frame);
    frame = last = power = 0;
    particles.back.length = particles.front.length = 0;
    scene = undefined;
    for (const canvas of canvases) canvas.width = canvas.height = 0;
  }
  function start() {
    if (on || calm.matches) return;
    on = true;
    since = 0;
    host.dataset.fxOn = '';
    scene ??= prepare();
    if (!scene) {
      stop();
      return;
    }
    frame ||= requestAnimationFrame(tick);
  }
  function stop() {
    on = false;
    delete host.dataset.fxOn;
  }

  const enter = (event: PointerEvent) => event.pointerType !== 'touch' && start();
  const leave = (event: PointerEvent) => event.pointerType !== 'touch' && stop();
  const focus = () => host.matches(':focus-visible, :has(:focus-visible)') && start();
  const calmed = () => calm.matches && (stop(), rest());
  let observer: IntersectionObserver | undefined;
  calm.addEventListener('change', calmed);
  if (params.auto) start();
  else {
    host.addEventListener('pointerenter', enter);
    host.addEventListener('pointerleave', leave);
    host.addEventListener('focusin', focus);
    host.addEventListener('focusout', stop);
    if (matchMedia('(hover: none)').matches) {
      observer = new IntersectionObserver(([entry]) => (entry?.isIntersecting ? start() : stop()), {
        rootMargin: '-49% 0px',
      });
      observer.observe(host);
    }
  }
  return {
    update(next) {
      params = next;
    },
    destroy() {
      stop();
      rest();
      observer?.disconnect();
      calm.removeEventListener('change', calmed);
      host.removeEventListener('pointerenter', enter);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('focusin', focus);
      host.removeEventListener('focusout', stop);
    },
  };
};
