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
      const render = await (scene ??= import(new URL('../shared/card-engine.js', folder)).then(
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
    (folder / "project.json").write_text(json.dumps(project, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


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
FRONT = [11, 4]  # Comme les sujets des cartes faites main.


def cut_edge(mask, width, height):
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
        elif lean < 15 and 4 < min(y0, y1) and max(y0, y1) < height - 5:
            key = ("y", round((y0 + y1) / 2 / 10))
        else:
            continue
        runs[key] = runs.get(key, 0) + length
    return any(total >= 0.3 * span for total in runs.values())


def planes_for(masks, view, width, height):
    """Le plan automatique de chaque pièce : `décor` (elle bouge avec ce qui la porte) ou `devant`.

    Un sujet coupé par le bas de la carte n'a pas de contact visible : il peut s'avancer. Des pieds
    visibles ou une coupe de panneau le lient au décor : il glisserait dessus. Quand la moitié des
    pièces sont coupées par un panneau, l'image est un collage et tout reste dans le décor."""
    cut, low = {}, {}
    for piece_id, mask in masks.items():
        ys, xs = np.nonzero(mask > 0.5)
        cut[piece_id] = bool(len(xs)) and cut_edge(mask, width, height)
        low[piece_id] = bool(len(xs)) and ys.max() >= view[1] + view[3] - 4
    collage = len(cut) > 1 and sum(cut.values()) >= len(cut) / 2
    return {piece_id: "devant" if low[piece_id] and not cut[piece_id] and not collage else "décor"
            for piece_id in masks}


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


def pieces_from_matte(card, matte):
    """Les pièces de départ. Chaque personnage ou créature détecté devient une pièce, son contour
    affiné par SAM ; ce qui reste du sujet détouré devient une pièce à part."""
    total = card.width * card.height
    # Un détourage qui couvre presque toute l'image n'a pas trouvé de sujet : on ne s'y fie pas.
    trusted = matte if (matte > 0.5).mean() < 0.55 else np.zeros_like(matte)
    pieces, taken = [], np.zeros_like(matte)
    for item in sorted(detect(card), key=lambda item: -(item["box"][2] - item["box"][0]) * (item["box"][3] - item["box"][1])):
        x0, y0, x1, y1 = item["box"]
        if (x1 - x0) * (y1 - y0) < total * 0.0006:
            continue
        rough = item["mask"] > 0.5
        ys, xs = np.nonzero(rough)
        if not len(xs):
            continue
        # Des points sûrs à l'intérieur de l'instance guident SAM.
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


def background_for(card, hole):
    """Le décor sans le sujet : membrane lisse sur un fond uni (ciel, brume, aplat), LaMa sur une
    texture. Le choix se fait sur le grain du décor autour du trou."""
    ring = cv2.dilate(hole, np.ones((61, 61), np.uint8)) - hole
    gray = cv2.cvtColor(card.rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    detail = np.abs(gray - cv2.GaussianBlur(gray, (0, 0), 3))
    texture = float(np.median(detail[ring > 0])) if (ring > 0).any() else 0
    method = "sky" if texture < 3.2 else "lama"
    picture = card.sky(card.rgb, hole) if method == "sky" else card.fill(card.rgb, hole)
    return picture, method


def prepare(source, out_dir, name=None):
    """La passe automatique : cadrage, détourage, pièces, décor et carte."""
    name = name or slug(Path(source).stem)
    folder = Path(out_dir) / name
    (folder / "masks").mkdir(parents=True, exist_ok=True)
    picture = Image.open(source).convert("RGB")
    # Une image très large ou très haute garde ses pixels ; une petite est agrandie pour la netteté.
    if picture.height < 620:
        scale = 620 / picture.height
        picture = picture.resize((round(picture.width * scale), 620), Image.LANCZOS)
    picture.save(folder / "source.jpg", quality=95)
    scene = {"engine": 2, "view": [0, 0, 1, 1], "period": 7.6, "curves": {},
             "background": {"file": "bg.jpg", "parallax": BACKGROUND, "size": [picture.width, picture.height]},
             "layers": [], "effects": []}
    (folder / "scene.json").write_text(json.dumps(scene), encoding="utf-8")
    card = Card(folder / "prepare-art.py")
    matte = card.matte()
    release("birefnet-general")
    pieces = pieces_from_matte(card, matte)
    release("sam")
    # Le cadrage suit les sujets, pas les effets autour d'eux.
    framed = [piece["mask"] for piece in pieces if piece["tag"] != "effet"]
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
    pieces = sorted(project["pieces"], key=lambda piece: (TAGS.get(piece["tag"], 50), project["pieces"].index(piece)))
    masks = {piece["id"]: load_mask(folder, piece["id"], shape) for piece in pieces}
    union = np.max(np.stack(list(masks.values())), axis=0) if masks else np.zeros(shape, np.float32)
    hole = card.grow(union, 14) if union.any() else np.zeros(shape, np.uint8)
    if hole.any():
        background, method = background_for(card, hole)
        check = card.check(background, hole)
    else:
        background, method, check = card.rgb.copy(), "aucun", {"seam": 0, "worst": 0, "at": [0, 0]}
    # Les calques du fond vers l'avant ; chaque pièce garde la matière de celles qu'elle couvre.
    old = {layer["id"]: layer for layer in card.scene.get("layers", [])}
    planes = planes_for(masks, fit_view(project["view"], card.width, card.height), card.width, card.height)
    layers = []
    for k, piece in enumerate(pieces):
        mask = masks[piece["id"]]
        if not (mask > 0.01).any():
            continue
        above = [masks[p["id"]] for p in pieces[k + 1 :]]
        covered = np.max(np.stack(above), axis=0) if above else np.zeros(shape, np.float32)
        alpha = np.clip(mask, 0, 1)
        colors = np.where(alpha[..., None] > 0.97, card.rgb, card.solve(background, np.maximum(alpha, 0.35)))
        if covered.any():
            # Là où une pièce plus proche la couvre, la matière continue dessous.
            hidden = (card.grow(covered, 3) > 0) & (alpha > 0.5)
            colors = card.fill(colors, hidden.astype(np.uint8))
        file = f"{piece['id']}.png"
        card.layer(file, piece["label"], alpha, colors)
        layer = old.get(piece["id"], {"id": piece["id"]})
        layer.update({"id": piece["id"], "file": file})
        # Le plan : un personnage et ce qui le porte bougent ensemble (WORKFLOW-CREATION.md).
        piece["plane_auto"] = planes[piece["id"]]
        plane = piece.get("plane") if piece.get("plane") in ("décor", "devant") else piece["plane_auto"]
        layer["parallax"] = list(FRONT if plane == "devant" else BACKGROUND)
        # Une matière peinte vit par son flow ; un flow retiré à la main (`null`) reste retiré.
        if piece.get("vfx") in vfx.FLOWS and "flow" not in layer:
            layer["flow"] = vfx.flow_for(piece["vfx"], mask)
        layers.append(layer)
    project["view"] = fit_view(project["view"], card.width, card.height)
    card.scene.update({"view": project["view"], "mirror": project["mirror"], "layers": layers})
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
