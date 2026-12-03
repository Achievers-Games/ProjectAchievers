"""Les VFX de l'atelier : effets peints à faire vivre et effets du moteur posés automatiquement.

Deux familles, comme dans WORKFLOW-CREATION.md (« VFX dynamiques ») :

- une **matière peinte** (feu, lueur, fumée, eau), découpée à la main en pièce taguée `effet`, reçoit
  un `flow` qui la fait vivre dans le shader ;
- des **effets du moteur** (`scene.effects`) s'y ajoutent : braises au-dessus d'un feu, halo d'une
  lueur, lumière qui respire, poussières qui dégagent les visages.

Les effets posés ici portent `"auto": true` : refaire l'automatique les remplace sans toucher à ceux
ajoutés à la main.
"""

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

# Les flows validés sur les cartes du dépôt (The Witcher 3, Brawlhalla, Elden Ring, Skyrim…).
FLOWS = {
    "feu": {"type": "advect", "velocity": [3, -44], "amp": 16, "scale": 52, "rate": 0.55, "pulse": 0.6, "beat": 70},
    "feu dessiné": {"type": "warp", "velocity": [0, 70], "amp": 7, "scale": 54, "pulse": 0.15, "beat": 90},
    "fumée": {"type": "advect", "velocity": [10, -22], "amp": 18, "scale": 80, "rate": 0.3},
    "brume": {"type": "advect", "velocity": [18, -6], "amp": 22, "scale": 130, "rate": 0.2},
    "lueur": {"type": "glow", "velocity": [0, -20], "pulse": 0.9, "beat": 46},
    "eau": {"type": "warp", "velocity": [24, 4], "amp": 8, "scale": 70, "pulse": 0.35, "beat": 60},
    "portail": {"type": "advect", "velocity": [0, 0], "amp": 9, "scale": 40, "rate": 0.3, "pulse": 0.5, "beat": 50},
}


def flow_for(kind, mask=None):
    """Le flow d'une matière ; un portail tourne autour du centre de sa pièce."""
    flow = json.loads(json.dumps(FLOWS[kind]))
    if kind == "portail" and mask is not None and mask.any():
        ys, xs = np.nonzero(mask > 0.5)
        radius = 0.5 * max(xs.max() - xs.min(), ys.max() - ys.min())
        flow["swirl"] = {"center": [int(xs.mean()), int(ys.mean())], "radius": int(radius), "turn": 0.4}
    return flow


# Les effets peints ne sont pas détectés : seuils de couleur et CLIPSeg ont été essayés sur dix
# images. Ils prenaient des cheveux, une veste ou un ciel orange pour du feu et manquaient le feu de
# Sekiro. Une fausse pièce troue le décor : on désigne la matière à la main (SAM, tag `effet`).


# --- Effets du moteur ---


def _box(mask):
    ys, xs = np.nonzero(mask > 0.5)
    if not len(xs):
        return None
    return int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)


def _mean_color(rgb, mask, lift=0.0):
    inside = mask > 0.5
    color = rgb[inside].mean(axis=0) if inside.any() else np.array([255, 230, 200])
    return [int(round(c + (255 - c) * lift)) for c in color]


def faces(pieces, masks):
    """Le haut de chaque personnage, à dégager des particules (`clear`)."""
    out = []
    for piece in pieces:
        if piece["tag"] not in ("personnage", "créature", "tête"):
            continue
        box = _box(masks[piece["id"]])
        if not box:
            continue
        x, y, w, h = box
        top = masks[piece["id"]][y : y + max(1, int(0.22 * h))]
        cols = np.nonzero(top.max(axis=0) > 0.5)[0]
        cx = int(cols.mean()) if len(cols) else x + w // 2
        out.append([cx, int(y + 0.12 * h), int(max(40, 0.16 * max(w, h)))])
    return out


def auto_effects(folder):
    """Pose les effets automatiques dans `scene.json` ; ceux faits à la main restent."""
    from project_store import TAGS, load_mask, read_project

    folder = Path(folder)
    project = read_project(folder)
    scene_path = folder / "scene.json"
    scene = json.loads(scene_path.read_text(encoding="utf-8"))
    rgb = np.asarray(Image.open(folder / "source.jpg").convert("RGB"))
    background = np.asarray(Image.open(folder / "bg.jpg").convert("RGB"))
    shape = rgb.shape[:2]
    vx, vy, vw, vh = project["view"]
    pieces = project["pieces"]
    masks = {piece["id"]: load_mask(folder, piece["id"], shape) for piece in pieces}
    drawn = [layer["id"] for layer in scene["layers"] if layer.get("file")]
    order = sorted(pieces, key=lambda piece: drawn.index(piece["id"]) if piece["id"] in drawn else 99)
    subjects = [piece["id"] for piece in order if piece["tag"] in ("personnage", "créature") and piece["id"] in drawn]
    behind = subjects[0] if subjects else (drawn[0] if drawn else None)
    clear = faces(pieces, masks)

    # La lumière du décor : la zone la plus claire, floutée, dans la fenêtre.
    window = background[vy : vy + vh, vx : vx + vw].astype(np.float32)
    luma = cv2.GaussianBlur(window.mean(axis=2), (0, 0), 40)
    peak = np.unravel_index(np.argmax(luma), luma.shape)
    bright = window.reshape(-1, 3)[window.mean(axis=2).reshape(-1) >= np.percentile(window.mean(axis=2), 98.5)]
    light = [int(round(c + (255 - c) * 0.35)) for c in bright.mean(axis=0)]
    effects = [fx for fx in scene.get("effects", []) if not fx.get("auto")]
    made = []
    fire = [piece for piece in pieces if piece.get("vfx") in ("feu", "feu dessiné")]

    if luma[peak] - np.median(luma) > 38:
        cx, cy = int(vx + peak[1]), int(vy + peak[0])
        radius = int(0.36 * vw)
        # Le rectangle déborde du rayon : sinon la lumière se découpe en carré.
        made.append({"type": "mist", "label": "Lumière", "before": behind, "parallax": "background",
                     "center": [cx, cy], "inner": 16, "radius": radius, "alpha": 0.15,
                     "waves": [[0.05, 0.8]], "color": light,
                     "rect": [cx - int(radius * 1.6), vy - 20, int(radius * 3.2), vh + 40]})

    for piece in pieces:
        mask = masks[piece["id"]]
        box = _box(mask)
        if not box or piece.get("vfx") not in ("feu", "feu dessiné", "lueur"):
            continue
        x, y, w, h = box
        if piece["vfx"] == "lueur":
            made.append({"type": "halo", "label": f"Halo · {piece['label']}", "before": piece["id"],
                         "center": [x + w // 2, y + h // 2], "inner": 6, "radius": int(0.7 * max(w, h) + 40),
                         "intensity": 0.32, "middle": 0.07, "color": _mean_color(rgb, mask, 0.25)})
        else:
            made.append({"type": "drift", "kind": "ember", "label": f"Braises · {piece['label']}",
                         "area": [x - int(0.25 * w), y - int(1.3 * h), int(1.5 * w), int(1.6 * h)],
                         "colors": [[255, 176, 90], [255, 120, 40]], "wind": [6, -46], "size": [0.9, 2.6],
                         "sway": 12, "count": max(12, min(36, (w * h) // 2500)), "streak": 2.5, "blend": "lighter"})

    wind = [8, -30] if fire else [14, -7]
    dust = {"type": "drift", "label": "Poussière", "area": [vx - 20, vy, vw + 40, vh],
            "colors": [light, [int(c + (255 - c) * 0.6) for c in light]], "wind": wind, "size": [0.8, 2.2],
            "sway": 14, "count": 34, "alpha": 0.7, "clear": clear}
    if behind:
        dust["before"] = behind
    made.append(dust)
    made.append({"type": "drift", "label": "Poussière proche", "area": [vx - 20, vy, vw + 40, vh],
                 "colors": [light], "wind": [wind[0] * 1.6, wind[1] * 1.6], "size": [1.6, 3.4], "sway": 20,
                 "count": 9, "alpha": 0.45, "depth": 16, "clear": clear})
    for fx in made:
        fx["auto"] = True
    scene["effects"] = made + effects
    scene_path.write_text(json.dumps(scene, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return scene


# --- Effets à ajouter à la main ---


def presets(view):
    """Le catalogue de l'onglet VFX, chaque effet posé au centre de la fenêtre."""
    vx, vy, vw, vh = view
    cx, cy = vx + vw // 2, vy + vh // 2
    w, h = vw // 4, vh // 3
    return {
        "Poussière": {"type": "drift", "area": [vx, vy, vw, vh], "colors": [[255, 236, 200], [255, 250, 235]],
                      "wind": [14, -8], "size": [0.8, 2.2], "sway": 14, "count": 30, "alpha": 0.7},
        "Braises": {"type": "drift", "kind": "ember", "area": [cx - w // 2, cy - h, w, h * 2],
                    "colors": [[255, 176, 90], [255, 120, 40]], "wind": [6, -46], "size": [0.9, 2.6], "sway": 12,
                    "count": 24, "streak": 2.5, "blend": "lighter"},
        "Neige": {"type": "drift", "area": [vx, vy, vw, vh], "colors": [[240, 246, 255]], "wind": [40, 60],
                  "size": [1, 3], "sway": 18, "count": 60, "streak": 2, "blend": "source-over"},
        "Paillettes": {"type": "drift", "kind": "glitter", "area": [cx - w, cy - h, w * 2, h * 2],
                       "colors": [[255, 240, 200]], "wind": [0, -12], "size": [1, 2.6], "count": 30},
        "Bulles": {"type": "bubbles", "at": [cx, cy + h // 2], "angle": -1.57, "size": [2, 8], "count": 16,
                   "every": 3.4, "life": 3.4, "rise": 70, "blend": "source-over"},
        "Brouillard": {"type": "fog", "rect": [vx, vy + vh - h, vw, h], "colors": [[200, 205, 215], [245, 245, 250]],
                       "velocity": [20, -2], "scale": 130, "alpha": 0.3},
        "Feu": {"type": "fire", "rect": [cx - w // 4, cy - h // 2, w // 2, h], "velocity": [0, 150], "scale": 46,
                "alpha": 0.9},
        "Flamme": {"type": "flame", "rect": [cx - 10, cy - 14, 20, 28], "alpha": 0.95, "blend": "lighter"},
        "Fumée": {"type": "plume", "rect": [cx - w // 4, cy - h, w // 2, h * 2],
                  "colors": [[110, 106, 100], [220, 214, 206]], "velocity": [10, 30], "scale": 60, "alpha": 0.4,
                  "blend": "source-over"},
        "Halo": {"type": "halo", "center": [cx, cy], "inner": 8, "radius": h, "intensity": 0.4, "middle": 0.08,
                 "color": [255, 220, 160]},
        "Lumière": {"type": "mist", "center": [cx, cy], "inner": 16, "radius": vw // 3, "alpha": 0.15,
                    "waves": [[0.05, 0.8]], "color": [255, 226, 170],
                    "rect": [cx - vw // 2, vy - 20, vw, vh + 40]},
        "Reflet": {"type": "glint", "from": [cx - w // 2, cy], "to": [cx + w // 2, cy], "radius": 30, "alpha": 0.7,
                   "streak": 0.2, "color": [255, 240, 210]},
        "Étincelles": {"type": "burst", "at": [cx, cy], "angle": -1.57, "spread": 1.2, "count": 24,
                       "starts": [1.2, 4.6], "blend": "lighter"},
        "Bouffée": {"type": "puff", "at": [cx, cy], "count": 14, "life": 1.8, "size": 90, "angle": -1.57,
                    "spread": 1.8, "reach": 140, "starts": [1.2, 4.6], "color": [180, 180, 186], "alpha": 0.6,
                    "blend": "source-over"},
    }


def save(folder, body):
    """Les effets et les flows réglés dans l'onglet VFX, écrits tels quels dans `scene.json`."""
    from project_store import read_project, write_project

    folder = Path(folder)
    path = folder / "scene.json"
    scene = json.loads(path.read_text(encoding="utf-8"))
    if "effects" in body:
        scene["effects"] = body["effects"]
    for layer in scene["layers"]:
        for key in ("flow", "flicker", "blend"):
            if layer["id"] in body.get("layers", {}) and key in body["layers"][layer["id"]]:
                value = body["layers"][layer["id"]][key]
                # `null` ne s'écrit que pour un réglage retiré : il empêche la reconstruction de le remettre.
                if value is not None or layer.get(key) is not None:
                    layer[key] = value
    path.write_text(json.dumps(scene, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    # La matière choisie pour chaque pièce suit le projet : une reconstruction la garde.
    project = read_project(folder)
    for piece in project["pieces"]:
        kind = body.get("kinds", {}).get(piece["id"], piece.get("vfx"))
        if kind:
            piece["vfx"] = kind
        else:
            piece.pop("vfx", None)
    write_project(folder, project)
    return scene
