export const ARENA_BANNER = {
  intro: 3.2,
  loop: 6,
  assets: '/season-banners/finish-them-arena',
  opening: { left: 0.628, right: 0.887, top: 0.211, bottom: 0.84 },
};
const TAU = Math.PI * 2;
const smooth = (a, b, t) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const random = (n) => {
  const x = Math.sin(n * 127.1 + 17.9) * 43758.5453;
  return x - Math.floor(x);
};
/** @param {string} src @returns {Promise<HTMLImageElement>} */
const image = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/** @param {HTMLCanvasElement} canvas @param {{background?:string,doors?:string}} options */
export async function createArenaBanner(canvas, options = {}) {
  const [background, doors] = await Promise.all([
    image(options.background || ARENA_BANNER.assets + '/background.webp'),
    image(options.doors || ARENA_BANNER.assets + '/doors.webp'),
  ]);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D unavailable');
  const ctx = context,
    W = background.naturalWidth,
    H = background.naturalHeight;
  const gate = {
    x: ARENA_BANNER.opening.left * W,
    y: ARENA_BANNER.opening.top * H,
    w: (ARENA_BANNER.opening.right - ARENA_BANNER.opening.left) * W,
    h: (ARENA_BANNER.opening.bottom - ARENA_BANNER.opening.top) * H,
  };
  // A soft low-resolution noise texture gives the mist volume without moving the artwork.
  const fog = document.createElement('canvas');
  fog.width = 320;
  fog.height = 96;
  const fc = fog.getContext('2d');
  if (fc) {
    for (let i = 0; i < 130; i++) {
      const x = random(i + 3) * 320,
        y = random(i + 35) * 96,
        r = 14 + random(i + 71) * 50;
      const g = fc.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(155,162,174,${0.015 + random(i + 80) * 0.035})`);
      g.addColorStop(1, '#8894a400');
      fc.fillStyle = g;
      fc.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  function glow(x, y, r, color, alpha = 1) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, '#00000000');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }
  function sparks(start, t, x, y) {
    const u = t - start;
    if (u < 0 || u > 0.65) return;
    ctx.save();
    ctx.globalAlpha = 1 - u / 0.65;
    glow(x, y, 28, '#ffd69b', Math.max(0, 1 - u * 8) * 0.5);
    for (let i = 0; i < 23; i++) {
      const a = random(i + 18) * TAU,
        v = 55 + random(i + 41) * 230,
        px = x + Math.cos(a) * v * u,
        py = y + Math.sin(a) * v * u + 80 * u * u;
      ctx.strokeStyle = i % 3 ? '#f8a44f' : '#ffe6b7';
      ctx.lineWidth = i % 4 ? 1 : 1.9;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.cos(a) * (3 + u * 10), py - Math.sin(a) * (3 + u * 10));
      ctx.stroke();
    }
    ctx.restore();
  }
  function render(seconds, mode = 'auto') {
    const intro = mode === 'intro' || (mode === 'auto' && seconds < ARENA_BANNER.intro);
    const t = intro ? Math.max(0, Math.min(ARENA_BANNER.intro, seconds)) : ARENA_BANNER.intro;
    const u = t / ARENA_BANNER.intro;
    const clock = intro
      ? ARENA_BANNER.loop *
        ((ARENA_BANNER.intro / ARENA_BANNER.loop - 2) * u * u * u +
          (3 - ARENA_BANNER.intro / ARENA_BANNER.loop) * u * u)
      : (((mode === 'idle' ? seconds : seconds - ARENA_BANNER.intro) % ARENA_BANNER.loop) +
          ARENA_BANNER.loop) %
        ARENA_BANNER.loop;
    const phase = (clock / ARENA_BANNER.loop) * TAU;
    const left = intro ? smooth(0.62, 2.24, t) : 1,
      right = intro ? smooth(0.78, 2.43, t) : 1;
    const opening = (left + right) * 0.5;
    const scale = Math.max(canvas.width / W, canvas.height / H),
      focal = canvas.width / canvas.height < 2 ? 0.76 : 0.5;
    ctx.setTransform(
      scale,
      0,
      0,
      scale,
      (canvas.width - W * scale) * focal,
      (canvas.height - H * scale) * 0.5,
    );
    ctx.clearRect(-W, -H, W * 3, H * 3);
    ctx.drawImage(background, 0, 0);
    // Warm breathing light stays inside the doorway and on the nearby floor.
    ctx.save();
    ctx.beginPath();
    ctx.rect(gate.x - 15, gate.y - 8, gate.w + 30, gate.h + 90);
    ctx.clip();
    ctx.globalCompositeOperation = 'screen';
    glow(
      gate.x + gate.w * 0.5,
      gate.y + gate.h * 0.86,
      gate.w * 0.66,
      '#ff661b',
      opening * (0.035 + 0.016 * Math.sin(phase)),
    );
    ctx.restore();
    if (opening < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(gate.x, gate.y, gate.w, gate.h);
      ctx.clip();
      const shake = t > 0.38 && t < 0.62 ? Math.sin(t * 90) * 1.5 : 0;
      const half = gate.w * 0.5;
      ctx.drawImage(
        doors,
        0,
        0,
        doors.naturalWidth / 2,
        doors.naturalHeight,
        gate.x - left * gate.w * 0.52 + shake,
        gate.y,
        half + 1,
        gate.h,
      );
      ctx.drawImage(
        doors,
        doors.naturalWidth / 2,
        0,
        doors.naturalWidth / 2,
        doors.naturalHeight,
        gate.x + half + right * gate.w * 0.52 - shake,
        gate.y,
        half + 1,
        gate.h,
      );
      ctx.restore();
      const seamX = gate.x + half;
      if (t < 0.8) {
        ctx.save();
        ctx.globalAlpha = 0.35 + smooth(0.25, 0.65, t) * 0.5;
        ctx.strokeStyle = '#f67e36';
        ctx.lineWidth = 1.5;
        ctx.shadowColor = '#ff6025';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.moveTo(seamX, gate.y + 5);
        ctx.lineTo(seamX, gate.y + gate.h - 5);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (intro && t > 0.25 && t < 2.72) {
      sparks(0.62, t, gate.x, gate.y + gate.h * 0.5);
      sparks(0.78, t, gate.x + gate.w, gate.y + gate.h * 0.5);
    }
    // Slow continuous atmosphere. Every cycle closes at six seconds.
    ctx.save();
    ctx.beginPath();
    ctx.rect(gate.x - 90, gate.y, gate.w + 180, gate.h + 150);
    ctx.clip();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 3; i++) {
      ctx.globalAlpha = opening * (0.045 + 0.015 * Math.sin(phase + (i * TAU) / 3));
      const drift = Math.sin(phase + i * 1.7) * gate.w * 0.045;
      ctx.drawImage(
        fog,
        gate.x - gate.w * 0.24 + drift,
        gate.y + gate.h * (0.38 + i * 0.2) + Math.cos(phase + i) * 9,
        gate.w * 1.5,
        gate.h * 0.32,
      );
    }
    ctx.restore();
    for (let i = 0; i < 60; i++) {
      const life =
        ((((clock / ARENA_BANNER.loop) * (i % 3 === 0 ? 2 : 1) + random(i + 40)) % 1) + 1) % 1;
      const alpha =
        Math.pow(Math.sin(life * Math.PI), 1.5) * opening * (0.24 + random(i + 56) * 0.6);
      const x = gate.x + random(i + 17) * gate.w + Math.sin(life * 4 + i) * 19;
      const y = gate.y + gate.h + 20 - life * (gate.h * 0.9 + random(i + 6) * 60);
      const r = 0.7 + random(i + 37) * 1.5;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = i % 4 ? '#ec8e3f' : '#ffe5ab';
      ctx.lineWidth = r;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 1, y + 2 + r * 2);
      ctx.stroke();
      if (i % 6 === 0) glow(x, y, r * 5, '#ff6c24', 0.17);
      ctx.restore();
    }
  }
  return { render, dispose: () => {} };
}
