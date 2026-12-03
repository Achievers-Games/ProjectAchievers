"""Calques du hero Steam de Subnautica, application 264710."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cv2
import numpy as np
from card_kit import Card

card = Card(__file__)
matte = card.matte()
shape = card.poly([(509,364),(618,353),(673,314),(673,273),(705,218),(707,145),(750,116),(793,124),(791,182),(847,207),(850,238),(895,238),(956,262),(1011,323),(1013,353),(956,371),(909,318),(873,314),(859,359),(882,386),(945,396),(982,397),(1027,402),(1055,385),(1082,367),(1114,365),(1118,382),(1098,409),(1055,421),(1004,425),(1018,436),(1068,436),(1127,468),(1314,550),(1300,616),(1191,607),(1077,518),(1036,482),(995,511),(956,491),(936,551),(900,551),(791,436),(768,382),(700,338),(609,402),(518,432)], 0.8)
diver = card.islands(matte * shape)
sub = matte * (1 - shape) * card.poly([(930,0),(1920,0),(1920,500),(1380,500),(1000,390),(930,180)], 1)
# La grappe de bulles peinte devient un calque : elle remonte au lieu de rester figée.
cluster = card.poly([(786,96),(850,70),(930,60),(1006,70),(1012,200),(960,236),(860,250),(786,236),(742,220),(736,150)], 0)
hole = np.maximum(card.grow(matte, 26), cluster)
background = card.sky(card.rgb, hole, across=1.0, down=0.6)
card.check(background, hole)
around = cv2.GaussianBlur(card.grow(matte, 24).astype(np.float32), (0, 0), 4)
alpha, colors_veil = card.lift(background, around, 5, 46)
veil_alpha = alpha * (1 - cv2.GaussianBlur(card.grow(matte, 5).astype(np.float32), (0, 0), 1.5))
# (le voile est posé plus bas, une fois les membres connus)
card.layer("sub.png", "Cyclops", card.behind(sub, diver * card.poly([(1000,330),(1200,330),(1200,470),(1000,470)], 3), 30), card.fill(card.clean(matte), card.grow(diver, 3)), crop=True)
# Les membres qui se séparent du corps ont leur calque, la matière refaite dessous.
bones = {bone["id"]: bone for bone in card.scene["skeleton"]["bones"]}
pick = lambda *ids: [bones[i] for i in ids]
# Les membres désignés par quelques points, découpés par SAM dans la silhouette.
leg_zone = card.sam((842,352,1132,456), [(1060,395),(1100,380),(990,425),(930,440),(880,425),(1000,480,0),(900,490,0),(800,360,0)])
# SAM coupe un peu court le bord clair de la palme : le contour tracé le complète.
leg_zone = np.maximum(leg_zone, card.poly([(1000,372),(1062,348),(1128,356),(1132,398),(1082,426),(1016,432),(990,410)], 1.5) * card.grow(diver, 2))
# La palme est translucide : sa part claire vient de l'écart avec le décor refait.
see, _ = card.lift(background, cv2.GaussianBlur(card.grow(leg_zone, 4).astype(np.float32), (0, 0), 1.5), 10, 50)
leg_b = np.maximum(diver * leg_zone, see * card.grow(leg_zone, 4))
arm_l = diver * card.sam((500,296,735,446), [(530,420),(580,400),(640,375),(690,335),(760,330,0),(760,380,0)])
body = np.clip(diver - leg_b - arm_l, 0, 1)
clean = card.clean(diver)
under = card.fill(clean, card.grow(np.maximum(arm_l, leg_b), 3))
layers = (
    # Derrière le corps : la jambe se prolonge sous lui. Devant : le corps se prolonge sous le bras,
    # seulement là où le bras le couvre.
    ("leg-back.png", "Jambe du fond", card.behind(leg_b, body, 18),
     card.fill(np.where((see > diver)[..., None] & (leg_zone[..., None] > 0.5), card.solve(background, np.maximum(leg_b, 0.35)), clean), card.grow(body, 2) * (leg_b < 0.5)),
     ("pelvis", "thigh-b", "shin-b", "fin-b"), {}),
    ("diver.png", "Plongeur", card.behind(body, arm_l * card.grow(body, 6), 14), under,
     ("pelvis", "chest", "head", "arm-r", "forearm-r", "hand-r", "thigh-a", "shin-a", "fin-a"),
     {"head": card.poly([(700,130),(790,130),(790,230),(730,250),(700,220)], 1)}),
    ("arm-left.png", "Bras gauche", card.behind(arm_l, body, 16), card.fill(clean, card.grow(body, 2) * (arm_l < 0.5)), ("chest", "arm-l", "forearm-l", "hand-l"), {}),
)
card.layer("veil.png", "Lueur autour du sujet", veil_alpha * (1 - cv2.GaussianBlur(card.grow(np.maximum(leg_zone, arm_l), 10).astype(np.float32), (0, 0), 2)), colors_veil)
for file, label, alpha, colors, ids, rigid in layers:
    card.layer(file, label, alpha, colors)
    entry = next(entry for entry in card.scene["layers"] if entry.get("file") == file)
    entry["skin"] = card.skin(alpha, pick(*ids), rigid=rigid, sharpness=4)
    card.weight_view(alpha, entry["skin"], card.work / f"weights-{file[:-4]}.jpg")
rise = card.poly([(786,96),(850,70),(930,60),(1000,70),(1000,200),(950,232),(860,246),(786,232),(748,216),(740,150)], 6) * (1 - cv2.GaussianBlur(card.grow(matte, 3).astype(np.float32), (0, 0), 1.2))
bubbles, bubble_rgb = card.lift(background, rise, 10, 44)
card.layer("bubbles.png", "Bulles peintes", bubbles, bubble_rgb, crop=True)
# Les paquets : des cellules adoucies qui se recouvrent, gardées quand elles contiennent des bulles.
ys, xs = np.nonzero(bubbles > 0.02)
x0, y0, x1, y1 = xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3
cell, tiles = 46, []
for cy in range(int(y0), int(y1), 34):
    for cx in range(int(x0), int(x1), 34):
        yy, xx = np.mgrid[cy : cy + cell, cx : cx + cell]
        inside = (yy < card.height) & (xx < card.width)
        yy, xx = np.minimum(yy, card.height - 1), np.minimum(xx, card.width - 1)
        soft = np.clip(1.15 - np.hypot(xx - cx - cell / 2, yy - cy - cell / 2) / (cell / 2), 0, 1) ** 0.7
        a = bubbles[yy, xx] * soft * inside
        if a.sum() > 110:
            tiles.append(np.dstack([bubble_rgb[yy, xx], (a * 255).round()]).astype(np.uint8))
from PIL import Image
sheet = Image.new("RGBA", (cell * 10, cell * ((len(tiles) + 9) // 10)))
places = []
k = 0
for cy in range(int(y0), int(y1), 34):
    for cx in range(int(x0), int(x1), 34):
        if k >= len(tiles):
            break
        yy, xx = np.mgrid[cy : cy + cell, cx : cx + cell]
        yy, xx = np.minimum(yy, card.height - 1), np.minimum(xx, card.width - 1)
        soft = np.clip(1.15 - np.hypot(xx - cx - cell / 2, yy - cy - cell / 2) / (cell / 2), 0, 1) ** 0.7
        if (bubbles[yy, xx] * soft).sum() > 110:
            sheet.paste(Image.fromarray(tiles[k], "RGBA"), ((k % 10) * cell, (k // 10) * cell))
            places.append([(k % 10) * cell, (k // 10) * cell, cell, cell, cx, cy])
            k += 1
sheet.save(card.dir / "bubble-sheet.png", optimize=True)
for fx in card.scene["effects"]:
    if fx["type"] == "rise":
        fx["pieces"] = places
card.vfx("surface.png", "Surface", card.poly([(440,-40),(1760,-40),(1760,70),(440,80)], 26), background)
shine = np.clip((background[..., 1].astype(np.float32) - 190) / 50, 0, 1) * card.poly([(400,440),(760,470),(760,620),(400,620)], 10)
shine = np.maximum(shine, np.clip((background[..., 1].astype(np.float32) - 190) / 50, 0, 1) * card.poly([(1400,470),(1800,430),(1800,620),(1400,620)], 10))
card.vfx("corals.png", "Lueur des coraux", cv2.GaussianBlur(shine.astype(np.float32), (0, 0), 2.5), background)
card.finish(background)
