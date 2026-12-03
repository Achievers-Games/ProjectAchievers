"""Cadrage, profondeur et appuis des pièces, indépendants du traitement et du serveur."""

import cv2
import numpy as np

RATIO = 460 / 215
RESERVE = 24  # La parallaxe du fond : la fenêtre garde cette marge de chaque côté.
# En hauteur aussi : le décor monte de 6 px et les sujets de 4 px sous le pointeur. Sans marge, une
# bande vide apparaît et un personnage coupé par le bord de l'image montre sa coupe.
RESERVE_Y = 8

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


