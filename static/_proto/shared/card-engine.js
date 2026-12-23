/**
 * Moteur des cartes décrites par des données. Une carte fournit `scene.json` et ses images ; son
 * `cards.js` ne fait que charger ce moteur. Tout le reste est déclaré :
 *
 * - `view` : la fenêtre visible, en pixels de la source ; `period` : la durée de la boucle.
 * - `curves` : des accents nommés `[début, sommet, maintien, fin]`, en secondes dans la boucle.
 * - `background` : l'image du fond et sa parallaxe.
 * - `sprites` : des images partagées par les effets et les intros (planches de feuilles, symbole).
 * - `layers` : les calques dans l'ordre de dessin. Un calque sans `file` est un groupe : il porte
 *   un pivot, une parallaxe et des mouvements que ses enfants (`parent`) héritent. Un mouvement
 *   déplace (`dx`, `dy`), tourne (`angle`) ou étire (`sx`, `sy`) autour du pivot, au rythme d'un
 *   accent (`curve`), d'un signal (`signal`), d'une oscillation (`wave`, vitesse) ou d'une
 *   respiration (`wave` avec `"shape": "breath"`). `sway` fait onduler un tissu bande par bande ;
 *   `mesh` découpe le calque en triangles déformés (ondes, plis vers la pointe, zones douces) pour
 *   une cape, un voile, une aile ou une tête qui tourne sans couture. Une zone `depth` décale chaque
 *   sommet selon une carte de profondeur : un sol en pente suit le pointeur sans se couper.
 * - `signals` : des grandeurs nommées, comme le vent ou un regard, faites d'une base,
 *   d'oscillations `[amplitude, vitesse, phase]`, d'accents pondérés, d'étapes `[début, fin,
 *   poids]` (une transition qui reste acquise) et de flashs `[début, sommet, fin, poids]`.
 * - `skeleton` : des os articulés (origine, parent, mouvements, regard) ; un calque maillé les suit
 *   par `skin` (des poids par os sur une grille), comme dans Spine ou Live2D.
 * - `flow` fait vivre la matière peinte d'un calque (feu, fumée, eau, nuages, bulles) dans le shader ;
 *   `flicker` fait vaciller un calque ; `vfx` le réserve aux effets ; `blend` choisit son mélange.
 * - `clip` : un calque découpé par un contour posé dans le repère d'un autre (un œil dans son
 *   logement). `mirror` retourne toute la carte ; `fill` colore la marge.
 * - Une Relief (niveau 2) ne bouge qu'en parallaxe : mouvements, ondulations et effets sont
 *   réservés aux Vivantes et Mythiques.
 * - `effects` : des effets du catalogue (`EFFECTS`), dessinés avant un calque (`before`), attachés
 *   à un calque dont ils suivent le mouvement (`attach`), ou au premier plan. `place` (`x`, `y`,
 *   `angle` en degrés, `scale`) déplace, tourne et agrandit n'importe quel effet autour du centre de
 *   sa boîte (`effectBounds`) : c'est ce que règle l'atelier. `off` éteint un effet sans l'ôter.
 * - `intro` : une intro du catalogue (`INTROS`), avec ses paramètres.
 *
 * Le lecteur accepte `data-card-time` (boucle figée), `data-card-intro-time` (intro figée),
 * `data-card-joint` (un seul calque animé) et `data-card-effects="off"`.
 * L'atelier utilise `data-card-rig="test"` pour les poses manuelles sans boucle ni effets.
 */
export async function loadCardScene(folder, given) {
  // `given` : une scène déjà en mémoire (l'atelier la modifie pendant que la carte tourne).
  let scene = given;
  if (!scene) {
    const response = await fetch(new URL('scene.json', folder));
    if (!response.ok) throw new Error('Données de scène indisponibles');
    scene = await response.json();
  }
  const image = async (file) => {
    const node = new Image();
    node.src = new URL(file, folder);
    await node.decode();
    return node;
  };
  const files = new Set([scene.background.file]);
  for (const layer of scene.layers) if (layer.file) files.add(layer.file);
  for (const sprite of Object.values(scene.sprites ?? {})) files.add(sprite.file);
  const images = Object.fromEntries(
    await Promise.all([...files].map(async (file) => [file, await image(file)])),
  );
  return (canvas, level) => mount(canvas, level, scene, images);
}

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const ease = (a, b, t) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const pulse = (t, [a, b, c, d]) => ease(a, b, t) * (1 - ease(c, d, t));
const seed = (index) => (index * 0.618033989) % 1;
const rgba = ([r, g, b], alpha) => `rgba(${r}, ${g}, ${b}, ${alpha})`;

/** Le contexte d'une image : horloges, pointeur, accents et réglages de la carte. */
function frameState(scene, elapsed, pointer, intro, isolated, animated) {
  const period = scene.period ?? 7.6;
  const t = ((elapsed % period) + period) % period;
  const curves = {};
  for (const [name, points] of Object.entries(scene.curves ?? {})) curves[name] = pulse(t, points);
  const signals = {};
  for (const [name, def] of Object.entries(scene.signals ?? {})) {
    let value = def.base ?? 0;
    for (const [amplitude, speed, phase = 0] of def.waves ?? []) {
      value += amplitude * Math.sin(elapsed * speed + phase);
    }
    for (const [curve, weight] of Object.entries(def.curves ?? {})) {
      value += weight * (curves[curve] ?? 0);
    }
    for (const [start, end, weight = 1] of def.steps ?? []) value += weight * ease(start, end, t);
    for (const [start, peak, end, weight = 1] of def.pulses ?? []) {
      value += weight * ease(start, peak, t) * (1 - ease(peak, end, t));
    }
    signals[name] = value;
  }
  return { scene, elapsed, t, pointer, intro, isolated, curves, signals, animated };
}

/** La valeur d'un accent ou d'un signal nommé, pour les paramètres des effets. */
const driven = (state, source) =>
  !source ? 0 : (state.curves[source] ?? state.signals[source] ?? 0);

/* ---------- Calques ---------- */

function termAmount(term, layer, state, owner = layer.id) {
  // Isoler un calque actionne aussi toutes ses zones ; `calque:zone` n'en actionne qu'une.
  if (state.isolated)
    return state.isolated === owner || state.isolated === `${owner}:${layer.id}` ? 1 : 0;
  if (term.curve) return state.curves[term.curve] ?? 0;
  if (term.signal) return state.signals[term.signal] ?? 0;
  if (term.shape === 'breath') return (1 - Math.cos(state.elapsed * term.wave)) / 2;
  const phase = term.phase ?? 0;
  // `settle` : l'oscillation part de sa position de repos au lancement de la carte.
  const start = term.shape === 'settle' ? Math.sin(phase) : 0;
  return Math.sin(state.elapsed * term.wave + phase) - start;
}

function layerOffset(layer, state) {
  let dx = 0,
    dy = 0,
    angle = 0,
    sx = 0,
    sy = 0;
  // Une Relief ne bouge qu'avec le pointeur.
  if (state.animated || state.isolated) {
    for (const term of layer.motion ?? []) {
      const amount = termAmount(term, layer, state);
      dx += (term.dx ?? 0) * amount;
      dy += (term.dy ?? 0) * amount;
      angle += (term.angle ?? 0) * amount;
      sx += (term.sx ?? 0) * amount;
      sy += (term.sy ?? 0) * amount;
    }
  }
  const [px, py] = layer.parallax ?? [0, 0];
  return { dx: dx + px * state.pointer.x, dy: dy + py * state.pointer.y, angle, sx, sy };
}

function applyLayer(ctx, layers, layer, state) {
  if (layer.parent) applyLayer(ctx, layers, layers.get(layer.parent), state);
  const { dx, dy, angle, sx, sy } = layerOffset(layer, state);
  const [cx, cy] = layer.pivot ?? [0, 0];
  ctx.translate(cx + dx, cy + dy);
  ctx.rotate(angle);
  if (sx || sy) ctx.scale(1 + sx, 1 + sy);
  ctx.translate(-cx, -cy);
}

/**
 * Un tissu ou une mèche qui flotte : le calque est redessiné par bandes décalées. `axis: "x"`
 * (défaut) découpe des lignes décalées horizontalement, `axis: "y"` des colonnes décalées
 * verticalement (une cape). L'écart vaut zéro au bord attaché et grandit vers le bord libre
 * (`reach` et `free`), ou s'éloigne d'une attache centrale (`around`). Il suit des ondes
 * `[amplitude, vitesse, fréquence]` et une poussée (`push`, un signal ou un accent).
 */
/** Le décalage d'une ondulation à une position, partagé par `sway` et les maillages. */
function swayShift(sway, position, state) {
  const push = (sway.push?.amount ?? 0) * driven(state, sway.push?.signal ?? sway.push?.curve);
  const waves = sway.waves ?? (sway.wave ? [[sway.wave.amp, sway.wave.speed, sway.wave.freq]] : []);
  let reach;
  if (sway.around) {
    const { center, from, before, after } = sway.around;
    reach = ease(from, position < center ? before : after, Math.abs(position - center));
  } else {
    const [from, to] = sway.reach;
    reach = sway.free === 'bottom' ? ease(from, to, position) : 1 - ease(from, to, position);
  }
  let wave = 0;
  for (const [amp, speed, freq] of waves)
    wave += amp * Math.sin(state.elapsed * speed + position * freq);
  return reach * (push + wave);
}

function drawSway(ctx, image, sway, state) {
  const vertical = sway.axis === 'y';
  const [band0, bandSize] = sway.columns;
  const [from0, to0] = sway.rows;
  const step = sway.step ?? 2;
  for (let position = from0; position < to0; position += step) {
    const sample = position + (sway.sampleOffset ?? 0);
    const shift = Math.round(swayShift(sway, sample, state));
    if (vertical)
      ctx.drawImage(
        image,
        position,
        band0,
        step,
        bandSize,
        position,
        band0 + shift,
        step,
        bandSize,
      );
    else
      ctx.drawImage(
        image,
        band0,
        position,
        bandSize,
        step,
        band0 + shift,
        position,
        bandSize,
        step,
      );
  }
}

/**
 * Une zone qui ne flotte pas dans un tissu qui ondule : `hold: [x, y, largeur, hauteur, fondu]`,
 * dans le repère du calque. Dedans, l'onde vaut zéro ; elle revient sur `fondu` pixels autour.
 * Sert à un bras ou une main qui tient un objet rigide, dessinés sur le même calque que la cape.
 */
function holdWeight(hold, x, y) {
  if (!hold) return 1;
  const [hx, hy, hw, hh, feather] = hold;
  const dx = Math.max(hx - x, 0, x - (hx + hw));
  const dy = Math.max(hy - y, 0, y - (hy + hh));
  return ease(0, feather, Math.hypot(dx, dy));
}

/** Le poids d'un point dans une zone : 1 dans le cœur, 0 hors de l'ellipse ou du contour. */
const zoneWeights = new WeakMap();
function zoneWeight(zone, x, y) {
  let cache = zoneWeights.get(zone);
  if (!cache) zoneWeights.set(zone, (cache = new Map()));
  const key = x * 8192 + y;
  let weight = cache.get(key);
  if (weight === undefined) {
    weight = zone.polygon ? polygonWeight(zone, x, y) : ellipseWeight(zone, x, y);
    cache.set(key, weight);
  }
  return weight;
}

function ellipseWeight({ center, radius, core = 0.5 }, x, y) {
  const reach = Math.hypot((x - center[0]) / radius[0], (y - center[1]) / radius[1]);
  return 1 - ease(core, 1, reach);
}

/** Un contour tracé : plein dedans, puis un fondu de `feather` pixels au-dehors. */
function polygonWeight({ polygon, feather = 30 }, x, y) {
  let inside = false;
  let nearest = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const along = clamp01(
      ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1),
    );
    nearest = Math.min(nearest, Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)));
  }
  return inside ? 1 : 1 - ease(0, feather, nearest);
}

/** Les déformations d'un maillage, appliquées à un point de la source. */
/** La profondeur d'un calque (`deform.type === 'depth'`), décodée une fois : un octet par case. */
const depthGrids = new WeakMap();
function depthAt(deform, x, y) {
  let grid = depthGrids.get(deform);
  if (!grid) {
    grid = Uint8Array.from(atob(deform.depth), (char) => char.charCodeAt(0));
    depthGrids.set(deform, grid);
  }
  const [x0, y0, step, cols, rows] = deform.grid;
  const gx = Math.max(0, Math.min(cols - 1.001, (x - x0) / step));
  const gy = Math.max(0, Math.min(rows - 1.001, (y - y0) / step));
  const i = Math.floor(gx),
    j = Math.floor(gy);
  const fx = gx - i,
    fy = gy - j;
  const at = j * cols + i;
  return (
    ((grid[at] * (1 - fx) + grid[at + 1] * fx) * (1 - fy) +
      (grid[at + cols] * (1 - fx) + grid[at + cols + 1] * fx) * fy) /
    255
  );
}

function deformPoint(x, y, deformers, state, layer) {
  let px = x,
    py = y;
  for (const deform of deformers) {
    if (deform.type === 'depth') {
      // Une parallaxe point par point : chaque sommet se décale selon sa profondeur, au-delà de
      // celle du calque (`ref`). Une pente glisse progressivement au lieu de se couper en plans.
      const near = depthAt(deform, x, y) - (deform.ref ?? 0);
      px += near * deform.amount[0] * state.pointer.x;
      py += near * deform.amount[1] * state.pointer.y;
    } else if (deform.type === 'wave') {
      // La même onde qu'un `sway`, mais lissée sur les sommets du maillage.
      const vertical = deform.axis === 'y';
      const position = vertical ? x : y;
      const shift = swayShift(deform, position, state) * holdWeight(deform.hold, x, y);
      if (vertical) py += shift;
      else px += shift;
    } else if (deform.type === 'bend') {
      // Un pli autour d'une attache : la pointe tourne plus que la base.
      const [cx, cy] = deform.pivot;
      const [inner, outer] = deform.falloff;
      let angle = 0;
      for (const term of deform.motion ?? [])
        angle += (term.angle ?? 0) * termAmount(term, layer, state);
      const weight = ease(inner, outer, Math.hypot(px - cx, py - cy));
      const turn = angle * weight;
      const cos = Math.cos(turn),
        sin = Math.sin(turn);
      const dx = px - cx,
        dy = py - cy;
      px = cx + dx * cos - dy * sin;
      py = cy + dx * sin + dy * cos;
    } else if (deform.type === 'zone') {
      // Une partie qui tourne, s'étire ou ondule autour d'une attache, sans quitter sa surface.
      // Le poids se lit au repos : les zones se composent (le torse emporte la tête). `except`
      // protège des contours voisins : une chevelure qui ondule n'entraîne pas le visage.
      let weight = zoneWeight(deform, x, y);
      for (const kept of deform.except ?? []) {
        if (!weight) break;
        weight *= 1 - zoneWeight(kept, x, y);
      }
      if (!weight) continue;
      const [cx, cy] = deform.pivot ?? deform.center;
      const sum = { dx: 0, dy: 0, angle: 0, sx: 0, sy: 0 };
      for (const term of deform.motion ?? []) {
        const amount = termAmount(term, { id: deform.id ?? layer.id }, state, layer.id);
        for (const key in sum) sum[key] += (term[key] ?? 0) * amount;
      }
      if (deform.look && !state.isolated) {
        sum.dx += deform.look[0] * state.pointer.x;
        sum.dy += deform.look[1] * state.pointer.y;
        sum.angle += (deform.look[2] ?? 0) * state.pointer.x;
      }
      const turn = sum.angle * weight;
      const cos = Math.cos(turn),
        sin = Math.sin(turn);
      const dx = (px - cx) * (1 + sum.sx * weight);
      const dy = (py - cy) * (1 + sum.sy * weight);
      px = cx + dx * cos - dy * sin + sum.dx * weight;
      py = cy + dx * sin + dy * cos + sum.dy * weight;
      if (deform.ripple && !state.isolated) {
        const { axis = 'x', amp, speed, freq, phase = 0, push } = deform.ripple;
        const wave = amp * Math.sin(state.elapsed * speed + (axis === 'x' ? y : x) * freq + phase);
        const shift =
          (wave + (push ? push.amount * driven(state, push.signal ?? push.curve) : 0)) * weight;
        if (axis === 'x') px += shift;
        else py += shift;
      }
    }
  }
  return [px, py];
}

/**
 * Les pièces rigides d'un calque maillé (`guards` : un visage, une arme, un casque). Les zones les
 * emportent, mais d'un bloc : leur déformation est remplacée par la rotation et le déplacement qui
 * s'en approchent le plus, avec un fondu de `feather` pixels autour. Les zones `soft` (paupière)
 * s'ajoutent ensuite, à l'intérieur.
 */
function guardMoves(scene, layer, base) {
  return (scene.guards ?? [])
    .filter((guard) => guard.layer === layer.id)
    .map((guard) => {
      const points = guard.polygon;
      const moved = points.map(([x, y]) => base(x, y));
      const middle = (list) =>
        list.reduce(([sx, sy], [x, y]) => [sx + x / list.length, sy + y / list.length], [0, 0]);
      const [cx, cy] = middle(points);
      const [mx, my] = middle(moved);
      let cos = 0;
      let sin = 0;
      points.forEach(([x, y], index) => {
        const [ux, uy] = [x - cx, y - cy];
        const [vx, vy] = [moved[index][0] - mx, moved[index][1] - my];
        cos += ux * vx + uy * vy;
        sin += ux * vy - uy * vx;
      });
      const norm = Math.hypot(cos, sin) || 1;
      cos /= norm;
      sin /= norm;
      return {
        zone: (guard.zone ??= { polygon: points, feather: guard.feather ?? 34 }),
        place: (x, y) => [
          mx + (x - cx) * cos - (y - cy) * sin,
          my + (x - cx) * sin + (y - cy) * cos,
        ],
      };
    });
}

/** La place d'un point d'un calque maillé : zones, pièces rigides, puis zones souples. */
/* ---------- Squelette ---------- */

/**
 * Les os d'une scène (`skeleton.bones`) : chacun a une `origin` (l'articulation), un `tip`
 * facultatif, un `parent`, des mouvements (`motion`, comme un calque : angle, dx, dy, sx, sy) et un
 * regard vers le pointeur (`look: [dx, dy, angle]`). Renvoie la matrice monde de chaque os
 * `[a, b, c, d, e, f]` (x' = a·x + c·y + e).
 */
function bonePose(scene, state) {
  const bones = scene.skeleton?.bones ?? [];
  const byId = new Map(bones.map((bone) => [bone.id, bone]));
  const world = new Map();
  const multiply = (m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const resolve = (bone) => {
    if (world.has(bone.id)) return world.get(bone.id);
    let angle = 0,
      dx = 0,
      dy = 0,
      sx = 0,
      sy = 0;
    if (state.animated || state.isolated) {
      for (const term of bone.motion ?? []) {
        const amount = termAmount(term, { id: bone.id }, state, bone.id);
        angle += (term.angle ?? 0) * amount;
        dx += (term.dx ?? 0) * amount;
        dy += (term.dy ?? 0) * amount;
        sx += (term.sx ?? 0) * amount;
        sy += (term.sy ?? 0) * amount;
      }
      if (bone.look && !state.isolated) {
        dx += bone.look[0] * state.pointer.x;
        dy += bone.look[1] * state.pointer.y;
        angle += (bone.look[2] ?? 0) * state.pointer.x;
      }
    }
    // `pose` : un angle fixe (radians) posé par l'atelier pour éprouver une articulation.
    angle += bone.pose ?? 0;
    const [ox, oy] = bone.origin;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const [kx, ky] = [1 + sx, 1 + sy];
    // Autour de l'articulation : étirer, tourner, puis déplacer.
    const local = [
      cos * kx,
      sin * kx,
      -sin * ky,
      cos * ky,
      ox + dx - (cos * kx * ox - sin * ky * oy),
      oy + dy - (sin * kx * ox + cos * ky * oy),
    ];
    const parent = bone.parent ? byId.get(bone.parent) : null;
    const matrix = parent ? multiply(resolve(parent), local) : local;
    world.set(bone.id, matrix);
    return matrix;
  };
  for (const bone of bones) resolve(bone);
  return world;
}

/** Les poids d'un calque (`skin`), décodés une fois : une grille d'octets par os. */
const skinWeights = new WeakMap();
function skinLattice(skin) {
  let lattice = skinWeights.get(skin);
  if (!lattice) {
    const decode = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
    lattice = skin.weights.map(decode);
    skinWeights.set(skin, lattice);
  }
  return lattice;
}

/**
 * Le skinning d'un calque : chaque point suit ses os selon ses poids (jusqu'à quatre os forts par
 * point), le reste du poids le laisse à sa place. `skin.lattice` est `[x0, y0, pas, colonnes, lignes]`.
 */
function skinPlacer(scene, layer, state) {
  const skin = layer.skin;
  if (!skin) return null;
  const pose = bonePose(scene, state);
  const lattice = skinLattice(skin);
  const matrices = skin.bones.map((id) => pose.get(id));
  const [x0, y0, step, cols, rows] = skin.lattice;
  return (x, y) => {
    const gx = Math.max(0, Math.min(cols - 1.001, (x - x0) / step));
    const gy = Math.max(0, Math.min(rows - 1.001, (y - y0) / step));
    const i = Math.floor(gx),
      j = Math.floor(gy);
    const fx = gx - i,
      fy = gy - j;
    let px = 0,
      py = 0,
      total = 0;
    for (let b = 0; b < lattice.length; b++) {
      const grid = lattice[b];
      const at = j * cols + i;
      const weight =
        ((grid[at] * (1 - fx) + grid[at + 1] * fx) * (1 - fy) +
          (grid[at + cols] * (1 - fx) + grid[at + cols + 1] * fx) * fy) /
        255;
      if (weight < 0.002) continue;
      const m = matrices[b];
      if (!m) continue;
      px += weight * (m[0] * x + m[2] * y + m[4]);
      py += weight * (m[1] * x + m[3] * y + m[5]);
      total += weight;
    }
    // Des poids arrondis peuvent dépasser 1 : on les ramène à 1, sinon le point glisse d'une
    // fraction de ses coordonnées. En dessous de 1, le reste du poids le laisse à sa place.
    if (total >= 1) return [px / total, py / total];
    return [px + (1 - total) * x, py + (1 - total) * y];
  };
}

function meshPlacer(scene, layer, state) {
  const skin = skinPlacer(scene, layer, state);
  if (state.rigOnly) return skin ?? ((x, y) => [x, y]);
  const deform = layer.mesh.deform ?? [];
  const firm = deform.filter((entry) => !entry.soft);
  const soft = deform.filter((entry) => entry.soft);
  // Le squelette d'abord, puis les zones : une zone affine le geste des os.
  const base = (x, y) => {
    const [sx, sy] = skin ? skin(x, y) : [x, y];
    if (!firm.length) return [sx, sy];
    const [zx, zy] = deformPoint(x, y, firm, state, layer);
    return [sx + zx - x, sy + zy - y];
  };
  const guards = guardMoves(scene, layer, base);
  return (x, y) => {
    let [px, py] = base(x, y);
    let total = 0;
    let sx = 0;
    let sy = 0;
    let most = 0;
    for (const { zone, place } of guards) {
      const weight = zoneWeight(zone, x, y);
      if (!weight) continue;
      const [gx, gy] = place(x, y);
      // Une pièce pleine l'emporte largement sur le fondu de sa voisine.
      const share = weight ** 4;
      total += share;
      sx += gx * share;
      sy += gy * share;
      most = Math.max(most, weight);
    }
    if (total) {
      px += (sx / total - px) * most;
      py += (sy / total - py) * most;
    }
    if (soft.length) {
      const [ox, oy] = deformPoint(x, y, soft, state, layer);
      px += ox - x;
      py += oy - y;
    }
    return [px, py];
  };
}

/**
 * Mesure la déformation des calques maillés sur la boucle, pour refuser une carte qui tord sa
 * matière. `strain` est le pire étirement dans une pièce rigide, `stretch` le pire étirement du
 * calque entier (0,5 : une matière étirée ou tassée de moitié), zones `soft` exclues.
 */
export function sceneStrain(scene) {
  const period = scene.period ?? 7.6;
  const results = [];
  for (const layer of scene.layers) {
    if (!layer.mesh) continue;
    const firm = {
      ...layer,
      mesh: { ...layer.mesh, deform: (layer.mesh.deform ?? []).filter((d) => !d.soft) },
    };
    const guards = (scene.guards ?? []).filter((guard) => guard.layer === layer.id);
    const inner = guards.map((guard) => ({ polygon: guard.polygon, feather: 0.01 }));
    const strains = guards.map(() => 0);
    const { filled } = layer.mesh;
    let stretch = 0;
    let at = null;
    const [rx, ry, rw, rh] = layer.mesh.rect;
    const step = Math.max(5, Math.min(rw, rh) / 60);
    for (let k = 0; k < 24; k++) {
      // Deux boucles et demie : les oscillations n'ont pas la période de la scène.
      const elapsed = (k / 24) * period * 2.5;
      const pointer = { x: k % 2 ? 1 : -1, y: k % 3 ? 1 : -1 };
      const place = meshPlacer(scene, firm, frameState(scene, elapsed, pointer, -1, null, true));
      for (let x = rx + 3; x < rx + rw; x += step) {
        for (let y = ry + 3; y < ry + rh; y += step) {
          const [ax, ay] = place(x - 2, y);
          const [bx, by] = place(x + 2, y);
          const [cx, cy] = place(x, y - 2);
          const [dx, dy] = place(x, y + 2);
          const [p, r] = [(bx - ax) / 4, (by - ay) / 4];
          const [q, s] = [(dx - cx) / 4, (dy - cy) / 4];
          const sum = (p * p + q * q + r * r + s * s) / 2;
          const root = Math.sqrt(Math.max(0, sum * sum - (p * s - q * r) ** 2));
          const row =
            filled?.[Math.min(filled.length - 1, Math.floor(((y - ry) / rh) * filled.length))];
          if (
            row &&
            row[Math.min(row.length - 1, Math.floor(((x - rx) / rw) * row.length))] === '0'
          )
            continue;
          const strain = Math.max(
            Math.abs(Math.sqrt(sum + root) - 1),
            Math.abs(Math.sqrt(Math.max(0, sum - root)) - 1),
          );
          if (strain > stretch) {
            stretch = strain;
            at = [Math.round(x), Math.round(y), Number(elapsed.toFixed(1))];
          }
          inner.forEach((zone, index) => {
            if (polygonWeight(zone, x, y) === 1) strains[index] = Math.max(strains[index], strain);
          });
        }
      }
    }
    results.push({
      layer: layer.id,
      stretch,
      at,
      guards: guards.map((guard, index) => ({ id: guard.id, strain: strains[index] })),
    });
  }
  return results;
}

/** Les cases d'un maillage qui portent des pixels : les autres ne sont jamais dessinées. */
const meshCells = new WeakMap();
function filledCells(image, mesh, columns, bands) {
  let cells = meshCells.get(mesh);
  if (cells) return cells;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  const filled = (x0, y0, x1, y1) => {
    const right = Math.min(image.width, Math.ceil(x1) + 1);
    const bottom = Math.min(image.height, Math.ceil(y1) + 1);
    for (let y = Math.max(0, Math.floor(y0) - 1); y < bottom; y++) {
      for (let x = Math.max(0, Math.floor(x0) - 1); x < right; x++) {
        if (data[(y * image.width + x) * 4 + 3]) return true;
      }
    }
    return false;
  };
  cells = bands
    .slice(1)
    .map((y, j) => columns.slice(1).map((x, i) => filled(columns[i], bands[j], x, y)));
  meshCells.set(mesh, cells);
  return cells;
}

/**
 * Dessine un calque à travers un maillage déformé : chaque triangle de la grille reçoit la
 * transformation affine qui l'envoie de sa place d'origine à sa place déformée. Les triangles
 * sont légèrement agrandis pour qu'aucune fente n'apparaisse entre eux.
 */
/**
 * Le rendu des maillages : un seul contexte WebGL pour toute la page, partagé par toutes les cartes
 * (un navigateur n'en autorise qu'une quinzaine). Chaque calque y est déformé, puis recopié dans le
 * canvas 2D de sa carte. Les triangles s'ajustent exactement : aucune couture, même sur un calque
 * translucide. Sans WebGL, le dessin 2D par triangles prend le relais.
 */
let meshStage;
const STAGE_VERTEX = `#version 300 es
  in vec2 place, source;
  uniform vec3 rowX, rowY;
  uniform vec2 board, size, origin;
  out vec2 uv, spot;
  void main() {
    uv = source / size;
    spot = source + origin;
    vec3 point = vec3(place, 1.0);
    vec2 pixel = vec2(dot(rowX, point), dot(rowY, point));
    gl_Position = vec4(pixel.x / board.x * 2.0 - 1.0, 1.0 - pixel.y / board.y * 2.0, 0.0, 1.0);
  }`;
const STAGE_FRAGMENT = `#version 300 es
  precision highp float;
  in vec2 uv, spot;
  uniform sampler2D picture;
  uniform vec2 size;
  uniform int mode;
  uniform float time;
  uniform vec4 flow, flow2, swirl, box, tune;
  uniform vec3 colorA, colorB, colorC;
  out vec4 color;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0.0, weight = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += weight * noise(p);
      p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
      weight *= 0.5;
    }
    return sum / 0.9375;
  }

  // La matière peinte ondule : le bruit voyage avec le courant, les bords restent nets.
  vec4 warped() {
    vec2 q = (spot - flow.xy * time) * flow.w;
    vec2 n = vec2(fbm(q), fbm(q + vec2(37.2, 17.9))) - 0.5;
    n += 0.5 * (vec2(fbm(q * 2.3 + 11.0), fbm(q * 2.3 + 53.0)) - 0.5);
    return texture(picture, uv + n * 2.0 * flow.z / size);
  }
  // La matière peinte s'écoule : deux copies entraînées, l'une prend le relais de l'autre.
  vec4 advected() {
    vec2 around = spot - swirl.xy;
    float reach = swirl.z > 0.0 ? 1.0 - smoothstep(0.35, 1.0, length(around) / swirl.z) : 0.0;
    vec2 course = flow.xy + swirl.w * reach * vec2(-around.y, around.x);
    vec2 q = spot * flow.w;
    vec2 curl = vec2(noise(q + vec2(0.0, time * 0.22)), noise(q + vec2(41.0, -time * 0.19))) - 0.5;
    float lag = noise(spot * flow.w * 0.7 + 9.0);
    float a = fract(time * flow2.x + lag), b = fract(a + 0.5);
    vec2 path = course / flow2.x + curl * 2.0 * flow.z;
    vec4 first = texture(picture, uv - path * (a - 0.5) / size);
    vec4 second = texture(picture, uv - path * (b - 0.5) / size);
    return mix(first, second, smoothstep(0.0, 1.0, abs(2.0 * a - 1.0)));
  }

  vec3 ramp(float heat) {
    vec3 tone = mix(colorA, colorB, smoothstep(0.15, 0.5, heat));
    return mix(tone, colorC, smoothstep(0.5, 0.92, heat));
  }

  vec4 field() {
    vec2 u = (spot - box.xy) / box.zw;
    vec2 side = abs(u * 2.0 - 1.0);
    if (mode == 10) {
      // Brouillard, fumée, neige soufflée : des volutes qui glissent et se déforment.
      float mask = 1.0 - smoothstep(0.35, 1.0, length(side));
      vec2 q = (spot - flow.xy * time) * flow.w;
      vec2 bend = vec2(fbm(q * 0.6 + time * 0.07), fbm(q * 0.6 + 19.0 - time * 0.06));
      float cloud = fbm(q + 1.9 * bend);
      float a = mask * smoothstep(tune.x, tune.y, cloud) * tune.z;
      return vec4(mix(colorA, colorB, cloud) * a, a);
    }
    float up = 1.0 - u.y;
    if (mode == 11) {
      // Feu : des langues qui montent, se creusent et se détachent.
      vec2 q = vec2(spot.x, spot.y * 0.72) * flow.w;
      q.y += time * flow.y * flow.w * 0.72;
      q.x += (fbm(q * 0.5) - 0.5) * 1.6 - flow.x * up * 0.02;
      float n = fbm(q + vec2(fbm(q * 1.7 + time * 0.3), 0.0) * 0.9);
      float edge = 1.0 - smoothstep(0.45, 1.0, side.x + (n - 0.5) * 0.35);
      float heat = (1.12 - up * 1.3) * edge + (n - 0.5) * (0.55 + up * 1.25);
      heat *= smoothstep(0.0, 0.08, u.y) * edge;
      float a = smoothstep(0.12, 0.42, heat) * tune.z;
      if (tune.w > 0.5) {
        a = smoothstep(0.30, 0.33, heat) * tune.z;
        heat = heat > 0.56 ? 1.0 : 0.35;
      }
      return vec4(ramp(clamp(heat, 0.0, 1.0)) * a, a);
    }
    if (mode == 12) {
      // Une petite flamme : goutte étroite qui se couche et vacille.
      float sway = (noise(vec2(time * 2.3, 3.0)) - 0.5) * 0.7 + (noise(vec2(time * 6.1, 8.0)) - 0.5) * 0.3;
      float tall = 0.86 + 0.14 * noise(vec2(time * 4.7, 1.0));
      float v = up / tall;
      float x = (u.x - 0.5) * 2.0 - sway * v * v * 0.8;
      x += (noise(vec2(v * 4.0 - time * 5.0, 2.0)) - 0.5) * 0.35 * v;
      float width = 0.42 * pow(max(v, 0.0) + 0.02, 0.45) * pow(max(1.0 - v, 0.0), 0.75) * 1.6;
      float body = 1.0 - smoothstep(width * 0.45, width + 0.02, abs(x));
      body *= step(0.0, v) * step(v, 1.0);
      float heat = body * (1.05 - v * 0.55);
      float a = smoothstep(0.02, 0.5, body) * tune.z;
      return vec4(ramp(clamp(heat, 0.0, 1.0)) * a, a);
    }
    // Panache : une fumée qui naît étroite, s'élargit et se disperse.
    float spread = mix(0.18, 1.0, pow(up, 0.75));
    float lean = flow.x * up * up * 0.01;
    float across = abs((u.x - 0.5) * 2.0 - lean) / spread;
    vec2 q = spot * flow.w;
    q.y += time * flow.y * flow.w;
    float puff = fbm(q + 1.8 * vec2(fbm(q * 0.7 + 5.0), fbm(q * 0.7 - time * 0.1)));
    float mask = (1.0 - smoothstep(0.35, 1.0, across + (puff - 0.5) * 0.5));
    mask *= smoothstep(0.0, 0.12, up) * (1.0 - smoothstep(0.45, 1.0, up));
    float a = mask * smoothstep(tune.x, tune.y, puff) * tune.z;
    return vec4(mix(colorA, colorB, puff) * a, a);
  }

  void main() {
    if (mode >= 10) color = field();
    else {
      color = mode == 1 ? warped() : mode == 2 ? advected() : texture(picture, uv);
      if (flow2.y > 0.0) {
        // Une lueur qui court dans la matière.
        float beat = fbm(spot * flow2.z - flow.xy * time * flow2.z - vec2(0.0, time * 0.4));
        color *= clamp(1.0 + flow2.y * (beat - 0.5) * 2.4, 0.0, 2.0);
      }
    }
  }`;
function openMeshStage() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
  });
  if (!gl) return null;
  const shader = (type, code) => {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, code);
    gl.compileShader(handle);
    return handle;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, STAGE_VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, STAGE_FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Moteur de cartes', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.disable(gl.BLEND);
  const attribute = (name) => {
    const location = gl.getAttribLocation(program, name);
    const buffer = gl.createBuffer();
    gl.enableVertexAttribArray(location);
    return { location, buffer };
  };
  const names =
    'rowX rowY board size origin mode time flow flow2 swirl box tune colorA colorB colorC'.split(
      ' ',
    );
  return {
    canvas,
    gl,
    place: attribute('place'),
    source: attribute('source'),
    uniform: Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])),
    textures: new WeakMap(),
  };
}

/** La zone de l'écran couverte par des points, agrandie d'un pixel et bornée au canvas. */
function screenBox(matrix, points, width, height) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    const x = matrix.a * points[i] + matrix.c * points[i + 1] + matrix.e;
    const y = matrix.b * points[i] + matrix.d * points[i + 1] + matrix.f;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  left = Math.max(0, Math.floor(left) - 1);
  top = Math.max(0, Math.floor(top) - 1);
  return [
    left,
    top,
    Math.min(width, Math.ceil(right) + 1) - left,
    Math.min(height, Math.ceil(bottom) + 1) - top,
  ];
}

/**
 * Dessine les triangles `(sources → places)` avec le shader commun, puis les copie dans la carte.
 * Sans `image`, c'est un champ calculé (brouillard, feu…), rendu à résolution réduite (`detail`).
 * Renvoie `false` si WebGL n'est pas disponible.
 */
function drawTriangles(target, image, sources, places, options = {}) {
  if (meshStage === undefined || meshStage?.gl.isContextLost()) meshStage = openMeshStage();
  if (!meshStage) return false;
  const { canvas, gl, place, source, uniform, textures } = meshStage;
  const { width, height } = target.canvas;
  const matrix = target.getTransform();
  const [left, top, wide, tall] = screenBox(matrix, places, width, height);
  if (wide <= 0 || tall <= 0) return true;
  const detail = options.detail ?? 1;
  const [bw, bh] = [Math.ceil(wide * detail), Math.ceil(tall * detail)];
  if (canvas.width < bw || canvas.height < bh) {
    canvas.width = Math.max(canvas.width, bw);
    canvas.height = Math.max(canvas.height, bh);
  }
  if (image) {
    let texture = textures.get(image);
    if (texture) gl.bindTexture(gl.TEXTURE_2D, texture);
    else {
      texture = gl.createTexture();
      textures.set(image, texture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
  }
  gl.viewport(0, canvas.height - bh, bw, bh);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform3f(uniform.rowX, matrix.a * detail, matrix.c * detail, (matrix.e - left) * detail);
  gl.uniform3f(uniform.rowY, matrix.b * detail, matrix.d * detail, (matrix.f - top) * detail);
  gl.uniform2f(uniform.board, bw, bh);
  gl.uniform2f(uniform.size, image?.width ?? 1, image?.height ?? 1);
  gl.uniform2f(uniform.origin, ...(options.origin ?? [0, 0]));
  gl.uniform1i(uniform.mode, options.mode ?? 0);
  gl.uniform1f(uniform.time, options.time ?? 0);
  for (const name of ['flow', 'flow2', 'swirl', 'box', 'tune'])
    gl.uniform4f(uniform[name], ...(options[name] ?? [0, 0, 0, 0]));
  for (const name of ['colorA', 'colorB', 'colorC'])
    gl.uniform3f(uniform[name], ...(options[name] ?? [255, 255, 255]).map((value) => value / 255));
  for (const [attribute, data] of [
    [place, places],
    [source, sources],
  ]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, attribute.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(attribute.location, 2, gl.FLOAT, false, 0, 0);
  }
  gl.drawArrays(gl.TRIANGLES, 0, sources.length / 2);
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.drawImage(canvas, 0, 0, bw, bh, left, top, wide, tall);
  target.restore();
  return true;
}

const quad = (x, y, w, h) => [x, y, x + w, y, x, y + h, x + w, y, x + w, y + h, x, y + h];

/**
 * La matière peinte qui vit (`layer.flow`). `"type": "warp"` fait onduler les formes sans les
 * flouter (flamme dessinée, eau, tissu de lumière) ; `"advect"` les entraîne sans fin (fumée, nuages,
 * bulles, portail avec `swirl`). `velocity` en pixels par seconde, `amp` la turbulence en pixels,
 * `scale` la taille des tourbillons, `rate` les relais par seconde, `pulse` la lueur qui y court.
 */
function flowOptions(layer, state, origin) {
  const {
    type,
    velocity = [0, 0],
    amp = 6,
    scale = 60,
    rate = 0.35,
    pulse = 0,
    beat = 70,
    swirl,
  } = layer.flow;
  const boost = 1 + (layer.flow.boost?.amount ?? 0) * driven(state, layer.flow.boost?.curve);
  return {
    mode: type === 'warp' ? 1 : type === 'advect' ? 2 : 0,
    time: state.elapsed,
    origin,
    flow: [...velocity, amp * boost, 1 / scale],
    flow2: [rate, pulse * boost, 1 / beat, 0],
    swirl: swirl ? [...swirl.center, swirl.radius, swirl.turn] : [0, 0, 0, 0],
  };
}

function drawFlow(ctx, image, layer, state) {
  const origin = layer.origin ?? [0, 0];
  return drawTriangles(
    ctx,
    image,
    quad(0, 0, image.width, image.height),
    quad(...origin, image.width, image.height),
    flowOptions(layer, state, origin),
  );
}

/** Un champ calculé sur un rectangle : `fog` (10), `fire` (11), `flame` (12), `plume` (13). */
function drawField(ctx, fx, state, mode, defaults = {}) {
  const o = { ...defaults, ...fx };
  const alpha = (o.alpha ?? 0.6) * (1 + (o.boost?.amount ?? 0) * driven(state, o.boost?.curve));
  if (alpha <= 0) return;
  const corners = quad(...o.rect);
  drawTriangles(ctx, null, corners, corners, {
    mode,
    time: state.elapsed + (o.phase ?? 0),
    detail: o.detail ?? 0.5,
    box: o.rect,
    flow: [...(o.velocity ?? [0, 60]), 0, 1 / (o.scale ?? 60)],
    tune: [o.low ?? 0.4, o.high ?? 0.8, alpha, o.cel ? 1 : 0],
    colorA: o.colors[0],
    colorB: o.colors[1] ?? o.colors[0],
    colorC: o.colors[2] ?? o.colors[1] ?? o.colors[0],
  });
}

function drawMesh(ctx, image, mesh, state, layer) {
  const [rx, ry, rw, rh] = mesh.rect;
  const [gridCols, gridRows] = mesh.grid ?? [16, 10];
  // `xs` et `ys` ajoutent des lignes là où la matière doit plier finement (un œil, un cou).
  const lines = (start, length, count, extra = []) =>
    [...Array.from({ length: count + 1 }, (_, i) => start + (length * i) / count), ...extra].sort(
      (a, b) => a - b,
    );
  const columns = lines(rx, rw, gridCols, mesh.xs);
  const bands = lines(ry, rh, gridRows, mesh.ys);
  const cols = columns.length - 1;
  const rows = bands.length - 1;
  const source = [];
  const placed = [];
  const place = meshPlacer(state.scene, layer, state);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const x = columns[i];
      const y = bands[j];
      source.push([x, y]);
      placed.push(place(x, y));
    }
  }
  const at = (i, j) => j * (cols + 1) + i;
  const cells = filledCells(image, mesh, columns, bands);
  const corners = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!cells[j][i]) continue;
      const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
      corners.push(a, b, c, b, d, c);
    }
  }
  const flat = (points) => corners.flatMap((index) => points[index]);
  const live = layer.flow && state.animated && state.vfx ? flowOptions(layer, state, [0, 0]) : {};
  if (drawTriangles(ctx, image, flat(source), flat(placed), live)) return;
  for (let k = 0; k < corners.length; k += 3) {
    const [a, b, c] = corners.slice(k, k + 3);
    drawTriangle(ctx, image, source[a], source[b], source[c], placed[a], placed[b], placed[c]);
  }
}

function drawTriangle(ctx, image, s0, s1, s2, d0, d1, d2) {
  const [x0, y0] = s0,
    [x1, y1] = s1,
    [x2, y2] = s2;
  const [u0, v0] = d0,
    [u1, v1] = d1,
    [u2, v2] = d2;
  const delta = x0 * y1 + y0 * x2 + x1 * y2 - y1 * x2 - y0 * x1 - x0 * y2;
  if (!delta) return;
  const a = (u0 * y1 + y0 * u2 + u1 * y2 - y1 * u2 - y0 * u1 - u0 * y2) / delta;
  const b = (x0 * u1 + u0 * x2 + x1 * u2 - u1 * x2 - u0 * x1 - x0 * u2) / delta;
  const c =
    (x0 * y1 * u2 + y0 * u1 * x2 + u0 * x1 * y2 - u0 * y1 * x2 - y0 * x1 * u2 - x0 * u1 * y2) /
    delta;
  const d = (v0 * y1 + y0 * v2 + v1 * y2 - y1 * v2 - y0 * v1 - v0 * y2) / delta;
  const e = (x0 * v1 + v0 * x2 + x1 * v2 - v1 * x2 - v0 * x1 - x0 * v2) / delta;
  const f =
    (x0 * y1 * v2 + y0 * v1 * x2 + v0 * x1 * y2 - v0 * y1 * x2 - y0 * x1 * v2 - x0 * v1 * y2) /
    delta;
  // Agrandi autour du centre de son cercle inscrit : chaque bord recule d'autant, même sur un
  // triangle très fin, et les voisins se recouvrent sans strie.
  const e0 = Math.hypot(u1 - u2, v1 - v2),
    e1 = Math.hypot(u0 - u2, v0 - v2),
    e2 = Math.hypot(u0 - u1, v0 - v1);
  const around = e0 + e1 + e2 || 1;
  const mx = (e0 * u0 + e1 * u1 + e2 * u2) / around,
    my = (e0 * v0 + e1 * v1 + e2 * v2) / around;
  const inner = Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)) / around;
  const factor = 1 + 0.8 / Math.max(inner, 0.4);
  const grow = ([u, v]) => [mx + (u - mx) * factor, my + (v - my) * factor];
  const [g0, g1, g2] = [grow(d0), grow(d1), grow(d2)];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...g0);
  ctx.lineTo(...g1);
  ctx.lineTo(...g2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, d, b, e, c, f);
  const left = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 2);
  const top = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 2);
  const right = Math.min(image.width, Math.ceil(Math.max(x0, x1, x2)) + 2);
  const bottom = Math.min(image.height, Math.ceil(Math.max(y0, y1, y2)) + 2);
  if (right > left && bottom > top) {
    ctx.drawImage(
      image,
      left,
      top,
      right - left,
      bottom - top,
      left,
      top,
      right - left,
      bottom - top,
    );
  }
  ctx.restore();
}

/* ---------- Effets ---------- */

/** Des images fabriquées une fois : lueur douce, bulle, bouffée de fumée. */
const spriteCache = new Map();
function sprite(key, size, paint) {
  let made = spriteCache.get(key);
  if (!made) {
    made = document.createElement('canvas');
    made.width = made.height = size;
    paint(made.getContext('2d'), size);
    spriteCache.set(key, made);
  }
  return made;
}
const softSprite = (color) =>
  sprite(`soft-${color}`, 64, (g) => {
    const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, rgba(color, 1));
    glow.addColorStop(0.25, rgba(color, 0.62));
    glow.addColorStop(0.6, rgba(color, 0.14));
    glow.addColorStop(1, rgba(color, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, 64, 64);
  });
const bubbleSprite = (color) =>
  sprite(`bubble-${color}`, 96, (g) => {
    const body = g.createRadialGradient(48, 48, 10, 48, 48, 45);
    body.addColorStop(0, rgba(color, 0.02));
    body.addColorStop(0.62, rgba(color, 0.1));
    body.addColorStop(0.88, rgba(color, 0.55));
    body.addColorStop(0.97, 'rgba(255, 255, 255, 0.75)');
    body.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = body;
    g.fillRect(0, 0, 96, 96);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(48, 48, 34, Math.PI * 1.08, Math.PI * 1.46);
    g.stroke();
    g.strokeStyle = rgba(color, 0.75);
    g.lineWidth = 4;
    g.beginPath();
    g.arc(48, 48, 36, Math.PI * 0.15, Math.PI * 0.42);
    g.stroke();
    const spark = g.createRadialGradient(33, 30, 0, 33, 30, 9);
    spark.addColorStop(0, 'rgba(255, 255, 255, 1)');
    spark.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = spark;
    g.fillRect(22, 20, 22, 22);
  });
const puffSprite = (color, variant) =>
  sprite(`puff-${color}-${variant}`, 128, (g) => {
    // Des lobes superposés, puis creusés : une volute plutôt qu'un disque.
    for (let i = 0; i < 26; i++) {
      const angle = seed(i + variant * 31) * Math.PI * 2;
      const away = 34 * Math.sqrt(seed(i * 3 + variant * 17 + 5));
      const size = 12 + 20 * seed(i * 7 + variant * 11 + 2);
      const [x, y] = [64 + Math.cos(angle) * away, 64 + Math.sin(angle) * away];
      const lobe = g.createRadialGradient(x, y, 0, x, y, size);
      lobe.addColorStop(0, rgba(color, 0.2));
      lobe.addColorStop(1, rgba(color, 0));
      g.fillStyle = lobe;
      g.fillRect(x - size, y - size, size * 2, size * 2);
    }
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9; i++) {
      const angle = seed(i + variant * 53 + 9) * Math.PI * 2;
      const away = 20 + 34 * seed(i * 5 + variant * 23 + 1);
      const size = 9 + 12 * seed(i + variant * 7 + 4);
      const [x, y] = [64 + Math.cos(angle) * away, 64 + Math.sin(angle) * away];
      const hole = g.createRadialGradient(x, y, 0, x, y, size);
      hole.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
      hole.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = hole;
      g.fillRect(x - size, y - size, size * 2, size * 2);
    }
  });
/** Un hasard stable par particule, sans motif visible. */
const rand = (index, salt = 0) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
const mixColor = (a, b, k) => a.map((value, i) => Math.round(value + (b[i] - value) * k));

/** La parallaxe du fond, pour les effets peints dans le décor. */
const backgroundShift = (scene, pointer, elapsed = 0, animated = false) => {
  const [px, py] = scene.background.parallax ?? [0, 0];
  let drift = 0;
  if (animated) {
    for (const [amplitude, speed] of scene.background.drift ?? [])
      drift += amplitude * Math.sin(elapsed * speed);
  }
  return [px * pointer.x + drift, py * pointer.y];
};

const EFFECTS = {
  /** Une nappe de lumière douce, qui respire et glisse avec un accent. */
  mist(ctx, fx, state) {
    const [x0, y0] = fx.center;
    const cx = x0 + (fx.drift?.dx ?? 0) * driven(state, fx.drift?.curve);
    const radius = fx.radius ?? 520;
    let alpha = fx.alpha ?? 0.12;
    for (const [amplitude, speed] of fx.waves ?? [[0.06, 0.9]]) {
      alpha += amplitude * Math.sin(state.elapsed * speed);
    }
    if (fx.boost) alpha += fx.boost.amount * driven(state, fx.boost.curve);
    const glow = ctx.createRadialGradient(cx, y0, fx.inner ?? radius * 0.05, cx, y0, radius);
    glow.addColorStop(0, rgba(fx.color, alpha));
    glow.addColorStop(1, rgba(fx.edge ?? fx.color, 0));
    ctx.fillStyle = glow;
    const [rx, ry, rw, rh] = fx.rect ?? [
      cx - radius * 1.02,
      y0 - radius * 0.75,
      radius * 2.04,
      radius * 1.4,
    ];
    ctx.fillRect(rx, ry, rw, rh);
  },

  /** Des flammes floues qui montent de foyers et se couchent avec le vent. */
  flames(ctx, fx, state) {
    const roots = fx.roots;
    const wind = driven(state, fx.wind);
    const [px0] = fx.parallax ?? [0, 0];
    const tall = fx.height ?? 145;
    ctx.filter = `blur(${fx.blur ?? 3}px)`;
    for (let index = 0; index < roots.length * 2; index++) {
      const age = (state.elapsed * (0.58 + (index % 4) * 0.14) + index * 0.618) % 1;
      const opacity = Math.sin(Math.PI * age) ** 2;
      const height = tall * (0.55 + 0.72 * age) * (0.78 + (index % 4) * 0.14);
      const width = (18 + (index % 4) * 7) * (1 - 0.54 * age);
      const px =
        roots[index % roots.length] + (index < roots.length ? -11 : 11) + px0 * state.pointer.x;
      const py = fx.y - 25 * age;
      const drift = wind * height * 0.35 + 10 * Math.sin(state.elapsed * 6 + index);
      const flame = ctx.createLinearGradient(px, py, px + drift, py - height);
      flame.addColorStop(0, `rgba(255, 173, 57, ${opacity * 0.04})`);
      flame.addColorStop(0.27, `rgba(255, 216, 108, ${opacity * 0.62})`);
      flame.addColorStop(0.66, `rgba(255, 105, 21, ${opacity * 0.4})`);
      flame.addColorStop(1, 'rgba(255, 65, 9, 0)');
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(px - width, py);
      ctx.bezierCurveTo(
        px - width * 1.1,
        py - height * 0.42,
        px + drift * 0.8,
        py - height * 0.57,
        px + drift,
        py - height,
      );
      ctx.bezierCurveTo(
        px + drift + width * 0.48,
        py - height * 0.55,
        px + width * 1.25,
        py - height * 0.34,
        px + width,
        py,
      );
      ctx.fill();
    }
  },

  /** Des braises qui montent en dérivant, plus loin pendant un accent. */
  embers(ctx, fx, state) {
    const depth = fx.depth ?? 6;
    const advance = driven(state, fx.advance);
    const [x0, spread] = fx.span ?? [480, 1030];
    for (let index = 0; index < (fx.count ?? 33); index++) {
      const age = (state.elapsed * (0.1 + (index % 6) * 0.022) + index * 0.618) % 1;
      const px =
        x0 +
        ((index * 137) % spread) +
        age * (220 + advance * 85) +
        23 * Math.sin(age * 6 + index) +
        depth * state.pointer.x;
      const py = fx.y - age * (455 + (index % 5) * 23) + depth * state.pointer.y * 0.3;
      const alpha = Math.sin(age * Math.PI) ** 2 * (0.3 + (index % 4) * 0.11);
      ctx.fillStyle = `rgba(255, ${137 + (index % 5) * 21}, 64, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(px, py, 1.4 + (index % 4) * 0.85, 0.8 + depth * 0.02, -0.57, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  /** Des étincelles de feu qui jaillissent des foyers et partent avec le vent. */
  cinders(ctx, fx, state) {
    const sources = fx.sources;
    const wind = driven(state, fx.wind);
    const [px0, py0] = fx.parallax ?? [0, 0];
    ctx.lineCap = 'round';
    for (let index = 0; index < (fx.count ?? 38); index++) {
      const offset = (index * 0.61803398875) % 1;
      const age = (state.elapsed * (0.26 + (index % 7) * 0.047) + offset) % 1;
      const height = 112 + ((index * 89) % 345);
      const drift = 72 + wind * 118 + (index % 5) * 16;
      const px =
        sources[index % sources.length] +
        (offset - 0.5) * 61 +
        age * (0.4 + age * 0.6) * drift +
        px0 * state.pointer.x;
      const py = fx.y - height * age * (1.24 - age * 0.24) + py0 * state.pointer.y;
      const opacity = ease(0.0, 0.13, age) * (1 - ease(0.48, 1, age));
      const flicker = 0.71 + 0.29 * Math.sin(state.elapsed * (6 + (index % 4)) + index * 2.1);
      const radius = (0.9 + (index % 6) * 0.39) * (1 - 0.44 * age) * (fx.size ?? 1);
      const light = opacity * flicker;
      ctx.strokeStyle = `rgba(255, ${115 + (index % 4) * 22}, 31, ${light * 0.5})`;
      ctx.lineWidth = radius * 2.6;
      ctx.beginPath();
      ctx.moveTo(px - radius * 2.7, py + radius * 4.1);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, ${178 + (index % 4) * 19}, 90, ${light})`;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
      // `core` : un cœur presque blanc, lisible même sur un fond rouge ou orange
      if (fx.core) {
        ctx.fillStyle = `rgba(255, 244, 205, ${light * fx.core})`;
        ctx.beginPath();
        ctx.arc(px, py, radius * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  },

  /** Des faisceaux de lumière qui partent du haut, oscillent et s'élargissent vers le bas. */
  rays(ctx, fx, state) {
    const boost = fx.boost ? (state.curves[fx.boost.curve] ?? 0) * fx.boost.amount : 0;
    const length = fx.length ?? 720;
    for (let i = 0; i < (fx.count ?? 5); i++) {
      const source =
        fx.from + i * (fx.step ?? 111) + 16 * Math.sin(state.elapsed * 0.43 + i * 0.48);
      const tip = source + (fx.lean ?? -420) + Math.sin(state.elapsed * 0.54 + i * 0.87) * 37;
      const strength = 0.68 + 0.23 * Math.sin(state.elapsed * 0.79 + i * 1.17) + boost;
      for (const [width, opacity] of [
        [1.65, 0.08],
        [1, 0.15],
        [0.43, 0.17],
      ]) {
        const ray = ctx.createLinearGradient(source, 0, tip, length);
        ray.addColorStop(0, rgba(fx.color, strength * opacity));
        ray.addColorStop(0.36, rgba(fx.color, strength * opacity * 0.78));
        ray.addColorStop(1, rgba(fx.color, 0));
        ctx.fillStyle = ray;
        ctx.beginPath();
        ctx.moveTo(source - 11 * width, 0);
        ctx.lineTo(source + 11 * width, 0);
        ctx.lineTo(tip + 55 * width, length);
        ctx.lineTo(tip - 55 * width, length);
        ctx.fill();
      }
    }
  },

  /** Des feuilles (une planche d'images carrées) portées par le vent, à une profondeur donnée. */
  leaves(ctx, fx, state, images) {
    const sheet = state.scene.sprites[fx.sprite];
    const image = images[sheet.file];
    const frames = sheet.frames ?? 1;
    const depth = fx.depth ?? 1;
    const gust = fx.gust ? (state.curves[fx.gust] ?? 0) : 0;
    const [x0, y0, width, height] = fx.area ?? [-90, 90, 2180, 735];
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < (fx.count ?? 19); i++) {
      const index = i + depth * 29;
      const age = (state.elapsed * (0.085 + seed(index) * 0.07) + seed(index + 18)) % 1;
      const px = x0 + age * width + gust * (24 + 16 * depth) + depth * state.pointer.x * 18;
      const py =
        y0 +
        seed(index + 7) * height +
        age * (fx.fall ?? 125) +
        Math.sin(age * 9 + index) * (12 + 5 * depth) +
        depth * state.pointer.y * 11;
      const size = (13 + depth * 22) * (0.65 + seed(index + 12));
      const frame = (i + Math.floor(depth * 4)) % frames;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(age * 7 + index);
      ctx.scale(1, 0.32 + 0.68 * Math.abs(Math.cos(state.elapsed * 1.4 + index)));
      ctx.globalAlpha = Math.sin(Math.PI * age) ** 2 * (0.64 + depth * 0.16);
      ctx.drawImage(
        image,
        frame * sheet.frame,
        0,
        sheet.frame,
        sheet.frame,
        -size / 2,
        -size / 2,
        size,
        size,
      );
      ctx.restore();
    }
  },

  /** Des étincelles qui tombent d'un point du calque, plus vives pendant un accent. */
  sparks(ctx, fx, state) {
    const burst = fx.curve ? (state.curves[fx.curve] ?? 0) : 0;
    const [ox, oy] = fx.origin;
    const time = state.elapsed;
    ctx.lineCap = 'round';
    for (let i = 0; i < (fx.count ?? 48); i++) {
      const streak = i % 4 === 0;
      const age =
        (time * (streak ? 0.44 + seed(i) * 0.21 : 0.65 + seed(i) * 0.66) + seed(i + 2)) % 1;
      const fall = age * (0.45 + age * 0.55);
      const range = streak ? 275 + seed(i + 25) * 178 : 35 + seed(i + 25) * 153;
      const px =
        ox + seed(i + 42) * 46 + (seed(i + 11) - 0.56) * 148 * age + (streak ? 155 : 53) * fall;
      const py = oy + range * fall;
      const hot = ease(0, 0.06, age) * (1 - ease(streak ? 0.61 : 0.32, 1, age));
      const trail = streak ? (18 + seed(i + 8) * 37) * (0.55 + age * 0.63) : 2 + seed(i + 8) * 5;
      const tailX = px - (streak ? trail * (0.28 + fall * 0.34) : 2);
      const tailY = py - trail;
      const intensity = hot * (0.78 + burst * 0.22);
      const light = ctx.createLinearGradient(tailX, tailY, px, py);
      light.addColorStop(0, 'rgba(255, 83, 17, 0)');
      light.addColorStop(0.7, `rgba(255, 123, 28, ${intensity * 0.75})`);
      light.addColorStop(1, `rgba(255, 206, 87, ${intensity})`);
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(px, py);
      ctx.strokeStyle = light;
      ctx.lineWidth = streak ? 5.6 + burst * 2 : 1.7 + seed(i + 6) * 1.25;
      ctx.stroke();
      if (streak) {
        ctx.strokeStyle = `rgba(255, 235, 166, ${intensity * 0.88})`;
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.moveTo(px * 0.38 + tailX * 0.62, py * 0.38 + tailY * 0.62);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
    }
    const [gx, gy] = fx.glow ?? [ox + 25, oy - 3];
    const glow = ctx.createRadialGradient(gx, gy, 3, gx, gy, 78);
    glow.addColorStop(0, `rgba(255, 179, 54, ${0.26 + burst * 0.46})`);
    glow.addColorStop(1, 'rgba(255, 111, 25, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(gx - 82, gy - 82, 165, 165);
  },

  /** Un halo large autour d'une source, qui gagne en intensité pendant un accent. */
  halo(ctx, fx, state) {
    const [cx, cy] = fx.center;
    const radius = fx.radius ?? 705;
    const accent = driven(state, fx.curve);
    const glow = ctx.createRadialGradient(cx, cy, fx.inner ?? 25, cx, cy, radius);
    glow.addColorStop(0, rgba(fx.color, (fx.intensity ?? 0.8) * (0.5 + accent * 0.24)));
    glow.addColorStop(0.52, rgba(fx.color, fx.middle ?? 0.16));
    glow.addColorStop(1, rgba(fx.color, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  },

  /** Une optique : faisceau, cœur, reflet horizontal et anneaux de balayage, éblouie par un signal. */
  lens(ctx, fx, state) {
    const [cx, cy] = fx.center;
    const glare = driven(state, fx.glare);
    const accent = driven(state, fx.curve);
    const intensity = fx.intensity ?? 0.82;
    const tint = (alpha) => rgba(fx.color, alpha);
    const beam = ctx.createRadialGradient(cx, cy, 32, cx, cy, 690);
    beam.addColorStop(0, `rgba(216, 245, 255, ${0.08 + 0.44 * glare})`);
    beam.addColorStop(0.27, tint(0.035 + 0.59 * glare));
    beam.addColorStop(0.63, tint(0.22 * glare));
    beam.addColorStop(1, tint(0));
    ctx.fillStyle = beam;
    ctx.fillRect(cx - 690, cy - 690, 1380, 1380);
    const glow = ctx.createRadialGradient(cx, cy, 12, cx, cy, 193);
    glow.addColorStop(0, `rgba(220, 247, 255, ${0.18 + 0.5 * glare})`);
    glow.addColorStop(
      0.55,
      tint(intensity * (0.3 + 0.3 * glare + 0.05 * Math.sin(state.elapsed * 2))),
    );
    glow.addColorStop(1, tint(0));
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 193, cy - 193, 386, 386);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.09 + 0.06 * glare);
    const flare = ctx.createRadialGradient(0, 0, 0, 0, 0, 335);
    flare.addColorStop(0, `rgba(225, 251, 255, ${0.06 + 0.59 * glare})`);
    flare.addColorStop(0.38, tint(0.06 + 0.3 * glare));
    flare.addColorStop(1, tint(0));
    ctx.fillStyle = flare;
    ctx.fillRect(-335, -335, 670, 670);
    ctx.restore();
    for (let ring = 0; ring < 3; ring++) {
      const radius = 101 + ring * 31;
      ctx.strokeStyle = tint(0.22 + 0.19 * accent + ring * 0.03);
      ctx.lineWidth = 2.5 - ring * 0.5;
      for (let arc = 0; arc < 3; arc++) {
        const angle = state.elapsed * (ring % 2 ? -0.7 : 0.47) + (arc * Math.PI * 2) / 3 + ring;
        ctx.beginPath();
        ctx.ellipse(cx, cy, radius, radius * 0.82, -0.23, angle, angle + 0.64 - ring * 0.12);
        ctx.stroke();
      }
    }
  },

  /** Des poussières lumineuses qui montent lentement autour d'un point. */
  motes(ctx, fx, state) {
    const [cx, cy] = fx.center;
    const first = fx.offset ?? 0;
    for (let i = 0; i < (fx.count ?? 27); i++) {
      const index = i + first;
      const age =
        (state.elapsed * (fx.speed ?? 1) * (0.067 + (index % 5) * 0.014) + index * 0.618) % 1;
      const px = cx + ((index * 183) % 1040) - 520 + Math.sin(age * 5 + index) * 28;
      const py = cy + 490 - age * 870;
      ctx.fillStyle = rgba(fx.color, Math.sin(age * Math.PI) ** 2 * (0.35 + (index % 3) * 0.17));
      ctx.beginPath();
      ctx.arc(px, py, (fx.size ?? 1) + (index % 4) * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  /** Un reflet qui glisse le long d'une arme pendant un accent (immobile si `to` manque). */
  glint(ctx, fx, state) {
    const shine = pulse(state.t, fx.window ?? [1.39, 1.8, 1.96, 2.6]);
    if (!shine) return;
    const [start, end] = fx.travel ?? [1.35, 2.57];
    const progress = ease(start, end, state.t);
    const to = fx.to ?? fx.from;
    const px = fx.from[0] + (to[0] - fx.from[0]) * progress;
    const py = fx.from[1] + (to[1] - fx.from[1]) * progress;
    const radius = fx.radius ?? 22;
    if (fx.streak) {
      // Un trait de lumière couché sur l'arête, plutôt qu'une bille.
      ctx.translate(px, py);
      ctx.rotate(Math.atan2(to[1] - fx.from[1], to[0] - fx.from[0]));
      ctx.scale(1, fx.streak);
      ctx.translate(-px, -py);
    }
    const glow = ctx.createRadialGradient(px, py, 0, px, py, radius);
    glow.addColorStop(0, rgba(fx.color ?? [255, 223, 171], shine * (fx.alpha ?? 0.8)));
    glow.addColorStop(1, rgba(fx.edge ?? fx.color ?? [255, 185, 140], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
  },

  /** Brouillard, fumée, neige ou poussière soufflée : des volutes animées dans `rect`. */
  fog(ctx, fx, state) {
    drawField(ctx, fx, state, 10, {
      scale: 130,
      velocity: [24, -4],
      alpha: 0.3,
      low: 0.38,
      high: 0.78,
    });
  },
  /** Un feu qui monte dans `rect` ; `cel` lui donne deux aplats, comme un dessin animé. */
  fire(ctx, fx, state) {
    drawField(ctx, fx, state, 11, {
      scale: 46,
      velocity: [0, 150],
      alpha: 0.9,
      colors: [
        [196, 38, 8],
        [255, 138, 30],
        [255, 238, 176],
      ],
    });
  },
  /** Une petite flamme de briquet ou de bougie, la mèche au bas de `rect`. */
  flame(ctx, fx, state) {
    drawField(ctx, fx, state, 12, {
      detail: 1,
      alpha: 1,
      colors: [
        [255, 120, 20],
        [255, 190, 70],
        [255, 250, 220],
      ],
    });
  },
  /** Un panache de fumée qui part du bas de `rect`. */
  plume(ctx, fx, state) {
    drawField(ctx, fx, state, 13, {
      scale: 70,
      velocity: [0, 34],
      alpha: 0.5,
      low: 0.3,
      high: 0.75,
    });
  },

  /**
   * Des particules portées par l'air dans `area` : braises, neige, poussière. Elles suivent un
   * courant (`wind`, en pixels par seconde) et des remous propres à chacune, sur trois profondeurs.
   */
  drift(ctx, fx, state) {
    const [ax, ay, aw, ah] = fx.area;
    const [wx, wy] = fx.wind ?? [10, -40];
    const [small, large] = fx.size ?? [1.2, 3.4];
    const colors = fx.colors;
    const time = state.elapsed;
    const lift = 1 + (fx.boost?.amount ?? 0) * driven(state, fx.boost?.curve);
    const wrap = (value, span) => ((value % span) + span) % span;
    for (let i = 0; i < (fx.count ?? 40); i++) {
      const near = rand(i, 1);
      const pace = 0.55 + near * 0.9;
      const turn = (fx.sway ?? 18) * (0.5 + rand(i, 2));
      const beat = 0.5 + rand(i, 3) * 1.1;
      const phase = rand(i, 4) * 6.28;
      const wave = (at) => [
        turn * (Math.sin(at * beat + phase) + 0.5 * Math.sin(at * beat * 2.3 + phase * 1.7)),
        turn * 0.55 * Math.cos(at * beat * 1.3 + phase * 2.1),
      ];
      const [sx, sy] = wave(time);
      const x = wrap(rand(i, 5) * aw + wx * pace * time, aw);
      const y = wrap(rand(i, 6) * ah + wy * pace * time, ah);
      const inside = Math.min(x / aw, 1 - x / aw, y / ah, 1 - y / ah);
      const edge = ease(0, 0.14, inside);
      let alpha = edge * (0.35 + 0.65 * near) * (fx.alpha ?? 0.9) * lift;
      if (fx.kind === 'ember') {
        alpha *= 0.45 + 0.55 * Math.abs(Math.sin(time * (2.2 + rand(i, 7) * 5) + phase));
      } else if (fx.kind === 'glitter') {
        alpha *= Math.max(0, Math.sin(time * (1 + rand(i, 7) * 2) + phase)) ** 6;
      }
      const parallax = (fx.depth ?? 8) * (0.4 + near);
      const px = ax + x + sx + parallax * state.pointer.x;
      const py = ay + y + sy + parallax * 0.4 * state.pointer.y;
      // Un visage (`clear: [[x, y, rayon]]`) reste dégagé.
      for (const [cx, cy, reach] of fx.clear ?? [])
        alpha *= ease(0.7, 1.15, Math.hypot(px - cx, py - cy) / reach);
      if (alpha < 0.02) continue;
      const size = small + (large - small) * near * near;
      const color = colors[i % colors.length];
      ctx.globalAlpha = Math.min(1, alpha);
      const [bx, by] = wave(time - 0.03);
      const vx = (sx - bx) / 0.03 + wx * pace;
      const vy = (sy - by) / 0.03 + wy * pace;
      const speed = Math.hypot(vx, vy);
      const stretch = fx.streak ? Math.min(fx.streak, 1 + speed * 0.012) : 1;
      ctx.save();
      ctx.translate(px, py);
      if (stretch > 1) ctx.rotate(Math.atan2(vy, vx));
      const reach = size * 2.6;
      ctx.drawImage(softSprite(color), -reach * stretch, -reach, reach * 2 * stretch, reach * 2);
      if (fx.core !== false) {
        ctx.fillStyle = rgba(mixColor(color, [255, 255, 255], fx.kind === 'ember' ? 0.55 : 0.8), 1);
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 0.55 * stretch, size * 0.55, 0, 0, 6.2832);
        ctx.fill();
      }
      ctx.restore();
    }
  },

  /**
   * Des bulles qui montent par bouffées depuis `at` : elles gonflent, ondulent, s'écrasent un peu
   * en accélérant et éclatent. `every` règle la respiration.
   */
  bubbles(ctx, fx, state) {
    const { at, every = 3.4, count = 34, life = 3.6, rise = 92, drift = [0, 0], spread = 26 } = fx;
    const [small, large] = fx.size ?? [2.5, 11];
    const image = bubbleSprite(fx.color ?? [140, 220, 255]);
    // Plusieurs bouffées vivent ensemble : le cycle couvre la vie d'une bulle.
    const breaths = Math.max(1, Math.ceil((life + 0.9) / every));
    const cycle = breaths * every;
    for (let i = 0; i < count * breaths; i++) {
      const born = (i % breaths) * every + rand(i, 1) ** 1.6 * (fx.puff ?? 0.9);
      const age = (((state.elapsed - born) % cycle) + cycle) % cycle;
      const span = life * (0.55 + 0.45 * rand(i, 2));
      if (age > span) continue;
      const size = small + (large - small) * rand(i, 3) ** 2.4;
      // Les grosses montent plus vite ; toutes démarrent poussées par le souffle.
      const speed = rise * (0.55 + 0.75 * (size / large) ** 0.5);
      const push = (1 - Math.exp(-age * 2.4)) / 2.4;
      const angle = (fx.angle ?? -0.6) + (rand(i, 4) - 0.5) * (fx.fan ?? 1.5);
      const jet = (fx.jet ?? 110) * (0.4 + rand(i, 5));
      const sway =
        Math.sin(age * (3.2 + rand(i, 6) * 3) + i) * (2 + size * 0.9) * ease(0, 0.8, age);
      const px =
        at[0] + (rand(i, 7) - 0.5) * spread + Math.cos(angle) * jet * push + drift[0] * age + sway;
      const py =
        at[1] +
        (rand(i, 8) - 0.5) * spread * 0.6 +
        Math.sin(angle) * jet * push +
        drift[1] * age -
        speed * age * ease(0, 0.7, age + 0.2);
      const grow = ease(0, 0.35, age) * (0.85 + 0.25 * (age / span));
      const pop = ease(span - 0.16, span, age);
      const squash = 0.12 * Math.sin(age * 9 + i * 1.7);
      const rx = size * grow * (1 + squash) * (1 + 0.35 * pop);
      const ry = size * grow * (1 - squash) * (1 + 0.35 * pop);
      ctx.globalAlpha = (1 - pop) * (fx.alpha ?? 0.95) * (0.55 + 0.45 * rand(i, 9));
      ctx.drawImage(image, px - rx, py - ry, rx * 2, ry * 2);
    }
  },

  /**
   * Des morceaux peints de l'image qui montent et se renouvellent : `pieces` liste leur zone dans le
   * sprite, puis leur place `[sx, sy, largeur, hauteur, x, y]`. Chacun garde sa forme,
   * ondule et s'efface pendant qu'un autre naît : l'ensemble reste plein.
   */
  rise(ctx, fx, state, images) {
    const image = images[state.scene.sprites[fx.sprite].file];
    const copies = fx.copies ?? 2;
    const life = fx.life ?? 4;
    for (const [index, [sx, sy, w, h, x, y]] of fx.pieces.entries()) {
      for (let k = 0; k < copies; k++) {
        const id = index * 7 + k;
        const age = (state.elapsed / life + rand(index, 1) + k / copies) % 1;
        const travel = age - 0.5;
        const sway = Math.sin(state.elapsed * (0.9 + rand(id, 2)) + id) * (fx.sway ?? 5);
        const pace = 0.7 + rand(index, 3) * 0.6;
        const scale = 0.88 + 0.24 * age;
        ctx.globalAlpha = Math.sin(Math.PI * age) ** 0.8 * (fx.alpha ?? 1);
        ctx.save();
        ctx.translate(
          x + w / 2 + (fx.velocity?.[0] ?? 0) * life * travel * pace + sway,
          y + h / 2 + (fx.velocity?.[1] ?? -30) * life * travel * pace,
        );
        ctx.rotate(Math.sin(state.elapsed * 0.7 + id) * 0.07);
        ctx.scale(scale, scale);
        ctx.drawImage(image, sx, sy, w, h, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }
  },

  /**
   * Une gerbe d'étincelles à un instant donné : chacune part d'un jet, freine dans l'air, retombe,
   * s'étire selon sa vitesse et refroidit du blanc au rouge. `starts` liste les instants.
   */
  burst(ctx, fx, state) {
    const { at, angle = -1.57, spread = 1.2, count = 40, gravity = 620, drag = 2.2 } = fx;
    const [slow, fast] = fx.speed ?? [120, 620];
    const [short, long] = fx.life ?? [0.25, 0.9];
    const hot = fx.hot ?? [255, 244, 214];
    const cool = fx.cool ?? [255, 96, 20];
    ctx.lineCap = 'round';
    for (const [k, start] of fx.starts.entries()) {
      const age = state.t - start;
      if (age < 0 || age > long) continue;
      const flash = Math.max(0, 1 - age / 0.12);
      if (flash > 0 && fx.flash !== 0) {
        const size = (fx.flash ?? 70) * (0.7 + 0.3 * flash);
        ctx.globalAlpha = flash;
        ctx.drawImage(softSprite(hot), at[0] - size, at[1] - size, size * 2, size * 2);
      }
      for (let i = 0; i < count; i++) {
        const id = i + k * 97;
        const life = short + (long - short) * rand(id, 1) ** 1.5;
        if (age > life) continue;
        const aim = angle + (rand(id, 2) + rand(id, 3) - 1) * spread;
        const speed = slow + (fast - slow) * rand(id, 4) ** 1.4;
        const fade = Math.exp(-drag * age);
        const fall = gravity / drag;
        const vx0 = Math.cos(aim) * speed;
        const vy0 = Math.sin(aim) * speed;
        const x = at[0] + (vx0 * (1 - fade)) / drag;
        const y = at[1] + ((vy0 - fall) * (1 - fade)) / drag + fall * age;
        const vx = vx0 * fade;
        const vy = (vy0 - fall) * fade + fall;
        const worn = age / life;
        const trail = fx.trail ?? 0.03;
        const heat = mixColor(hot, cool, Math.min(1, worn * 1.25));
        const alpha = (1 - worn) ** 0.6;
        ctx.globalAlpha = alpha * 0.4;
        ctx.strokeStyle = rgba(cool, 1);
        ctx.lineWidth = (fx.width ?? 1.6) * 2.6 * (1 - worn * 0.5);
        ctx.beginPath();
        ctx.moveTo(x - vx * trail, y - vy * trail);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = rgba(heat, 1);
        ctx.lineWidth = (fx.width ?? 1.6) * (1 - worn * 0.5);
        ctx.stroke();
      }
    }
  },

  /** Une bouffée de fumée ou de poussière qui s'ouvre et se disperse à un instant donné. */
  puff(ctx, fx, state) {
    const { at, count = 9, life = 1.6, size = 70, angle = -1.57, spread = 1.6 } = fx;
    const color = fx.color ?? [214, 206, 196];
    for (const [k, start] of fx.starts.entries()) {
      const age = state.t - start;
      if (age < 0 || age > life) continue;
      for (let i = 0; i < count; i++) {
        const id = i + k * 41;
        const span = life * (0.55 + 0.45 * rand(id, 1));
        if (age > span) continue;
        const worn = age / span;
        const aim = angle + (rand(id, 2) - 0.5) * spread;
        const far = (fx.reach ?? 70) * (0.3 + rand(id, 3)) * (1 - Math.exp(-age * 3.2));
        const radius = size * (0.25 + 0.75 * rand(id, 4)) * (0.35 + 0.9 * worn ** 0.6);
        ctx.globalAlpha = (fx.alpha ?? 0.5) * ease(0, 0.08, worn) * (1 - worn) ** 1.5;
        ctx.save();
        ctx.translate(
          at[0] + Math.cos(aim) * far + (fx.wind?.[0] ?? 0) * age,
          at[1] + Math.sin(aim) * far + (fx.wind?.[1] ?? -14) * age,
        );
        ctx.rotate(rand(id, 5) * 6.28 + age * (rand(id, 6) - 0.5) * 1.2);
        ctx.drawImage(puffSprite(color, id % 4), -radius, -radius, radius * 2, radius * 2);
        ctx.restore();
      }
    }
  },

  /**
   * Éclats d'encre : aux instants `starts`, `count` petits morceaux plats à bord net (couleurs
   * `colors`, liseré `ink`) projetés depuis `at` dans la direction `angle` ± `spread`, freinés.
   */
  shards(ctx, fx, state) {
    const { at, angle = Math.PI, spread = 0.7, count = 8, drag = 5 } = fx;
    const [slow, fast] = fx.speed ?? [260, 620];
    const [short, long] = fx.life ?? [0.25, 0.5];
    const colors = fx.colors ?? [
      [168, 18, 14],
      [252, 242, 214],
    ];
    for (const [k, start] of fx.starts.entries()) {
      const age = state.t - start;
      if (age < 0 || age > long) continue;
      for (let i = 0; i < count; i++) {
        const id = i + k * 53;
        const life = short + (long - short) * rand(id, 1);
        if (age > life) continue;
        const aim = angle + (rand(id, 2) * 2 - 1) * spread;
        const speed = slow + (fast - slow) * rand(id, 3);
        const far = (speed * (1 - Math.exp(-drag * age))) / drag;
        const size = (fx.size ?? 6) * (0.6 + 0.8 * rand(id, 4)) * (1 - 0.5 * (age / life));
        ctx.save();
        ctx.translate(at[0] + Math.cos(aim) * far, at[1] + Math.sin(aim) * far + 40 * age * age);
        ctx.rotate(rand(id, 5) * 6.28 + age * (rand(id, 6) - 0.5) * 14);
        ctx.beginPath();
        for (let v = 0; v < 4; v++) {
          const a = (v / 4) * 6.28 + rand(id, 7 + v) * 0.9;
          const rr = size * (0.5 + rand(id, 12 + v) * 0.8) * (v % 2 ? 0.5 : 1.3);
          ctx[v ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fillStyle = rgba(colors[i % colors.length], 1);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = rgba(fx.ink ?? [22, 12, 10], 1);
        ctx.stroke();
        ctx.restore();
      }
    }
  },

  /** Un coup de feu : lumière jetée sur la scène, gerbe dans l'axe, étincelles, puis fumée. */
  muzzle(ctx, fx, state, images) {
    const { at, size = 90, start, angle = 0 } = fx;
    const age = state.t - start;
    if (age < 0 || age > 2.2) return;
    EFFECTS.puff(
      ctx,
      {
        at,
        starts: [start + 0.03],
        count: 10,
        life: 1.9,
        size: size * 0.6,
        angle,
        spread: 0.7,
        reach: size,
        color: [232, 224, 212],
        alpha: 0.5,
        wind: [6, -26],
      },
      state,
      images,
    );
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;
    const flash = Math.max(0, 1 - age / 0.15);
    if (flash > 0) {
      const glow = size * 2.6;
      ctx.globalAlpha = flash * 0.55;
      ctx.drawImage(softSprite([255, 170, 80]), at[0] - glow, at[1] - glow, glow * 2, glow * 2);
      ctx.save();
      ctx.translate(...at);
      ctx.rotate(angle);
      // Une gerbe de lumière : des jets étirés, longs dans l'axe du canon, courts sur les côtés.
      for (let i = 0; i < 13; i++) {
        const aim = i < 6 ? (rand(i, 11) - 0.5) * 0.5 : (rand(i, 12) - 0.5) * 3.4;
        const reach = size * (i < 6 ? 0.9 + rand(i, 13) * 0.9 : 0.28 + rand(i, 13) * 0.4);
        const thick = size * (i < 6 ? 0.2 : 0.11) * (0.7 + rand(i, 14) * 0.6);
        ctx.save();
        ctx.rotate(aim);
        for (const [scale, tint, alpha] of [
          [1, [255, 104, 22], 0.5],
          [0.78, [255, 178, 70], 0.75],
          [0.5, [255, 246, 214], 0.95],
        ]) {
          ctx.globalAlpha = Math.min(1, flash * 1.4) * alpha;
          ctx.drawImage(
            softSprite(tint),
            -reach * 0.12,
            -thick * scale,
            reach * scale * (0.7 + 0.3 * flash),
            thick * scale * 2,
          );
        }
        ctx.restore();
      }
      ctx.restore();
    }
    EFFECTS.burst(
      ctx,
      {
        at,
        starts: [start],
        angle,
        spread: 0.55,
        count: 34,
        speed: [160, 900],
        life: [0.15, 0.6],
        drag: 3.4,
        gravity: 420,
        flash: 0,
      },
      state,
      images,
    );
  },

  /** Des poussières qui descendent le long d'un rayon de lumière oblique. */
  beamDust(ctx, fx, state) {
    const [x0, y0] = fx.top;
    const length = fx.length ?? 595;
    for (let index = 0; index < (fx.count ?? 29); index++) {
      const age = (state.elapsed * (0.11 + (index % 5) * 0.014) + index * 0.618) % 1;
      const py = y0 + age * length;
      const px =
        x0 +
        (py - y0) * (fx.slope ?? -0.42) +
        ((index * 47) % (fx.spread ?? 174)) -
        (fx.spread ?? 174) / 2 +
        Math.sin(age * 7 + index) * 12;
      const opacity = Math.sin(age * Math.PI) ** 2 * (0.35 + (index % 4) * 0.12);
      ctx.fillStyle = rgba(fx.color, opacity);
      ctx.beginPath();
      ctx.arc(px, py, 0.9 + (index % 4) * 0.62, 0, 2 * Math.PI);
      ctx.fill();
    }
  },

  /** Des poussières qui montent lentement du sol sur toute la largeur. */
  rising(ctx, fx, state) {
    const [x0, width] = fx.span;
    for (let index = 0; index < (fx.count ?? 21); index++) {
      const offset = index * 0.618;
      const age = (state.elapsed * (0.045 + (index % 4) * 0.014) + offset) % 1;
      const px = ((index * 143.9) % width) + x0 + Math.sin(age * 5 + offset) * 19;
      const py = fx.y - age * (fx.rise ?? 730);
      const opacity = Math.sin(age * Math.PI) ** 2 * (0.18 + (index % 3) * 0.09);
      ctx.fillStyle = rgba(fx.color, opacity);
      ctx.beginPath();
      ctx.arc(px, py, 1 + (index % 4) * 0.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  },
};

/**
 * Le scintillement d'un calque : `{ "base", "depth", "speed", "steps" }`. Avec `steps`, la lumière
 * saute d'un niveau à l'autre (tir, néon, parasite) ; sans, elle vacille comme une flamme.
 */
function flickerLevel({ base = 0.7, depth = 0.3, speed = 9, steps = 0, curve, amount = 0 }, state) {
  const t = state.elapsed * speed;
  const value = steps
    ? rand(Math.floor(t), steps)
    : 0.5 + 0.28 * Math.sin(t) + 0.22 * Math.sin(t * 1.73 + 1.1) + 0.12 * Math.sin(t * 3.1 + 2.3);
  return clamp01(base + depth * (value * 2 - 1) + amount * driven(state, curve));
}

/**
 * La boîte `[x, y, largeur, hauteur]` qu'un effet occupe au repos, en pixels de la source, d'après
 * ses champs de position ; `null` pour un effet qui couvre toute la carte.
 */
export function effectBounds(fx) {
  const around = ([x, y], r) => [x - r, y - r, 2 * r, 2 * r];
  const union = (boxes) => {
    const x0 = Math.min(...boxes.map((b) => b[0]));
    const y0 = Math.min(...boxes.map((b) => b[1]));
    const x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
    const y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
    return [x0, y0, x1 - x0, y1 - y0];
  };
  if (fx.rect) return fx.rect;
  if (fx.area) return fx.area;
  if (fx.center) return around(fx.center, fx.radius ?? 120);
  if (fx.at && fx.type === 'bubbles') {
    const rise = (fx.rise ?? 92) * (fx.life ?? 3.6) * 0.8;
    const side = Math.max(40, fx.spread ?? 26);
    return [fx.at[0] - side, fx.at[1] - rise, side * 2, rise + side];
  }
  if (fx.at) return around(fx.at, Math.max(40, fx.reach ?? fx.size ?? 60));
  if (Array.isArray(fx.from)) {
    const r = fx.radius ?? 22;
    return union([around(fx.from, r), around(fx.to ?? fx.from, r)]);
  }
  if (fx.origin) return around(fx.origin, 80);
  if (fx.top) {
    const length = fx.length ?? 595;
    const spread = fx.spread ?? 174;
    return [fx.top[0] - spread, fx.top[1], spread * 2 + Math.abs(fx.slope ?? 0) * length, length];
  }
  const xs = fx.roots ?? fx.sources ?? fx.span;
  if (xs && fx.y !== undefined) {
    const tall = fx.height ?? fx.rise ?? 300;
    return [Math.min(...xs), fx.y - tall, Math.max(...xs) - Math.min(...xs), tall];
  }
  if (fx.pieces)
    return union(fx.pieces.map((piece) => piece.slice(4, 6).concat(piece.slice(2, 4))));
  return null;
}

function drawEffect(ctx, fx, state, images) {
  if (fx.off) return;
  if (fx.hideDuringIntro && state.intro >= 0 && state.intro < state.introClear) return;
  ctx.save();
  if (fx.flicker) ctx.globalAlpha = flickerLevel(fx.flicker, state);
  ctx.globalCompositeOperation = fx.blend ?? 'screen';
  if (fx.parallax === 'background') {
    ctx.translate(...backgroundShift(state.scene, state.pointer, state.elapsed, state.animated));
  }
  // Dans le repère d'un calque, sans son découpage : un faisceau déborde de l'œil qui l'émet.
  if (fx.frame) state.runtime.apply(ctx, fx.frame, state);
  if (fx.place) {
    const { x = 0, y = 0, angle = 0, scale = 1 } = fx.place;
    const [bx, by, bw, bh] = effectBounds(fx) ?? state.scene.view;
    const [cx, cy] = [bx + bw / 2, by + bh / 2];
    ctx.translate(cx + x, cy + y);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
  }
  EFFECTS[fx.type](ctx, fx, state, images);
  ctx.restore();
}

/* ---------- Intros ---------- */

/**
 * « strike » : un symbole du jeu s'allume seul dans le noir, une poussée file le long d'une
 * arme, un impact éclate et la scène s'ouvre depuis ce point avec un bord irrégulier, pendant
 * qu'une gerbe de sprites part du choc. Tirée de Sekiro (危, lance, hache).
 */
function strikeIntro(scene, images) {
  const p = scene.intro;
  const [vx, vy, vw, vh] = scene.view;
  const { symbol, thrust, impact } = p;
  const IMPACT = impact.time;
  const REVEAL_END = impact.revealEnd;
  const shade = document.createElement('canvas');
  // Une marge noire de 10 px : le lissage et la secousse ne montrent jamais un bord clair.
  shade.width = Math.round(vw / 3) + 20;
  shade.height = Math.round(vh / 3) + 20;
  const shadeContext = shade.getContext('2d');
  const [ix, iy] = impact.at;
  const thrustAt = (time) => {
    const u = clamp01((time - thrust.start) / (thrust.end - thrust.start));
    const k = u ** 1.7;
    return {
      u,
      x: thrust.from[0] + (thrust.to[0] - thrust.from[0]) * k,
      y: thrust.from[1] + (thrust.to[1] - thrust.from[1]) * k,
    };
  };
  const edgeRadius = (angle) =>
    1 +
    0.09 * Math.sin(5 * angle + 1.3) +
    0.05 * Math.sin(11 * angle + 0.4) +
    0.025 * Math.sin(23 * angle + 2.1);
  const revealRadius = (time) => (impact.radius ?? 1750) * ease(IMPACT, REVEAL_END, time) ** 0.8;

  function lightHole(px, py, radius, alpha) {
    const sx = (px - vx) / 3 + 10,
      sy = (py - vy) / 3 + 10,
      sr = radius / 3;
    const hole = shadeContext.createRadialGradient(sx, sy, 0, sx, sy, sr);
    hole.addColorStop(0, `rgba(0, 0, 0, ${alpha})`);
    hole.addColorStop(1, 'rgba(0, 0, 0, 0)');
    shadeContext.fillStyle = hole;
    shadeContext.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }

  function revealShape(target, small, radius, offset) {
    target.beginPath();
    for (let step = 0; step <= 72; step++) {
      const angle = (step / 72) * Math.PI * 2;
      const r = radius * edgeRadius(angle) - offset;
      let px = ix + Math.cos(angle) * r;
      let py = iy + Math.sin(angle) * r;
      if (small) {
        px = (px - vx) / 3 + 10;
        py = (py - vy) / 3 + 10;
      }
      if (step) target.lineTo(px, py);
      else target.moveTo(px, py);
    }
    target.closePath();
  }

  function shadeLayer(ctx, time) {
    if (time >= REVEAL_END + 0.1) return;
    shadeContext.globalCompositeOperation = 'source-over';
    shadeContext.clearRect(0, 0, shade.width, shade.height);
    shadeContext.fillStyle = '#000';
    shadeContext.fillRect(0, 0, shade.width, shade.height);
    shadeContext.globalCompositeOperation = 'destination-out';
    const warn = pulse(time, [symbol.in, symbol.in + 0.3, IMPACT, IMPACT + 0.12]);
    lightHole(symbol.at[0], symbol.at[1] + 140, 420, 0.22 * warn);
    if (time > thrust.start && time < IMPACT + 0.4) {
      const head = thrustAt(time);
      const linger = 1 - ease(IMPACT, IMPACT + 0.4, time);
      for (let k = 0; k < 10; k++) {
        const back = thrustAt(time - k * 0.025);
        lightHole(back.x, back.y, 95 - k * 4, 0.6 * (1 - k / 10) * linger);
      }
      const steps = Math.floor(head.u * 22);
      for (let k = 0; k <= steps; k++) {
        const s = k / 22;
        lightHole(
          thrust.from[0] + (thrust.to[0] - thrust.from[0]) * s,
          thrust.from[1] + (thrust.to[1] - thrust.from[1]) * s,
          70,
          0.38 * linger,
        );
      }
    }
    if (time >= IMPACT) {
      lightHole(ix, iy, 320, 1 - ease(IMPACT + 0.1, IMPACT + 0.5, time) * 0.3);
      const radius = revealRadius(time);
      for (let k = 6; k >= 0; k--) {
        shadeContext.fillStyle = `rgba(0, 0, 0, ${k ? 0.2 : 1})`;
        revealShape(shadeContext, true, radius, k * 18 + 30);
        shadeContext.fill();
      }
    }
    ctx.drawImage(shade, vx - 30, vy - 30, vw + 60, vh + 60);
  }

  function lights(ctx, time) {
    ctx.save();
    if (time >= IMPACT && time < REVEAL_END) {
      const fade = 1 - ease(IMPACT + 0.25, REVEAL_END, time);
      ctx.globalCompositeOperation = 'screen';
      revealShape(ctx, false, revealRadius(time), 34);
      ctx.strokeStyle = rgba(impact.edge ?? [255, 120, 34], 0.55 * fade);
      ctx.lineWidth = 22;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 214, 140, ${0.5 * fade})`;
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // Le symbole du jeu : un cœur détouré, des lueurs qui ne dessinent que son ombre.
    const appear = ease(symbol.in, symbol.in + 0.22, time);
    const vanish = ease(IMPACT, IMPACT + 0.14, time);
    const alpha = appear * (1 - vanish);
    if (alpha > 0) {
      const [sx, sy] = symbol.at;
      const beat = 0.5 + 0.5 * Math.cos((time - symbol.in - 0.22) * 4.2);
      const grow = 1.35 - 0.35 * appear + 0.25 * vanish;
      const [glowColor, ...passes] = symbol.glow;
      ctx.globalCompositeOperation = 'screen';
      const halo = ctx.createRadialGradient(sx, sy, 10, sx, sy, 260);
      halo.addColorStop(0, rgba(glowColor, alpha * (0.4 + 0.2 * beat)));
      halo.addColorStop(1, rgba(glowColor, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(sx - 260, sy - 260, 520, 520);
      ctx.translate(sx, sy);
      ctx.scale(grow, grow);
      ctx.globalAlpha = alpha;
      const unit = ctx.getTransform().a;
      const glyph = images[scene.sprites[symbol.sprite].file];
      const size = symbol.size;
      passes.forEach(([color, blur, glowOnly], index) => {
        ctx.save();
        if (glowOnly) ctx.translate(10000, 0);
        ctx.shadowColor = rgba(color, color[3] ?? 1);
        ctx.shadowOffsetX = glowOnly ? -10000 * unit : 0;
        ctx.shadowBlur = (blur + (index === 0 ? 24 * beat : 0)) * unit;
        ctx.drawImage(glyph, -size / 2, -size / 2, size, (size * glyph.height) / glyph.width);
        ctx.restore();
      });
    }
    ctx.restore();
    ctx.save();

    if (time > thrust.start && time < IMPACT + 0.08) {
      const head = thrustAt(time);
      const tail = thrustAt(time - 0.09);
      const fade = 1 - ease(thrust.end, IMPACT + 0.08, time);
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';
      const streak = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
      streak.addColorStop(0, 'rgba(255, 190, 140, 0)');
      streak.addColorStop(1, `rgba(255, 244, 222, ${0.95 * fade})`);
      ctx.strokeStyle = streak;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
      const bloom = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 110);
      bloom.addColorStop(0, `rgba(255, 246, 228, ${fade})`);
      bloom.addColorStop(0.2, `rgba(255, 214, 170, ${0.6 * fade})`);
      bloom.addColorStop(1, 'rgba(255, 170, 110, 0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(head.x - 110, head.y - 110, 220, 220);
    }

    const strike = pulse(time, [IMPACT - 0.03, IMPACT + 0.02, IMPACT + 0.08, IMPACT + 0.55]);
    if (strike > 0) {
      ctx.globalCompositeOperation = 'screen';
      const flash = ctx.createRadialGradient(ix, iy, 0, ix, iy, 300);
      flash.addColorStop(0, `rgba(255, 250, 230, ${strike})`);
      flash.addColorStop(0.25, `rgba(255, 170, 70, ${strike * 0.7})`);
      flash.addColorStop(1, 'rgba(255, 90, 20, 0)');
      ctx.fillStyle = flash;
      ctx.fillRect(ix - 300, iy - 300, 600, 600);
      ctx.fillStyle = `rgba(255, 248, 225, ${strike})`;
      const tilt = impact.starAngle ?? -0.35;
      for (const [angle, length] of [
        [tilt, 360],
        [tilt + Math.PI, 360],
        [tilt + 1.57, 210],
        [tilt + 1.57 + Math.PI, 210],
      ]) {
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, -7 * strike);
        ctx.lineTo(length * (0.6 + 0.4 * strike), 0);
        ctx.lineTo(0, 7 * strike);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    if (time >= IMPACT) {
      ctx.globalCompositeOperation = 'screen';
      ctx.lineCap = 'round';
      const age = time - IMPACT;
      for (let i = 0; i < 70; i++) {
        const life = 0.35 + seed(i + 5) * 0.55;
        const a = age / life;
        if (a >= 1) continue;
        const angle = -Math.PI * (0.05 + seed(i + 31) * 1.1) + (seed(i + 9) - 0.5) * 0.5;
        const speed = 500 + seed(i + 17) * 900;
        const travel = (speed * (1 - Math.exp(-3.2 * age))) / 3.2;
        const px = ix + Math.cos(angle) * travel;
        const py = iy + Math.sin(angle) * travel + 520 * age * age;
        const vxs = Math.cos(angle) * speed * Math.exp(-3.2 * age);
        const vys = Math.sin(angle) * speed * Math.exp(-3.2 * age) + 1040 * age;
        const hot = 1 - a;
        ctx.strokeStyle = `rgba(255, ${150 + 90 * hot}, ${60 + 120 * hot}, ${hot})`;
        ctx.lineWidth = 1.5 + 3 * seed(i + 3) * hot;
        ctx.beginPath();
        ctx.moveTo(px - vxs * 0.03, py - vys * 0.03);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
    }
    ctx.restore();

    // La gerbe de sprites soufflée par le choc, qui ralentit et rejoint la boucle.
    if (p.burst && time >= IMPACT) {
      const sheet = scene.sprites[p.burst.sprite];
      const image = images[sheet.file];
      const age = time - IMPACT;
      for (let i = 0; i < (p.burst.count ?? 120); i++) {
        const life = 1.7 + seed(i + 40) * 1.4;
        const a = age / life;
        if (a >= 1) continue;
        const angle = (seed(i * 7 + 3) - 0.5) * Math.PI * 1.7;
        const speed = 700 + seed(i + 13) * 1500;
        const travel = (speed * (1 - Math.exp(-2.6 * age))) / 2.6;
        const depth = seed(i + 77);
        const size = (24 + 70 * depth ** 1.5) * (0.7 + 0.3 * (1 - a));
        const px = ix + Math.cos(angle) * travel + 160 * age;
        const py =
          iy + Math.sin(angle) * travel * 0.75 + 60 * age * age + 18 * Math.sin(age * 6 + i);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(i + age * (3 + 6 * depth) * Math.exp(-age));
        ctx.scale(1, 0.4 + 0.6 * Math.abs(Math.cos(i + age * 4)));
        ctx.globalAlpha = Math.min(1, age * 12) * (1 - a) ** 1.5 * (0.6 + 0.4 * depth);
        const frame = i % (sheet.frames ?? 1);
        ctx.drawImage(
          image,
          frame * sheet.frame,
          0,
          sheet.frame,
          sheet.frame,
          -size / 2,
          -size / 2,
          size,
          size,
        );
        ctx.restore();
      }
    }
  }

  return {
    /** La boucle commence décalée : son temps `loopAt` tombe sur l'impact. */
    loopStart: (p.loopAt ?? IMPACT) - IMPACT,
    revealAt: p.revealAt / 1000,
    end: p.end ?? REVEAL_END + 2.2,
    /** Les reflets de la boucle restent éteints tant que la scène se dévoile. */
    clear: REVEAL_END + 0.4,
    shake: (time) => (p.shake ?? 10) * pulse(time, [IMPACT - 0.01, IMPACT, IMPACT, IMPACT + 0.22]),
    draw(ctx, time) {
      shadeLayer(ctx, time);
      lights(ctx, time);
    },
  };
}

/**
 * « portal » : un premier portail s'ouvre seul dans le noir, puis un second sur le sujet. Les
 * deux sont reliés : le premier montre ce que voit le second. Le sujet s'allume comme une ampoule
 * défectueuse et jette des regards (signaux remplacés), puis le second portail grandit jusqu'à
 * remplir la carte pendant que le premier se referme. Tirée de Portal 2.
 */
function portalIntro(scene, images, runtime) {
  const p = scene.intro;
  const [vx, vy, vw, vh] = scene.view;
  const first = p.first;
  const second = p.second;
  const view = document.createElement('canvas');
  view.width = second.size[0];
  view.height = second.size[1];

  /** Ouverture avec dépassement, comme un portail qui se pose sur une paroi. */
  const opening = (time, start) => {
    const u = clamp01((time - start) / 0.34);
    if (!u) return 0;
    const v = u - 1;
    return 1 + 2.9 * v ** 3 + 1.9 * v ** 2;
  };
  const portalPath = (cx, cy, rx, ry, time, phase) => {
    const path = new Path2D();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const wobble =
        1 +
        0.009 * Math.sin(5 * a + time * 9 + phase) +
        0.005 * Math.sin(11 * a - time * 13 + phase);
      const px = cx + Math.cos(a) * rx * wobble;
      const py = cy + Math.sin(a) * ry * wobble;
      if (i) path.lineTo(px, py);
      else path.moveTo(px, py);
    }
    path.closePath();
    return path;
  };
  function rim(ctx, path, [r, g, b], cx, cy, rx, ry, time, alpha, phase) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.lineJoin = 'round';
    ctx.save();
    ctx.clip(path);
    for (const [width, a] of [
      [150, 0.14],
      [70, 0.22],
    ]) {
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${a * alpha})`;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
    ctx.restore();
    for (const [width, a, white] of [
      [64, 0.1, 0],
      [34, 0.26, 0],
      [17, 0.6, 0.25],
      [6, 1, 0.75],
    ]) {
      const mix = (c) => Math.round(c + (255 - c) * white);
      ctx.strokeStyle = `rgba(${mix(r)}, ${mix(g)}, ${mix(b)}, ${a * alpha})`;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
    for (let i = 0; i < 46; i++) {
      const offset = (i * 0.618033989 + phase) % 1;
      const a = offset * Math.PI * 2 + time * (0.7 + offset * 0.9) * (i % 2 ? 1 : -1);
      const out = (time * (0.8 + offset) + offset * 3) % 1;
      const spread = 1 + 0.03 + out * (0.12 + 0.1 * offset);
      ctx.fillStyle = `rgba(${Math.min(255, r + 120)}, ${Math.min(255, g + 80)}, ${Math.min(255, b + 40)}, ${alpha * (1 - out) * 0.9})`;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(a) * rx * spread,
        cy + Math.sin(a) * ry * spread,
        2.5 + 3 * (1 - out),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.restore();
  }
  const bootPower = (time) => {
    let power = 0.04;
    for (const [at, value] of p.boot ?? []) if (time >= at) power = value;
    return power;
  };

  function draw(ctx, time, state) {
    const expand = ease(second.expand[0], second.expand[1], time);
    const done = ease(p.done[0], p.done[1], time);
    const secondOpen = opening(time, second.open);
    const grow = 1 + 7.5 * expand ** 2;
    const [bx, by] = second.at;
    const brx = second.size[0] * secondOpen * grow;
    const bry = second.size[1] * secondOpen * grow;
    const secondPath = secondOpen > 0 ? portalPath(bx, by, brx, bry, time, 0) : null;
    if (secondPath) {
      ctx.save();
      ctx.clip(secondPath);
      const power = bootPower(time);
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.35 + 0.35 * (1 - power)) * (1 - expand)})`;
      ctx.fillRect(vx, vy, vw, vh);
      const aperture = p.lamp ? runtime.clipPath(p.lamp) : null;
      if (aperture && power < 1) {
        ctx.save();
        runtime.apply(ctx, runtime.layers.get(p.lamp).clip.frame, state, true);
        ctx.fillStyle = `rgba(0, 0, 0, ${0.9 * (1 - power)})`;
        ctx.fill(aperture);
        ctx.restore();
      }
      ctx.restore();
    }
    // Les portails sont reliés : le premier montre ce que voit le second.
    const firstOpen = opening(time, first.open) * (1 - ease(first.close[0], first.close[1], time));
    if (firstOpen > 0 && secondPath) {
      const m = ctx.getTransform();
      const sx = bx - second.size[0],
        sy = by - second.size[1];
      view
        .getContext('2d')
        .drawImage(
          runtime.canvas,
          m.a * sx + m.e,
          m.d * sy + m.f,
          m.a * second.size[0] * 2,
          m.d * second.size[1] * 2,
          0,
          0,
          view.width,
          view.height,
        );
    }
    const mask = new Path2D();
    mask.rect(vx - 80, vy - 80, vw + 160, vh + 160);
    if (secondPath) mask.addPath(secondPath);
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - done})`;
    ctx.fill(mask, 'evenodd');

    if (firstOpen > 0) {
      const [ox, oy] = first.at;
      const orx = first.size[0] * firstOpen;
      const ory = first.size[1] * firstOpen;
      const firstPath = portalPath(ox, oy, orx, ory, time, 2.1);
      ctx.save();
      ctx.clip(firstPath);
      ctx.fillStyle = '#000';
      ctx.fillRect(ox - orx * 1.2, oy - ory * 1.2, orx * 2.4, ory * 2.4);
      if (secondPath) {
        ctx.globalAlpha = 0.85;
        ctx.drawImage(
          view,
          ox - second.size[0] * firstOpen,
          oy - second.size[1] * firstOpen,
          second.size[0] * 2 * firstOpen,
          second.size[1] * 2 * firstOpen,
        );
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      rim(ctx, firstPath, first.color, ox, oy, orx, ory, time, Math.min(1, firstOpen * 1.5), 0.37);
    }
    if (secondPath) {
      const fade = 1 - ease(second.rimFade[0], second.rimFade[1], time);
      rim(
        ctx,
        secondPath,
        second.color,
        bx,
        by,
        brx,
        bry,
        time,
        Math.min(1, secondOpen * 1.5) * fade,
        0,
      );
    }

    // L'éclat d'ouverture de chaque portail.
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const portal of [first, second]) {
      const [px, py] = portal.at;
      const pop =
        ease(portal.open, portal.open + 0.05, time) *
        (1 - ease(portal.open + 0.05, portal.open + 0.45, time));
      if (!pop) continue;
      const glow = ctx.createRadialGradient(px, py, 0, px, py, 420);
      glow.addColorStop(0, `rgba(255, 255, 255, ${0.8 * pop})`);
      glow.addColorStop(0.2, rgba(portal.color, 0.6 * pop));
      glow.addColorStop(1, rgba(portal.color, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(px - 420, py - 420, 840, 840);
    }
    ctx.restore();
  }

  return {
    loopStart: 0,
    freezeLoop: true,
    revealAt: p.revealAt / 1000,
    end: p.end,
    clear: 0,
    shake: () => 0,
    /** Les regards du sujet pendant l'intro : des étapes qui remplacent ceux de la boucle. */
    signals(time) {
      const values = {};
      for (const [name, steps] of Object.entries(p.signals ?? {})) {
        values[name] = steps.reduce(
          (sum, [start, end, weight]) => sum + weight * ease(start, end, time),
          0,
        );
      }
      return values;
    },
    draw,
  };
}

/* Bruit lissé, pour les bords irréguliers et les matières (sang, brume). */
const hash2 = (x, y) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
function noise2(x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx),
    uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy),
    b = hash2(ix + 1, iy),
    c = hash2(ix, iy + 1),
    d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Un voile noir réduit au tiers, percé puis posé sur la scène : bords doux, peu de calcul. */
function shadeLayer(scene) {
  const [vx, vy, vw, vh] = scene.view;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vw / 3) + 20;
  canvas.height = Math.round(vh / 3) + 20;
  const context = canvas.getContext('2d');
  return {
    context,
    begin(color = [0, 0, 0]) {
      context.globalCompositeOperation = 'source-over';
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = rgba(color, 1);
      context.fillRect(0, 0, canvas.width, canvas.height);
      // Les trous se tracent en pixels de la scène.
      context.setTransform(1 / 3, 0, 0, 1 / 3, 10 - vx / 3, 10 - vy / 3);
      context.globalCompositeOperation = 'destination-out';
    },
    draw(ctx, alpha = 1) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(canvas, vx - 30, vy - 30, vw + 60, vh + 60);
      ctx.restore();
    },
  };
}

/**
 * « slash » : des coups d'arme tracent leurs croissants dans le noir et laissent entrevoir la
 * scène, puis un grand coup la déchire depuis sa trace, avec un bord irrégulier et une lisière
 * pâle. Tirée de Hollow Knight.
 */
function slashIntro(scene) {
  const p = scene.intro;
  const shade = shadeLayer(scene);
  const color = p.color ?? [247, 252, 255];
  const bloom = p.bloom ?? [140, 184, 230];
  const tear = p.tear;
  const big = p.slashes[tear.slash];
  const open = (time) => (tear.max ?? 1200) * ease(tear.open[0], tear.open[1], time) ** 1.4;

  /**
   * Un croissant d'un seul tenant : la tête balaie l'arc et laisse une traîne. Sa forme suit
   * l'épaisseur, et un dégradé conique porte la traîne le long de l'arc.
   */
  function crescent(ctx, slash, time, spread, rgb, alpha) {
    const k = (time - slash.start) / (slash.duration ?? 0.2);
    if (k <= 0 || k > 2.2) return;
    const head = k * 1.4;
    const fade = 1 - ease(1, 2.2, k);
    const [cx, cy] = slash.center;
    const [a0, a1] = slash.angles;
    const steps = 48;
    const trailAt = (sv) =>
      ease(head - 0.9, head - 0.15, sv) * (1 - ease(head - 0.07, head + 0.02, sv));
    const outer = [],
      inner = [];
    for (let n = 0; n <= steps; n++) {
      const sv = n / steps;
      const width =
        slash.width * spread * Math.sin(Math.PI * sv) ** 0.7 * (0.55 + 0.45 * trailAt(sv));
      const angle = a0 + (a1 - a0) * sv;
      outer.push([
        cx + Math.cos(angle) * (slash.radius + width / 2),
        cy + Math.sin(angle) * (slash.radius + width / 2),
      ]);
      inner.push([
        cx + Math.cos(angle) * (slash.radius - width / 2),
        cy + Math.sin(angle) * (slash.radius - width / 2),
      ]);
    }
    const low = Math.min(a0, a1);
    const turn = Math.PI * 2;
    const gradient = ctx.createConicGradient(low, cx, cy);
    const stops = [];
    for (let n = 0; n <= steps; n++) {
      const sv = n / steps;
      const angle = a0 + (a1 - a0) * sv;
      stops.push([Math.min(1, Math.max(0, (angle - low) / turn)), trailAt(sv) * fade * alpha]);
    }
    stops.sort((a, b) => a[0] - b[0]);
    for (const [at, value] of stops) gradient.addColorStop(at, rgba(rgb, value));
    gradient.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    outer.forEach((point, index) => (index ? ctx.lineTo(...point) : ctx.moveTo(...point)));
    for (const point of inner.reverse()) ctx.lineTo(...point);
    ctx.closePath();
    ctx.fill();
  }

  /** Le bord de la déchirure : un cercle bosselé autour de l'arc du grand coup. */
  function tearRing(target, time, offset) {
    const [cx, cy] = big.center;
    const steps = 160;
    for (const side of [1, -1]) {
      target.moveTo(cx + big.radius + side * offset, cy);
      for (let n = 0; n <= steps; n++) {
        const angle = (n / steps) * Math.PI * 2 * side;
        const bump = 110 * (noise2(Math.cos(angle) * 5 + time * 0.6, Math.sin(angle) * 5) - 0.5);
        const r = big.radius + side * (offset - bump);
        target.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      }
      target.closePath();
    }
  }

  return {
    loopStart: 0,
    revealAt: p.revealAt / 1000,
    end: p.end,
    clear: tear.open[1],
    shake: () => 0,
    draw(ctx, time) {
      const done = ease(p.done[0], p.done[1], time);
      shade.begin([0, 1, 3]);
      const view = shade.context;
      for (const slash of p.slashes) crescent(view, slash, time, 1.6, [0, 0, 0], 0.5);
      const width = open(time);
      if (width > 0) {
        for (let k = 3; k >= 0; k--) {
          view.fillStyle = `rgba(0, 0, 0, ${k ? 0.3 : 1})`;
          view.beginPath();
          tearRing(view, time, Math.max(0, width - k * 25));
          view.fill('evenodd');
        }
      }
      shade.draw(ctx, 1 - done);

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const slash of p.slashes) {
        crescent(ctx, slash, time, 3, bloom, 0.28);
        crescent(ctx, slash, time, 1, color, 1);
      }
      if (width > 0) {
        const edge =
          1 -
          ease(
            tear.edgeFade?.[0] ?? tear.open[0] + 0.4,
            tear.edgeFade?.[1] ?? tear.open[1] - 0.1,
            time,
          );
        ctx.strokeStyle = rgba(tear.edge ?? [184, 219, 255], 0.45 * edge);
        ctx.lineWidth = 10;
        ctx.beginPath();
        tearRing(ctx, time, width);
        ctx.stroke();
      }
      if (p.flash !== undefined) {
        const flash =
          ease(p.flash, p.flash + 0.04, time) * (1 - ease(p.flash + 0.04, p.flash + 0.4, time));
        if (flash > 0) {
          const [cx, cy] = big.center;
          ctx.strokeStyle = rgba(bloom, 0.2 * flash);
          ctx.lineWidth = 140;
          ctx.beginPath();
          ctx.arc(cx, cy, big.radius, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    },
  };
}

/**
 * « dawn » : dans la nuit, une lumière tourne autour d'un objet qui tombe (une plume), puis
 * s'envole vers un coin d'où l'aube se lève avec un bord nuageux ; un souffle emporte l'objet.
 * Tirée d'Ori.
 */
function dawnIntro(scene, images) {
  const p = scene.intro;
  const shade = shadeLayer(scene);
  const night = p.night ?? [4, 5, 12];
  const orb = p.orb;
  const item = p.feather;
  const [ox, oy] = p.origin;
  const itemAt = (time) => {
    const [[x0, y0], [, y1]] = item.fall;
    const blown = ease(item.blow.times[0], item.blow.times[1], time);
    return [
      x0 + 55 * Math.sin(time * 1.4) + item.blow.by[0] * blown * blown,
      y0 + (y1 - y0) * ease(item.times[0], item.times[1], time) + item.blow.by[1] * blown * blown,
    ];
  };
  const orbAt = (time) => {
    const w = time * 2.7;
    const [fx, fy] = itemAt(Math.min(time, orb.leave[0]));
    const around = [fx + Math.cos(w) * 150, fy + Math.sin(w) * 80 - 20];
    const leave = ease(orb.leave[0], orb.leave[1], time) ** 2;
    return [around[0] + (ox - around[0]) * leave, around[1] + (oy - around[1]) * leave];
  };
  const radius = (time) => (p.radius ?? 2700) * ease(p.open[0], p.open[1], time) ** 1.3;
  function dawnEdge(target, time, offset) {
    const steps = 120;
    const r0 = radius(time);
    for (let n = 0; n <= steps; n++) {
      const angle = (n / steps) * Math.PI * 2;
      const r = Math.max(
        0,
        r0 - offset + 220 * (noise2(Math.cos(angle) * 4 + time * 0.35, Math.sin(angle) * 4) - 0.5),
      );
      const px = ox + Math.cos(angle) * r,
        py = oy + Math.sin(angle) * r;
      if (n) target.lineTo(px, py);
      else target.moveTo(px, py);
    }
    target.closePath();
  }
  /** Une plume dessinée : un rachis et deux vanes inégales, éclairés par la lumière. */
  function feather(ctx, time, lit) {
    const visible =
      ease(item.times[0], item.times[0] + 0.3, time) *
      (1 - ease(item.blow.times[0] + 0.7, item.blow.times[0] + 1.2, time));
    if (visible <= 0) return;
    const [fx, fy] = itemAt(time);
    const angle =
      0.9 + 0.55 * Math.sin(time * 1.25) + 2.2 * ease(item.blow.times[0], item.blow.times[1], time);
    const length = item.length ?? 240;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(-angle);
    ctx.globalAlpha = visible * (0.55 + 0.45 * lit);
    const sprite = item.sprite ? images[scene.sprites[item.sprite].file] : null;
    if (sprite) {
      ctx.drawImage(
        sprite,
        -length / 2,
        -length / 4,
        length,
        (length * sprite.height) / sprite.width,
      );
    } else {
      const shade = (base, light) =>
        `rgb(${Math.round(base[0] + light[0] * lit)}, ${Math.round(base[1] + light[1] * lit)}, ${Math.round(base[2] + light[2] * lit)})`;
      ctx.fillStyle = shade([26, 23, 36], [89, 158, 242]);
      for (const side of [1, -1]) {
        const vane = side > 0 ? length * 0.21 : length * 0.15;
        ctx.beginPath();
        ctx.moveTo(-length * 0.46, 0);
        ctx.quadraticCurveTo(-length * 0.1, side * vane * 1.3, length * 0.5, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = shade([40, 38, 54], [128, 178, 230]);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-length * 0.62, 0);
      ctx.lineTo(length * 0.5, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
  return {
    loopStart: 0,
    revealAt: p.revealAt / 1000,
    end: p.end,
    clear: p.open[1],
    shake: () => 0,
    draw(ctx, time) {
      shade.begin(night);
      if (radius(time) > 0) {
        for (let k = 3; k >= 0; k--) {
          shade.context.fillStyle = `rgba(0, 0, 0, ${k ? 0.3 : 1})`;
          shade.context.beginPath();
          dawnEdge(shade.context, time, k * 35 + 40);
          shade.context.fill();
        }
      }
      shade.draw(ctx);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      if (radius(time) > 0) {
        ctx.strokeStyle = rgba(
          p.rim ?? [255, 199, 158],
          0.12 * (1 - ease(p.open[0] + 1, p.open[1], time)),
        );
        ctx.lineWidth = 16;
        ctx.beginPath();
        dawnEdge(ctx, time, 30);
        ctx.stroke();
      }
      ctx.restore();
      const [px, py] = orbAt(time);
      const [fx, fy] = itemAt(time);
      const lit =
        Math.exp(-Math.hypot(px - fx, py - fy) / 170) *
        (1 - ease(orb.leave[0] + 0.4, orb.leave[1], time));
      feather(ctx, time, lit);
      const visible = ease(0.35, 0.7, time) * (1 - ease(orb.leave[1] - 0.25, orb.leave[1], time));
      if (visible <= 0) return;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let k = 13; k >= 0; k--) {
        const [tx, ty] = orbAt(time - k * 0.028);
        const size = k ? 10 : 70;
        const glow = ctx.createRadialGradient(tx, ty, 0, tx, ty, size);
        const alpha = visible * (k ? 0.45 * (1 - k / 14) : 1);
        glow.addColorStop(0, `rgba(235, 248, 255, ${alpha})`);
        glow.addColorStop(0.3, rgba(orb.color, alpha * 0.6));
        glow.addColorStop(1, rgba(orb.color, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(tx - size, ty - size, size * 2, size * 2);
      }
      const halo = ctx.createRadialGradient(px, py, 0, px, py, 180);
      halo.addColorStop(0, rgba(orb.color, 0.3 * visible));
      halo.addColorStop(1, rgba(orb.color, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(px - 180, py - 180, 360, 360);
      ctx.restore();
    },
  };
}

/**
 * « drain » : un bassin de liquide vu de dessus (ondes, bulles, une onde annonce la remontée),
 * puis le liquide s'écoule vers le bas en laissant des coulures, pendant que la scène remonte.
 * Tirée de Hadès (le Styx).
 */
function drainIntro(scene) {
  const p = scene.intro;
  const [vx, vy, vw, vh] = scene.view;
  const deep = p.deep ?? [33, 0, 3];
  const bright = p.bright ?? [128, 6, 9];
  const glint = p.glint ?? [255, 110, 90];
  // La matière du liquide : un bruit coloré calculé une fois, étiré et décalé à chaque image.
  const matter = document.createElement('canvas');
  matter.width = 320;
  matter.height = 160;
  const pixels = matter.getContext('2d');
  const image = pixels.createImageData(matter.width, matter.height);
  for (let y = 0; y < matter.height; y++) {
    for (let x = 0; x < matter.width; x++) {
      // Des octaves tournées et un léger tourbillon : pas de motif aligné sur la grille du bruit.
      const wx = x + 18 * (noise2(x / 40, y / 40 + 7) - 0.5);
      const wy = y + 18 * (noise2(x / 40 + 3, y / 40) - 0.5);
      const n =
        noise2(wx / 30, wy / 30) * 0.55 +
        noise2((wx * 0.8 + wy * 0.6) / 12, (wy * 0.8 - wx * 0.6) / 12) * 0.3 +
        noise2((wx * 0.6 - wy * 0.8) / 5, (wy * 0.6 + wx * 0.8) / 5) * 0.15;
      const k = n ** 1.25;
      const shine = noise2((wx * 0.7 + wy * 0.7) / 16 + 40, (wy * 0.7 - wx * 0.7) / 16) ** 6 * 0.5;
      const offset = (y * matter.width + x) * 4;
      image.data[offset] = Math.min(255, deep[0] + (bright[0] - deep[0]) * k + glint[0] * shine);
      image.data[offset + 1] = Math.min(
        255,
        deep[1] + (bright[1] - deep[1]) * k + glint[1] * shine,
      );
      image.data[offset + 2] = Math.min(
        255,
        deep[2] + (bright[2] - deep[2]) * k + glint[2] * shine,
      );
      image.data[offset + 3] = 255;
    }
  }
  pixels.putImageData(image, 0, 0);
  const pattern = { canvas: matter };
  const progress = (time) => ease(p.drain[0], p.drain[1], time);
  const level = (time) => vy - 140 + (vh + 280) * progress(time) ** 1.15;
  const edgeAt = (x, time) =>
    level(time) + 9 * Math.sin(x / 63 + time * 2.6) + 5 * Math.sin(x / 23 - time * 3.4);
  const drips = Array.from({ length: p.drips ?? 10 }, (_, index) => ({
    x: p.span[0] + seed(index + 21) * (p.span[1] - p.span[0]),
    width: 2 + seed(index + 24) * 4.5,
    length: 50 + seed(index + 28) * 170,
  }));

  function liquidPath(time) {
    const path = new Path2D();
    path.moveTo(vx - 40, vy + vh + 40);
    for (let x = vx - 40; x <= vx + vw + 40; x += 12) path.lineTo(x, edgeAt(x, time));
    path.lineTo(vx + vw + 40, vy + vh + 40);
    path.closePath();
    const drain = progress(time);
    const grow = ease(0.05, 0.6, drain) * (1 - ease(0.82, 0.98, drain));
    for (const drip of drips) {
      const length = drip.length * grow;
      if (length < 1) continue;
      const edge = edgeAt(drip.x, time);
      path.rect(drip.x - drip.width, edge - length, drip.width * 2, length + 4);
      path.moveTo(drip.x + drip.width * 1.1, edge - length);
      path.arc(drip.x, edge - length, drip.width * 1.1, 0, Math.PI * 2);
    }
    return path;
  }

  return {
    loopStart: 0,
    revealAt: p.revealAt / 1000,
    end: p.end,
    clear: p.drain[1],
    shake: () => 0,
    /** La scène remonte du liquide pendant qu'il s'écoule. */
    offset: (time) => (p.rise ?? 70) * (1 - progress(time)),
    draw(ctx, time) {
      const drain = progress(time);
      if (drain >= 1) return;
      const path = liquidPath(time);
      const [cx, cy] = p.pool;
      ctx.save();
      // Le reflet humide sur ce qui vient d'émerger.
      if (drain > 0) {
        const top = level(time);
        const wet = ctx.createLinearGradient(0, top - 140, 0, top);
        wet.addColorStop(0, 'rgba(120, 20, 15, 0)');
        wet.addColorStop(1, `rgba(120, 20, 15, ${0.45 * (1 - ease(0.9, 1, drain))})`);
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = wet;
        ctx.fillRect(vx, top - 140, vw, 140);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.clip(path);
      // Le liquide couvre tout dès le départ : il sort du noir, la scène n'apparaît pas dessous.
      ctx.fillStyle = '#000';
      ctx.fillRect(vx - 40, vy - 200, vw + 80, vh + 400);
      ctx.globalAlpha = ease(0.2, 0.85, time);
      const span = vw * 1.25;
      const drift = (time * 14) % span;
      for (const shift of [0, span]) {
        ctx.drawImage(pattern.canvas, vx - drift + shift, vy - 60, span, span / 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'screen';
      const calm = (1 - drain) * ease(0.2, 0.85, time);
      for (let ring = 0; ring < 6; ring++) {
        const r = ((ring * 120 + time * 85) % 720) + 20;
        ctx.strokeStyle = rgba(glint, 0.22 * calm * (1 - r / 740));
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r / 1.7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (time >= p.surge) {
        const r = (time - p.surge) * 1300;
        const surge = 1 - ease(p.surge, p.surge + 0.75, time);
        ctx.strokeStyle = rgba(glint, 0.6 * surge);
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r / 1.7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 7; i++) {
        const period = 1.2 + seed(i + 9);
        const age = ((time + seed(i + 2) * 4) / period) % 1;
        if (age > 0.82) continue;
        const bx = cx + (seed(i + 1) - 0.5) * 1100,
          by = cy + (seed(i + 6) - 0.5) * 520;
        const r = 4 + (10 + 10 * seed(i + 4)) * ease(0, 0.8, age);
        ctx.strokeStyle = rgba(glint, 0.3 * calm);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      if (drain > 0 && drain < 0.95) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.strokeStyle = rgba(glint, 0.55);
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let x = vx - 40; x <= vx + vw + 40; x += 12) {
          if (x === vx - 40) ctx.moveTo(x, edgeAt(x, time));
          else ctx.lineTo(x, edgeAt(x, time));
        }
        ctx.stroke();
        ctx.restore();
      }
    },
  };
}

const INTROS = {
  strike: strikeIntro,
  portal: portalIntro,
  slash: slashIntro,
  dawn: dawnIntro,
  drain: drainIntro,
};

/** Les noms reconnus par le moteur, pour valider les scènes avant publication. */
export const EFFECT_TYPES = Object.keys(EFFECTS);
export const INTRO_TYPES = Object.keys(INTROS);

/* ---------- Lecteur ---------- */

function mount(canvas, level, scene, images) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D indisponible');
  const surface = canvas.closest('[data-card-motion]') ?? canvas.parentElement;
  const grid = Boolean(canvas.closest('[data-card-quality="grid"]'));
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const layers = new Map(scene.layers.map((layer) => [layer.id, layer]));
  const clipPaths = new Map();
  for (const layer of scene.layers) {
    if (!layer.clip) continue;
    const path = new Path2D();
    layer.clip.polygon.forEach(([px, py], index) =>
      index ? path.lineTo(px, py) : path.moveTo(px, py),
    );
    path.closePath();
    clipPaths.set(layer.id, path);
  }
  const runtime = {
    canvas,
    layers,
    clipPath: (id) => clipPaths.get(id),
    /** Le repère d'un calque ; `rest` l'applique sans accent ni signal (au repos). */
    apply: (ctx, id, state, rest = false) =>
      applyLayer(ctx, layers, layers.get(id), rest ? { ...state, animated: false } : state),
  };
  const intro = scene.intro ? INTROS[scene.intro.type](scene, images, runtime) : null;
  const direction = scene.mirror ? -1 : 1;
  const before = new Map();
  const attached = new Map();
  const front = [];
  for (const fx of scene.effects ?? []) {
    if (fx.before) before.set(fx.before, [...(before.get(fx.before) ?? []), fx]);
    else if (fx.attach) attached.set(fx.attach, [...(attached.get(fx.attach) ?? []), fx]);
    else front.push(fx);
  }
  // Un effet placé avant un groupe se dessine avant le premier calque de ce groupe.
  const firstDrawn = (id) => {
    const children = scene.layers.filter((layer) => layer.file && descends(layer, id));
    return children[0]?.id ?? id;
  };
  const descends = (layer, id) =>
    layer.id === id || (layer.parent ? descends(layers.get(layer.parent), id) : false);
  for (const [id, list] of [...before]) {
    const target = firstDrawn(id);
    if (target !== id) {
      before.delete(id);
      before.set(target, [...(before.get(target) ?? []), ...list]);
    }
  }

  const pointer = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  let elapsed = 0,
    introTime = -1,
    introRequested = false,
    last = performance.now(),
    painted = -Infinity,
    frame;
  const [vx, vy, vw, vh] = scene.view;
  const background = images[scene.background.file];

  const move = ({ clientX, clientY }) => {
    const box = surface.getBoundingClientRect();
    target.x = Math.max(-1, Math.min(1, ((clientX - box.left) * 2) / box.width - 1));
    target.y = Math.max(-1, Math.min(1, ((clientY - box.top) * 2) / box.height - 1));
  };
  const leave = () => {
    target.x = 0;
    target.y = 0;
  };
  const startIntro = () => {
    introTime = 0;
    elapsed = intro.loopStart;
  };
  /** La boucle s'arrête pendant les intros qui le demandent. */
  const loopRuns = () => !(intro?.freezeLoop && introTime >= 0);
  const replay = (event) => {
    elapsed = 0;
    if (intro && level >= 3 && event.detail?.intro && !motion.matches) startIntro();
  };
  surface.addEventListener('pointermove', move);
  surface.addEventListener('pointerleave', leave);
  canvas.addEventListener('achievers:card-replay', replay);

  const [growX, growY] = scene.background.grow ?? [0, 0];
  const [bgWidth, bgHeight] = scene.background.size ?? [
    background.width + growX,
    background.height + growY,
  ];
  const [offsetX, offsetY] = scene.background.offset ?? [0, 0];
  function drawBackground(shift) {
    const [bx, by] = shift;
    if (scene.background.size || scene.background.grow || scene.background.offset) {
      ctx.drawImage(background, offsetX + bx, offsetY + by, bgWidth, bgHeight);
      return;
    }
    // Les bords du fond s'étirent d'un pixel : la parallaxe ne découvre jamais de vide.
    if (bx > 0)
      ctx.drawImage(background, 0, 0, 1, background.height, 0, by, bx + 1, background.height);
    if (bx < 0) {
      const edge = background.width - 1;
      ctx.drawImage(
        background,
        edge,
        0,
        1,
        background.height,
        edge + bx,
        by,
        1 - bx,
        background.height,
      );
    }
    ctx.drawImage(background, bx, by);
  }

  function draw(now) {
    frame = requestAnimationFrame(draw);
    const delta = Math.min((now - last) / 1000, 0.05);
    last = now;
    const still = motion.matches || level < 2;
    canvas.style.visibility = still ? 'hidden' : '';
    if (still) introTime = -1;
    if (still || document.hidden || canvas.closest('[data-card-suspended]')) return;
    const animated = level >= 3;
    const requested = Boolean(intro) && animated && Boolean(canvas.closest('[data-card-intro]'));
    if (requested && !introRequested) startIntro();
    introRequested = requested;
    const forcedIntro = intro && animated ? canvas.dataset.cardIntroTime : undefined;
    if (forcedIntro !== undefined) {
      introTime = Number(forcedIntro);
      elapsed = intro.freezeLoop ? intro.loopStart : introTime + intro.loopStart;
    } else if (animated && loopRuns()) elapsed += delta;
    if (grid && now - painted < 1000 / 24) return;
    const ratio = Math.min(devicePixelRatio, grid ? 1.3 : 2);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    painted = now;
    pointer.x += (target.x - pointer.x) * 0.1;
    pointer.y += (target.y - pointer.y) * 0.1;

    const rigOnly = canvas.dataset.cardRig === 'test';
    const clock = animated ? Number(canvas.dataset.cardTime ?? elapsed) : 0;
    const isolated = canvas.dataset.cardJoint ?? null;
    // En miroir, la parallaxe horizontale suit toujours le pointeur à l'écran.
    const look =
      rigOnly || canvas.dataset.cardPointer === 'off'
        ? { x: 0, y: 0 }
        : { x: pointer.x * direction, y: pointer.y };
    const animateScene = animated && !rigOnly;
    const state = frameState(scene, clock, look, introTime, isolated, animateScene);
    state.rigOnly = rigOnly;
    state.introClear = intro?.clear ?? 0;
    state.runtime = runtime;
    const showEffects = animateScene && !isolated && canvas.dataset.cardEffects !== 'off';
    state.vfx = showEffects;
    if (introTime >= 0 && intro.signals && !isolated)
      Object.assign(state.signals, intro.signals(introTime));

    ctx.setTransform((direction * width) / vw, 0, 0, height / vh, scene.mirror ? width : 0, 0);
    ctx.fillStyle = scene.fill ?? '#000';
    ctx.fillRect(0, 0, vw, vh);
    ctx.translate(-vx, -vy);
    const playing = introTime >= 0 && showEffects;
    const shake = playing ? intro.shake(introTime) : 0;
    if (shake) ctx.translate(shake * Math.sin(introTime * 97), shake * Math.cos(introTime * 71));
    // Une secousse de la carte entière pendant une courbe (un coup de feu) : `scene.shake`.
    const jolt =
      showEffects && scene.shake ? (state.curves[scene.shake.curve] ?? 0) * scene.shake.amount : 0;
    if (jolt) ctx.translate(jolt * Math.sin(state.t * 173), jolt * Math.cos(state.t * 131));
    // Une intro peut déplacer la scène (un personnage qui remonte d'un liquide).
    const lift = playing && intro.offset ? intro.offset(introTime) : 0;
    ctx.save();
    if (lift) ctx.translate(0, lift);

    drawBackground(backgroundShift(scene, look, clock, animateScene));
    for (const layer of scene.layers) {
      if (showEffects)
        for (const fx of before.get(layer.id) ?? []) drawEffect(ctx, fx, state, images);
      if (!layer.file) continue;
      // Un calque d'effet n'existe qu'avec les effets : la Relief garde l'image peinte.
      if (layer.vfx && !showEffects) continue;
      // À l'inverse, `still` cède la place à l'effet animé qui le remplace.
      if (layer.still && showEffects) continue;
      ctx.save();
      if (layer.blend) ctx.globalCompositeOperation = layer.blend;
      if (layer.flicker && !rigOnly) ctx.globalAlpha = flickerLevel(layer.flicker, state);
      if (layer.clip) {
        const viewTransform = ctx.getTransform();
        applyLayer(ctx, layers, layers.get(layer.clip.frame), state);
        ctx.clip(clipPaths.get(layer.id));
        ctx.setTransform(viewTransform);
      }
      applyLayer(ctx, layers, layer, state);
      if (layer.sway && animateScene && !isolated)
        drawSway(ctx, images[layer.file], layer.sway, state);
      // Une parallaxe par profondeur vaut aussi pour la Relief : elle ne suit que le pointeur.
      else if (
        layer.mesh &&
        (animateScene ||
          isolated ||
          (rigOnly && layer.skin) ||
          layer.mesh.deform?.some((entry) => entry.type === 'depth'))
      ) {
        drawMesh(ctx, images[layer.file], layer.mesh, state, layer);
      } else if (layer.flow && showEffects && drawFlow(ctx, images[layer.file], layer, state)) {
        // Dessiné par le shader.
      } else if (layer.crop) {
        const [cx, cy, cw, ch] = layer.crop;
        ctx.drawImage(images[layer.file], cx, cy, cw, ch, cx, cy, cw, ch);
      } else ctx.drawImage(images[layer.file], ...(layer.origin ?? [0, 0]));
      if (showEffects)
        for (const fx of attached.get(layer.id) ?? []) drawEffect(ctx, fx, state, images);
      ctx.restore();
    }
    if (showEffects) for (const fx of front) drawEffect(ctx, fx, state, images);
    ctx.restore();

    if (playing) intro.draw(ctx, introTime, state);
    if (introTime >= 0 && forcedIntro === undefined) {
      const previous = introTime;
      introTime += delta;
      if (requested && previous < intro.revealAt && introTime >= intro.revealAt) {
        canvas.dispatchEvent(new Event('card-intro-reveal', { bubbles: true }));
      }
      if (introTime >= intro.end) introTime = -1;
    }
  }

  draw(last);
  return () => {
    cancelAnimationFrame(frame);
    surface.removeEventListener('pointermove', move);
    surface.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('achievers:card-replay', replay);
  };
}

/** La place d'un point d'un calque maillé à un instant donné : pour l'atelier et les contrôles. */
export function meshPoint(scene, layerId, elapsed, pointer, x, y) {
  const layer = scene.layers.find((entry) => entry.id === layerId);
  const state = frameState(scene, elapsed, pointer, -1, null, true);
  return meshPlacer(scene, layer, state)(x, y);
}
