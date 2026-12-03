"""Le traitement d'une image pour l'atelier : une illustration devient un dossier de carte.

Chaque carte vit dans `<sortie>/<nom>/` :
    source.jpg        l'image d'origine, convertie
    project.json      les pièces (nom, tag, ordre), le cadrage, l'état et les contrôles
    masks/<id>.png    le masque de chaque pièce, retouchable dans l'atelier
    scene.json …      la carte elle-même, au format du moteur partagé (`card-engine.js`)

`prepare()` fait la passe automatique. `rebuild()` refait la carte à partir des masques retouchés,
sans relancer la détection : c'est ce qu'appelle l'atelier après chaque retouche.
"""

import json
import traceback
import shutil
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
WORKSHOP = REPO / "static" / "_proto"
sys.path.insert(0, str(WORKSHOP))
from card_kit import Card, release  # noqa: E402
import depth  # noqa: E402
import paint  # noqa: E402
import rig  # noqa: E402
import vfx  # noqa: E402

RATIO = 460 / 215
RESERVE = 24  # La parallaxe du fond : la fenêtre garde cette marge de chaque côté.
# En hauteur aussi : le décor monte de 6 px et les sujets de 4 px sous le pointeur. Sans marge, une
# bande vide apparaît et un personnage coupé par le bord de l'image montre sa coupe.
RESERVE_Y = 8

# Les tags proposés dans l'atelier, et l'ordre de dessin par défaut (du fond vers l'avant).
TAGS = {
    "décor-proche": 10,
    "créature": 20,
    "personnage": 30,
    "jambe": 31,
    "bras": 32,
    "aile": 33,
    "queue": 34,
    "cape": 35,
    "tête": 40,
    "arme": 45,
    "équipement": 46,
    "accessoire": 47,
    "premier-plan": 60,
    "effet": 70,
}

LOADER = """// Décrite par scene.json : ce script ne fait que charger le moteur commun.
(() => {
  const folder = new URL('.', document.currentScript.src);
  let scene;
  (window.AchieversCards ??= {})['%s'] = {
    async mount(canvas, level = 3) {
      // L'atelier donne une version à chaque ouverture de page : une copie du moteur gardée en cache
      // par le navigateur ne peut pas servir (elle faisait glisser les personnages sur leur sol).
      const version = window.ATELIER_ENGINE ? `?v=${window.ATELIER_ENGINE}` : '';
      const render = await (scene ??= import(new URL(`../shared/card-engine.js${version}`, folder)).then(
        ({ loadCardScene }) => loadCardScene(folder),
      ));
      return render(canvas, level);
    },
  };
})();
"""


def slug(name):
    import re
    import unicodedata

    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-") or "carte"


def read_project(folder):
    return json.loads((folder / "project.json").read_text(encoding="utf-8"))


def write_project(folder, project):
    pending = folder / "project.tmp"
    pending.write_text(json.dumps(project, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    pending.replace(folder / "project.json")


def frame(width, height, matte):
    """La fenêtre 460:215 la plus grande, sujet centré ou à droite, et le miroir si le sujet est
    à gauche (la bannière garde la gauche pour l'avatar)."""
    w = min(width - 2 * RESERVE, round((height - 2 * RESERVE_Y) * RATIO))
    h = round(w / RATIO)
    if h > height - 2 * RESERVE_Y:
        h = height - 2 * RESERVE_Y
        w = round(h * RATIO)
    ys, xs = np.nonzero(matte > 0.5)
    if len(xs):
        weight = matte[ys, xs]
        cx = float((xs * weight).sum() / weight.sum())
        top, bottom = int(np.percentile(ys, 2)), int(np.percentile(ys, 98))
    else:
        cx, top, bottom = width / 2, 0, height
    mirror = cx < width * 0.42
    # Le sujet au centre de la fenêtre, puis un peu à droite (dans le sens final de la carte).
    shift = w * 0.08 * (-1 if mirror else 1)
    x = int(np.clip(cx - w / 2 - shift, RESERVE, width - w - RESERVE))
    # Garder la tête : la fenêtre part du haut du sujet, avec une petite marge.
    y = int(np.clip(min(top - 0.06 * h, (top + bottom) / 2 - h / 2), RESERVE_Y, height - h - RESERVE_Y))
    return [x, y, int(w), int(h)], bool(mirror)


BACKGROUND = [-RESERVE, -6]
# Le premier plan va à l'opposé du fond : 46 px d'un extrême à l'autre. Avec 35 px (comme les sujets
# des cartes faites main, +11), la parallaxe de l'atelier paraissait trop légère. +22 reste dans la
# réserve de 24 px du cadre ; +7 en hauteur dans celle de 8 px.
FRONT = [22, 7]


def cut_edge(mask, width, height, vertical_only=False):
    """Une coupe nette à l'intérieur de l'image (bord de panneau, cadre peint) : un trait droit
    vertical ou horizontal sur le contour de la pièce, ailleurs que sur le bord de l'image."""
    solid = (mask > 0.5).astype(np.uint8)
    ys, xs = np.nonzero(solid)
    if not len(xs):
        return False
    span = max(xs.max() - xs.min(), ys.max() - ys.min())
    edge = cv2.morphologyEx(solid, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) * 255
    # Le contour d'un masque est irrégulier : un bord de panneau sort en plusieurs morceaux.
    lines = cv2.HoughLinesP(edge, 1, np.pi / 180, 40, minLineLength=int(0.12 * span), maxLineGap=8)
    runs = {}
    for x0, y0, x1, y1 in ([] if lines is None else lines.reshape(-1, 4)):
        x0, y0, x1, y1 = int(x0), int(y0), int(x1), int(y1)
        length = float(np.hypot(x1 - x0, y1 - y0))
        # Un bord de panneau peut pencher un peu (Deadlock) : jusqu'à 15° de l'axe.
        lean = np.degrees(np.arctan2(abs(y1 - y0), abs(x1 - x0)))
        if lean > 75 and 4 < min(x0, x1) and max(x0, x1) < width - 5:
            key = ("x", round((x0 + x1) / 2 / 10))
        elif not vertical_only and lean < 15 and 4 < min(y0, y1) and max(y0, y1) < height - 5:
            key = ("y", round((y0 + y1) / 2 / 10))
        else:
            continue
        runs[key] = runs.get(key, 0) + length
    return any(total >= 0.3 * span for total in runs.values())


TRAVEL = FRONT[0] - BACKGROUND[0]  # 35 px entre le fond et le premier plan, d'un extrême à l'autre


def parallax_at(depth):
    """La parallaxe d'un plan à cette profondeur (0 : le fond, 1 : le premier plan)."""
    return [round(b + depth * (f - b), 1) for b, f in zip(BACKGROUND, FRONT)]


def collage(rgb):
    """Une image faite de panneaux (Deadlock) : au moins deux bords quasi verticaux, longs de
    45 % de sa hauteur. Une parallaxe entre plans y ferait sortir chaque sujet de son panneau."""
    height, width = rgb.shape[:2]
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(cv2.GaussianBlur(gray, (5, 5), 0), 40, 120)
    lines = cv2.HoughLinesP(edges, 1, np.pi / 360, 60, minLineLength=int(0.45 * height), maxLineGap=20)
    xs = []
    for x0, y0, x1, y1 in ([] if lines is None else lines.reshape(-1, 4)):
        lean = np.degrees(np.arctan2(abs(int(y1) - int(y0)), abs(int(x1) - int(x0))))
        mid = (x0 + x1) / 2
        if lean > 80 and 0.05 * width < mid < 0.95 * width:
            xs.append(mid)
    # Des bords distincts, écartés d'au moins un dixième de l'image.
    borders = []
    for x in sorted(xs):
        if not borders or x - borders[-1] > 0.1 * width:
            borders.append(x)
    return len(borders) >= 2


def scene_field(soil, width):
    """La profondeur qui déforme le décor, lissée à grande échelle (environ 80 px) : le bas proche
    avance, le haut lointain recule, en douceur. Suivie à 3 px près, elle détachait un bout de rocher
    de sa corniche et étirait la matière ; découpée en plans, elle coupait une pente en ligne droite."""
    return cv2.GaussianBlur(soil, (0, 0), max(20.0, width * 0.04))


def stretch_depth(depth_map, view):
    """La profondeur recalée sur ce que montre la carte : le plus lointain visible à 0, le plus
    proche à 1. Sans cela, le premier plan de Deep Rock plafonnait à 0,68 et bougeait à peine."""
    x, y, w, h = view
    window = depth_map[y:y + h, x:x + w]
    low, high = np.percentile(window, 3), np.percentile(window, 97)
    return np.clip((depth_map - low) / max(high - low, 1e-3), 0, 1).astype(np.float32)


def anchor_field(field, anchors):
    """Le décor autour d'un personnage posé bouge exactement comme lui : sous ses pieds, avec une
    marge, le champ prend sa profondeur, puis rejoint le reste en douceur. Sans cela, la pente douce
    du champ faisait glisser ses deux pieds en sens opposés (le tireur de Deep Rock sur sa corniche)."""
    height, width = field.shape
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    weight = np.zeros_like(field)
    target = np.zeros_like(field)
    for feet, x0, x1, top, value in anchors:
        half = max(20.0, (x1 - x0) / 2)
        cx = (x0 + x1) / 2
        span = max(feet - top, 40)
        # Un noyau plein autour des pieds, qui s'éteint sur une centaine de pixels.
        dx = np.maximum(0, np.abs(xx - cx) - half * 1.3)
        dy = np.maximum(0, np.maximum(yy - (feet + 30), (feet - span * 0.6) - yy))
        w = np.exp(-((dx / 90) ** 2 + (dy / 70) ** 2))
        stronger = w > weight
        target[stronger] = value
        weight = np.maximum(weight, w)
    return field * (1 - weight) + target * weight


def depth_mesh(field, rect, ref, cell=24, step=12):
    """Le maillage d'un calque de décor qui suit `field` : chaque sommet se décale selon la
    profondeur, au-delà de `ref` (déformation `depth` du moteur)."""
    import base64

    x0, y0, w, h = rect
    cols, rows = w // step + 2, h // step + 2
    ys = np.clip(y0 + np.arange(rows) * step, 0, field.shape[0] - 1)
    xs = np.clip(x0 + np.arange(cols) * step, 0, field.shape[1] - 1)
    grid = np.clip(np.round(field[np.ix_(ys, xs)] * 255), 0, 255).astype(np.uint8)
    deform = {"type": "depth", "grid": [int(x0), int(y0), step, int(cols), int(rows)],
              "depth": base64.b64encode(grid.tobytes()).decode(), "ref": ref,
              "amount": [FRONT[0] - BACKGROUND[0], FRONT[1] - BACKGROUND[1]]}
    return {"rect": [int(x0), int(y0), int(w), int(h)], "grid": [max(4, round(w / cell)), max(4, round(h / cell))],
            "deform": [deform]}


PLANE_TAG = "décor-proche"


def feet_row(mask):
    """La ligne des pieds : la plus basse où la silhouette garde au moins 30 % de sa largeur. Une
    traînée fine sous les bottes (un débord de SAM dans le rocher) n'en est pas : prise pour les
    pieds, elle donnait au nain de Deep Rock la profondeur d'un sol 50 px plus bas."""
    widths = (mask > 0.5).sum(axis=1)
    if not widths.any():
        return None
    rows = np.nonzero(widths >= 0.3 * widths.max())[0]
    return int(rows.max())


def trim_below_feet(mask):
    """Retire d'un personnage ce qui pend sous ses pieds : une traînée fine n'est pas un corps."""
    row = feet_row(mask)
    if row is None:
        return mask
    out = mask.copy()
    out[row + 4:] = 0
    return out


def depths_for(pieces, masks, depth, flat, field):
    """La profondeur de chaque pièce.

    - Un plan de décor peint à la main (tag `décor-proche`) a la profondeur médiane de sa partie
      visible ; il bouge d'un bloc.
    - Un personnage ou un objet posé prend exactement celle de ce qui le porte : le plan sous ses
      pieds, ou le décor déformé (`field`) à l'endroit de ses pieds. Sinon il glisserait.
    - Ce qui ne repose sur rien (un insecte en vol) garde sa propre profondeur.
    - Des pièces qui se touchent (une cavalière et sa monture) partagent la même.
    Renvoie aussi les appuis sur le décor : `(ligne des pieds, x0, x1, haut, profondeur)`."""
    anchors = []
    if flat:
        return {piece["id"]: 0.0 for piece in pieces}, anchors
    planes = [p for p in pieces if p["tag"] == PLANE_TAG and (masks[p["id"]] > 0.5).any()]
    others = [p for p in pieces if p not in planes]
    out = {}
    for plane in planes:
        mine = masks[plane["id"]] > 0.5
        rest = [masks[p["id"]] for p in others]
        visible = mine & ~(np.max(np.stack(rest), axis=0) > 0.05) if rest else mine
        out[plane["id"]] = round(float(np.median(depth[visible if visible.any() else mine])), 2)
    # Les pièces qui se touchent forment un groupe.
    ids = [p["id"] for p in others]
    group = {i: i for i in ids}

    def root(i):
        while group[i] != i:
            i = group[i]
        return i

    solid = {i: masks[i] > 0.5 for i in ids}
    near = {i: cv2.dilate(solid[i].astype(np.uint8), np.ones((9, 9), np.uint8)) > 0 for i in ids}
    by_id = {p["id"]: p for p in others}
    for piece in others:
        support = piece.get("support_v2")
        if support in group:
            group[root(piece["id"])] = root(support)
    for n, a in enumerate(ids):
        for b in ids[n + 1:]:
            if any(by_id[i].get("support") == "flying" for i in (a, b)):
                continue
            if (near[a] & solid[b]).any():
                group[root(a)] = root(b)
    teams = {}
    for i in ids:
        teams.setdefault(root(i), []).append(i)
    height = depth.shape[0]
    for team in teams.values():
        together = np.max(np.stack([masks[i] for i in team]), axis=0) > 0.5
        ys, xs = np.nonzero(together)
        if not len(xs):
            out.update({i: 0.0 for i in team})
            continue
        own = float(np.median(depth[together]))
        if any(by_id[i].get("support") == "flying" for i in team):
            out.update({i: round(own, 2) for i in team})
            continue
        bottom = feet_row(together)
        band = (ys >= bottom - max(3, int(0.06 * (bottom - ys.min())))) & (ys <= bottom)
        columns = xs[band]
        ys = ys[band]
        row = min(bottom + 6, height - 1)
        feet = float(np.median(depth[ys, columns]))
        below = float(np.median(cv2.GaussianBlur(depth, (0, 0), 3)[row, columns]))
        value = own
        # Posé sur un plan : le plan est juste sous ses pieds. Posé sur le fond : le sol juste
        # dessous est à la profondeur des pieds. Sinon, en vol, la pièce garde la sienne.
        support = [plane for plane in planes if (masks[plane["id"]][row, columns] > 0.5).mean() > 0.5]
        if support:
            value = max(out[plane["id"]] for plane in support)
        elif abs(below - feet) < 0.15 or bottom >= height - 4:
            value = float(np.median(field[row, columns]))
            anchors.append((bottom, int(columns.min()), int(columns.max()), int(ys.min()), round(value, 2)))
        out.update({i: round(value, 2) for i in team})
    return out, anchors


def ground_depth(depth, pieces_mask):
    """La profondeur du décor seul : sous les pièces, celle de leur entourage est prolongée."""
    hidden = cv2.dilate((pieces_mask > 0.05).astype(np.uint8), np.ones((13, 13), np.uint8))
    return cv2.inpaint((depth * 255).astype(np.uint8), hidden, 7, cv2.INPAINT_TELEA).astype(np.float32) / 255


def fit_view(view, width, height):
    """La fenêtre ramenée dans les réserves de parallaxe, resserrée autour de son centre."""
    x, y, w, h = view
    w = min(w, width - 2 * RESERVE, round((height - 2 * RESERVE_Y) * RATIO))
    h = round(w / RATIO)
    cx, cy = view[0] + view[2] / 2, view[1] + view[3] / 2
    x = int(np.clip(round(cx - w / 2), RESERVE, width - w - RESERVE))
    y = int(np.clip(round(cy - h / 2), RESERVE_Y, height - h - RESERVE_Y))
    return [x, y, int(w), int(h)]


ANIMALS = {"bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"}
_detector = None


def detect(card):
    """Les personnages et créatures de l'image, un par un (YOLO, segmentation d'instances)."""
    global _detector
    if _detector is None:
        from ultralytics import YOLO

        # Les poids vivent hors du dépôt ; ultralytics les télécharge au premier lancement.
        weights = Path.home() / ".cache" / "atelier" / "yolo11x-seg.pt"
        weights.parent.mkdir(parents=True, exist_ok=True)
        _detector = YOLO(str(weights) if weights.exists() else "yolo11x-seg.pt")
        if not weights.exists() and Path(_detector.ckpt_path or "").exists():
            shutil.move(_detector.ckpt_path, weights)
    result = _detector(card.rgb[..., ::-1], conf=0.2, imgsz=1280, verbose=False)[0]
    # YOLO ne sert qu'une fois par image : il laisse la place à SAM et LaMa.
    _detector = None
    release()
    found = []
    if result.masks is None:
        return found
    for box, cls, score, mask in zip(result.boxes.xyxy.cpu().numpy(), result.boxes.cls.cpu().numpy(),
                                     result.boxes.conf.cpu().numpy(), result.masks.data.cpu().numpy()):
        name = result.names[int(cls)]
        tag = "personnage" if name == "person" else "créature" if name in ANIMALS else "accessoire"
        full = cv2.resize(mask.astype(np.float32), (card.width, card.height), interpolation=cv2.INTER_LINEAR)
        found.append({"tag": tag, "kind": name, "score": float(score), "box": [int(v) for v in box], "mask": full})
    return found


OPEN_LABELS = {"a character": "personnage", "a person": "personnage", "a warrior": "personnage",
               "a robot": "personnage", "a creature": "créature", "a monster": "créature", "an animal": "créature"}


def _overlap(a, b):
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    small = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return inter / max(1, small)


def detect_open(card, known):
    """Les personnages et créatures que YOLO, entraîné sur des photos, ne voit pas dans une
    illustration de jeu (les nains de Deep Rock) : OWLv2, guidé par du texte, sur des tuiles carrées.
    Les boîtes déjà trouvées (`known`) sont ignorées."""
    import torch
    from transformers import Owlv2ForObjectDetection, Owlv2Processor

    from card_kit import release

    texts = [list(OPEN_LABELS)]
    processor = Owlv2Processor.from_pretrained("google/owlv2-base-patch16-ensemble")
    model = Owlv2ForObjectDetection.from_pretrained("google/owlv2-base-patch16-ensemble")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = model.to(device).eval()
    picture = Image.fromarray(card.rgb)
    side = min(card.height, card.width)
    starts = sorted(set(list(range(0, max(1, card.width - side), side // 2)) + [card.width - side]))
    found = []
    try:
        for x in starts:
            tile = picture.crop((x, 0, x + side, side))
            inputs = processor(text=texts, images=tile, return_tensors="pt").to(device)
            with torch.no_grad():
                out = model(**inputs)
            res = processor.post_process_grounded_object_detection(
                out, threshold=0.3, target_sizes=torch.tensor([[side, side]]).to(device))[0]
            for box, score, label in zip(res["boxes"].cpu().numpy(), res["scores"].cpu().numpy(),
                                         res["labels"].cpu().numpy()):
                box = [int(box[0]) + x, int(box[1]), int(box[2]) + x, int(box[3])]
                found.append((float(score), texts[0][int(label)], box))
    finally:
        del model
        release()
    total = card.width * card.height
    kept = []
    for score, label, box in sorted(found, reverse=True):
        area = (box[2] - box[0]) * (box[3] - box[1])
        if area > 0.35 * total or any(_overlap(box, other) > 0.5 for other in known + [k["box"] for k in kept]):
            continue
        rough = np.zeros((card.height, card.width), np.float32)
        rough[box[1]:box[3], box[0]:box[2]] = 1
        kept.append({"tag": OPEN_LABELS[label], "kind": label.split()[-1], "score": score, "box": box, "mask": rough})
    return kept


def pieces_from_matte(card, matte):
    """Les pièces de départ. Chaque personnage ou créature détecté devient une pièce, son contour
    affiné par SAM ; ce qui reste du sujet détouré devient une pièce à part."""
    total = card.width * card.height
    # Un détourage qui couvre presque toute l'image n'a pas trouvé de sujet : on ne s'y fie pas.
    trusted = matte if (matte > 0.5).mean() < 0.55 else np.zeros_like(matte)
    pieces, taken = [], np.zeros_like(matte)
    items = detect(card)
    try:
        items += detect_open(card, [item["box"] for item in items])
    except Exception:  # noqa: BLE001 — sans OWLv2, YOLO seul
        traceback.print_exc()
    for item in sorted(items, key=lambda item: -(item["box"][2] - item["box"][0]) * (item["box"][3] - item["box"][1])):
        x0, y0, x1, y1 = item["box"]
        if (x1 - x0) * (y1 - y0) < total * 0.0006:
            continue
        rough = item["mask"] > 0.5
        ys, xs = np.nonzero(rough)
        if not len(xs):
            continue
        # Des points sûrs à l'intérieur de l'instance guident SAM ; une boîte d'OWLv2 n'a pas de
        # masque : son axe vertical, là où se trouve le corps, sert de guide.
        if (rough.sum() == (x1 - x0) * (y1 - y0)) and "score" in item:
            cx = (x0 + x1) // 2
            points = [(cx, int(y0 + (y1 - y0) * f)) for f in (0.3, 0.5, 0.7)]
        else:
            inner = cv2.erode(rough.astype(np.uint8), np.ones((9, 9), np.uint8))
            iy, ix = np.nonzero(inner) if inner.any() else (ys, xs)
            pick = np.linspace(0, len(ix) - 1, 5).astype(int)
            points = [(int(ix[k]), int(iy[k])) for k in pick]
        try:
            mask = card.sam((x0, y0, x1, y1), points)
        except Exception:  # noqa: BLE001 — SAM indisponible : le masque de YOLO suffit
            mask = cv2.GaussianBlur(rough.astype(np.float32), (0, 0), 1)
        # SAM peut déborder sur le décor : il reste près de l'instance trouvée.
        mask = mask * cv2.dilate(rough.astype(np.uint8), np.ones((25, 25), np.uint8))
        overlap = (mask > 0.5) & (taken > 0.5)
        if overlap.sum() > 0.6 * max(1, (mask > 0.5).sum()):
            continue
        mask = mask * (1 - taken)
        if item["tag"] == "personnage":
            mask = trim_below_feet(mask)
        taken = np.maximum(taken, mask)
        n = len(pieces) + 1
        pieces.append({"id": f"piece-{n}", "label": f"{item['tag'].capitalize()} {n}", "tag": item["tag"],
                       "detected": item["kind"], "mask": mask})
    rest = np.clip(trusted - cv2.dilate(taken, np.ones((5, 5), np.uint8)), 0, 1)
    solid = (rest > 0.5).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(solid)
    for label in range(1, count):
        if stats[label, cv2.CC_STAT_AREA] < total * 0.002:
            continue
        keep = cv2.dilate((labels == label).astype(np.uint8), np.ones((5, 5), np.uint8))
        n = len(pieces) + 1
        pieces.append({"id": f"piece-{n}", "label": f"Sujet {n}", "tag": "personnage" if not pieces else "accessoire",
                       "detected": "détourage", "mask": rest * keep})
    return pieces


def background_for(card, hole, picture=None):
    """Le décor sans le sujet. LaMa prolonge la matière (nuages, forêt, roche) ; la membrane lisse
    ne sert qu'aux vrais aplats (ciel uni, brume), où LaMa laisse des traînées. Le choix se fait
    point par point d'après le grain du voisinage, avec une transition douce : un seul choix pour
    toute l'image étalait un flou sur un dinosaure entier (ARK)."""
    picture = card.rgb if picture is None else picture
    gray = cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY).astype(np.float32)
    detail = np.abs(gray - cv2.GaussianBlur(gray, (0, 0), 3))
    # Le grain dans le trou est celui de ses bords, prolongé vers l'intérieur.
    grain = cv2.inpaint(np.clip(detail * 10, 0, 255).astype(np.uint8), hole, 15, cv2.INPAINT_TELEA)
    grain = cv2.GaussianBlur(grain.astype(np.float32) / 10, (0, 0), 25)
    weight = np.clip((grain - 2.0) / 2.5, 0, 1)
    texture = weight[hole > 0]
    lama = card.fill(picture, hole)
    if texture.size and texture.min() >= 0.999:
        filled, method = lama, "lama"
    else:
        sky = card.sky(picture, hole)
        mix = weight[..., None]
        filled = (lama.astype(np.float32) * mix + sky.astype(np.float32) * (1 - mix)).round().astype(np.uint8)
        method = "lama" if texture.mean() > 0.8 else "membrane" if texture.mean() < 0.2 else "lama + membrane"
    result = np.where(hole[..., None] > 0, filled, picture).astype(np.uint8)
    # Puis un modèle de diffusion repeint la matière que LaMa a floutée (forêt, nuages, roche).
    # Seule la bande proche du bord du trou peut se voir : une pièce qui se décale en découvre au
    # plus 35 px. Le modèle ne repeint qu'elle. Au cœur d'un grand trou, il inventait (un chat sur
    # Sekiro, des pavés sur Deep Rock) là où personne ne regarde. Un aplat (ciel uni, brume) reste
    # à la membrane : le modèle y inventerait des formes.
    inner = cv2.distanceTransform((hole > 0).astype(np.uint8), cv2.DIST_L2, 5)
    grainy = ((hole > 0) & (weight > 0.35) & (inner <= 48)).astype(np.uint8)
    if paint.available() and grainy.sum() > 400:
        result = paint.repaint(result, grainy)
        method += " + peinture"
    return result, method


def initialize(source, folder, preserve_size=False):
    (folder / "masks").mkdir(parents=True, exist_ok=True)
    with Image.open(source) as image:
        picture = image.convert("RGB")
    if not preserve_size and picture.height < 620:
        scale = 620 / picture.height
        picture = picture.resize((round(picture.width * scale), 620), Image.LANCZOS)
    picture.save(folder / "source.jpg", quality=95)
    scene = {"engine": 2, "view": [0, 0, 1, 1], "period": 7.6, "curves": {},
             "background": {"file": "bg.jpg", "parallax": BACKGROUND, "size": [picture.width, picture.height]},
             "layers": [], "effects": []}
    (folder / "scene.json").write_text(json.dumps(scene), encoding="utf-8")


def prepare(source, out_dir, name=None):
    """La passe automatique : cadrage, détourage, pièces, décor et carte."""
    name = name or slug(Path(source).stem)
    folder = Path(out_dir) / name
    initialize(source, folder)
    card = Card(folder / "prepare-art.py")
    matte = card.matte()
    release("birefnet-general")
    pieces = pieces_from_matte(card, matte)
    release("sam")
    # Le cadrage suit les sujets, pas les effets ni le décor autour d'eux.
    framed = [piece["mask"] for piece in pieces if piece["tag"] not in ("effet", PLANE_TAG)]
    subject = np.max(np.stack(framed), axis=0) if framed else matte
    view, mirror = frame(card.width, card.height, subject)
    for piece in pieces:
        Image.fromarray((piece.pop("mask") * 255).round().astype(np.uint8)).save(folder / "masks" / f"{piece['id']}.png")
    project = {"name": name, "title": Path(source).stem, "source": str(source), "view": view, "mirror": mirror,
               "pieces": pieces, "status": "à revoir", "checks": {}}
    write_project(folder, project)
    project = rebuild(folder)
    vfx.auto_effects(folder)
    rig.auto_rig(folder)
    return project


def load_mask(folder, piece_id, shape):
    path = folder / "masks" / f"{piece_id}.png"
    if not path.exists():
        return np.zeros(shape, np.float32)
    return np.asarray(Image.open(path).convert("L")).astype(np.float32) / 255


def rebuild(folder, changed_masks=None):
    """Refait la carte à partir des masques et du projet : décor, calques, scène et contrôles."""
    folder = Path(folder)
    project = read_project(folder)
    card = Card(folder / "prepare-art.py")
    shape = (card.height, card.width)
    pieces = project["pieces"]
    if project.get("order") != "manual":
        pieces = sorted(pieces, key=lambda piece: TAGS.get(piece["tag"], 50))
    # L'éditeur montre l'ordre effectivement dessiné ; après une sauvegarde
    # explicite, le serveur le marque manuel et aucune catégorie ne le retrie.
    project["pieces"] = pieces
    masks = {piece["id"]: load_mask(folder, piece["id"], shape) for piece in pieces}
    union = np.max(np.stack(list(masks.values())), axis=0) if masks else np.zeros(shape, np.float32)
    view = fit_view(project["view"], card.width, card.height)
    # La profondeur de la scène donne la parallaxe : chaque plan à la sienne, chaque sujet celle de
    # ce qui le porte. Tout bouge d'un bloc, sans déformation, comme sur les cartes faites main.
    flat = project.get("flat_v2") or collage(card.rgb)
    scene_depth = np.zeros(shape, np.float32) if flat else stretch_depth(depth.estimate(card), view)
    field = scene_field(ground_depth(scene_depth, union), card.width)
    auto, anchors = depths_for(pieces, masks, scene_depth, flat, field)
    field = anchor_field(field, anchors)
    manual = {"décor": 0.0, "devant": 1.0}
    depth_of = {piece["id"]: manual.get(piece.get("plane"), auto[piece["id"]]) for piece in pieces}

    # Le décor n'est refait que sous les pièces (4 px de marge pour leur liseré) : une pièce qui se
    # décale ne découvre que sa propre place. Ailleurs, la source reste telle quelle, sinon le repos
    # montrerait du décor inventé autour des personnages.
    hole = card.grow(union, 4) if union.any() else np.zeros(shape, np.uint8)
    if hole.any() and not project.get("flat_v2"):
        background, method = background_for(card, hole)
        check = card.check(background, hole)
    else:
        background, method, check = card.rgb.copy(), "aucun", {"seam": 0, "worst": 0, "at": [0, 0]}

    # Les calques du fond vers l'avant ; chaque pièce garde la matière de celles qu'elle couvre.
    old = {layer["id"]: layer for layer in card.scene.get("layers", [])}
    layers = []
    if not flat:
        # Le décor d'un seul tenant, déformé à grande échelle : aucune coupe, aucun bloc détaché.
        layers.append({"id": "decor-lointain", "file": "bg.jpg", "parallax": parallax_at(0),
                       "mesh": depth_mesh(field, [0, 0, card.width, card.height], 0.0)})
    for k, piece in enumerate(pieces):
        mask = masks[piece["id"]]
        if not (mask > 0.01).any():
            continue
        above = [masks[p["id"]] for p in pieces[k + 1 :]]
        covered = np.max(np.stack(above), axis=0) if above else np.zeros(shape, np.float32)
        alpha = np.clip(mask, 0, 1)
        # Les couleurs de bord compensent le décor refait dès 5 % d'opacité : en dessous de 35 %, le
        # décor clair d'un brouillard faisait un liseré autour des personnages (The Witcher 3).
        colors = np.where(alpha[..., None] > 0.97, card.rgb, card.solve(background, np.maximum(alpha, 0.05)))
        if covered.any() and not project.get("flat_v2"):
            # Là où une pièce plus proche la couvre, la matière continue dessous.
            hidden = (card.grow(covered, 3) > 0) & (alpha > 0.5)
            if hidden.any():
                colors = card.fill(colors, hidden.astype(np.uint8))
        file = f"{piece['id']}.png"
        card.layer(file, piece["label"], alpha, colors)
        layer = old.get(piece["id"], {"id": piece["id"]})
        layer.update({"id": piece["id"], "file": file})
        # Une pièce reste rigide : seul le décor se déforme.
        if layer.get("mesh") and any(d.get("type") == "depth" for d in layer["mesh"].get("deform", [])):
            layer.pop("mesh")
        piece["depth_auto"] = auto[piece["id"]]
        piece.pop("plane_auto", None)
        layer["parallax"] = [0, 0] if project.get("flat_v2") else parallax_at(depth_of[piece["id"]])
        # Une matière peinte vit par son flow ; un flow retiré à la main (`null`) reste retiré.
        if piece.get("vfx") in vfx.FLOWS and "flow" not in layer:
            layer["flow"] = vfx.flow_for(piece["vfx"], mask)
        layers.append(layer)
    # L'ancien décor proche calculé ne doit pas traîner dans le dossier de la carte.
    (folder / "decor-proche.png").unlink(missing_ok=True)
    project["depth"] = {"collage": flat, "plans": {p["id"]: depth_of[p["id"]] for p in pieces if p["tag"] == PLANE_TAG}}
    project["view"] = fit_view(project["view"], card.width, card.height)
    card.scene.update({"view": project["view"], "mirror": project["mirror"], "layers": layers})
    if project.get("flat_v2"):
        card.scene["background"]["parallax"] = [0, 0]
    if project["mirror"]:
        card.scene["fill"] = "#000"
    edition = {"id": project["name"], "glow": "#ffc88a", "atmosphere": "wisps", "sound": None, "shots": []}
    edition_path = folder / "edition.json"
    if edition_path.exists():
        edition = {**edition, **json.loads(edition_path.read_text(encoding="utf-8")), "id": project["name"]}
    edition_path.write_text(json.dumps(edition, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (folder / "cards.js").write_text(LOADER % project["name"], encoding="utf-8")
    # Un simple recadrage préserve les poids peints. Seuls les nouveaux masques les recalculent.
    skinned = {layer["id"] for layer in layers if "skin" in layer}
    rig.update_skins(card, skinned if changed_masks is None else skinned.intersection(changed_masks))
    metrics = card.finish(background)
    project["checks"] = {
        "décor": {"méthode": method, **check, "ok": check["seam"] < 40},
        "recomposition": {"écart": metrics["gap"], "ok": metrics["gap"] < 3},
        "poids": {"octets": metrics["bytes"], "ok": metrics["bytes"] < 3 * 1024 * 1024},
    }
    write_project(folder, project)
    return project


def sam_mask(folder, box, points):
    """Une pièce désignée par des points (et une boîte), découpée par SAM."""
    card = Card(Path(folder) / "prepare-art.py")
    return card.sam(tuple(int(v) for v in box), [tuple(int(v) for v in p) for p in points])


def copy_engine(out_dir):
    """Le moteur partagé à côté des cartes, comme dans l'atelier : `../shared/card-engine.js`."""
    shared = Path(out_dir) / "shared"
    shared.mkdir(parents=True, exist_ok=True)
    shutil.copy(WORKSHOP / "shared" / "card-engine.js", shared / "card-engine.js")
