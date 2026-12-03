"""Adaptateur entre un dossier moteur v2 et le format de fabrication de l'atelier."""

import json
import math
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

import pipeline
import rig
import vfx
from card_kit import Card


MANIFESTS = ("pieces.json", "rig.json", "plan.json", "controle.json")


def read_bundle(folder):
    return [json.loads((folder / name).read_text(encoding="utf-8-sig")) for name in MANIFESTS]


def enqueue(source, inbox, compare=False, known=()):
    """Copie des entrées complètes dans la boîte surveillée avant de les rendre visibles."""
    source, inbox = Path(source), Path(inbox)
    if not source.is_dir():
        raise ValueError("Choisis un dossier de cartes v2.")
    bundles = [source] if (source / "pieces.json").is_file() else sorted(
        folder for folder in source.iterdir() if (folder / "pieces.json").is_file()
    )
    if not bundles:
        raise ValueError("Aucun dossier contenant pieces.json.")
    staged = []
    with TemporaryDirectory(prefix=".import-", dir=inbox) as tmp:
        for bundle in bundles:
            parts, _, _, _ = read_bundle(bundle)
            slug = pipeline.slug(bundle.name)
            target = inbox / f"{slug}-v2"
            baseline = inbox / f"{slug}-reference.jpg"
            staged_bundle = Path(tmp) / target.name
            (staged_bundle / "masques").mkdir(parents=True)
            for name in (*MANIFESTS, "image.jpg"):
                shutil.copyfile(bundle / name, staged_bundle / name)
            for part in parts["pieces"]:
                name = mask_name(part)
                shutil.copyfile(bundle / name, staged_bundle / name)
            staged.append((staged_bundle, target))
            if compare:
                staged_image = Path(tmp) / baseline.name
                shutil.copyfile(bundle / "image.jpg", staged_image)
                staged.append((staged_image, baseline))
        if any(target.exists() or target.name in known for _, target in staged) or len({target for _, target in staged}) != len(staged):
            raise ValueError("Un essai de ce nom est déjà dans le dossier d’entrée.")
        for local, target in staged:
            local.rename(target)
    return len(bundles)


def mask_name(part):
    identifier = part["id"]
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", identifier):
        raise ValueError(f"Identifiant de pièce invalide : {identifier}")
    expected = f"masques/{identifier}.png"
    if part["mask"] != expected:
        raise ValueError(f"Masque inattendu : {identifier}")
    return expected


def prepare(source, out_dir, name):
    parts, skeleton, plan, report = read_bundle(source)
    with Image.open(source / "image.jpg") as picture:
        size = picture.size
    if list(size) != parts["size"]:
        raise ValueError("Les dimensions de l’image ne correspondent pas au manifeste v2.")
    rows = sorted(parts["pieces"], key=lambda part: part["depth_order"])
    carriers = {part["entity"]: part["id"] for part in rows if not part.get("tag")}
    pieces, masks = [], []
    for part in rows:
        with Image.open(source / mask_name(part)) as image:
            if image.size != size:
                raise ValueError(f"Masque de taille différente : {part['id']}")
            mask = np.array(image.convert("L"), np.float32) / 255
        if not (mask > 0.02).any():
            raise ValueError(f"Masque vide : {part['id']}")
        masks.append(mask)
        tag = {"humanoid": "personnage", "weapon": "arme", "object": "accessoire", "vehicle": "accessoire"}
        piece = {"id": part["id"], "label": part["label"], "tag": tag.get(part["kind"], "créature"),
                 "plane": "auto", "support": part.get("support")}
        link = skeleton.get(part["entity"], {}).get("attached_to")
        if part.get("tag") == "machoire":
            piece["tag"] = "tête"
            link = {"entity": part["entity"], "bone": "jaw"}
        if link:
            carrier = carriers.get(link["entity"])
            if carrier and link.get("bone"):
                piece["follow_v2"] = f"{carrier}:{link['bone']}"
                piece["support_v2"] = carrier
        support = part.get("support") or ""
        if support.startswith(("rides:", "held_by:")):
            piece["support_v2"] = carriers.get(support.partition(":")[2])
        pieces.append(piece)
    if not masks or len({p["id"] for p in pieces}) != len(pieces):
        raise ValueError("Le dossier v2 doit contenir des pièces uniques.")
    folder = Path(out_dir) / name
    pipeline.initialize(source / "image.jpg", folder, preserve_size=True)
    for piece, mask in zip(pieces, masks):
        Image.fromarray((mask * 255).round().astype(np.uint8)).save(folder / "masks" / f"{piece['id']}.png")
    subjects = [mask for row, mask in zip(rows, masks) if row.get("role") == "main"]
    flat = bool(plan.get("panels"))
    view, mirror = pipeline.frame(*size, np.maximum.reduce(subjects or masks))
    project = {
        "name": name, "title": source.name, "source": str(source / "image.jpg"),
        "view": view, "mirror": False if flat else mirror, "pieces": pieces,
        "status": "à revoir", "checks": {}, "order": "manual", "flat_v2": flat,
        "import_v2": {"verdict": report["verdict"], "issues": report.get("entites", []), "unattached": []},
    }
    pipeline.write_project(folder, project)
    project = pipeline.rebuild(folder)
    apply_rig(folder, project, skeleton, carriers)
    if not flat:
        vfx.auto_effects(folder)
    return project


def apply_rig(folder, project, skeleton, carriers):
    card = Card(folder / "prepare-art.py")
    layers = {layer["id"]: layer for layer in card.scene["layers"]}
    separate = {piece.get("follow_v2") for piece in project["pieces"] if piece["tag"] == "tête"}
    project["import_v2"]["unattached"] = []
    bones = []
    for entity, entry in skeleton.items():
        carrier = carriers.get(entity)
        if carrier not in layers:
            continue
        motion = {}
        if not project["flat_v2"]:
            for gesture in entry.get("gestures", []):
                angle = math.radians(gesture.get("angle", 0))
                wave = 2 if gesture.get("type") == "battement" else 1
                motion.setdefault(gesture["os"], []).append({"wave": wave, "angle": angle})
        own = []
        for bone in entry.get("bones", []):
            prefix = f"{carrier}:"
            own.append({"id": prefix + bone["name"],
                        "parent": prefix + bone["parent"] if bone.get("parent") else None,
                        "origin": bone["start"], "tip": bone["end"],
                        "motion": motion.get(bone["name"], [])})
        bones.extend(own)
        body = [bone for bone in own if bone["id"] not in separate]
        if body and not project["flat_v2"]:
            mask = pipeline.load_mask(folder, carrier, (card.height, card.width))
            layers[carrier]["skinExclude"] = [bone["id"] for bone in own if bone["id"] in separate]
            rig.skin_layer(card, layers[carrier], body, mask)
    rig.validate_bones(bones, set(layers), 4 * max(card.width, card.height))
    card.scene["skeleton"] = {"bones": bones}
    if not project["flat_v2"]:
        by_id = {bone["id"]: bone for bone in bones}
        for piece in project["pieces"]:
            bone = by_id.get(piece.get("follow_v2"))
            if bone:
                mask = pipeline.load_mask(folder, piece["id"], (card.height, card.width))
                rig.follow_layer(card, layers[piece["id"]], bone, mask)
            elif piece.get("follow_v2"):
                project["import_v2"]["unattached"].append(piece["label"])
    rig.write_scene(folder, card.scene)
    pipeline.write_project(folder, project)
