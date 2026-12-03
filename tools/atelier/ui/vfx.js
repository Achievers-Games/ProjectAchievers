// L'onglet VFX : la carte tourne, on choisit un effet, on le déplace, le tourne, l'agrandit ou le
// règle, et le moteur le redessine aussitôt. La scène reste en mémoire jusqu'à « Enregistrer ».
// Versionné à chaque ouverture de page : une copie en cache du moteur ne peut pas servir.
const ENGINE = `/cards/shared/card-engine.js?v=${window.ATELIER_ENGINE ?? Date.now()}`;
const HIDDEN = new Set([
  'type',
  'label',
  'auto',
  'off',
  'before',
  'attach',
  'frame',
  'place',
  'parallax',
]);
const BLENDS = ['screen', 'lighter', 'source-over', 'multiply', 'overlay'];
const KINDS = { '': 'particule', ember: 'braise', glitter: 'paillette' };
const NAMES = {
  drift: 'Particules',
  bubbles: 'Bulles',
  fog: 'Brouillard',
  fire: 'Feu',
  flame: 'Flamme',
  plume: 'Fumée',
  halo: 'Halo',
  mist: 'Lumière',
  glint: 'Reflet',
  burst: 'Étincelles',
  puff: 'Bouffée',
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const hex = ([r, g, b]) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
const rgb = (text) => [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16));
const isColor = (key, value) =>
  /colou?r|edge|hot|cool|light/i.test(key) &&
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((c) => Number.isInteger(c) && c >= 0 && c <= 255);
const isColors = (key, value) =>
  key === 'colors' && Array.isArray(value) && value.every((c) => isColor('color', c));

export function createVfx({ $, api, post, busy }) {
  const state = {
    name: null,
    scene: null,
    project: null,
    presets: null,
    selected: -1,
    playing: true,
    time: 0,
    undo: [],
    dirty: false,
    unmount: null,
    engine: null,
    drag: null,
    kinds: {},
  };
  const gizmo = $('#gizmo');
  const g = gizmo.getContext('2d');

  /* ---------- Chargement et lecture ---------- */

  async function enter(name, project) {
    // Une ouverture de carte peut arriver pendant le chargement : seul le dernier appel compte.
    const ticket = (state.ticket = (state.ticket ?? 0) + 1);
    if (state.name !== name || !state.scene) {
      const [scene, presets] = await Promise.all([
        api(`/cards/${name}/scene.json?t=${Date.now()}`).then((r) => r.json?.() ?? r),
        api(`/api/card/${name}/vfx/presets`),
      ]);
      if (ticket !== state.ticket) return;
      state.name = name;
      state.project = project;
      state.scene = scene;
      state.presets = presets;
      state.kinds = Object.fromEntries(project.pieces.map((piece) => [piece.id, piece.vfx ?? '']));
      state.selected = -1;
      state.undo = [];
      state.dirty = false;
      $('#vfx-time').max = state.scene.period ?? 7.6;
      $('#fx-preset').replaceChildren(
        ...Object.keys(state.presets.effects).map((label) => new Option(label, label)),
      );
    }
    $('#vfx-host').hidden = false;
    await mount();
    if (ticket !== state.ticket) return;
    render();
    loop();
  }

  function leave() {
    state.ticket = (state.ticket ?? 0) + 1;
    $('#vfx-host').hidden = true;
    state.unmount?.();
    state.unmount = null;
    cancelAnimationFrame(state.frame);
  }

  /** Après une nouvelle découpe, la scène du disque fait foi. */
  function reset() {
    state.scene = null;
    state.ticket = (state.ticket ?? 0) + 1;
  }

  async function mount() {
    const ticket = state.ticket;
    state.unmount?.();
    state.engine ??= await import(ENGINE);
    if (ticket !== state.ticket) return;
    const fresh = document.createElement('canvas');
    fresh.id = 'vfx-card';
    $('#vfx-card').replaceWith(fresh);
    fresh.dataset.cardEffects = $('#vfx-effects').checked ? 'on' : 'off';
    // L'atelier tient l'horloge : pause, lecture et curseur ne remontent jamais la carte.
    fresh.dataset.cardTime = String(state.time);
    const folder = new URL(`/cards/${state.name}/`, location.href);
    const render = await state.engine.loadCardScene(folder, state.scene);
    // Un montage plus récent a déjà remplacé ce canvas : celui-ci n'a plus rien à faire.
    if (ticket !== state.ticket || !fresh.isConnected) return;
    state.unmount?.();
    state.unmount = render(fresh, 3);
    state.started = performance.now() - state.time * 1000;
  }

  function loop() {
    cancelAnimationFrame(state.frame);
    const tick = () => {
      state.frame = requestAnimationFrame(tick);
      if (state.playing) {
        const period = state.scene.period ?? 7.6;
        state.time = ((((performance.now() - state.started) / 1000) % period) + period) % period;
        $('#vfx-time').value = state.time;
        $('#vfx-card').dataset.cardTime = String(state.time);
      }
      $('#vfx-clock').textContent = `${state.time.toFixed(2).replace('.', ',')} s`;
      drawGizmo();
    };
    tick();
  }

  function setPlaying(playing) {
    state.playing = playing;
    $('#vfx-play').textContent = playing ? 'Pause' : 'Lecture';
    state.started = performance.now() - state.time * 1000;
  }

  /* ---------- Repères ---------- */

  const view = () => state.scene.view;
  function toScreen([x, y]) {
    const [vx, vy, vw, vh] = view();
    const { width, height } = gizmo.getBoundingClientRect();
    let sx = ((x - vx) * width) / vw;
    if (state.scene.mirror) sx = width - sx;
    return [sx, ((y - vy) * height) / vh];
  }
  function toScene(event) {
    const box = gizmo.getBoundingClientRect();
    const [vx, vy, vw, vh] = view();
    let sx = event.clientX - box.left;
    if (state.scene.mirror) sx = box.width - sx;
    return [vx + (sx * vw) / box.width, vy + ((event.clientY - box.top) * vh) / box.height];
  }

  /** Les quatre coins d'un effet, sa poignée de rotation et son centre, en pixels de la source. */
  function shape(fx) {
    const [bx, by, bw, bh] = state.engine.effectBounds(fx) ?? view();
    const { x = 0, y = 0, angle = 0, scale = 1 } = fx.place ?? {};
    const center = [bx + bw / 2 + x, by + bh / 2 + y];
    const turn = (angle * Math.PI) / 180;
    const at = (u, v) => [
      center[0] + (u * Math.cos(turn) - v * Math.sin(turn)) * scale,
      center[1] + (u * Math.sin(turn) + v * Math.cos(turn)) * scale,
    ];
    const [hw, hh] = [bw / 2, bh / 2];
    const reach = (view()[3] / gizmo.getBoundingClientRect().height) * 28;
    return {
      center,
      corners: [at(-hw, -hh), at(hw, -hh), at(hw, hh), at(-hw, hh)],
      rotate: at(0, -hh - reach / scale),
      top: at(0, -hh),
      area: bw * bh * scale * scale,
    };
  }

  function inside(point, corners) {
    let hit = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const [xi, yi] = corners[i];
      const [xj, yj] = corners[j];
      if (
        yi > point[1] !== yj > point[1] &&
        point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
      )
        hit = !hit;
    }
    return hit;
  }

  function drawGizmo() {
    const box = gizmo.getBoundingClientRect();
    const ratio = devicePixelRatio;
    if (gizmo.width !== Math.round(box.width * ratio)) {
      gizmo.width = Math.round(box.width * ratio);
      gizmo.height = Math.round(box.height * ratio);
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, box.width, box.height);
    if (!state.scene || !state.engine) return;
    const all = $('#vfx-boxes').checked;
    state.scene.effects.forEach((fx, index) => {
      const on = index === state.selected;
      if (!on && (!all || fx.off)) return;
      const { corners, rotate, top } = shape(fx);
      const points = corners.map(toScreen);
      g.strokeStyle = on ? '#f0b84a' : '#ffffff55';
      g.lineWidth = on ? 1.5 : 1;
      g.setLineDash(on ? [] : [5, 4]);
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
      g.closePath();
      g.stroke();
      g.setLineDash([]);
      if (!on) return;
      g.fillStyle = '#f0b84a';
      for (const [px, py] of points) g.fillRect(px - 5, py - 5, 10, 10);
      const [rx, ry] = toScreen(rotate);
      g.beginPath();
      g.moveTo(...toScreen(top));
      g.lineTo(rx, ry);
      g.stroke();
      g.beginPath();
      g.arc(rx, ry, 6, 0, Math.PI * 2);
      g.fill();
      g.font = '12px system-ui';
      g.fillText(fx.label ?? NAMES[fx.type] ?? fx.type, points[0][0] + 4, points[0][1] - 6);
    });
  }

  /* ---------- Souris ---------- */

  const near = (a, b, reach = 9) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= reach;
  gizmo.addEventListener('pointerdown', (event) => {
    if (!state.scene) return;
    const point = toScene(event);
    const screen = toScreen(point);
    const fx = state.scene.effects[state.selected];
    if (fx) {
      const { corners, rotate, center } = shape(fx);
      const place = { x: 0, y: 0, angle: 0, scale: 1, ...fx.place };
      const start = { point, place, center };
      if (near(screen, toScreen(rotate))) state.drag = { mode: 'rotate', ...start };
      else if (corners.some((c) => near(screen, toScreen(c))))
        state.drag = { mode: 'scale', ...start };
      else if (inside(point, corners)) state.drag = { mode: 'move', ...start };
      if (state.drag) {
        remember();
        gizmo.setPointerCapture(event.pointerId);
        return;
      }
    }
    // Le plus petit effet sous le pointeur : un halo couvre souvent une braise.
    let best = -1;
    let area = Infinity;
    state.scene.effects.forEach((other, index) => {
      if (other.off) return;
      const found = shape(other);
      if (inside(point, found.corners) && found.area < area) {
        best = index;
        area = found.area;
      }
    });
    select(best);
  });
  gizmo.addEventListener('pointermove', (event) => {
    if (!$('#vfx-pointer').checked) event.stopPropagation();
    const drag = state.drag;
    if (!drag) return;
    const fx = state.scene.effects[state.selected];
    const point = toScene(event);
    const place = { ...drag.place };
    if (drag.mode === 'move') {
      place.x = Math.round(drag.place.x + point[0] - drag.point[0]);
      place.y = Math.round(drag.place.y + point[1] - drag.point[1]);
    } else if (drag.mode === 'scale') {
      const from = Math.hypot(drag.point[0] - drag.center[0], drag.point[1] - drag.center[1]);
      const to = Math.hypot(point[0] - drag.center[0], point[1] - drag.center[1]);
      place.scale =
        Math.round(Math.max(0.1, (drag.place.scale * to) / Math.max(1, from)) * 100) / 100;
    } else {
      const from = Math.atan2(drag.point[1] - drag.center[1], drag.point[0] - drag.center[0]);
      const to = Math.atan2(point[1] - drag.center[1], point[0] - drag.center[0]);
      let angle = drag.place.angle + ((to - from) * 180) / Math.PI;
      if (event.shiftKey) angle = Math.round(angle / 15) * 15;
      place.angle = Math.round(((((angle + 180) % 360) + 360) % 360) - 180);
    }
    fx.place = place;
    state.dirty = true;
    renderPlace();
  });
  gizmo.addEventListener('pointerup', () => (state.drag = null));
  gizmo.addEventListener(
    'pointerleave',
    (event) => !$('#vfx-pointer').checked && event.stopPropagation(),
  );

  /* ---------- Annuler ---------- */

  const flows = () =>
    Object.fromEntries(
      state.scene.layers.filter((l) => l.file).map((l) => [l.id, { flow: l.flow ?? null }]),
    );
  function remember() {
    state.undo.push(
      JSON.stringify({ effects: state.scene.effects, layers: flows(), kinds: state.kinds }),
    );
    if (state.undo.length > 40) state.undo.shift();
  }
  async function undo() {
    const last = state.undo.pop();
    if (!last) return;
    const saved = JSON.parse(last);
    state.scene.effects = saved.effects;
    for (const layer of state.scene.layers)
      if (saved.layers[layer.id]) layer.flow = saved.layers[layer.id].flow;
    state.kinds = saved.kinds;
    state.selected = Math.min(state.selected, state.scene.effects.length - 1);
    state.dirty = true;
    await mount();
    render();
  }

  /* ---------- Panneau ---------- */

  function select(index) {
    state.selected = index;
    render();
  }

  function render() {
    renderList();
    renderEdit();
    renderFlows();
  }

  function renderList() {
    $('#fx-list').replaceChildren(
      ...state.scene.effects.map((fx, index) => {
        const row = document.createElement('li');
        row.className = index === state.selected ? 'on' : '';
        row.innerHTML = `
          <input type="checkbox" ${fx.off ? '' : 'checked'} title="Afficher" />
          <span>${fx.label ?? NAMES[fx.type] ?? fx.type} <span class="type">${fx.type}${fx.auto ? ' · auto' : ''}</span></span>
          <button title="Enlever (Suppr)">✕</button>`;
        row.onclick = (event) => !event.target.closest('input, button') && select(index);
        row.querySelector('input').onchange = (event) => {
          remember();
          if (event.target.checked) delete fx.off;
          else fx.off = true;
          state.dirty = true;
        };
        row.querySelector('button').onclick = () => remove(index);
        return row;
      }),
    );
  }

  async function remove(index) {
    if (index < 0) return;
    remember();
    state.scene.effects.splice(index, 1);
    state.selected = -1;
    state.dirty = true;
    await mount();
    render();
  }

  function field(label, input) {
    const name = document.createElement('label');
    name.textContent = label;
    return [name, input];
  }

  function numberInput(value, change) {
    const input = document.createElement('input');
    input.type = 'number';
    input.step = Math.abs(value) < 5 && !Number.isInteger(value) ? '0.01' : '1';
    input.value = value;
    input.onfocus = remember;
    input.oninput = () => input.value !== '' && change(Number(input.value));
    return input;
  }

  function renderPlace() {
    const fx = state.scene.effects[state.selected];
    if (!fx) return;
    for (const key of ['x', 'y', 'angle', 'scale']) {
      const input = $(`#place-${key}`);
      if (input && document.activeElement !== input)
        input.value = fx.place?.[key] ?? (key === 'scale' ? 1 : 0);
    }
  }

  function renderEdit() {
    const box = $('#fx-edit');
    const fx = state.scene.effects[state.selected];
    if (!fx) {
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
    const changed = () => (state.dirty = true);
    title(fx.label ?? NAMES[fx.type] ?? fx.type);

    const name = document.createElement('input');
    name.value = fx.label ?? '';
    name.onfocus = remember;
    name.onchange = () => {
      fx.label = name.value;
      changed();
      renderList();
    };
    nodes.push(...field('Nom', name));

    // Le plan : derrière un calque, ou au premier plan.
    const plane = document.createElement('select');
    plane.append(new Option('Premier plan', ''));
    for (const layer of state.scene.layers.filter((l) => l.file)) {
      const piece = state.project.pieces.find((p) => p.id === layer.id);
      plane.append(new Option(`Derrière ${piece?.label ?? layer.id}`, layer.id));
    }
    plane.value = fx.before ?? '';
    plane.disabled = Boolean(fx.attach || fx.frame);
    plane.title = plane.disabled ? `Suit le calque ${fx.attach ?? fx.frame}` : '';
    plane.onchange = async () => {
      remember();
      if (plane.value) fx.before = plane.value;
      else delete fx.before;
      changed();
      await mount();
    };
    nodes.push(...field('Plan', plane));

    title('Position');
    for (const [key, label, rest] of [
      ['x', 'Décalage x', 0],
      ['y', 'Décalage y', 0],
      ['angle', 'Rotation °', 0],
      ['scale', 'Taille', 1],
    ]) {
      const input = numberInput(fx.place?.[key] ?? rest, (value) => {
        fx.place = { x: 0, y: 0, angle: 0, scale: 1, ...fx.place, [key]: value };
        changed();
      });
      input.id = `place-${key}`;
      if (key === 'scale') input.step = '0.05';
      nodes.push(...field(label, input));
    }

    title('Réglages');
    for (const [key, value] of Object.entries(fx)) {
      if (HIDDEN.has(key)) continue;
      let input;
      if (typeof value === 'number') {
        input = numberInput(value, (v) => {
          fx[key] = v;
          changed();
        });
      } else if (key === 'blend') {
        input = document.createElement('select');
        for (const blend of BLENDS) input.append(new Option(blend, blend));
        input.value = value;
      } else if (key === 'kind') {
        input = document.createElement('select');
        for (const [kind, label] of Object.entries(KINDS)) input.append(new Option(label, kind));
        input.value = value;
      } else if (isColor(key, value) || isColors(key, value)) {
        input = document.createElement('div');
        input.className = 'colors';
        const list = isColors(key, value) ? value : [value];
        list.forEach((color, i) => {
          const pick = document.createElement('input');
          pick.type = 'color';
          pick.value = hex(color);
          pick.onfocus = remember;
          pick.oninput = () => {
            if (isColors(key, value)) fx[key][i] = rgb(pick.value);
            else fx[key] = rgb(pick.value);
            changed();
          };
          input.append(pick);
        });
      } else {
        input = document.createElement('input');
        input.value = JSON.stringify(value);
        input.onfocus = remember;
        input.oninput = () => {
          try {
            fx[key] = JSON.parse(input.value);
            input.classList.remove('bad');
            changed();
          } catch {
            input.classList.add('bad');
          }
        };
      }
      if (input.tagName === 'SELECT')
        input.onchange = () => {
          remember();
          fx[key] = input.value || undefined;
          if (!input.value) delete fx[key];
          changed();
        };
      nodes.push(...field(key, input));
    }
    box.replaceChildren(...nodes);
  }

  function renderFlows() {
    const kinds = ['', ...Object.keys(state.presets.flows)];
    $('#flow-list').replaceChildren(
      ...state.scene.layers
        .filter((layer) => layer.file)
        .map((layer) => {
          const piece = state.project.pieces.find((p) => p.id === layer.id);
          const row = document.createElement('li');
          row.innerHTML = `<span>${piece?.label ?? layer.id}</span><select aria-label="Matière"></select>`;
          const select = row.querySelector('select');
          for (const kind of kinds) select.append(new Option(kind || 'immobile', kind));
          select.value = state.kinds[layer.id] ?? (layer.flow ? 'feu' : '');
          if (!layer.flow) select.value = '';
          select.onchange = () => {
            remember();
            state.kinds[layer.id] = select.value;
            // Le flow vit dans le shader : il change sans remonter la carte.
            layer.flow = select.value ? clone(state.presets.flows[select.value]) : null;
            state.dirty = true;
          };
          return row;
        }),
    );
  }

  /* ---------- Commandes ---------- */

  async function add() {
    const label = $('#fx-preset').value;
    remember();
    const fx = { ...clone(state.presets.effects[label]), label };
    // Derrière le premier sujet : un effet ne couvre pas un visage par défaut.
    const subject = state.project.pieces.find(
      (p) => p.tag === 'personnage' || p.tag === 'créature',
    );
    if (subject && !['halo', 'glint', 'burst', 'flame'].includes(fx.type)) fx.before = subject.id;
    state.scene.effects.push(fx);
    state.selected = state.scene.effects.length - 1;
    state.dirty = true;
    await mount();
    render();
  }

  async function save() {
    if (!state.scene) return;
    await busy(() =>
      post(`/api/card/${state.name}/vfx`, {
        effects: state.scene.effects,
        layers: flows(),
        kinds: state.kinds,
      }),
    );
    for (const piece of state.project.pieces) {
      if (state.kinds[piece.id]) piece.vfx = state.kinds[piece.id];
      else delete piece.vfx;
    }
    state.dirty = false;
  }

  async function auto() {
    if (!confirm('Refaire les effets automatiques ? Ceux ajoutés à la main restent.')) return;
    remember();
    if (state.dirty) await save();
    state.scene = await busy(() => post(`/api/card/${state.name}/vfx/auto`));
    state.selected = -1;
    await mount();
    render();
  }

  $('#vfx-play').onclick = () => setPlaying(!state.playing);
  $('#vfx-time').oninput = () => {
    if (state.playing) setPlaying(false);
    state.time = Number($('#vfx-time').value);
    $('#vfx-card').dataset.cardTime = String(state.time);
  };
  $('#vfx-effects').onchange = () =>
    ($('#vfx-card').dataset.cardEffects = $('#vfx-effects').checked ? 'on' : 'off');
  $('#vfx-undo').onclick = undo;
  $('#vfx-save').onclick = save;
  $('#fx-add').onclick = add;
  $('#vfx-auto').onclick = auto;

  function key(event) {
    if (event.target.closest?.('input, select')) return false;
    if (event.key === ' ') {
      event.preventDefault();
      setPlaying(!state.playing);
    } else if (event.key === 'Delete' || event.key === 'Backspace') remove(state.selected);
    else if ((event.ctrlKey || event.metaKey) && event.key === 'z') {
      event.preventDefault();
      undo();
    } else if ((event.ctrlKey || event.metaKey) && event.key === 's') {
      event.preventDefault();
      save();
    } else if (event.key === 'Escape') select(-1);
    else return false;
    return true;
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
