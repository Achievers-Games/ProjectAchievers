"""Opérations sur les projets : validation, sauvegarde et mise en reconstruction."""

import base64
import binascii
import io
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image

import import_v2
from project_store import WORKSHOP, read_project, write_project
from work_queue import InvalidInput, UnknownItem


def piece_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_-]+", value):
        raise InvalidInput("Identifiant de masque invalide.")
    return value


def decode_mask(data, size):
    try:
        raw = base64.b64decode(data.split(",")[-1], validate=True)
        with Image.open(io.BytesIO(raw)) as image:
            if image.size != size:
                raise InvalidInput("Dimensions de masque invalides.")
            return image.convert("RGBA").getchannel("A")
    except (ValueError, AttributeError, OSError, binascii.Error) as error:
        raise InvalidInput("Image de masque invalide.") from error


def write_mask(folder, identifier, image):
    path = folder / "masks" / f"{identifier}.png"
    with NamedTemporaryFile(dir=path.parent, delete=False) as file:
        pending = Path(file.name)
    try:
        image.save(pending, "PNG")
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


class Workshop:
    def __init__(self, queue):
        self.queue = queue

    def folder(self, name):
        self.queue.get(name)
        path = (self.queue.sortie / name).resolve()
        if self.queue.sortie.resolve() not in path.parents or not (path / "project.json").is_file():
            raise UnknownItem("Carte inconnue ou pas encore prête")
        return path

    def items(self):
        out = []
        for item in sorted(self.queue.snapshot().values(), key=lambda row: row["added"]):
            project = self.queue.sortie / item["name"] / "project.json"
            saved = read_project(project.parent) if project.exists() else {}
            out.append({**item, "checks": saved.get("checks", {}),
                        "verdict": saved.get("import_v2", {}).get("verdict")})
        return out

    def import_bundle(self, source, compare=False):
        try:
            with self.queue.lock:
                return import_v2.enqueue(source, self.queue.entree, compare,
                                         {item["file"] for item in self.queue.snapshot().values()})
        except (OSError, ValueError) as error:
            raise InvalidInput(str(error)) from error

    def update_project(self, name, body):
        with self.queue.lock:
            self.queue.require_idle(name)
            folder = self.folder(name)
            project = read_project(folder)
            for key in ("pieces", "view", "mirror", "title"):
                if key in body:
                    project[key] = body[key]
            if "pieces" in body:
                self.validate_pieces(body["pieces"])
                project["order"] = "manual"
            known = {piece["id"] for piece in project["pieces"]}
            for mask in (folder / "masks").glob("*.png"):
                if mask.stem not in known:
                    mask.unlink()
            write_project(folder, project)
            return project

    @staticmethod
    def validate_pieces(pieces):
        if not isinstance(pieces, list) or not all(isinstance(piece, dict) for piece in pieces):
            raise InvalidInput("Liste de pièces invalide.")
        identifiers = [piece_id(piece.get("id")) for piece in pieces]
        if len(set(identifiers)) != len(identifiers):
            raise InvalidInput("Les identifiants de pièces doivent être uniques.")
        return set(identifiers)

    def save_mask(self, name, identifier, data):
        identifier = piece_id(identifier)
        with self.queue.lock:
            self.queue.require_idle(name)
            folder = self.folder(name)
            with Image.open(folder / "source.jpg") as source:
                size = source.size
            write_mask(folder, identifier, decode_mask(data, size))

    def save_draft(self, name, body):
        with self.queue.lock:
            self.queue.require_idle(name)
            folder = self.folder(name)
            project = read_project(folder)
            pieces = body.get("pieces")
            known = self.validate_pieces(pieces)
            if not isinstance(body.get("view"), list) or len(body["view"]) != 4 or not isinstance(body.get("mirror"), bool):
                raise InvalidInput("Cadrage invalide.")
            if not isinstance(body.get("masks"), dict):
                raise InvalidInput("Liste de masques invalide.")
            with Image.open(folder / "source.jpg") as source:
                size = source.size
            masks = {}
            # Tout valider avant la première écriture : une erreur conserve le brouillon précédent.
            for identifier, data in body["masks"].items():
                if piece_id(identifier) not in known:
                    raise InvalidInput("Identifiant de masque invalide.")
                masks[identifier] = decode_mask(data, size)
            for identifier, image in masks.items():
                write_mask(folder, identifier, image)
            project.update(pieces=pieces, view=body["view"], mirror=body["mirror"], order="manual")
            write_project(folder, project)
            self.queue.enqueue_rebuild(name, masks)
        return {"name": name, "status": "en attente"}

    def gallery(self):
        out = []
        current = self.queue.snapshot()
        for item in sorted(current.values(), key=lambda row: row["added"]):
            if item["status"] not in ("à revoir", "validée", "rejetée") or not (self.queue.sortie / item["name"] / "full.jpg").is_file():
                continue
            comparison = item["name"].removesuffix("-v2") + "-reference" if item.get("v2") else None
            reference = current.get(comparison)
            if not reference or reference["status"] not in ("à revoir", "validée", "rejetée"):
                comparison = None
            out.append({"name": item["name"], "status": item["status"],
                        "v2": item.get("v2", False), "comparison": comparison,
                        "repo": (WORKSHOP / item["name"] / "scene.json").is_file()})
        return out
