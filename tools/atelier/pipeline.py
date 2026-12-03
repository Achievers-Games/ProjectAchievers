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

from project_store import REPO, WORKSHOP, TAGS, read_project, write_project, load_mask, slug

sys.path.insert(0, str(WORKSHOP))
from card_kit import Card, release  # noqa: E402
import depth  # noqa: E402
import paint  # noqa: E402
import rig  # noqa: E402
import vfx  # noqa: E402

# La façade historique reste importable par les scripts de fabrication existants.
from parallax import (
    RATIO, RESERVE, RESERVE_Y, BACKGROUND, FRONT, TRAVEL, PLANE_TAG,
    frame, cut_edge, parallax_at, collage, scene_field, stretch_depth,
    anchor_field, depth_mesh, feet_row, trim_below_feet, depths_for, ground_depth, fit_view,
)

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
