"""File persistante et cycle de revue, sans dépendance au serveur ni aux modèles."""

from copy import deepcopy
import json
from pathlib import Path
import shutil
import threading
import time

from project_store import slug, write_json

IMAGES = {".jpg", ".jpeg", ".png", ".webp"}
STATUSES = ("en attente", "en cours", "à revoir", "validée", "rejetée", "erreur")
ARCHIVES = {"validée": "traitées", "rejetée": "rejetées"}


class WorkshopError(Exception):
    """Une opération de l'atelier que l'interface peut expliquer au joueur."""


class UnknownItem(WorkshopError):
    pass


class BusyItem(WorkshopError):
    pass


class InvalidInput(WorkshopError):
    pass


class Queue:
    def __init__(self, entree, sortie):
        self.entree, self.sortie = Path(entree), Path(sortie)
        self.entree.mkdir(parents=True, exist_ok=True)
        self.sortie.mkdir(parents=True, exist_ok=True)
        self.path = self.sortie / "queue.json"
        self.lock = threading.RLock()
        self.work = threading.Lock()
        self.items = json.loads(self.path.read_text(encoding="utf-8")) if self.path.exists() else {}
        interrupted = False
        for item in self.items.values():
            if item["status"] == "en cours":
                item["status"] = "en attente"
                interrupted = True
        if interrupted:
            self.save()

    def save(self):
        with self.lock:
            write_json(self.path, self.items)

    def get(self, name):
        with self.lock:
            if name not in self.items:
                raise UnknownItem("Carte inconnue ou pas encore prête")
            return deepcopy(self.items[name])

    def require_idle(self, name):
        item = self.get(name)
        if item["status"] in ("en cours", "en attente"):
            raise BusyItem("Une reconstruction est déjà en cours pour cette carte.")
        return item

    def scan(self):
        with self.lock:
            known = {item["file"] for item in self.items.values()}
            changed = False
            for path in sorted(self.entree.iterdir()):
                bundle = path.is_dir() and path.name.endswith("-v2") and (path / "pieces.json").is_file()
                if path.name in known or not (bundle or (path.is_file() and path.suffix.lower() in IMAGES)):
                    continue
                name = slug(path.stem)
                while name in self.items:
                    name += "-2"
                self.items[name] = {"name": name, "file": path.name, "status": "en attente",
                                    "error": None, "added": time.time(), "v2": bundle}
                changed = True
            if changed:
                self.save()

    def set(self, name, **fields):
        with self.lock:
            self.get(name)
            self.items[name].update(fields)
            self.save()

    def next(self):
        with self.lock:
            waiting = [item for item in self.items.values() if item["status"] == "en attente"]
            item = min(waiting, key=lambda row: ("rebuild" not in row, not row.get("v2"), row["added"])) if waiting else None
            return deepcopy(item)

    def claim_next(self):
        """Choisir et réserver sous le même verrou : deux travailleurs ne prennent pas la même carte."""
        with self.lock:
            item = self.next()
            if item is not None:
                self.set(item["name"], status="en cours", error=None)
                return self.get(item["name"])
            return None

    def complete(self, name):
        with self.lock:
            self.items[name].pop("rebuild", None)
            self.set(name, status="à revoir", error=None)

    def fail(self, name, error):
        self.set(name, status="erreur", error=str(error)[:400])

    def snapshot(self):
        with self.lock:
            return deepcopy(self.items)

    def _source(self, item):
        for root in (self.entree, *(self.entree / sub for sub in ARCHIVES.values())):
            path = root / item["file"]
            if path.exists():
                return path
        return None

    def review(self, name, state):
        if state not in STATUSES:
            raise InvalidInput("État inconnu")
        with self.lock:
            item = self.require_idle(name)
            if "rebuild" in item:
                raise BusyItem("La reconstruction doit se terminer avant la revue.")
            source = self._source(item)
            if state in ARCHIVES:
                target = self.entree / ARCHIVES[state]
                target.mkdir(exist_ok=True)
                target = target / item["file"]
            else:
                target = self.entree / item["file"]
            if source and source != target:
                shutil.move(str(source), str(target))
            self.set(name, status=state)
            return self.get(name)

    def retry(self, name):
        with self.lock:
            item = self.require_idle(name)
            source = self._source(item)
            if source is None and "rebuild" not in item:
                raise UnknownItem("L'image ou le dossier source est introuvable.")
            target = self.entree / item["file"]
            if source and source != target:
                shutil.move(str(source), str(target))
            self.set(name, status="en attente", error=None)
            return self.get(name)

    def enqueue_rebuild(self, name, changed_masks):
        with self.lock:
            item = self.require_idle(name)
            changed = sorted(set(item.get("rebuild", [])) | set(changed_masks))
            self.set(name, status="en attente", error=None, rebuild=changed)
