// L'onglet Animation : éditer au repos, éprouver un pivot, puis revoir la boucle.
// Versionné à chaque ouverture de page : une copie en cache du moteur ne peut pas servir.
const ENGINE = `/cards/shared/card-engine.js?v=${window.ATELIER_ENGINE ?? Date.now()}`;
const DEG = Math.PI / 180;
const COLORS = [
  '#ff5a5a',
  '#4fd17a',
  '#4f8cff',
  '#f2c84b',
  '#d15ae6',
  '#3fd6e0',
  '#ff9a3c',
  '#a0a0ff',
];
const STRAIN_LIMIT = 0.36;
const ACCENT_PREFIX = 'atelier-rig:';

const pieceOf = (id) => id.split(':')[0];
const nameOf = (id) => id.split(':').slice(1).join(':');
const decode = (text) => Float32Array.from(atob(text), (c) => c.charCodeAt(0) / 255);
function encode(values) {
  const bytes = Uint8Array.from(values, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function createAnim({ $, api, post, busy }) {
  const state = {
    name: null,
    project: null,
    scene: null,
    engine: null,
    unmount: null,
    selected: null,
    mode: 'bones',
    playing: true,
    time: 0,
    started: 0,
    undo: [],
    dirty: false,
    reskin: new Set(),
    follows: new Map(),
    painted: new Map(),
    drag: null,
    adding: null,
    ticket: 0,
  };
  const overlay = $('#anim-overlay');
  const g = overlay.getContext('2d');

  /* ---------- Chargement et lecture ---------- */

  async function enter(name, project) {
    leave();
    const ticket = ++state.ticket;
    if (state.name !== name || !state.scene) {
      const scene = await api(`/cards/${name}/scene.json?t=${Date.now()}`).then(
        (r) => r.json?.() ?? r,
      );
      if (ticket !== state.ticket) return;
      Object.assign(state, { name, project, scene, selected: null, undo: [], dirty: false });
      state.scene.skeleton ??= { bones: [] };
      state.scene.curves ??= {};
      state.reskin.clear();
      state.follows.clear();
      state.painted.clear();
      state.time = 0;
      $('#strain').replaceChildren();
      setMode('bones');
      $('#anim-time').max = state.scene.period ?? 7.6;
    }
    $('#anim-host').hidden = false;
    await mount();
    if (ticket !== state.ticket) return;
    render();
    loop();
  }

  function leave() {
    state.ticket++;
    $('#anim-host').hidden = true;
    state.unmount?.();
    state.unmount = null;
    cancelAnimationFrame(state.frame);
    state.drag = null;
    state.adding = null;
  }

  function reset() {
    state.scene = null;
    state.ticket++;
  }

  async function mount() {
    const ticket = state.ticket;
    state.engine ??= await import(ENGINE);
    if (ticket !== state.ticket) return;
    const fresh = document.createElement('canvas');
    fresh.id = 'anim-card';
    $('#anim-card').replaceWith(fresh);
    updatePlayback();
    const render = await state.engine.loadCardScene(
      new URL(`/cards/${state.name}/`, location.href),
      state.scene,
    );
    if (ticket !== state.ticket || !fresh.isConnected) return;
    state.unmount?.();
    state.unmount = render(fresh, 3);
  }

  function loop() {
    cancelAnimationFrame(state.frame);
    state.started = performance.now() - state.time * 1000;
    const tick = () => {
      state.frame = requestAnimationFrame(tick);
      if (state.mode === 'preview' && state.playing) {
        const period = state.scene.period ?? 7.6;
        state.time = ((((performance.now() - state.started) / 1000) % period) + period) % period;
        $('#anim-time').value = state.time;
        $('#anim-card').dataset.cardTime = String(state.time);
      }
      $('#anim-clock').textContent = `${state.time.toFixed(2).replace('.', ',')} s`;
      if (state.mode !== 'preview') draw();
    };
    tick();
  }

  function setPlaying(playing) {
    state.playing = playing;
    $('#anim-play').textContent = playing ? 'Pause' : 'Lecture';
    state.started = performance.now() - state.time * 1000;
  }

  function updatePlayback() {
    const preview = state.mode === 'preview';
    const canvas = $('#anim-card');
    canvas.dataset.cardRig = preview ? '' : 'test';
    canvas.dataset.cardTime = String(state.time);
    canvas.dataset.cardPointer = preview && $('#anim-pointer').checked ? 'on' : 'off';
    canvas.dataset.cardEffects = preview && $('#anim-effects').checked ? 'on' : 'off';
    $('#anim-time').value = state.time;
    for (const id of ['#anim-play', '#anim-time', '#anim-pointer', '#anim-effects'])
      $(id).disabled = !preview;
    overlay.hidden = preview;
  }

  /* ---------- Repères ---------- */

  /** Pixels de la source vers l'écran du calque d'aide : `[échelle, a, e, d]`. */
  function frame() {
    const [vx, vy, vw, vh] = state.scene.view;
    const { width, height } = overlay.getBoundingClientRect();
    const k = width / vw;
    const dir = state.scene.mirror ? -1 : 1;
    return {
      k,
      a: dir * k,
      e: -dir * vx * k + (state.scene.mirror ? width : 0),
      d: height / vh,
      f: (-vy * height) / vh,
    };
  }
  function toScene(event) {
    const box = overlay.getBoundingClientRect();
    const { a, e, d, f } = frame();
    return [(event.clientX - box.left - e) / a, (event.clientY - box.top - f) / d];
  }

  const bones = () => state.scene.skeleton.bones;
  const byId = (id) => bones().find((bone) => bone.id === id);

  /** Les os pliés par leur essai (`pose`), sans les mouvements : ce que montre l'aide. */
  function posed() {
    const out = new Map();
    const place = (bone) => {
      if (out.has(bone.id)) return out.get(bone.id);
      const parent = bone.parent ? place(byId(bone.parent) ?? { id: '?', origin: [0, 0] }) : null;
      const move = (p) => {
        if (!parent) return p;
        // Le point suit la rotation cumulée de ses parents autour de leurs articulations.
        return parent.apply(p);
      };
      const own = (p) => {
        const [ox, oy] = bone.origin;
        const c = Math.cos(bone.pose ?? 0);
        const s = Math.sin(bone.pose ?? 0);
        return [ox + (p[0] - ox) * c - (p[1] - oy) * s, oy + (p[0] - ox) * s + (p[1] - oy) * c];
      };
      const apply = (p) => move(own(p));
      const entry = { apply, origin: move(bone.origin), tip: apply(bone.tip ?? bone.origin) };
      out.set(bone.id, entry);
      return entry;
    };
    for (const bone of bones()) place(bone);
    return out;
  }

  /* ---------- Dessin de l'aide ---------- */

  const heat = document.createElement('canvas');
  function draw() {
    const box = overlay.getBoundingClientRect();
    const ratio = devicePixelRatio;
    if (!box.width || !box.height) return;
    const width = Math.round(box.width * ratio);
    const height = Math.round(box.height * ratio);
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width;
      overlay.height = height;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, overlay.width, overlay.height);
    if (!state.scene) return;
    const { k, a, e, d, f } = frame();
    g.setTransform(a * ratio, 0, 0, d * ratio, e * ratio, f * ratio);
    if (state.mode === 'weights' && state.selected) drawHeat();
    const pose = posed();
    const pieces = [...new Set(bones().map((b) => pieceOf(b.id)))];
    for (const bone of bones()) {
      const { origin, tip } = pose.get(bone.id);
      const on = bone.id === state.selected;
      const color = COLORS[pieces.indexOf(pieceOf(bone.id)) % COLORS.length];
      // Un os en losange, de l'articulation vers le bout.
      const [dx, dy] = [tip[0] - origin[0], tip[1] - origin[1]];
      const length = Math.hypot(dx, dy) || 1;
      const [nx, ny] = [
        (-dy / length) * Math.min(9 / k, length * 0.12),
        (dx / length) * Math.min(9 / k, length * 0.12),
      ];
      const waist = [origin[0] + dx * 0.18, origin[1] + dy * 0.18];
      g.beginPath();
      g.moveTo(...origin);
      g.lineTo(waist[0] + nx, waist[1] + ny);
      g.lineTo(...tip);
      g.lineTo(waist[0] - nx, waist[1] - ny);
      g.closePath();
      g.fillStyle = on ? '#f0b84acc' : `${color}66`;
      g.strokeStyle = on ? '#f0b84a' : color;
      g.lineWidth = (on ? 2 : 1) / k;
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(...origin, (on ? 6 : 4) / k, 0, Math.PI * 2);
      g.fillStyle = on ? '#fff' : color;
      g.fill();
      if (on) {
        g.beginPath();
        g.arc(...tip, 5 / k, 0, Math.PI * 2);
        g.strokeStyle = '#fff';
        g.stroke();
      }
    }
    if (state.mode === 'weights' && state.cursor) {
      g.beginPath();
      g.arc(...state.cursor, Number($('#weight-size').value) / 2 / k, 0, Math.PI * 2);
      g.strokeStyle = '#fff';
      g.lineWidth = 1 / k;
      g.stroke();
    }
    if (state.adding?.origin && state.cursor) {
      g.beginPath();
      g.moveTo(...state.adding.origin);
      g.lineTo(...state.cursor);
      g.strokeStyle = '#f0b84a';
      g.lineWidth = 2 / k;
      g.stroke();
    }
  }

  function skinned(boneId) {
    const piece = pieceOf(boneId);
    if (state.reskin.has(piece)) return null;
    const layer = state.scene.layers.find((l) => l.id === piece);
    if (!layer?.skin) return null;
    const index = layer.skin.bones.indexOf(boneId);
    return index < 0 ? null : { layer, index };
  }

  function drawHeat() {
    const found = skinned(state.selected);
    if (!found) return;
    const { layer, index } = found;
    const [x0, y0, step, cols, rows] = layer.skin.lattice;
    const values = weightsOf(layer)[index];
    heat.width = cols;
    heat.height = rows;
    const h = heat.getContext('2d');
    const image = h.createImageData(cols, rows);
    for (let i = 0; i < values.length; i++) {
      // Du bleu (rien) au rouge (tout) : la lecture habituelle d'une carte de poids.
      const v = values[i];
      image.data.set(
        [255 * v, 80 * (1 - Math.abs(v - 0.5) * 2), 255 * (1 - v), v > 0.004 ? 150 : 0],
        i * 4,
      );
    }
    h.putImageData(image, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(heat, x0 - step / 2, y0 - step / 2, cols * step, rows * step);
  }

  /* ---------- Poids ---------- */

  function weightsOf(layer) {
    if (!state.painted.has(layer.id))
      state.painted.set(layer.id, { values: layer.skin.weights.map(decode), changed: false });
    return state.painted.get(layer.id).values;
  }

  function paint(point, remove) {
    const found = skinned(state.selected);
    if (!found) return;
    const { layer, index } = found;
    const [x0, y0, step, cols, rows] = layer.skin.lattice;
    const all = weightsOf(layer);
    const radius = Number($('#weight-size').value) / (2 * frame().k);
    const strength = Number($('#weight-strength').value) / 100 / 4;
    const [i0, i1] = [
      Math.floor((point[0] - radius - x0) / step),
      Math.ceil((point[0] + radius - x0) / step),
    ];
    const [j0, j1] = [
      Math.floor((point[1] - radius - y0) / step),
      Math.ceil((point[1] + radius - y0) / step),
    ];
    for (let j = Math.max(0, j0); j <= Math.min(rows - 1, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(cols - 1, i1); i++) {
        const distance = Math.hypot(x0 + i * step - point[0], y0 + j * step - point[1]);
        if (distance > radius) continue;
        const at = j * cols + i;
        const total = all.reduce((sum, grid) => sum + grid[at], 0);
        if (total < 0.01 && remove) continue;
        const amount = strength * (1 - distance / radius) ** 2;
        const own = all[index][at];
        const next = Math.max(0, Math.min(1, own + (remove ? -amount : amount)));
        const rest = total - own;
        // Le total reste le même : ce que l'os prend, les autres le cèdent, et inversement.
        const target = Math.max(total, remove ? 0 : next);
        if (rest > 1e-4) {
          const scale = Math.max(0, target - next) / rest;
          all.forEach((grid, b) => b !== index && (grid[at] *= scale));
        } else if (remove && all.length > 1) {
          const parent = layer.skin.bones.indexOf(byId(state.selected)?.parent);
          const recipient = parent >= 0 ? parent : index === 0 ? 1 : 0;
          all[recipient][at] = Math.max(0, target - next);
        }
        all[index][at] = next;
      }
    }
    state.painted.get(layer.id).changed = true;
    // Un nouvel objet `skin` : le moteur relit les poids (il les garde par objet).
    layer.skin = { ...layer.skin, weights: all.map(encode) };
    state.dirty = true;
  }

  /* ---------- Souris ---------- */

  overlay.addEventListener('pointerdown', (event) => {
    if (!state.scene) return;
    const point = toScene(event);
    if (state.adding) {
      if (event.button === 0) placeNewBone(point.map(Math.round));
      return;
    }
    const { k } = frame();
    const pose = posed();
    if (state.mode === 'weights') {
      if (!state.selected || !skinned(state.selected)) return;
      remember();
      state.drag = { paint: event.altKey || event.button === 2 };
      overlay.setPointerCapture(event.pointerId);
      paint(point, state.drag.paint);
      return;
    }
    const near = (p) => Math.hypot(p[0] - point[0], p[1] - point[1]) * k < 9;
    // D'abord le bout de l'os choisi, puis toutes les articulations, puis le corps d'un os.
    const chosen = state.selected && pose.get(state.selected);
    let target = null;
    if (chosen && near(chosen.tip)) target = { id: state.selected, end: 'tip' };
    else {
      const joint = bones().find((bone) => near(pose.get(bone.id).origin));
      if (joint) target = { id: joint.id, end: 'origin' };
    }
    if (!target) {
      const body = bones().find((bone) => {
        const { origin, tip } = pose.get(bone.id);
        const [dx, dy] = [tip[0] - origin[0], tip[1] - origin[1]];
        const t = Math.max(
          0,
          Math.min(
            1,
            ((point[0] - origin[0]) * dx + (point[1] - origin[1]) * dy) / (dx * dx + dy * dy || 1),
          ),
        );
        return Math.hypot(origin[0] + dx * t - point[0], origin[1] + dy * t - point[1]) * k < 7;
      });
      select(body?.id ?? null);
      return;
    }
    const testing = bones().some((bone) => bone.pose);
    select(target.id);
    if (testing) return;
    remember();
    const bone = byId(target.id);
    const endpoint = target.end === 'origin' ? bone.origin : (bone.tip ?? bone.origin);
    const shares = (p) => Math.hypot(p[0] - endpoint[0], p[1] - endpoint[1]) < 3;
    const parent = byId(bone.parent);
    const connected =
      target.end === 'origin'
        ? parent?.tip && shares(parent.tip)
          ? [parent]
          : []
        : bones().filter((child) => child.parent === bone.id && shares(child.origin));
    state.drag = { ...target, from: point, endpoint, connected };
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener('pointermove', (event) => {
    if (!state.scene) return;
    const point = toScene(event);
    state.cursor = point;
    const drag = state.drag;
    if (!drag) return;
    if (state.mode === 'weights') {
      paint(point, drag.paint);
      return;
    }
    const bone = byId(drag.id);
    const [dx, dy] = [point[0] - drag.from[0], point[1] - drag.from[1]];
    const moved = [Math.round(drag.endpoint[0] + dx), Math.round(drag.endpoint[1] + dy)];
    bone[drag.end] = moved;
    for (const other of drag.connected) other[drag.end === 'origin' ? 'tip' : 'origin'] = moved;
    markGeometry(pieceOf(bone.id));
    renderEdit();
  });
  overlay.addEventListener('pointerup', () => (state.drag = null));
  overlay.addEventListener('lostpointercapture', () => (state.drag = null));
  overlay.addEventListener('contextmenu', (event) => event.preventDefault());
  overlay.addEventListener('pointerleave', () => {
    state.cursor = null;
  });

  /* ---------- Annuler ---------- */

  function remember() {
    const skins = Object.fromEntries(
      state.scene.layers.filter((l) => l.skin).map((l) => [l.id, l.skin]),
    );
    const follow = Object.fromEntries(state.scene.layers.map((l) => [l.id, l.follow ?? null]));
    state.undo.push(
      JSON.stringify({
        bones: bones(),
        curves: state.scene.curves,
        skins,
        reskin: [...state.reskin],
        follows: [...state.follows],
        follow,
      }),
    );
    if (state.undo.length > 30) state.undo.shift();
  }
  function undo() {
    const last = state.undo.pop();
    if (!last) return;
    const saved = JSON.parse(last);
    state.scene.skeleton.bones = saved.bones;
    state.scene.curves = saved.curves;
    for (const layer of state.scene.layers)
      if (saved.skins[layer.id]) layer.skin = saved.skins[layer.id];
    state.painted.clear();
    for (const layer of state.scene.layers)
      if (saved.skins[layer.id]) {
        weightsOf(layer);
        state.painted.get(layer.id).changed = true;
      }
    state.reskin = new Set(saved.reskin);
    state.follows = new Map(saved.follows ?? []);
    for (const layer of state.scene.layers) {
      if (saved.follow?.[layer.id]) layer.follow = saved.follow[layer.id];
      else delete layer.follow;
    }
    if (!byId(state.selected)) state.selected = null;
    state.dirty = true;
    render();
  }

  /* ---------- Panneau ---------- */

  function select(id) {
    if (state.selected !== id) clearPose();
    state.selected = id;
    if (id) $('#bone-piece').value = pieceOf(id);
    render();
  }

  function clearPose() {
    for (const bone of bones()) delete bone.pose;
  }

  function markGeometry(piece) {
    state.reskin.add(piece);
    state.dirty = true;
    updateStatus();
  }

  function updateStatus() {
    const text = $('#anim-status');
    let message = '';
    if (state.adding) {
      message = state.adding.origin
        ? 'Clique sur le bout de l’os. Échap pour annuler.'
        : 'Clique sur l’articulation de départ. Échap pour annuler.';
    } else if (state.reskin.size) {
      message = 'Enregistre les articulations pour recalculer les poids des pièces modifiées.';
    }
    text.textContent = message;
    text.hidden = !text.textContent;
    const test = $('#bone-test');
    if (test) test.disabled = state.mode !== 'bones' || state.reskin.has(pieceOf(state.selected));
    $('#anim-measure').disabled = !!state.reskin.size;
    $('#weight-tools').hidden =
      state.mode !== 'weights' || !state.selected || !skinned(state.selected);
  }

  function startNewBone() {
    const piece = $('#bone-piece').value;
    if (!piece) return;
    setMode('bones');
    clearPose();
    const parent = state.selected && pieceOf(state.selected) === piece ? state.selected : null;
    state.adding = { piece, parent };
    overlay.style.cursor = 'crosshair';
    render();
  }

  function placeNewBone(point) {
    const { piece, parent, origin } = state.adding;
    if (!origin) {
      state.adding.origin = point;
      updateStatus();
      return;
    }
    if (point[0] === origin[0] && point[1] === origin[1]) return;
    let number = 1;
    while (byId(`${piece}:os-${number}`)) number++;
    const id = `${piece}:os-${number}`;
    remember();
    bones().push({ id, parent, origin, tip: point, motion: [] });
    state.adding = null;
    overlay.style.cursor = 'default';
    markGeometry(piece);
    select(id);
  }

  function render() {
    const piecePicker = $('#bone-piece');
    const previous = piecePicker.value;
    const activeLayers = new Set(state.scene.layers.map((layer) => layer.id));
    const choices = state.project.pieces.filter((piece) => activeLayers.has(piece.id));
    piecePicker.replaceChildren(...choices.map((piece) => new Option(piece.label, piece.id)));
    if (choices.some((piece) => piece.id === previous)) piecePicker.value = previous;
    $('#bone-add').disabled = !choices.length;
    renderList();
    renderEdit();
    updateStatus();
  }

  function renderList() {
    const rows = [];
    const groups = new Map();
    for (const bone of bones()) {
      const piece = pieceOf(bone.id);
      if (!groups.has(piece)) groups.set(piece, []);
      groups.get(piece).push(bone);
    }
    for (const [piece, group] of groups) {
      const head = document.createElement('li');
      head.className = 'group';
      head.textContent = state.project.pieces.find((p) => p.id === piece)?.label ?? piece;
      rows.push(head);
      const branch = (parent = null, depth = 0) => {
        for (const bone of group.filter((entry) => (byId(entry.parent)?.id ?? null) === parent)) {
          const row = document.createElement('li');
          row.className = bone.id === state.selected ? 'on' : '';
          row.style.paddingLeft = `${6 + depth * 12}px`;
          row.textContent = `${bone.label || nameOf(bone.id)}${bone.pose ? ' · plié' : ''}`;
          row.onclick = () => select(bone.id);
          rows.push(row);
          branch(bone.id, depth + 1);
        }
      };
      branch();
    }
    if (!rows.length) {
      const row = document.createElement('li');
      row.className = 'group';
      row.textContent = 'Aucun os.';
      rows.push(row);
    }
    // Les pièces découpées à part (bras, arme, tête…) suivent un os d'un bloc, sans s'étirer.
    const loose = state.project.pieces.filter(
      (piece) =>
        !['personnage', 'créature'].includes(piece.tag) &&
        state.scene.layers.some((l) => l.id === piece.id),
    );
    if (loose.length && bones().length) {
      const head = document.createElement('li');
      head.className = 'group';
      head.textContent = 'Pièces rattachées (suivent un os d’un bloc)';
      rows.push(head);
      for (const piece of loose) {
        const layer = state.scene.layers.find((l) => l.id === piece.id);
        const row = document.createElement('li');
        row.className = 'follow';
        const name = document.createElement('span');
        name.textContent = piece.label;
        const pick = document.createElement('select');
        pick.setAttribute('aria-label', `Os suivi par ${piece.label}`);
        pick.append(new Option('aucun os', ''));
        for (const bone of bones()) {
          const owner =
            state.project.pieces.find((p) => p.id === pieceOf(bone.id))?.label ?? pieceOf(bone.id);
          pick.append(new Option(`${owner} · ${bone.label || nameOf(bone.id)}`, bone.id));
        }
        pick.value = state.follows.get(piece.id) ?? layer.follow ?? '';
        pick.onchange = () => {
          remember();
          state.follows.set(piece.id, pick.value || null);
          // Un seul os de poids 1 : changer d'os ne demande pas de recalcul.
          if (pick.value && layer.skin && layer.follow)
            layer.skin = { ...layer.skin, bones: [pick.value] };
          if (pick.value) layer.follow = pick.value;
          state.dirty = true;
          mount();
        };
        row.append(name, pick);
        rows.push(row);
      }
    }
    $('#bone-list').replaceChildren(...rows);
  }

  function input(value, change, step = '1') {
    const node = document.createElement('input');
    node.type = 'number';
    node.step = step;
    node.value = value;
    node.onfocus = remember;
    node.oninput = () => node.value !== '' && change(Number(node.value));
    return node;
  }

  function renderEdit() {
    const box = $('#bone-edit');
    const bone = state.selected && byId(state.selected);
    if (!bone) {
      box.replaceChildren();
      return;
    }
    const nodes = [];
    const title = (text) => {
      const node = document.createElement('div');
      node.className = 'title';
      node.textContent = text;
      nodes.push(node);
    };
    const field = (label, node) => {
      const name = document.createElement('label');
      name.textContent = label;
      if (node.matches('input, select')) {
        node.id ||= `bone-field-${nodes.length}`;
        name.htmlFor = node.id;
      }
      nodes.push(name, node);
    };
    const changed = () => (state.dirty = true);
    const round = (v) => Math.round(v * 100) / 100;
    const label = document.createElement('input');
    label.value = bone.label ?? nameOf(bone.id);
    label.onfocus = remember;
    label.oninput = () => {
      bone.label = label.value.trim();
      changed();
      renderList();
    };
    field('Nom', label);

    const parent = document.createElement('select');
    const descends = (candidate) =>
      candidate && (candidate.id === bone.id || descends(byId(candidate.parent)));
    parent.append(new Option('Aucun', ''));
    parent.append(
      ...bones()
        .filter((candidate) => pieceOf(candidate.id) === pieceOf(bone.id) && !descends(candidate))
        .map((candidate) => new Option(candidate.label || nameOf(candidate.id), candidate.id)),
    );
    parent.value = bone.parent ?? '';
    parent.onchange = () => {
      remember();
      clearPose();
      bone.parent = parent.value || null;
      changed();
      render();
    };
    field('Parent', parent);

    // Plier l'os : le dessin doit suivre d'un bloc, sans s'étirer.
    const test = document.createElement('input');
    test.type = 'range';
    test.id = 'bone-test';
    test.min = -60;
    test.max = 60;
    test.value = round((bone.pose ?? 0) / DEG);
    test.oninput = () => {
      clearPose();
      bone.pose = Number(test.value) * DEG;
      if (!bone.pose) delete bone.pose;
      test.title = `${test.value}°`;
      renderList();
    };
    field('Tester l’angle', test);
    const straight = document.createElement('button');
    straight.textContent = 'Revenir au repos';
    straight.onclick = () => {
      clearPose();
      render();
    };
    nodes.push(document.createElement('span'), straight);

    title('Articulation');
    for (const [key, label] of [
      ['origin', 'Origine'],
      ['tip', 'Bout'],
    ]) {
      const pair = document.createElement('div');
      pair.style.display = 'flex';
      pair.style.gap = '4px';
      [0, 1].forEach((axis) =>
        pair.append(
          input((bone[key] ?? bone.origin)[axis], (v) => {
            clearPose();
            bone[key] = [...(bone[key] ?? bone.origin)];
            bone[key][axis] = v;
            test.value = 0;
            markGeometry(pieceOf(bone.id));
          }),
        ),
      );
      field(label, pair);
    }

    title('Mouvements');
    bone.motion ??= [];
    bone.motion.forEach((term, index) => {
      const row = document.createElement('div');
      row.className = 'term';
      const accent = term.curve?.startsWith(ACCENT_PREFIX) && state.scene.curves[term.curve];
      const kind =
        term.curve || term.signal
          ? 'accent'
          : term.shape === 'breath'
            ? 'respiration'
            : 'balancement';
      const cell = (label, node) => {
        const wrap = document.createElement('label');
        wrap.textContent = label;
        wrap.append(node);
        row.append(wrap);
      };
      if (!term.curve && !term.signal)
        cell(
          kind,
          input(term.wave ?? 1, (v) => ((term.wave = v), changed()), '0.1'),
        );
      else {
        const name = document.createElement('span');
        name.textContent = accent ? kind : `${kind} ${term.curve ?? term.signal}`;
        row.append(name);
      }
      cell(
        'angle °',
        input(round((term.angle ?? 0) / DEG), (v) => ((term.angle = v * DEG), changed()), '0.1'),
      );
      cell(
        'dx',
        input(term.dx ?? 0, (v) => ((term.dx = v), changed()), '0.5'),
      );
      cell(
        'dy',
        input(term.dy ?? 0, (v) => ((term.dy = v), changed()), '0.5'),
      );
      const drop = document.createElement('button');
      drop.textContent = '✕';
      drop.title = 'Retirer ce mouvement';
      drop.onclick = () => {
        remember();
        bone.motion.splice(index, 1);
        pruneAccents();
        changed();
        renderEdit();
      };
      row.append(drop);
      nodes.push(row);
      if (accent) {
        const timing = document.createElement('div');
        timing.className = 'term accent-timing';
        ['Début (s)', 'Sommet', 'Maintien', 'Fin'].forEach((label, index) => {
          const wrap = document.createElement('label');
          wrap.textContent = label;
          const time = input(
            accent[index],
            (value) => {
              const minGap = [0, 0.01, 0, 0.01][index];
              const nextGap = [0.01, 0, 0.01, 0][index];
              const min = index === 0 ? 0 : accent[index - 1] + minGap;
              const max = index === 3 ? (state.scene.period ?? 7.6) : accent[index + 1] - nextGap;
              accent[index] = round(Math.min(max, Math.max(min, value)));
              changed();
            },
            '0.01',
          );
          time.onblur = () => (time.value = accent[index]);
          wrap.append(time);
          timing.append(wrap);
        });
        nodes.push(timing);
      }
    });
    const add = document.createElement('div');
    add.style.gridColumn = '1 / -1';
    add.style.display = 'flex';
    add.style.gap = '4px';
    for (const [label, term] of [
      ['+ Balancement', { wave: 1, angle: 0.02 }],
      ['+ Respiration', { wave: 1.1, shape: 'breath', angle: 0.01 }],
    ]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => {
        remember();
        bone.motion.push({ ...term });
        changed();
        renderEdit();
      };
      add.append(button);
    }
    const addAccent = document.createElement('button');
    addAccent.textContent = '+ Accent';
    addAccent.title = 'Ajouter un geste à un instant de la boucle';
    addAccent.onclick = () => {
      remember();
      const curves = state.scene.curves;
      let number = 1;
      while (curves[`${ACCENT_PREFIX}${bone.id}:${number}`]) number++;
      const curve = `${ACCENT_PREFIX}${bone.id}:${number}`;
      const period = state.scene.period ?? 7.6;
      const duration = Math.min(1.2, period);
      const start = Math.min(state.time, period - duration);
      curves[curve] = [0, 0.35, 0.5, 1].map((fraction) => round(start + duration * fraction));
      bone.motion.push({ curve, angle: 12 * DEG });
      changed();
      renderEdit();
    };
    add.append(addAccent);
    nodes.push(add);

    title('Regard (suit le pointeur)');
    const look = bone.look ?? [0, 0, 0];
    const lookRow = document.createElement('div');
    lookRow.style.display = 'flex';
    lookRow.style.gap = '4px';
    [0, 1, 2].forEach((axis) =>
      lookRow.append(
        input(
          axis === 2 ? round(look[2] / DEG) : look[axis],
          (v) => {
            bone.look = [...(bone.look ?? [0, 0, 0])];
            bone.look[axis] = axis === 2 ? v * DEG : v;
            if (bone.look.every((x) => !x)) delete bone.look;
            changed();
          },
          '0.1',
        ),
      ),
    );
    field('x, y, angle °', lookRow);
    const remove = document.createElement('button');
    remove.textContent = 'Supprimer cet os';
    remove.onclick = () => {
      remember();
      for (const child of bones()) if (child.parent === bone.id) child.parent = bone.parent ?? null;
      state.scene.skeleton.bones = bones().filter((entry) => entry.id !== bone.id);
      pruneAccents();
      markGeometry(pieceOf(bone.id));
      select(bone.parent ?? null);
    };
    nodes.push(document.createElement('span'), remove);
    box.replaceChildren(...nodes);
  }

  function pruneAccents() {
    const active = new Set(
      bones().flatMap((bone) => (bone.motion ?? []).map((term) => term.curve)),
    );
    for (const curve of Object.keys(state.scene.curves))
      if (curve.startsWith(ACCENT_PREFIX) && !active.has(curve)) delete state.scene.curves[curve];
  }

  function measure() {
    if (!state.engine || state.reskin.size) return;
    const scene = {
      ...state.scene,
      skeleton: { bones: bones().map(({ pose: _pose, ...bone }) => bone) },
    };
    const results = state.engine
      .sceneStrain(scene)
      .filter((r) => scene.layers.find((l) => l.id === r.layer)?.skin);
    $('#strain').replaceChildren(
      ...results.map((r) => {
        const row = document.createElement('li');
        const label = state.project.pieces.find((p) => p.id === r.layer)?.label ?? r.layer;
        row.dataset.ok = String(r.stretch <= STRAIN_LIMIT);
        row.textContent = `${label} : étirement ${Math.round(r.stretch * 100)} %${r.stretch > STRAIN_LIMIT ? ' (trop)' : ''}`;
        return row;
      }),
    );
  }

  /* ---------- Commandes ---------- */

  async function save() {
    if (!state.scene) return;
    const clean = bones().map(({ pose: _pose, ...bone }) => bone);
    const skins = {};
    for (const [id, entry] of state.painted)
      if (entry.changed && !state.reskin.has(id))
        skins[id] = state.scene.layers.find((l) => l.id === id).skin;
    const scene = await busy(() =>
      post(`/api/card/${state.name}/rig`, {
        bones: clean,
        skins,
        reskin: [...state.reskin],
        follows: Object.fromEntries(state.follows),
        accents: Object.fromEntries(
          Object.entries(state.scene.curves).filter(([id]) => id.startsWith(ACCENT_PREFIX)),
        ),
      }),
    );
    // Les essais en cours restent pliés à l'écran, pas dans la carte.
    const poses = new Map(bones().map((bone) => [bone.id, bone.pose]));
    state.scene = scene;
    for (const bone of bones()) if (poses.get(bone.id)) bone.pose = poses.get(bone.id);
    state.reskin.clear();
    state.follows.clear();
    state.painted.clear();
    state.undo = [];
    state.dirty = false;
    await mount();
    render();
  }

  async function auto() {
    if (
      !confirm(
        'Refaire le squelette et les poids automatiques ? Les retouches du rig seront perdues.',
      )
    )
      return;
    state.scene = await busy(() => post(`/api/card/${state.name}/rig/auto`));
    state.selected = null;
    state.undo = [];
    state.reskin.clear();
    state.painted.clear();
    state.dirty = false;
    await mount();
    render();
  }

  function setMode(mode) {
    if (!state.scene) return;
    state.adding = null;
    clearPose();
    state.mode = mode;
    document.querySelectorAll('[data-anim-mode]').forEach((b) => {
      const active = b.dataset.animMode === mode;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active);
    });
    overlay.style.cursor = mode === 'weights' ? 'crosshair' : 'default';
    state.started = performance.now() - state.time * 1000;
    updatePlayback();
    render();
  }

  $('#anim-play').onclick = () => setPlaying(!state.playing);
  $('#anim-time').oninput = () => {
    if (state.playing) setPlaying(false);
    state.time = Number($('#anim-time').value);
    $('#anim-card').dataset.cardTime = String(state.time);
  };
  $('#anim-pointer').onchange = updatePlayback;
  $('#anim-effects').onchange = updatePlayback;
  $('#bone-add').onclick = startNewBone;
  document
    .querySelectorAll('[data-anim-mode]')
    .forEach((b) => (b.onclick = () => setMode(b.dataset.animMode)));
  $('#anim-undo').onclick = undo;
  $('#anim-save').onclick = save;
  $('#anim-measure').onclick = measure;
  $('#anim-auto').onclick = auto;

  function key(event) {
    if (!state.scene) return;
    if ((event.ctrlKey || event.metaKey) && event.key === 's') {
      event.preventDefault();
      save().catch(console.error);
      return;
    }
    if (event.target.closest?.('input, select')) return;
    if (event.key === ' ' && state.mode === 'preview') {
      event.preventDefault();
      setPlaying(!state.playing);
    } else if ((event.ctrlKey || event.metaKey) && event.key === 'z') {
      event.preventDefault();
      undo();
    } else if (event.key === 'o') setMode('bones');
    else if (event.key === 'p') setMode('weights');
    else if (event.key === 'Escape') {
      if (state.adding) setMode('bones');
      else select(null);
    }
  }

  return {
    enter,
    leave,
    reset,
    save,
    key,
    get dirty() {
      return state.dirty;
    },
  };
}
