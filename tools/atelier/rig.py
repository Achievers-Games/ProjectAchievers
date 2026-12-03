"""Le rig de l'atelier : squelette automatique, poids (skinning 2D) et mouvements de repos.

- Un **personnage** reçoit les os de sa pose, estimée par YOLO (bassin, buste, tête, bras,
  avant-bras, cuisses, tibias). Les articulations invisibles sont laissées de côté.
- Une **créature**, ou un personnage dont la pose n'est pas trouvée, reçoit une colonne de trois os
  (bas, milieu, haut) le long de sa silhouette.
- Les **poids** viennent de `card.skin` : chaque point suit l'os le plus proche en restant dans la
  matière ; un segment bouge d'un bloc et seule l'articulation plie, le dessin n'est jamais étiré.
  La tête est rigide.
- Les **mouvements** de départ sont un repos discret : respiration du buste, tête qui suit le
  pointeur, bras qui se balancent à peine, jambes posées.

Les os d'une pièce portent son identifiant en préfixe (`piece-1:head`) : une scène a un seul
squelette, partagé par tous ses calques.
"""

import json
import math
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile

import cv2
import numpy as np

RIGGED = ("personnage", "créature")
ACCENT_PREFIX = "atelier-rig:"
_pose = None

# Des mouvements en radians, d'amplitude faible : le rig se voit au geste, pas au repos.
# Le bassin et la base ne bougent pas : les jambes en dépendent, et des pieds qui montent et
# descendent flottent sur leur sol (les nains de Deep Rock).
IDLE = {
    "chest": [{"wave": 1.1, "shape": "breath", "angle": -0.012}],
    "head": [{"wave": 0.8, "angle": 0.01}],
    "arm-l": [{"wave": 1, "angle": 0.025}],
    "arm-r": [{"wave": 1, "angle": -0.025, "phase": 0.5}],
    "forearm-l": [{"wave": 1, "angle": 0.03, "phase": -0.6}],
    "forearm-r": [{"wave": 1, "angle": -0.03, "phase": -0.1}],
    "milieu": [{"wave": 1.1, "shape": "breath", "angle": 0.01}],
    "haut": [{"wave": 0.8, "angle": 0.015}],
}
LOOK = {"head": [1, 0.8, 0.008], "haut": [1, 0.8, 0.008]}


def detector():
    global _pose
    if _pose is None:
        from ultralytics import YOLO

        weights = Path.home() / ".cache" / "atelier" / "yolo11x-pose.pt"
        weights.parent.mkdir(parents=True, exist_ok=True)
        _pose = YOLO(str(weights) if weights.exists() else "yolo11x-pose.pt")
        if not weights.exists() and Path(_pose.ckpt_path or "").exists():
            shutil.move(_pose.ckpt_path, weights)
    return _pose


def poses(rgb):
    """Les points de chaque personnage de l'image : `[17, 3]` (x, y, confiance), format COCO."""
    global _pose
    from card_kit import release

    try:
        result = detector()(rgb[..., ::-1], imgsz=1280, conf=0.2, verbose=False)[0]
        found = [] if result.keypoints is None else list(result.keypoints.data.cpu().numpy())
        del result
        return found
    finally:
        # Le modèle laisse la place à LaMa et SAM sur une carte de 6 Go.
        _pose = None
        release()


def bones_from_pose(points, mask, prefix):
    """Les os d'un personnage d'après ses 17 points ; `None` si le buste manque."""
    solid = cv2.dilate((mask > 0.3).astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
    h, w = mask.shape

    def at(k):
        x, y, c = points[k]
        if c < 0.45 or not (0 <= int(x) < w and 0 <= int(y) < h) or not solid[int(y), int(x)]:
            return None
        return np.array([x, y], np.float32)

    def mid(a, b):
        return None if a is None or b is None else (a + b) / 2

    shoulders, hips = mid(at(5), at(6)), mid(at(11), at(12))
    if shoulders is None:
        return None
    if hips is None:
        # Un buste coupé par le cadre : le bassin est posé sous les épaules.
        width = np.linalg.norm(at(5) - at(6))
        hips = shoulders + np.array([0, 1.6 * width], np.float32)
    up = shoulders - hips
    axis = up / max(1e-3, float(np.linalg.norm(up)))
    neck = shoulders + 0.12 * up
    # La tête monte dans l'axe du buste : un visage de profil ne la couche pas sur le côté.
    face = [p for p in (at(0), at(1), at(2), at(3), at(4)) if p is not None]
    reach = 2.0 * float(np.linalg.norm(np.mean(face, axis=0) - neck)) if face else 0.45 * float(np.linalg.norm(up))
    top = neck + axis * reach
    waist = (hips + shoulders) / 2
    out = []

    def bone(name, parent, origin, tip):
        out.append({"id": f"{prefix}:{name}", "parent": f"{prefix}:{parent}" if parent else None,
                    "origin": [int(round(v)) for v in origin], "tip": [int(round(v)) for v in tip]})

    # Le torse (épaules, hanches) appartient au buste : un bras qui passe devant ne l'emporte pas.
    corners = [at(5), at(6), at(12), at(11)]
    if all(c is not None for c in corners):
        center = np.mean(corners, axis=0)
        torso = [[int(round(v)) for v in center + 0.85 * (c - center)] for c in corners]
    else:
        torso = None
    bone("pelvis", None, hips, waist)
    bone("chest", "pelvis", waist, neck)
    if torso:
        out[-1]["torso"] = torso
    bone("head", "chest", neck, top)
    for side, (s, e, wr) in {"l": (5, 7, 9), "r": (6, 8, 10)}.items():
        shoulder, elbow, wrist = at(s), at(e), at(wr)
        if shoulder is None or elbow is None:
            continue
        bone(f"arm-{side}", "chest", shoulder, elbow)
        if wrist is not None:
            # La main suit l'avant-bras : l'os déborde un peu au-delà du poignet.
            bone(f"forearm-{side}", f"arm-{side}", elbow, wrist + 0.35 * (wrist - elbow))
    for side, (hp, kn, an) in {"l": (11, 13, 15), "r": (12, 14, 16)}.items():
        hip, knee, ankle = at(hp), at(kn), at(an)
        if hip is None or knee is None:
            continue
        bone(f"thigh-{side}", "pelvis", hip, knee)
        if ankle is not None:
            bone(f"shin-{side}", f"thigh-{side}", knee, ankle + 0.25 * (ankle - knee))
    return out


def spine(mask, prefix):
    """Trois os du bas vers le haut de la silhouette, au centre de chaque tranche."""
    ys, xs = np.nonzero(mask > 0.5)
    y0, y1 = int(ys.min()), int(ys.max())

    def center(y):
        row = np.nonzero(mask[int(y)] > 0.5)[0]
        return [int(row.mean()) if len(row) else int(xs.mean()), int(y)]

    levels = [y1 - 0.08 * (y1 - y0), y0 + 0.62 * (y1 - y0), y0 + 0.32 * (y1 - y0), y0]
    names = ["bas", "milieu", "haut"]
    return [{"id": f"{prefix}:{name}", "parent": f"{prefix}:{names[k - 1]}" if k else None,
             "origin": center(levels[k]), "tip": center(levels[k + 1])} for k, name in enumerate(names)]


def with_motion(bones):
    for bone in bones:
        name = bone["id"].split(":", 1)[1]
        bone.setdefault("motion", json.loads(json.dumps(IDLE.get(name, []))))
        if name in LOOK:
            bone.setdefault("look", LOOK[name])
    return bones


def mesh_for(mask, step=10):
    """Le maillage d'un calque skinné : une case tous les `step` pixels sur toute sa matière."""
    ys, xs = np.nonzero(mask > 0.01)
    x0, y0 = max(0, int(xs.min()) - 2), max(0, int(ys.min()) - 2)
    x1, y1 = min(mask.shape[1], int(xs.max()) + 3), min(mask.shape[0], int(ys.max()) + 3)
    w, h = x1 - x0, y1 - y0
    cols, rows = max(4, round(w / step)), max(4, round(h / step))
    share = cv2.resize((mask[y0:y1, x0:x1] > 0.5).astype(np.float32), (cols, rows), interpolation=cv2.INTER_AREA)
    return {"deform": [], "rect": [x0, y0, w, h], "grid": [cols, rows],
            "filled": ["".join("1" if v > 0.35 else "0" for v in line) for line in share]}


def rigid_parts(bones, mask):
    """Ce qui ne plie jamais : la tête (un disque autour de son os) et le torse du buste (`torso`,
    le quadrilatère épaules-hanches), coupés à la matière."""
    out = {}
    for bone in bones:
        if bone.get("torso"):
            shape = np.zeros(mask.shape, np.uint8)
            cv2.fillPoly(shape, [np.array(bone["torso"], np.int32)], 1)
            out[bone["id"]] = (shape > 0) & (mask > 0.3)
        if bone["id"].split(":", 1)[1] not in ("head",):
            continue
        (ox, oy), (tx, ty) = bone["origin"], bone["tip"]
        center = ((ox + tx) / 2, (oy + ty) / 2)
        radius = 0.62 * np.hypot(tx - ox, ty - oy)
        disk = np.zeros(mask.shape, np.uint8)
        cv2.circle(disk, (int(center[0]), int(center[1])), int(radius), 1, -1)
        out[bone["id"]] = (disk > 0) & (mask > 0.3)
    return out


def skin_layer(card, layer, bones, mask):
    layer["mesh"] = mesh_for(mask)
    layer["skin"] = card.skin(mask, bones, rigid=rigid_parts(bones, mask), step=6)


# Une pièce découpée à part suit un os de son porteur, d'un bloc : un grand geste ne s'étire pas,
# et la matière que la pièce couvrait a été refaite dessous par la reconstruction.
LIMBS = {
    "bras": ("forearm", "arm", "haut"),
    "arme": ("forearm", "arm", "haut", "milieu"),
    "jambe": ("shin", "thigh", "bas"),
    "tête": ("head", "haut"),
    "aile": ("chest", "milieu", "haut"),
    "cape": ("chest", "milieu"),
    "queue": ("pelvis", "bas"),
}


def _segment_distance(point, bone):
    (ox, oy), (tx, ty) = bone["origin"], bone.get("tip", bone["origin"])
    dx, dy = tx - ox, ty - oy
    t = 0 if not dx and not dy else max(0, min(1, ((point[0] - ox) * dx + (point[1] - oy) * dy) / (dx * dx + dy * dy)))
    return math.hypot(ox + dx * t - point[0], oy + dy * t - point[1])


def follow_bone(piece, mask, bones, carriers):
    """L'os que suit une pièce membre : celui du bon type, chez le porteur qu'elle touche le plus."""
    kinds = LIMBS.get(piece["tag"])
    if not kinds:
        return None
    grown = cv2.dilate((mask > 0.5).astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
    touch = {carrier: int((grown & (other > 0.5)).sum()) for carrier, other in carriers.items()}
    if not touch or max(touch.values()) == 0:
        return None
    carrier = max(touch, key=touch.get)
    ys, xs = np.nonzero(mask > 0.5)
    center = (float(xs.mean()), float(ys.mean()))
    own = [bone for bone in bones if bone["id"].startswith(carrier + ":")]
    for kind in kinds:
        chosen = [bone for bone in own if bone["id"].split(":", 1)[1].split("-")[0] == kind]
        if chosen:
            return min(chosen, key=lambda bone: _segment_distance(center, bone))["id"]
    return min(own, key=lambda bone: _segment_distance(center, bone))["id"] if own else None


def follow_layer(card, layer, bone, mask):
    layer["follow"] = bone["id"]
    layer["mesh"] = mesh_for(mask, step=16)
    layer["skin"] = card.skin(mask, [bone], step=8)


def attach_limbs(card, project, layers, skeleton, folder):
    """Rattache chaque pièce membre à l'os de son porteur."""
    from project_store import load_mask

    shape = (card.height, card.width)
    carriers = {p["id"]: load_mask(folder, p["id"], shape) for p in project["pieces"]
                if p["tag"] in RIGGED and any(b["id"].startswith(p["id"] + ":") for b in skeleton)}
    by_id = {bone["id"]: bone for bone in skeleton}
    for piece in project["pieces"]:
        layer = layers.get(piece["id"])
        if layer is None or piece["tag"] in RIGGED:
            continue
        layer.pop("follow", None)
        mask = load_mask(folder, piece["id"], shape)
        bone = (mask > 0.5).any() and follow_bone(piece, mask, skeleton, carriers)
        if bone:
            follow_layer(card, layer, by_id[bone], mask)


def auto_rig(folder):
    """Le squelette et les poids de chaque personnage et créature de la carte."""
    from card_kit import Card
    from project_store import load_mask, read_project

    folder = Path(folder)
    project = read_project(folder)
    card = Card(folder / "prepare-art.py")
    shape = (card.height, card.width)
    layers = {layer["id"]: layer for layer in card.scene["layers"]}
    pieces = [p for p in project["pieces"] if p["tag"] in RIGGED and p["id"] in layers]
    found = poses(card.rgb) if any(p["tag"] == "personnage" for p in pieces) else []
    for layer in layers.values():
        if layer.pop("skin", None) is not None:
            layer.pop("mesh", None)
    skeleton = []
    for piece in pieces:
        mask = load_mask(folder, piece["id"], shape)
        if not (mask > 0.5).any():
            continue
        bones = None
        if piece["tag"] == "personnage" and found:
            # La pose dont le plus de points tombent dans la pièce.
            score = [sum(1 for x, y, c in p if c > 0.45 and 0 <= int(y) < shape[0] and 0 <= int(x) < shape[1]
                         and mask[int(y), int(x)] > 0.5) for p in found]
            best = int(np.argmax(score))
            if score[best] >= 5:
                bones = bones_from_pose(found[best], mask, piece["id"])
        bones = with_motion(bones or spine(mask, piece["id"]))
        skin_layer(card, layers[piece["id"]], bones, mask)
        skeleton += bones
    card.scene["skeleton"] = {"bones": skeleton}
    attach_limbs(card, project, layers, skeleton, folder)
    for key in list(card.scene.get("curves", {})):
        if key.startswith(ACCENT_PREFIX):
            del card.scene["curves"][key]
    write_scene(folder, card.scene)
    return card.scene


def update_skins(card, layer_ids):
    """Recalcule les poids des pièces modifiées et retire les os des calques supprimés."""
    from project_store import load_mask

    layers = {layer["id"]: layer for layer in card.scene["layers"]}
    bones = card.scene.get("skeleton", {}).get("bones", [])
    own = {key: [] for key in layers}
    for bone in bones:
        piece = bone["id"].partition(":")[0]
        if piece in own:
            own[piece].append(bone)
    if "skeleton" in card.scene:
        card.scene["skeleton"]["bones"] = [bone for bone in bones if bone["id"].partition(":")[0] in layers]
        used = {term.get("curve") for group in own.values() for bone in group for term in bone.get("motion", [])}
        curves = card.scene.get("curves", {})
        for key in list(curves):
            if key.startswith(ACCENT_PREFIX) and key not in used:
                del curves[key]
    by_id = {bone["id"]: bone for bone in card.scene.get("skeleton", {}).get("bones", [])}
    for piece in layer_ids & layers.keys():
        layer = layers[piece]
        mask = load_mask(card.dir, piece, (card.height, card.width))
        eligible = [bone for bone in own[piece] if bone["id"] not in layer.get("skinExclude", [])]
        if eligible and (mask > 0.02).any():
            skin_layer(card, layer, eligible, mask)
        elif layer.get("follow") in by_id and (mask > 0.02).any():
            # Une pièce membre garde son os : seule sa grille suit la nouvelle matière.
            follow_layer(card, layer, by_id[layer["follow"]], mask)
        elif layer.pop("skin", None) is not None:
            layer.pop("mesh", None)
            layer.pop("follow", None)


def validate_bones(bones, layer_ids, limit):
    by_id = {}
    for bone in bones:
        identifier = bone.get("id", "")
        piece, _, name = identifier.partition(":")
        if piece not in layer_ids or not name or identifier in by_id:
            raise ValueError(f"Os invalide : {identifier}")
        for field in ("origin", "tip"):
            point = bone.get(field, bone.get("origin"))
            if not isinstance(point, list) or len(point) != 2 or not all(
                isinstance(value, (int, float)) and -limit <= value <= limit for value in point
            ):
                raise ValueError(f"Coordonnées invalides : {identifier}")
        by_id[identifier] = bone
    for identifier in by_id:
        visited = {identifier}
        parent = by_id[identifier].get("parent")
        while parent:
            if parent in visited or parent not in by_id or parent.split(":")[0] != identifier.split(":")[0]:
                raise ValueError(f"Parent invalide : {identifier}")
            visited.add(parent)
            parent = by_id[parent].get("parent")


def apply_follows(card, follows):
    """Les os choisis pour les pièces rattachées ; `null` détache la pièce."""
    from project_store import load_mask

    by_id = {bone["id"]: bone for bone in card.scene.get("skeleton", {}).get("bones", [])}
    for layer in card.scene["layers"]:
        if layer["id"] not in follows:
            continue
        bone = follows[layer["id"]]
        if bone is None:
            if layer.pop("follow", None) is not None:
                layer.pop("skin", None)
                layer.pop("mesh", None)
            continue
        if bone not in by_id or bone.split(":")[0] == layer["id"]:
            raise ValueError(f"Os inconnu pour {layer['id']} : {bone}")
        mask = load_mask(card.dir, layer["id"], (card.height, card.width))
        if (mask > 0.02).any():
            follow_layer(card, layer, by_id[bone], mask)


def update_accents(scene, accents):
    period = scene.get("period", 7.6)
    for name, times in accents.items():
        if (not name.startswith(ACCENT_PREFIX) or not isinstance(times, list) or len(times) != 4
                or not all(isinstance(value, (int, float)) and math.isfinite(value) for value in times)
                or not 0 <= times[0] < times[1] <= times[2] < times[3] <= period):
            raise ValueError(f"Temps invalides pour l'accent : {name}")
    curves = {key: value for key, value in scene.get("curves", {}).items() if not key.startswith(ACCENT_PREFIX)}
    scene["curves"] = {**curves, **accents}


def save(folder, body):
    """Les os, les mouvements et les poids peints de l'onglet Animation. Les calques dont un os a
    bougé (`reskin`) reçoivent des poids recalculés ; les autres gardent ceux envoyés."""
    from card_kit import Card

    card = Card(Path(folder) / "prepare-art.py")
    scene = card.scene
    bones = [{key: value for key, value in bone.items() if key != "pose"} for bone in body["bones"]]
    validate_bones(bones, {layer["id"] for layer in scene["layers"]}, 4 * max(card.width, card.height))
    scene["skeleton"] = {"bones": bones}
    if "accents" in body:
        update_accents(scene, body["accents"])
    for layer in scene["layers"]:
        if layer["id"] in body.get("skins", {}):
            layer["skin"] = body["skins"][layer["id"]]
    update_skins(card, set(body.get("reskin", [])))
    apply_follows(card, body.get("follows", {}))
    write_scene(folder, scene)
    return scene


def write_scene(folder, scene):
    data = json.dumps(scene, indent=2, ensure_ascii=False) + "\n"
    with NamedTemporaryFile(dir=folder, delete=False) as file:
        path = Path(file.name)
    try:
        path.write_text(data, encoding="utf-8", newline="\n")
        path.replace(Path(folder) / "scene.json")
    finally:
        path.unlink(missing_ok=True)
