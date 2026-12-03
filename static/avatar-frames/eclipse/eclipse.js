/* Éclipse: an orbital light drawing, an eclipse reveal, then a six-second loop. */
(() => {
  const W = 768,
    C = 384,
    R = 212,
    DURATION = 2.4,
    LOOP = 6,
    TAU = Math.PI * 2;
  const smooth = (a, b, t) => {
    const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const random = (n) => {
    const x = Math.sin(n * 127.1 + 8.9) * 43758.5453;
    return x - Math.floor(x);
  };
  const load = (src) =>
    new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = src;
    });
  const orbit = (a, layer = 0) => {
    const rx = layer ? 278 : 274,
      ry = layer ? 190 : 239,
      rot = layer ? 0.55 : -0.44;
    const x = Math.cos(a) * rx,
      y = Math.sin(a) * ry;
    return [C + x * Math.cos(rot) - y * Math.sin(rot), C + x * Math.sin(rot) + y * Math.cos(rot)];
  };
  async function create(canvas, options = {}) {
    const portrait = options.portrait ? await load(options.portrait) : null;
    const ctx = canvas.getContext('2d');
    function circle(x, y, r) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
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
    function star(x, y, r, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      glow(x, y, r * 3.2, color, 0.22);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.quadraticCurveTo(x + r * 0.12, y - r * 0.12, x + r * 0.7, y);
      ctx.quadraticCurveTo(x + r * 0.12, y + r * 0.12, x, y + r);
      ctx.quadraticCurveTo(x - r * 0.12, y + r * 0.12, x - r * 0.7, y);
      ctx.quadraticCurveTo(x - r * 0.12, y - r * 0.12, x, y - r);
      ctx.fill();
      ctx.fillStyle = '#f7fcff';
      circle(x, y, Math.max(0.7, r * 0.12));
      ctx.fill();
      ctx.restore();
    }
    function strokeOrbit(a, b, layer, color, width, alpha = 1) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const count = Math.max(2, Math.ceil(Math.abs(b - a) * 60));
      for (let i = 0; i <= count; i++) {
        const [x, y] = orbit(a + ((b - a) * i) / count, layer);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
    function trail(head, layer = 0, strength = 1) {
      const length = layer ? 1.1 : 1.55;
      for (let i = 0; i < 64; i++) {
        const f = i / 64,
          a = head - length + f * length,
          b = a + length / 64 + 0.003;
        const alpha = Math.pow(f, 2.1) * strength;
        const color = layer ? '#b49aff' : '#80efff';
        strokeOrbit(a, b, layer, color, 8, alpha * 0.045);
        strokeOrbit(a, b, layer, color, 2.2, alpha * 0.35);
        strokeOrbit(a, b, layer, layer ? '#d9caff' : '#d7fbff', 0.85, alpha * 0.85);
      }
      const [x, y] = orbit(head, layer);
      star(x, y, layer ? 5 : 9, layer ? '#ad8bff' : '#8af5ff', strength);
      if (!layer) {
        glow(x, y, 24, '#477cff', strength * 0.4);
        glow(x, y, 8, '#c7fcff', strength * 0.65);
      }
    }
    function frame(clock, opacity) {
      const p = (clock / LOOP) * TAU;
      ctx.save();
      ctx.globalAlpha *= opacity;
      // Tiny areas of colored atmosphere; no permanent luminous fog across the portrait.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, W);
      ctx.arc(C, C, R + 0.5, 0, TAU, true);
      ctx.clip('evenodd');
      glow(220, 224, 83, '#6635cd', 0.13);
      glow(555, 536, 87, '#216fc4', 0.14);
      ctx.restore();
      const metal = ctx.createLinearGradient(170, 170, 600, 600);
      metal.addColorStop(0, '#5b547e');
      metal.addColorStop(0.24, '#10121f');
      metal.addColorStop(0.52, '#1a1b32');
      metal.addColorStop(0.8, '#202e43');
      metal.addColorStop(1, '#86aabb');
      ctx.strokeStyle = '#050712';
      ctx.lineWidth = 9;
      circle(C, C, R + 3);
      ctx.stroke();
      ctx.strokeStyle = metal;
      ctx.lineWidth = 4;
      circle(C, C, R + 4);
      ctx.stroke();
      const rim = ctx.createLinearGradient(180, 230, 570, 540);
      rim.addColorStop(0, '#b49cff');
      rim.addColorStop(0.43, '#373861');
      rim.addColorStop(0.72, '#346378');
      rim.addColorStop(1, '#b8f5ff');
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1;
      circle(C, C, R + 7);
      ctx.stroke();
      // Broken elliptical paths give the frame an asymmetric, floating silhouette.
      strokeOrbit(-2.9, -0.35, 0, '#444469', 0.7, 0.7);
      strokeOrbit(0.25, 2.6, 0, '#355d74', 0.7, 0.6);
      strokeOrbit(-2.7, -0.6, 1, '#8f78b9', 0.65, 0.22);
      strokeOrbit(0.65, 2.5, 1, '#4b4a75', 0.7, 0.3);
      for (let i = 0; i < 38; i++) {
        const a = random(i + 2) * TAU + 0.04 * Math.sin(p + random(i + 21) * TAU),
          r = 235 + random(i + 7) * 72;
        const x = C + Math.cos(a) * r,
          y = C + Math.sin(a) * r;
        const twinkle = 0.22 + 0.65 * Math.pow(Math.sin(p + random(i + 15) * TAU) * 0.5 + 0.5, 3);
        ctx.fillStyle = i % 3 ? '#8a9ac7' : '#9ae9ff';
        ctx.globalAlpha = opacity * twinkle * 0.6;
        circle(x, y, 0.45 + random(i + 42) * 0.8);
        ctx.fill();
      }
      ctx.globalAlpha = opacity;
      // A restrained permanent star crest, balanced by a small lower-left accent.
      star(550, 211, 12, '#c0abff', 0.72 + 0.12 * Math.sin(p));
      star(212, 548, 5.5, '#a4e7fc', 0.75);
      ctx.strokeStyle = '#77669c';
      ctx.lineWidth = 0.8;
      ctx.globalAlpha = opacity * 0.65;
      ctx.beginPath();
      ctx.moveTo(550, 187);
      ctx.lineTo(566, 211);
      ctx.lineTo(550, 235);
      ctx.lineTo(534, 211);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    function picture() {
      ctx.save();
      circle(C, C, R);
      ctx.clip();
      if (portrait) ctx.drawImage(portrait, C - R, C - R, R * 2, R * 2);
      else if (options.demo) {
        const g = ctx.createLinearGradient(170, 170, 600, 600);
        g.addColorStop(0, '#22223d');
        g.addColorStop(0.52, '#111828');
        g.addColorStop(1, '#123b4e');
        ctx.fillStyle = g;
        ctx.fillRect(C - R, C - R, R * 2, R * 2);
        glow(440, 560, 170, '#32677c', 0.4);
        ctx.font = '500 200px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#e7eefb';
        ctx.fillText('A', C, C + 5);
      }
      ctx.restore();
    }
    function render(seconds, mode = 'auto') {
      const intro = mode === 'intro' || (mode === 'auto' && seconds < DURATION);
      const t = intro ? Math.max(0, Math.min(DURATION, seconds)) : 0;
      const u = t / DURATION;
      // End velocity matches the steady orbit exactly, avoiding a stop or reset.
      const progress = -1.5 * u * u * u + 2.4 * u * u + 0.1 * u;
      const clock = intro
        ? progress * LOOP
        : (((mode === 'idle' ? seconds : seconds - DURATION) % LOOP) + LOOP) % LOOP;
      const phase = (clock / LOOP) * TAU;
      ctx.setTransform(canvas.width / W, 0, 0, canvas.height / W, 0, 0);
      ctx.clearRect(0, 0, W, W);
      picture();
      if (intro && t < 1.8) {
        ctx.save();
        circle(C, C, R + 0.5);
        ctx.clip();
        const offset = -(R * 2 + 10) * smooth(0.12, 1.8, t);
        const shadow = ctx.createRadialGradient(C + offset, C, R * 0.5, C + offset, C, R + 1);
        shadow.addColorStop(0, '#070913');
        shadow.addColorStop(0.97, '#080a15');
        shadow.addColorStop(1, '#25304d');
        ctx.fillStyle = shadow;
        circle(C + offset, C, R + 2);
        ctx.fill();
        if (t > 0.12) {
          ctx.strokeStyle = '#b8dfff';
          ctx.lineWidth = 1.2;
          ctx.shadowColor = '#7892ff';
          ctx.shadowBlur = 14;
          circle(C + offset, C, R + 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      const opacity = intro ? smooth(0.12, 1.5, t) : 1;
      frame(clock, opacity);
      // Foreground filaments are clipped outside the portrait, so eyes and faces stay clear.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, W);
      ctx.arc(C, C, R + 0.5, 0, TAU, true);
      ctx.clip('evenodd');
      const head = -Math.PI * 0.5 + phase;
      trail(head, 0, intro ? smooth(0, 0.35, t) : 1);
      trail(-head + 0.7, 1, opacity * 0.62);
      // Small capillary-like light filaments skim the main ring, independent of the orbit.
      for (let j = 0; j < 2; j++) {
        const a = phase * (j ? 1 : -1) + j * 2.7;
        ctx.beginPath();
        for (let i = 0; i < 65; i++) {
          const f = i / 64,
            angle = a - 0.85 + f * 0.85,
            r = R + 10 + Math.sin(f * Math.PI) * 4;
          const x = C + Math.cos(angle) * r,
            y = C + Math.sin(angle) * r;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        const g = ctx.createLinearGradient(C - R, C - R, C + R, C + R);
        g.addColorStop(0, '#a78bfa00');
        g.addColorStop(0.5, j ? '#8acfff88' : '#c6b3ff88');
        g.addColorStop(1, '#8acfff00');
        ctx.strokeStyle = g;
        ctx.globalAlpha = opacity * 0.6;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      ctx.restore();
      if (intro && t > 0.8 && t < 1.65) {
        const f = (t - 0.8) / 0.85;
        const [x, y] = orbit(-Math.PI * 0.5 + phase, 0);
        star(x, y, 13 + Math.sin(f * Math.PI) * 8, '#d7faff', Math.sin(f * Math.PI) * 0.45);
      }
    }
    return { render, dispose: () => {} };
  }
  window.EclipseFrame = { create, duration: DURATION, loop: LOOP };
})();
