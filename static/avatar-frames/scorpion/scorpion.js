(() => {
  /** The portrait moves with the hook; the two locking chains then become the decoration. */
  const SCORPION = {
    width: 1200,
    height: 768,
    cx: 600,
    cy: 384,
    radius: 190,
    intro: 2,
    loop: 4,
    offscreenX: -1700,
    timing: {
      launch: 0.08,
      catch: 0.26,
      pull: 0.32,
      impact: 0.55,
      lockAStart: 0.59,
      lockAEnd: 0.74,
      lockBStart: 0.89,
      lockBEnd: 1.05,
      releaseStart: 1.06,
      releaseEnd: 1.2,
    },
  };

  const TAU = Math.PI * 2;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (a, b, t) => {
    const u = clamp((t - a) / (b - a));
    return u * u * (3 - 2 * u);
  };
  const random = (n) => {
    const x = Math.sin(n * 127.1 + 23.4) * 43758.5453;
    return x - Math.floor(x);
  };

  /** @param {string} src @returns {Promise<HTMLImageElement>} */
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  }

  /** @param {number} seconds @param {'auto'|'intro'|'idle'} mode */
  function scorpionPose(seconds, mode = 'auto') {
    const intro = mode === 'intro' || (mode === 'auto' && seconds < SCORPION.intro);
    const t = intro ? Math.max(0, Math.min(SCORPION.intro, seconds)) : SCORPION.intro;
    const timing = SCORPION.timing;
    const u = clamp((t - timing.pull) / (timing.impact - timing.pull));
    const age = Math.max(0, t - timing.impact);
    const shock =
      intro && t >= timing.impact ? Math.exp(-age * 9) * (1 - smooth(0.85, 1.15, t)) : 0;
    // Increasing speed until the collision; no gentle slowdown into the frame.
    const travelX = SCORPION.offscreenX + (SCORPION.cx - SCORPION.offscreenX) * u * u;
    const x = intro ? travelX + Math.sin(age * 111) * 23 * shock : SCORPION.cx;
    const y = SCORPION.cy + Math.sin(age * 147) * 10 * shock;
    const rotation = Math.sin(age * 93) * 0.038 * shock;
    const launch = clamp((t - timing.launch) / (timing.catch - timing.launch));
    const release = smooth(timing.releaseStart, timing.releaseEnd, t);
    const catchX = SCORPION.offscreenX - 25;
    const headX =
      t < timing.catch ? 1280 + (catchX - 1280) * launch : x - 25 + (1280 - (x - 25)) * release;
    const headY = t < timing.catch ? 350 - Math.sin(launch * Math.PI) * 8 : y - 34;
    const velocity =
      intro && t >= timing.pull && t < timing.impact
        ? ((SCORPION.cx - SCORPION.offscreenX) * 2 * u) / (timing.impact - timing.pull)
        : 0;
    const p = t / SCORPION.intro,
      clock = intro
        ? SCORPION.loop *
          ((SCORPION.intro / SCORPION.loop - 2) * p * p * p +
            (3 - SCORPION.intro / SCORPION.loop) * p * p)
        : (((mode === 'idle' ? seconds : seconds - SCORPION.intro) % SCORPION.loop) +
            SCORPION.loop) %
          SCORPION.loop;
    return {
      intro,
      t,
      x,
      y,
      rotation,
      headX,
      headY,
      release,
      clock,
      shock,
      velocity,
      lockA: intro ? smooth(timing.lockAStart, timing.lockAEnd, t) : 1,
      lockB: intro ? smooth(timing.lockBStart, timing.lockBEnd, t) : 1,
    };
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{src?:string|null,name?:string,demo?:boolean,compact?:boolean}} options
   */
  async function createScorpionFrame(canvas, options = {}) {
    const photo = options.src ? await loadImage(options.src) : null;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D unavailable');
    const ctx = context;
    const { width: W, height: H, cx: C, cy: Y, radius: R } = SCORPION;
    function glow(x, y, r, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, '#00000000');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.restore();
    }
    function link(x, y, angle, index, shine) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const edge = Math.abs(index % 2) === 1,
        rx = edge ? 10.4 : 10.7,
        ry = edge ? 2.45 : 6.4;
      ctx.strokeStyle = '#050609';
      ctx.lineWidth = edge ? 5.9 : 6;
      ctx.shadowColor = '#000000b3';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      const metal = ctx.createLinearGradient(-3, -8, 3, 8);
      metal.addColorStop(0, '#e1d8be');
      metal.addColorStop(0.17, '#98978d');
      metal.addColorStop(0.39, '#343842');
      metal.addColorStop(0.53, '#90949a');
      metal.addColorStop(0.7, '#3b3a3b');
      metal.addColorStop(1, '#14151c');
      ctx.strokeStyle = metal;
      ctx.lineWidth = edge ? 3.5 : 3.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,235,191,${0.35 + shine * 0.55})`;
      ctx.lineWidth = edge ? 0.8 : 1;
      ctx.beginPath();
      ctx.ellipse(-0.2, -0.55, rx, Math.max(1, ry - 0.35), 0, Math.PI * 1.04, Math.PI * 1.89);
      ctx.stroke();
      if (!edge) {
        ctx.strokeStyle = '#06080dc4';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.ellipse(0.5, 0.4, rx - 2.1, ry - 1.6, 0, 0, Math.PI);
        ctx.stroke();
      }
      if (shine > 0.6) {
        ctx.globalAlpha = (shine - 0.6) * 2.1;
        ctx.strokeStyle = '#fff5d5';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(-0.5, -0.4, rx, ry, 0, Math.PI * 1.2, Math.PI * 1.6);
        ctx.stroke();
      }
      ctx.restore();
    }
    /** Draw links at a fixed arc-length spacing: links travel; they never stretch. */
    function chain(points, clock = 0, offset = 0) {
      const lengths = [0];
      for (let i = 1; i < points.length; i++)
        lengths.push(
          lengths[i - 1] +
            Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
        );
      const total = lengths[lengths.length - 1],
        spacing = 13.2;
      const pair = spacing * 2;
      let phase = ((offset % pair) + pair) % pair;
      if (phase < 1e-8 || pair - phase < 1e-8) phase = 0;
      let section = 1;
      // Keep alternating face/edge links coherent as new links feed through each anchor.
      let index = Math.floor(-phase / spacing);
      for (let d = index * spacing + phase; d < total; d += spacing, index++) {
        if (d < 0) continue;
        while (section < points.length - 1 && lengths[section] < d) section++;
        const a = points[section - 1],
          b = points[section],
          local = (d - lengths[section - 1]) / (lengths[section] - lengths[section - 1] || 1);
        const x = a[0] + (b[0] - a[0]) * local,
          y = a[1] + (b[1] - a[1]) * local;
        if (x < -32 || x > W + 32 || y < -32 || y > H + 32) continue;
        const light = Math.pow(
          0.5 + 0.5 * Math.cos((clock / SCORPION.loop) * TAU - (d / spacing) * 0.23),
          8,
        );
        link(x, y, Math.atan2(b[1] - a[1], b[0] - a[0]), index, light);
      }
    }
    function harpoon(x, y, clock) {
      ctx.save();
      ctx.translate(x, y);
      const steel = ctx.createLinearGradient(0, -17, 0, 17);
      steel.addColorStop(0, '#e6d4a0');
      steel.addColorStop(0.28, '#5d6163');
      steel.addColorStop(0.47, '#d0c8b3');
      steel.addColorStop(0.54, '#4e4b46');
      steel.addColorStop(1, '#141821');
      ctx.fillStyle = steel;
      ctx.strokeStyle = '#14151b';
      ctx.lineWidth = 1.6;
      ctx.shadowColor = '#00000090';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.moveTo(-44, 0);
      ctx.lineTo(-8, -12);
      ctx.lineTo(3, -21);
      ctx.lineTo(0, -5);
      ctx.lineTo(25, -4);
      ctx.lineTo(25, 4);
      ctx.lineTo(0, 5);
      ctx.lineTo(3, 21);
      ctx.lineTo(-8, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = '#f9e4b5';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-40, 0);
      ctx.lineTo(-3, 0);
      ctx.lineTo(21, -2);
      ctx.stroke();
      ctx.strokeStyle = '#80735a';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(29, 0, 7, 5, 0, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i % 2 ? '#b29a6e' : '#262931';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(6 + i * 5, -4);
        ctx.lineTo(9 + i * 5, 4);
        ctx.stroke();
      }
      glow(-8, -3, 15, '#ffb55d', 0.045 + 0.02 * Math.sin(clock));
      ctx.restore();
    }
    function anchor(x, y, angle, light = 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      const g = ctx.createLinearGradient(-12, -12, 12, 12);
      g.addColorStop(0, '#98988d');
      g.addColorStop(0.18, '#55575b');
      g.addColorStop(0.5, '#141820');
      g.addColorStop(1, '#514c40');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#080b12';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-11, -13, 22, 26, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#bab099';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-8, 8);
      ctx.lineTo(-8, -9);
      ctx.lineTo(8, -9);
      ctx.stroke();
      ctx.fillStyle = '#05070b';
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.2, 6, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      if (light > 0) glow(x, y, 20, '#ffc97a', light * 0.24);
    }
    function lockingChain(which, progress, pose) {
      if (progress <= 0) return;
      const direction = which ? -1 : 1;
      const start = [C - direction * 180, Y - 180],
        end = [C + direction * 180, Y + 180];
      const settled = pose.intro ? 1 - smooth(0.85, 1.4, pose.t) : 0;
      const age = pose.t - (which ? SCORPION.timing.lockBEnd : SCORPION.timing.lockAEnd);
      const recoil = age > 0 ? Math.sin(age * 68) * Math.exp(-age * 12) * 14 * settled : 0;
      const idle =
        Math.sin((pose.clock / SCORPION.loop) * TAU + (which ? Math.PI * 0.5 : 0)) * 0.42;
      const slack = (1 - progress) * 31 + recoil + idle;
      const points = [];
      for (let i = 0; i <= 55; i++) {
        const f = (progress * i) / 55;
        points.push([
          start[0] + (end[0] - start[0]) * f + Math.sin(f * Math.PI) * slack * direction,
          start[1] + (end[1] - start[1]) * f + Math.sin(f * Math.PI) * slack * 0.5,
        ]);
      }
      // Sixteen links per four-second loop: continuous movement with preserved link parity.
      const feed = pose.clock * ((13.2 * 16) / SCORPION.loop) * direction;
      chain(points, pose.clock + which * 0.9, feed);
      anchor(start[0], start[1], direction * Math.PI * 0.25);
      if (progress > 0.998)
        anchor(end[0], end[1], direction * Math.PI * 0.25, Math.max(0, 1 - age * 4));
      else {
        const head = points[points.length - 1];
        glow(head[0], head[1], 11, '#edd5a1', 0.12);
      }
    }
    function sparks(start, t, x, y, count = 18) {
      const u = t - start;
      if (u < 0 || u > 0.65) return;
      ctx.save();
      if (u < 0.13) glow(x, y, 44 * (1 - u / 0.13), '#ffe3a3', (1 - u / 0.13) * 0.7);
      for (let i = 0; i < count; i++) {
        const a = random(i + 7) * TAU,
          v = 135 + random(i + 21) * 360;
        const px = x + Math.cos(a) * v * u,
          py = y + Math.sin(a) * v * u + 90 * u * u;
        ctx.globalAlpha = Math.max(0, 1 - u / 0.65) * (0.4 + random(i + 83) * 0.6);
        ctx.strokeStyle = i % 3 ? '#ffc879' : '#fff0c1';
        ctx.lineWidth = i % 4 ? 1.4 : 2.4;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - Math.cos(a) * (5 + u * 20), py - Math.sin(a) * (5 + u * 20));
        ctx.stroke();
      }
      ctx.restore();
    }
    function picture(pose) {
      if (!photo && !options.demo) return;
      ctx.save();
      // Hide the distant portrait outside the central slot, including its shadow.
      if (pose.intro && pose.t < SCORPION.timing.impact) {
        ctx.beginPath();
        ctx.arc(C, Y, R + 1, 0, TAU);
        ctx.clip();
      }
      ctx.translate(pose.x, pose.y);
      ctx.rotate(pose.rotation);
      ctx.shadowColor = '#000000a6';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = '#0c1019';
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.clip();
      if (photo) {
        const scale = Math.max((R * 2) / photo.naturalWidth, (R * 2) / photo.naturalHeight);
        const w = photo.naturalWidth * scale,
          h = photo.naturalHeight * scale;
        ctx.drawImage(photo, -w / 2, -h / 2, w, h);
      } else {
        const g = ctx.createLinearGradient(-R, -R, R, R);
        g.addColorStop(0, '#2d2927');
        g.addColorStop(1, '#111722');
        ctx.fillStyle = g;
        ctx.fillRect(-R, -R, R * 2, R * 2);
        ctx.fillStyle = '#e3ded3';
        ctx.font = '500 170px Segoe UI,sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((options.name || 'A').charAt(0).toUpperCase(), 0, 8);
      }
      ctx.restore();
    }
    function speedLines(pose) {
      const timing = SCORPION.timing;
      if (!pose.intro || pose.t < timing.launch || pose.t > timing.impact + 0.04) return;
      const outbound = pose.t < timing.catch;
      const pulling = pose.t >= timing.pull && pose.t < timing.impact;
      if (!outbound && !pulling) return;
      const head = outbound ? pose.headX : Math.min(C + 140, Math.max(-100, pose.x + R));
      ctx.save();
      for (let i = 0; i < (outbound ? 10 : 24); i++) {
        const direction = outbound ? 1 : -1;
        const length = 120 + random(i + 44) * (outbound ? 300 : 500);
        const x = head + direction * random(i + 28) * 70;
        const y = outbound
          ? pose.headY + (random(i + 58) - 0.5) * 24
          : Y + (random(i + 58) - 0.5) * 300;
        const g = ctx.createLinearGradient(x, y, x + direction * length, y);
        g.addColorStop(0, outbound ? '#efe8d480' : '#cdbb9340');
        g.addColorStop(1, '#cdbb9300');
        ctx.strokeStyle = g;
        ctx.lineWidth = i % 5 ? 1 : 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + direction * length, y);
        ctx.stroke();
      }
      ctx.restore();
    }
    function impact(pose) {
      if (!pose.intro) return;
      const age = pose.t - SCORPION.timing.impact;
      if (age < 0 || age > 0.22) return;
      ctx.save();
      ctx.globalAlpha = 1 - age / 0.22;
      glow(C + R - 4, Y, 110, '#ffc35d', 0.12);
      ctx.strokeStyle = '#fff1cb';
      ctx.lineWidth = 2.2 * (1 - age / 0.22);
      ctx.beginPath();
      ctx.moveTo(C + R + 4, Y - 110 - age * 160);
      ctx.lineTo(C + R + 4, Y + 110 + age * 160);
      ctx.stroke();
      ctx.restore();
    }
    function render(seconds, mode = 'auto') {
      const pose = scorpionPose(seconds, mode);
      if (options.compact)
        ctx.setTransform(
          canvas.width / 600,
          0,
          0,
          canvas.height / 600,
          (-300 * canvas.width) / 600,
          (-84 * canvas.height) / 600,
        );
      else ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
      ctx.clearRect(0, 0, W, H);
      speedLines(pose);
      picture(pose);
      impact(pose);
      // The pulling chain holds the avatar until both diagonal chains have landed.
      if (pose.intro && pose.t >= SCORPION.timing.launch && pose.t < SCORPION.timing.releaseEnd) {
        const points = [];
        const sag =
          pose.t < SCORPION.timing.catch
            ? Math.sin(smooth(SCORPION.timing.launch, SCORPION.timing.catch, pose.t) * Math.PI) * 6
            : 2 +
              Math.sin(pose.t * 83) *
                4 *
                (1 - smooth(SCORPION.timing.releaseStart, SCORPION.timing.releaseEnd, pose.t));
        for (let i = 0; i <= 65; i++) {
          const f = i / 65;
          points.push([
            pose.headX + 36 + (1280 - (pose.headX + 36)) * f,
            pose.headY + (340 - pose.headY) * f + Math.sin(f * Math.PI) * sag,
          ]);
        }
        chain(points, pose.clock, (((pose.headX * 0.7) % 13.2) + 13.2) % 13.2);
        harpoon(pose.headX, pose.headY, pose.clock);
      }
      lockingChain(0, pose.lockA, pose);
      lockingChain(1, pose.lockB, pose);
      if (pose.intro) {
        sparks(SCORPION.timing.impact, pose.t, C + R, Y, 38);
        sparks(SCORPION.timing.lockAEnd, pose.t, C + 180, Y + 180, 48);
        sparks(SCORPION.timing.lockAEnd, pose.t, C - 180, Y - 180, 22);
        sparks(SCORPION.timing.lockBEnd, pose.t, C - 180, Y + 180, 56);
        sparks(SCORPION.timing.lockBEnd, pose.t, C + 180, Y - 180, 26);
        sparks((SCORPION.timing.lockBStart + SCORPION.timing.lockBEnd) / 2, pose.t, C, Y, 36);
      }
    }
    return { render, dispose: () => {} };
  }

  window.ScorpionFrame = { create: createScorpionFrame, pose: scorpionPose, config: SCORPION };
})();
