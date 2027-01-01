type Draw = CanvasRenderingContext2D;
/** Avance d'un pas et se dessine ; renvoie faux quand elle est finie. */
type Particle = (dt: number, ctx: Draw) => boolean;

const TAU = Math.PI * 2;

/** Les étincelles de l'ouverture, sur une toile qui couvre l'écran. Elle s'arrête une fois vide. */
export function createParticles(canvas: HTMLCanvasElement, light: boolean) {
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let particles: Particle[] = [];
  let frame = 0;
  let last = 0;
  const amount = (count: number) => (light ? Math.ceil(count * 0.45) : count);

  function tick(now: number) {
    frame = 0;
    if (!ctx) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const ratio = light ? 1 : Math.min(devicePixelRatio || 1, 1.5);
    const width = Math.round(innerWidth * ratio);
    const height = Math.round(innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    particles = particles.filter((particle) => particle(dt, ctx));
    if (particles.length) frame = requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
  function add(particle: Particle) {
    particles.push(particle);
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  /** Une étincelle : un trait qui ralentit, retombe un peu et s'éteint. */
  function spark(x: number, y: number, angle: number, speed: number, color: string) {
    const life = 0.5 + Math.random() * 1.1;
    const width = 0.8 + Math.random() * 1.9;
    let vx = Math.cos(angle) * speed;
    let vy = Math.sin(angle) * speed;
    let age = 0;
    add((dt, ctx) => {
      age += dt;
      const left = 1 - age / life;
      if (left <= 0) return false;
      const drag = Math.exp(-2.6 * dt);
      vx *= drag;
      vy = vy * drag + 110 * dt;
      x += vx * dt;
      y += vy * dt;
      ctx.globalAlpha = left;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - vx * 0.028, y - vy * 0.028);
      ctx.stroke();
      return true;
    });
  }

  return {
    /** Une gerbe qui part d'un point. */
    burst(x: number, y: number, count: number, color: string, force = 1) {
      if (calm.matches) return;
      for (let i = 0; i < amount(count); i++)
        spark(x, y, Math.random() * TAU, (140 + Math.random() ** 2 * 1100) * force, color);
    },
    /** Une gerbe qui part du bord de la carte, pour ne pas couvrir l'image. */
    edge(box: DOMRect, count: number, color: string, force = 1) {
      if (calm.matches) return;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      for (let i = 0; i < amount(count); i++) {
        const angle = Math.random() * TAU;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const reach = Math.min(
          box.width / 2 / Math.max(0.001, Math.abs(cos)),
          box.height / 2 / Math.max(0.001, Math.abs(sin)),
        );
        const speed = (100 + Math.random() ** 2 * 850) * force;
        spark(x + cos * reach, y + sin * reach, angle, speed, color);
      }
    },
    /** L'étoile du logo qui s'agrandit. */
    star(x: number, y: number, color: string, radius: number, ms: number) {
      if (calm.matches) return;
      let age = 0;
      add((dt, ctx) => {
        age += (dt * 1000) / ms;
        if (age >= 1) return false;
        const reach = radius * (1 - (1 - age) ** 3) * 1.25;
        const waist = reach * 0.16;
        const side = reach * 0.88;
        ctx.globalAlpha = (1 - age) * 0.9;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2 + 22 * (1 - age);
        ctx.beginPath();
        ctx.moveTo(x, y - reach);
        ctx.quadraticCurveTo(x + waist, y - waist, x + side, y);
        ctx.quadraticCurveTo(x + waist, y + waist, x, y + reach);
        ctx.quadraticCurveTo(x - waist, y + waist, x - side, y);
        ctx.quadraticCurveTo(x - waist, y - waist, x, y - reach);
        ctx.closePath();
        ctx.stroke();
        return true;
      });
    },
    embers(count: number, color: string) {
      if (calm.matches) return;
      for (let i = 0; i < amount(count); i++) {
        const x = Math.random() * innerWidth;
        const speed = 50 + Math.random() * 130;
        const sway = Math.random() * 9;
        const size = 0.8 + Math.random() * 1.8;
        const life = 2.5 + Math.random() * 2;
        let age = -Math.random() * 1.8;
        add((dt, ctx) => {
          age += dt;
          if (age < 0) return true;
          const left = 1 - age / life;
          if (left <= 0) return false;
          ctx.globalAlpha = Math.min(1, age * 3) * left;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(
            x + Math.sin(age * 1.7 + sway) * 26,
            innerHeight + 10 - speed * age * 1.9,
            size,
            0,
            TAU,
          );
          ctx.fill();
          return true;
        });
      }
    },
    /** Un trait de lumière part du logo, contourne l'écran et se plante dans sa fente. */
    comet(
      from: readonly [number, number],
      to: readonly [number, number],
      side: number,
      ms: number,
      onland: () => void,
    ) {
      const bendX = (from[0] + to[0]) / 2 + side * innerWidth * 0.2;
      const bendY = Math.min(from[1], to[1]) - innerHeight * 0.34;
      const trail: [number, number][] = [];
      let age = 0;
      let landed = false;
      add((dt, ctx) => {
        age += (dt * 1000) / ms;
        const t = Math.min(1, age) ** 1.7;
        const u = 1 - t;
        if (age < 1) {
          trail.push([
            u * u * from[0] + 2 * u * t * bendX + t * t * to[0],
            u * u * from[1] + 2 * u * t * bendY + t * t * to[1],
          ]);
          if (trail.length > 26) trail.shift();
        } else {
          if (!landed) onland();
          landed = true;
          trail.splice(0, 2);
        }
        for (let i = 1; i < trail.length; i++) {
          const k = i / trail.length;
          ctx.globalAlpha = k * k;
          ctx.beginPath();
          ctx.moveTo(...trail[i - 1]!);
          ctx.lineTo(...trail[i]!);
          ctx.strokeStyle = '#8fb0ff';
          ctx.lineWidth = 15 * k;
          ctx.stroke();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 5 * k;
          ctx.stroke();
        }
        return age < 1 || trail.length > 1;
      });
    },
    destroy() {
      cancelAnimationFrame(frame);
      particles = [];
    },
  };
}
export type Particles = ReturnType<typeof createParticles>;
