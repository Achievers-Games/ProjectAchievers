// L'atelier des cartes : la file, la retouche des masques et l'aperçu de la carte.
import { createAnim } from './anim.js';
import { createVfx } from './vfx.js';

const $ = (selector) => document.querySelector(selector);
const TAGS = [
  'personnage',
  'tête',
  'bras',
  'jambe',
  'aile',
  'queue',
  'cape',
  'arme',
  'équipement',
  'accessoire',
  'créature',
  'décor-proche',
  'premier-plan',
  'effet',
];
const COLORS = [
  '#ff5a5a',
  '#4fd17a',
  '#4f8cff',
  '#f2c84b',
  '#d15ae6',
  '#3fd6e0',
  '#ff9a3c',
  '#a0a0ff',
  '#9be15d',
  '#ff7fb0',
];

const state = {
  items: [],
  name: null,
  project: null,
  source: null,
  masks: new Map(),
  tints: new Map(),
  dirty: new Set(),
  selected: null,
  tool: 'brush',
  view: 'masks',
  level: 3,
  zoom: { scale: 1, x: 0, y: 0 },
  undo: [],
  sam: [],
  background: null,
  unmount: null,
  tab: 'decoupe',
};

/* ---------- Échanges avec le serveur ---------- */

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers:
      options.body && typeof options.body === 'string'
        ? { 'Content-Type': 'application/json' }
        : {},
    ...options,
  });
  if (!response.ok) {
    const text = await response.text();
    let detail = text;
    try {
      detail = JSON.parse(text).detail ?? text;
    } catch {
      // Le texte brut suffit.
    }
    throw new Error(detail);
  }
  return response.headers.get('content-type')?.includes('json') ? response.json() : response;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

async function busy(task, message = 'Calcul en cours…') {
  const status = $('#busy');
  status.textContent = message;
  status.hidden = false;
  const panels = document.querySelectorAll('header nav, aside, main');
  panels.forEach((panel) => (panel.inert = true));
  try {
    return await task();
  } catch (error) {
    alert(error.message);
    throw error;
  } finally {
    status.hidden = true;
    panels.forEach((panel) => (panel.inert = false));
    syncBuildState();
  }
}

const image = (src) =>
  new Promise((resolve, reject) => {
    const node = new Image();
    node.onload = () => resolve(node);
    node.onerror = reject;
    node.src = src;
  });

/* ---------- File ---------- */

async function refreshQueue() {
  state.items = await api('/api/queue');
  const filter = $('#filter').value;
  const list = $('#items');
  list.replaceChildren(
    ...state.items
      .filter((item) => !filter || item.status === filter)
      .map((item) => {
        const row = document.createElement('li');
        row.className = item.name === state.name ? 'on' : '';
        const warnings = Object.values(item.checks ?? {}).filter(
          (check) => check.ok === false,
        ).length;
        row.innerHTML = `<span>${item.name}</span><span class="state" data-s="${item.status}">${item.status}${warnings ? ` · ${warnings} !` : ''}</span>`;
        row.title = item.error ?? (item.verdict ? `Diagnostic v2 : ${item.verdict}` : item.file);
        row.onclick = () =>
          item.status !== 'en attente' &&
          item.status !== 'en cours' &&
          open(item.name).catch(console.error);
        return row;
      }),
  );
  const item = selectedItem();
  if (state.buildPreview === state.name && state.buildPreview && item && !('rebuild' in item)) {
    const name = state.name;
    state.buildPreview = null;
    const project = await api(`/api/card/${name}`);
    if (state.name === name && !state.dirty.size) {
      state.project = project;
      state.background = null;
      vfx.reset();
      anim.reset();
      renderChecks();
      if (state.tab === 'decoupe') setView(state.view);
    }
  }
  syncBuildState();
}

function selectedItem() {
  return state.items.find((item) => item.name === state.name);
}

function syncBuildState() {
  if (!$('#busy').hidden) return;
  const item = selectedItem();
  const pending = item && 'rebuild' in item && item.status !== 'erreur';
  document
    .querySelectorAll('header nav, main, #side')
    .forEach((panel) => (panel.inert = !!pending));
  const message = $('#build-status');
  message.textContent = pending
    ? 'Masques sauvegardés. Reconstruction en arrière-plan.'
    : (item?.error ?? '');
  message.hidden = !message.textContent;
  message.title = message.textContent;
}

/* ---------- Ouvrir une carte ---------- */

function maskCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function loadMask(id) {
  const { width, height } = state.source;
  const canvas = maskCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  try {
    const picture = await image(`/cards/${state.name}/masks/${id}.png?t=${Date.now()}`);
    ctx.drawImage(picture, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height);
    // Le masque est en niveaux de gris : il devient l'opacité d'un blanc.
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i + 3] = data.data[i];
      data.data[i] = data.data[i + 1] = data.data[i + 2] = 255;
    }
    ctx.putImageData(data, 0, 0);
  } catch {
    // Une pièce neuve commence vide.
  }
  return canvas;
}

async function open(name) {
  if (state.opening || name === state.name) return;
  if (state.dirty.size && !confirm('Des retouches ne sont pas enregistrées. Les abandonner ?'))
    return;
  state.opening = true;
  try {
    const pane = panes[state.tab];
    if (pane?.dirty) await pane.save();
    await busy(() => loadProject(name));
  } finally {
    state.opening = false;
  }
}

async function loadProject(name) {
  const [project, source] = await Promise.all([
    api(`/api/card/${name}`),
    image(`/cards/${name}/source.jpg?t=${Date.now()}`),
  ]);
  panes[state.tab]?.leave();
  stopCard();
  state.name = name;
  if ('rebuild' in (selectedItem() ?? {})) {
    state.buildPreview = name;
    state.tab = 'decoupe';
    document.body.dataset.tab = state.tab;
  }
  state.project = project;
  state.source = source;
  state.background = null;
  state.masks.clear();
  state.tints.clear();
  state.dirty.clear();
  state.undo = [];
  state.sam = [];
  for (const piece of state.project.pieces) state.masks.set(piece.id, await loadMask(piece.id));
  state.selected = state.project.pieces[0]?.id ?? null;
  $('#empty').hidden = true;
  $('#mirror').checked = state.project.mirror;
  fitView();
  renderPieces();
  renderChecks();
  refreshQueue();
  vfx.reset();
  anim.reset();
  if (panes[state.tab]) await panes[state.tab].enter(name, state.project);
  else setView(state.view);
}

/* ---------- Pièces ---------- */

const colorOf = (id) =>
  COLORS[state.project.pieces.findIndex((piece) => piece.id === id) % COLORS.length];

function renderPieces() {
  const list = $('#pieces');
  list.replaceChildren(
    ...state.project.pieces.map((piece, index) => {
      const row = document.createElement('li');
      row.className = piece.id === state.selected ? 'on' : '';
      row.innerHTML = `
        <span class="swatch" style="background:${colorOf(piece.id)}"></span>
        <input value="${piece.label}" aria-label="Nom de la pièce" />
        <button title="Supprimer la pièce" data-act="delete">✕</button>
        <div class="row">
          <select aria-label="Tag">${TAGS.map((tag) => `<option ${tag === piece.tag ? 'selected' : ''}>${tag}</option>`).join('')}</select>
          <select aria-label="Plan" title="Parallaxe : « auto » suit la profondeur de la scène, « décor » colle au fond, « devant » au premier plan">
            <option value="" ${piece.plane ? '' : 'selected'}>auto (profondeur ${piece.depth_auto ?? '?'})</option>
            <option ${piece.plane === 'décor' ? 'selected' : ''}>décor</option>
            <option ${piece.plane === 'devant' ? 'selected' : ''}>devant</option>
          </select>
          <button title="Plus loin" data-act="down" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button title="Plus près" data-act="up" ${index === state.project.pieces.length - 1 ? 'disabled' : ''}>↓</button>
        </div>`;
      row.onclick = (event) => {
        if (event.target.closest('input, select, button')) return;
        state.selected = piece.id;
        renderPieces();
        draw();
      };
      row.querySelector('input').onchange = (event) => {
        piece.label = event.target.value;
        state.dirty.add('project');
      };
      const [tagSelect, planeSelect] = row.querySelectorAll('select');
      tagSelect.onchange = (event) => {
        piece.tag = event.target.value;
        state.dirty.add('project');
      };
      planeSelect.onchange = (event) => {
        if (event.target.value) piece.plane = event.target.value;
        else delete piece.plane;
        state.dirty.add('project');
      };
      row.querySelectorAll('[data-act]').forEach((button) => {
        button.onclick = () => {
          const pieces = state.project.pieces;
          if (button.dataset.act === 'delete') {
            if (!confirm(`Supprimer « ${piece.label} » ?`)) return;
            pieces.splice(index, 1);
            state.masks.delete(piece.id);
            if (state.selected === piece.id) state.selected = pieces[0]?.id ?? null;
          } else {
            const other = button.dataset.act === 'up' ? index + 1 : index - 1;
            [pieces[index], pieces[other]] = [pieces[other], pieces[index]];
          }
          state.dirty.add('project');
          renderPieces();
          draw();
        };
      });
      return row;
    }),
  );
}

function addPiece(fromCanvas) {
  const used = new Set(state.project.pieces.map((piece) => piece.id));
  let n = state.project.pieces.length + 1;
  while (used.has(`piece-${n}`)) n++;
  const id = `piece-${n}`;
  state.project.pieces.push({ id, label: `Pièce ${n}`, tag: 'accessoire' });
  const { width, height } = state.source;
  const canvas = maskCanvas(width, height);
  if (fromCanvas) canvas.getContext('2d').drawImage(fromCanvas, 0, 0);
  state.masks.set(id, canvas);
  state.dirty.add(id);
  state.dirty.add('project');
  state.selected = id;
  renderPieces();
  draw();
  return id;
}

function renderChecks() {
  const checks = state.project?.checks ?? {};
  const text = {
    décor: (c) =>
      `Décor (${c.méthode}) : raccord ${c.seam}${c.ok ? '' : `, à revoir vers ${c.at.join(', ')}`}`,
    recomposition: (c) => `Recomposition : écart ${c.écart}`,
    poids: (c) => `Poids : ${(c.octets / 1e6).toFixed(2)} Mo`,
  };
  $('#checks').replaceChildren(
    ...Object.entries(checks).map(([key, check]) => {
      const row = document.createElement('li');
      row.dataset.ok = String(check.ok);
      row.textContent = text[key]?.(check) ?? key;
      return row;
    }),
  );
  const report = state.project?.import_v2;
  if (report) {
    const summary = document.createElement('li');
    summary.textContent = `Diagnostic v2 : ${report.verdict}`;
    $('#checks').append(summary);
    for (const piece of report.unattached ?? []) {
      const row = document.createElement('li');
      row.dataset.ok = 'false';
      row.textContent = `${piece} · os d’attache manquant`;
      $('#checks').append(row);
    }
    for (const entity of report.issues) {
      for (const issue of entity.problemes ?? []) {
        const row = document.createElement('li');
        row.dataset.ok = String(issue.niveau !== 'erreur');
        row.textContent = `${entity.label} · ${issue.message}`;
        $('#checks').append(row);
      }
    }
  }
}

/* ---------- Affichage ---------- */

const canvas = $('#view');
const ctx = canvas.getContext('2d');

function fitView() {
  const box = $('#stage').getBoundingClientRect();
  const scale = Math.min(box.width / state.source.width, box.height / state.source.height) * 0.96;
  state.zoom = {
    scale,
    x: (box.width - state.source.width * scale) / 2,
    y: (box.height - state.source.height * scale) / 2,
  };
}

function tinted(id) {
  // Le masque coloré, recalculé seulement après une retouche.
  let tint = state.tints.get(id);
  if (!tint) {
    const mask = state.masks.get(id);
    tint = maskCanvas(mask.width, mask.height);
    const g = tint.getContext('2d');
    g.fillStyle = colorOf(id);
    g.fillRect(0, 0, tint.width, tint.height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(mask, 0, 0);
    state.tints.set(id, tint);
  }
  return tint;
}

function draw() {
  const box = $('#stage').getBoundingClientRect();
  const ratio = devicePixelRatio;
  if (canvas.width !== Math.round(box.width * ratio)) {
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, box.width, box.height);
  if (!state.source || state.view === 'card') return;
  const { scale, x, y } = state.zoom;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = scale < 2;
  if (state.view === 'background' && state.background) ctx.drawImage(state.background, 0, 0);
  else ctx.drawImage(state.source, 0, 0);
  if (state.view === 'masks') {
    for (const piece of state.project.pieces) {
      ctx.globalAlpha = piece.id === state.selected ? 0.55 : 0.28;
      ctx.drawImage(tinted(piece.id), 0, 0);
    }
    ctx.globalAlpha = 1;
  }
  // La fenêtre de la carte ; en miroir, la carte affichera cette zone retournée.
  const [vx, vy, vw, vh] = state.project.view;
  ctx.lineWidth = 2 / scale;
  ctx.setLineDash([10 / scale, 6 / scale]);
  ctx.strokeStyle = '#f0b84a';
  ctx.strokeRect(vx, vy, vw, vh);
  ctx.setLineDash([]);
  ctx.fillStyle = '#0008';
  ctx.fillRect(0, 0, state.source.width, vy);
  ctx.fillRect(0, vy + vh, state.source.width, state.source.height - vy - vh);
  ctx.fillRect(0, vy, vx, vh);
  ctx.fillRect(vx + vw, vy, state.source.width - vx - vw, vh);
  for (const [px, py, label] of state.sam) {
    ctx.fillStyle = label ? '#3ddc84' : '#ff5a5a';
    ctx.beginPath();
    ctx.arc(px, py, 7 / scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.stroke();
  }
  ctx.restore();
  if (
    state.cursor &&
    (state.tool === 'brush' || state.tool === 'erase') &&
    state.view === 'masks'
  ) {
    ctx.strokeStyle = state.tool === 'brush' ? '#fff' : '#ff8080';
    ctx.beginPath();
    ctx.arc(
      state.cursor[0],
      state.cursor[1],
      (Number($('#size').value) * scale) / 2,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }
}

async function setView(view) {
  state.view = view;
  document
    .querySelectorAll('[data-view]')
    .forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  document.querySelectorAll('.masks-only').forEach((node) => (node.hidden = view !== 'masks'));
  document.querySelectorAll('.card-only').forEach((node) => (node.hidden = view !== 'card'));
  $('#card-host').hidden = view !== 'card';
  $('#sam-bar').hidden = view !== 'masks' || state.tool !== 'sam';
  if (view === 'background' && state.name && !state.background) {
    state.background = await image(`/cards/${state.name}/bg.jpg?t=${Date.now()}`);
  }
  if (view === 'card') await startCard();
  else stopCard();
  draw();
}

function stopCard() {
  state.unmount?.();
  state.unmount = null;
}

async function startCard() {
  stopCard();
  if (!state.name) return;
  const fresh = document.createElement('canvas');
  fresh.id = 'card';
  $('#card').replaceWith(fresh);
  fresh.dataset.cardEffects = $('#effects').checked ? 'on' : 'off';
  const edition = await api(`/cards/${state.name}/edition.json?t=${Date.now()}`).then(
    (r) => r.json?.() ?? r,
  );
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `/cards/${state.name}/cards.js?t=${Date.now()}`;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  // Le moteur est un module : le recharger lit la scène fraîche.
  state.unmount = await window.AchieversCards[edition.id].mount(fresh, state.level);
}

/* ---------- Retouche ---------- */

const toImage = (event) => {
  const box = canvas.getBoundingClientRect();
  const { scale, x, y } = state.zoom;
  return [(event.clientX - box.left - x) / scale, (event.clientY - box.top - y) / scale];
};

function snapshot(ids) {
  state.undo.push(
    ids.map((id) => {
      const mask = state.masks.get(id);
      return [
        id,
        mask
          .getContext('2d', { willReadFrequently: true })
          .getImageData(0, 0, mask.width, mask.height),
      ];
    }),
  );
  if (state.undo.length > 25) state.undo.shift();
}

function undo() {
  const last = state.undo.pop();
  if (!last) return;
  for (const [id, data] of last) {
    if (data === 'view') {
      state.project.view = id;
      continue;
    }
    state.masks.get(id)?.getContext('2d').putImageData(data, 0, 0);
    state.tints.delete(id);
    state.dirty.add(id);
  }
  draw();
}

function stroke(from, to, erase) {
  const size = Number($('#size').value);
  const paint = (id, mode) => {
    const g = state.masks.get(id).getContext('2d');
    g.globalCompositeOperation = mode;
    g.strokeStyle = '#fff';
    g.lineWidth = size;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(...from);
    g.lineTo(...to);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
    state.tints.delete(id);
    state.dirty.add(id);
  };
  paint(state.selected, erase ? 'destination-out' : 'source-over');
  // Une pièce exclusive prend sa matière aux autres.
  if (!erase && $('#exclusive').checked)
    for (const piece of state.project.pieces)
      if (piece.id !== state.selected) paint(piece.id, 'destination-out');
}

let drag = null;
canvas.addEventListener('pointerdown', (event) => {
  if (!state.source || state.view === 'card') return;
  canvas.setPointerCapture(event.pointerId);
  const point = toImage(event);
  if (event.button === 1 || state.space) {
    drag = { pan: [event.clientX, event.clientY, state.zoom.x, state.zoom.y] };
    return;
  }
  if (state.view !== 'masks') return;
  if (state.tool === 'sam') {
    state.sam.push([...point.map(Math.round), event.altKey || event.button === 2 ? 0 : 1]);
    $('#sam-count').textContent = `${state.sam.length} point${state.sam.length > 1 ? 's' : ''}`;
    draw();
    return;
  }
  if (state.tool === 'frame') {
    state.undo.push([[[...state.project.view], 'view']]);
    drag = { frame: [point, [...state.project.view]] };
    return;
  }
  if (!state.selected) return;
  snapshot(state.project.pieces.map((piece) => piece.id));
  drag = { last: point, erase: state.tool === 'erase' || event.button === 2 };
  stroke(point, point, drag.erase);
  draw();
});
canvas.addEventListener('pointermove', (event) => {
  const box = canvas.getBoundingClientRect();
  state.cursor = [event.clientX - box.left, event.clientY - box.top];
  if (drag?.pan) {
    const [sx, sy, ox, oy] = drag.pan;
    state.zoom.x = ox + event.clientX - sx;
    state.zoom.y = oy + event.clientY - sy;
  } else if (drag?.frame) {
    const [[px, py], [vx, vy, vw, vh]] = drag.frame;
    const [qx, qy] = toImage(event);
    const { width, height } = state.source;
    state.project.view = [
      Math.round(Math.min(Math.max(24, vx + qx - px), width - vw - 24)),
      // La même réserve que la passe automatique : 24 px de côté, 8 px en hauteur.
      Math.round(Math.min(Math.max(8, vy + qy - py), height - vh - 8)),
      vw,
      vh,
    ];
    state.dirty.add('project');
  } else if (drag?.last) {
    const point = toImage(event);
    stroke(drag.last, point, drag.erase);
    drag.last = point;
  }
  draw();
});
canvas.addEventListener('pointerup', () => (drag = null));
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const box = canvas.getBoundingClientRect();
    const [mx, my] = [event.clientX - box.left, event.clientY - box.top];
    const factor = Math.exp(-event.deltaY * 0.0015);
    const z = state.zoom;
    z.x = mx - (mx - z.x) * factor;
    z.y = my - (my - z.y) * factor;
    z.scale *= factor;
    draw();
  },
  { passive: false },
);

/* ---------- SAM ---------- */

async function runSam(asNew) {
  if (!state.sam.length) return;
  const xs = state.sam.map((p) => p[0]);
  const ys = state.sam.map((p) => p[1]);
  const span = Math.max(80, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const pad = span * 0.35;
  const { width, height } = state.source;
  const box = [
    Math.max(0, Math.min(...xs) - pad),
    Math.max(0, Math.min(...ys) - pad),
    Math.min(width, Math.max(...xs) + pad),
    Math.min(height, Math.max(...ys) + pad),
  ].map(Math.round);
  const response = await busy(() =>
    post(`/api/card/${state.name}/sam`, { box, points: state.sam }),
  );
  const picture = await image(URL.createObjectURL(await response.blob()));
  const cut = maskCanvas(width, height);
  const g = cut.getContext('2d', { willReadFrequently: true });
  g.drawImage(picture, 0, 0);
  const data = g.getImageData(0, 0, width, height);
  for (let i = 0; i < data.data.length; i += 4) {
    data.data[i + 3] = data.data[i];
    data.data[i] = data.data[i + 1] = data.data[i + 2] = 255;
  }
  g.putImageData(data, 0, 0);
  snapshot(state.project.pieces.map((piece) => piece.id));
  const id = asNew || !state.selected ? addPiece(cut) : state.selected;
  if (!asNew && state.selected) {
    const target = state.masks.get(id).getContext('2d');
    target.clearRect(0, 0, width, height);
    target.drawImage(cut, 0, 0);
  }
  if ($('#exclusive').checked) {
    for (const piece of state.project.pieces) {
      if (piece.id === id) continue;
      const other = state.masks.get(piece.id).getContext('2d');
      other.globalCompositeOperation = 'destination-out';
      other.drawImage(cut, 0, 0);
      other.globalCompositeOperation = 'source-over';
      state.tints.delete(piece.id);
      state.dirty.add(piece.id);
    }
  }
  state.tints.delete(id);
  state.dirty.add(id);
  state.sam = [];
  $('#sam-count').textContent = '0 point';
  draw();
}

/* ---------- Enregistrer ---------- */

async function save() {
  if (
    !state.name ||
    !$('#busy').hidden ||
    (selectedItem()?.status !== 'erreur' && 'rebuild' in (selectedItem() ?? {}))
  )
    return;
  await busy(async () => {
    const masks = {};
    for (const id of state.dirty) {
      if (id === 'project' || !state.masks.has(id)) continue;
      masks[id] = state.masks.get(id).toDataURL('image/png');
    }
    await post(`/api/card/${state.name}/draft`, {
      masks,
      pieces: state.project.pieces,
      view: state.project.view,
      mirror: state.project.mirror,
    });
    state.dirty.clear();
    state.buildPreview = state.name;
    await refreshQueue();
  }, 'Sauvegarde des masques…');
}

async function decide(status) {
  if (state.dirty.size) return save();
  if ('rebuild' in (selectedItem() ?? {})) return;
  if (vfx.dirty) await vfx.save();
  if (anim.dirty) await anim.save();
  await post(`/api/queue/${state.name}/status`, { status });
  await refreshQueue();
  // Passer à la suivante à revoir.
  const next = state.items.find((item) => item.status === 'à revoir' && item.name !== state.name);
  if (next) await open(next.name);
}

/* ---------- Onglets ---------- */

const vfx = createVfx({ $, api, post, busy });

const anim = createAnim({ $, api, post, busy });
const panes = { vfx, animation: anim };

async function setTab(tab) {
  if (state.opening || tab === state.tab) return;
  if (tab !== 'decoupe' && !state.name) return;
  state.opening = true;
  try {
    await changeTab(tab);
  } finally {
    state.opening = false;
  }
}

async function changeTab(tab) {
  // Chaque onglet enregistre en partant : la découpe refait la carte, les autres écrivent la scène.
  if (state.tab === 'decoupe' && state.dirty.size) return save();
  if (tab !== 'decoupe' && 'rebuild' in (selectedItem() ?? {})) return;
  const leaving = panes[state.tab];
  if (leaving?.dirty) await leaving.save();
  leaving?.leave();
  state.tab = tab;
  document.body.dataset.tab = tab;
  document
    .querySelectorAll('[data-tab]')
    .forEach((b) => (b.ariaCurrent = b.dataset.tab === tab ? 'page' : null));
  if (panes[tab]) {
    stopCard();
    $('#card-host').hidden = true;
    canvas.hidden = true;
    // La scène a pu changer dans un autre onglet : on la relit.
    panes[tab].reset();
    await panes[tab].enter(state.name, state.project);
  } else {
    canvas.hidden = false;
    setView(state.view);
  }
}
document
  .querySelectorAll('[data-tab]')
  .forEach((b) => (b.onclick = () => setTab(b.dataset.tab).catch((error) => alert(error.message))));

/* ---------- Commandes ---------- */

document
  .querySelectorAll('[data-view]')
  .forEach((b) => (b.onclick = () => setView(b.dataset.view)));
document.querySelectorAll('[data-tool]').forEach(
  (b) =>
    (b.onclick = () => {
      state.tool = b.dataset.tool;
      document.querySelectorAll('[data-tool]').forEach((t) => t.classList.toggle('on', t === b));
      $('#sam-bar').hidden = state.tool !== 'sam';
      draw();
    }),
);
document.querySelectorAll('[data-level]').forEach(
  (b) =>
    (b.onclick = () => {
      state.level = Number(b.dataset.level);
      document.querySelectorAll('[data-level]').forEach((t) => t.classList.toggle('on', t === b));
      startCard();
    }),
);
$('#effects').onchange = () => {
  const node = $('#card');
  node.dataset.cardEffects = $('#effects').checked ? 'on' : 'off';
};
$('#filter').onchange = refreshQueue;
$('#undo').onclick = undo;
$('#rebuild').onclick = save;
$('#add-piece').onclick = () => state.project && addPiece();
$('#sam-run').onclick = () => runSam(false);
$('#sam-new').onclick = () => runSam(true);
$('#sam-clear').onclick = () => {
  state.sam = [];
  $('#sam-count').textContent = '0 point';
  draw();
};
$('#mirror').onchange = (event) => {
  state.project.mirror = event.target.checked;
  state.dirty.add('project');
};
$('#validate').onclick = () => state.name && decide('validée');
$('#reject').onclick = () => state.name && decide('rejetée');
$('#retry').onclick = async () => {
  if (state.name && 'rebuild' in (selectedItem() ?? {})) {
    await post(`/api/queue/${state.name}/retry`);
    state.buildPreview = state.name;
    await refreshQueue();
    return;
  }
  if (!state.name || !confirm('Refaire la découpe automatique ? Les retouches seront perdues.'))
    return;
  await post(`/api/queue/${state.name}/retry`);
  state.dirty.clear();
  state.name = null;
  $('#empty').hidden = false;
  refreshQueue();
  draw();
};
addEventListener('keydown', (event) => {
  if ($('main').inert) return;
  if (panes[state.tab]) {
    panes[state.tab].key(event);
    return;
  }
  if (event.target.closest?.('input, select')) return;
  if (event.key === ' ') state.space = true;
  const keys = { b: 'brush', e: 'erase', s: 'sam', f: 'frame' };
  if ((event.ctrlKey || event.metaKey) && event.key === 'z') {
    event.preventDefault();
    undo();
  } else if ((event.ctrlKey || event.metaKey) && event.key === 's') {
    event.preventDefault();
    save();
  } else if (keys[event.key]) document.querySelector(`[data-tool="${keys[event.key]}"]`).click();
});
addEventListener('keyup', (event) => event.key === ' ' && (state.space = false));
addEventListener('resize', () => state.source && (fitView(), draw()));
function hasPendingChanges() {
  return state.dirty.size > 0 || vfx.dirty || anim.dirty;
}

if (window.chrome?.webview) {
  window.atelierCloseState = () => {
    if (state.opening || !$('#busy').hidden) return 'busy';
    return hasPendingChanges() ? 'dirty' : 'ready';
  };
} else {
  addEventListener('beforeunload', (event) => {
    if (hasPendingChanges()) event.preventDefault();
  });
}

setView('masks');
refreshQueue().then(() => {
  // La galerie ouvre une carte par `?carte=nom`.
  const wanted = new URLSearchParams(location.search).get('carte');
  if (wanted && state.items.some((item) => item.name === wanted)) open(wanted);
});
setInterval(refreshQueue, 3000);
