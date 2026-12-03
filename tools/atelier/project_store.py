"""Format et persistance des projets ; aucun chargement de modèle ni dépendance au serveur."""

import json
from pathlib import Path
from tempfile import NamedTemporaryFile

REPO = Path(__file__).resolve().parents[2]
WORKSHOP = REPO / "static" / "_proto"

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

def slug(name):
    import re
    import unicodedata

    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-") or "carte"


def read_project(folder):
    return json.loads((Path(folder) / "project.json").read_text(encoding="utf-8"))


def write_json(path, value):
    """Une écriture atomique, avec un fichier temporaire distinct pour chaque écrivain."""
    path = Path(path)
    with NamedTemporaryFile(dir=path.parent, delete=False) as file:
        pending = Path(file.name)
    try:
        pending.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def write_project(folder, project):
    write_json(Path(folder) / "project.json", project)


def load_mask(folder, piece_id, shape):
    import numpy as np
    from PIL import Image

    path = Path(folder) / "masks" / f"{piece_id}.png"
    if not path.exists():
        return np.zeros(shape, np.float32)
    return np.asarray(Image.open(path).convert("L")).astype(np.float32) / 255
