"""L'atelier des cartes : une file d'images, la découpe automatique et sa retouche.

    ~/.venvs/cards/Scripts/python.exe -I tools/atelier/server.py --entree <dossier> --sortie <dossier>

Puis ouvrir http://localhost:8765. Le serveur surveille le dossier d'entrée : chaque nouvelle image
passe par la découpe automatique et attend une revue. Une image validée part dans `<entrée>/traitées`,
une image rejetée dans `<entrée>/rejetées` ; sa carte reste dans le dossier de sortie.
"""

import argparse
import base64
import hmac
import io
import json
import os
import shutil
import socket
import threading
import time
import traceback
import webbrowser
from pathlib import Path

import numpy as np
import uvicorn
from fastapi import Body, FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline  # noqa: E402
import rig  # noqa: E402
import vfx  # noqa: E402

HERE = Path(__file__).resolve().parent
IMAGES = {".jpg", ".jpeg", ".png", ".webp"}
STATUSES = ["en attente", "en cours", "à revoir", "validée", "rejetée", "erreur"]


class Queue:
    """L'état de la file, enregistré dans `<sortie>/queue.json` : il survit à un redémarrage."""

    def __init__(self, entree, sortie):
        self.entree, self.sortie = Path(entree), Path(sortie)
        self.path = self.sortie / "queue.json"
        self.lock = threading.RLock()
        # Un seul calcul lourd à la fois : la retouche passe avant la file.
        self.work = threading.Lock()
        self.items = json.loads(self.path.read_text(encoding="utf-8")) if self.path.exists() else {}
        for item in self.items.values():
            if item["status"] == "en cours":
                item["status"] = "en attente"

    def save(self):
        with self.lock:
            pending = self.path.with_suffix(".tmp")
            pending.write_text(json.dumps(self.items, indent=2, ensure_ascii=False), encoding="utf-8")
            pending.replace(self.path)

    def scan(self):
        known = {item["file"] for item in self.items.values()}
        for path in sorted(self.entree.iterdir()):
            if path.is_file() and path.suffix.lower() in IMAGES and path.name not in known:
                name = pipeline.slug(path.stem)
                while name in self.items:
                    name += "-2"
                with self.lock:
                    self.items[name] = {"name": name, "file": path.name, "status": "en attente", "error": None, "added": time.time()}
                self.save()

    def set(self, name, **fields):
        with self.lock:
            self.items[name].update(fields)
        self.save()

    def next(self):
        with self.lock:
            waiting = [item for item in self.items.values() if item["status"] == "en attente"]
            return min(waiting, key=lambda item: item["added"]) if waiting else None


def worker(queue):
    while True:
        try:
            queue.scan()
            item = queue.next()
            if not item:
                time.sleep(2)
                continue
            queue.set(item["name"], status="en cours", error=None)
            with queue.work:
                pipeline.prepare(queue.entree / item["file"], queue.sortie, item["name"])
            queue.set(item["name"], status="à revoir")
        except Exception as error:  # noqa: BLE001 — une image en erreur ne doit pas arrêter la file
            traceback.print_exc()
            if "item" in locals() and item:
                queue.set(item["name"], status="erreur", error=str(error)[:400])
            time.sleep(2)


def app_for(queue, desktop_token=None):
    app = FastAPI()

    if desktop_token:
        @app.middleware("http")
        async def desktop_session(request, call_next):
            token = request.headers.get("X-Atelier-Session", "")
            if not hmac.compare_digest(token.encode(), desktop_token.encode()):
                return Response(status_code=403)
            return await call_next(request)

    def folder(name):
        path = queue.sortie / name
        if name not in queue.items or not (path / "project.json").exists():
            raise HTTPException(404, "Carte inconnue ou pas encore prête")
        return path

    @app.get("/")
    def index():
        return FileResponse(HERE / "ui" / "index.html", headers={"Cache-Control": "no-store"})

    @app.get("/ui/{file}")
    def ui(file: str):
        path = HERE / "ui" / file
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, headers={"Cache-Control": "no-store"})

    @app.get("/api/queue")
    def items():
        out = []
        for item in sorted(queue.items.values(), key=lambda item: item["added"]):
            project = queue.sortie / item["name"] / "project.json"
            checks = json.loads(project.read_text(encoding="utf-8")).get("checks", {}) if project.exists() else {}
            out.append({**item, "checks": checks})
        return out

    @app.post("/api/queue/{name}/status")
    def status(name: str, body: dict = Body(...)):
        state = body["status"]
        if state not in STATUSES:
            raise HTTPException(400, "État inconnu")
        item = queue.items[name]
        # Une image traitée quitte le dossier d'entrée : on voit d'un coup d'œil ce qui reste.
        if state in ("validée", "rejetée"):
            target = queue.entree / ("traitées" if state == "validée" else "rejetées")
            target.mkdir(exist_ok=True)
            source = queue.entree / item["file"]
            if source.exists():
                shutil.move(str(source), str(target / item["file"]))
        elif item["status"] in ("validée", "rejetée"):
            for sub in ("traitées", "rejetées"):
                moved = queue.entree / sub / item["file"]
                if moved.exists():
                    shutil.move(str(moved), str(queue.entree / item["file"]))
        queue.set(name, status=state)
        return queue.items[name]

    @app.post("/api/queue/{name}/retry")
    def retry(name: str):
        queue.set(name, status="en attente", error=None)
        return queue.items[name]

    @app.get("/api/card/{name}")
    def card(name: str):
        return json.loads((folder(name) / "project.json").read_text(encoding="utf-8"))

    @app.post("/api/card/{name}/project")
    def update(name: str, body: dict = Body(...)):
        path = folder(name)
        project = pipeline.read_project(path)
        for key in ("pieces", "view", "mirror", "title"):
            if key in body:
                project[key] = body[key]
        known = {piece["id"] for piece in project["pieces"]}
        for mask in (path / "masks").glob("*.png"):
            if mask.stem not in known:
                mask.unlink()
        pipeline.write_project(path, project)
        return project

    @app.post("/api/card/{name}/mask/{piece}")
    def mask(name: str, piece: str, body: dict = Body(...)):
        data = base64.b64decode(body["png"].split(",")[-1])
        picture = Image.open(io.BytesIO(data)).convert("RGBA")
        # L'atelier peint en blanc sur transparent : l'opacité est le masque.
        picture.getchannel("A").save(folder(name) / "masks" / f"{piece}.png")
        return {"ok": True}

    @app.post("/api/card/{name}/sam")
    def sam(name: str, body: dict = Body(...)):
        with queue.work:
            mask = pipeline.sam_mask(folder(name), body["box"], body["points"])
        buffer = io.BytesIO()
        Image.fromarray((np.clip(mask, 0, 1) * 255).round().astype(np.uint8)).save(buffer, format="PNG")
        return Response(buffer.getvalue(), media_type="image/png")

    @app.post("/api/card/{name}/rebuild")
    def rebuild(name: str, body: dict = Body(default={})):
        with queue.work:
            return pipeline.rebuild(folder(name), body.get("masks"))

    @app.get("/api/card/{name}/vfx/presets")
    def vfx_presets(name: str):
        project = pipeline.read_project(folder(name))
        return {"effects": vfx.presets(project["view"]), "flows": vfx.FLOWS}

    @app.post("/api/card/{name}/vfx")
    def vfx_save(name: str, body: dict = Body(...)):
        with queue.work:
            return vfx.save(folder(name), body)

    @app.post("/api/card/{name}/vfx/auto")
    def vfx_auto(name: str):
        with queue.work:
            return vfx.auto_effects(folder(name))

    @app.post("/api/card/{name}/rig")
    def rig_save(name: str, body: dict = Body(...)):
        with queue.work:
            try:
                return rig.save(folder(name), body)
            except ValueError as error:
                raise HTTPException(422, str(error)) from error

    @app.post("/api/card/{name}/rig/auto")
    def rig_auto(name: str):
        with queue.work:
            return rig.auto_rig(folder(name))

    @app.get("/cards/shared/card-engine.js")
    def engine():
        # Toujours le moteur de l'atelier : une carte se voit comme le site la montrera.
        return FileResponse(pipeline.WORKSHOP / "shared" / "card-engine.js", media_type="text/javascript")

    @app.get("/cards/{name}/{file:path}")
    def files(name: str, file: str):
        path = (queue.sortie / name / file).resolve()
        if queue.sortie.resolve() not in path.parents or not path.is_file():
            raise HTTPException(404)
        return FileResponse(path, headers={"Cache-Control": "no-store"})

    @app.exception_handler(Exception)
    def failure(_, error):
        traceback.print_exc()
        return JSONResponse({"detail": str(error)[:400]}, status_code=500)

    return app


def serve_desktop(queue):
    token = os.environ.pop("ACHIEVERS_ATELIER_SESSION")
    server = uvicorn.Server(uvicorn.Config(
        app_for(queue, token), log_level="warning", timeout_graceful_shutdown=1,
    ))

    def wait_for_window():
        sys.stdin.readline()
        server.should_exit = True

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(socket.SOMAXCONN)
        print(f"ATELIER_PORT={listener.getsockname()[1]}", flush=True)
        threading.Thread(target=wait_for_window, daemon=True).start()
        server.run(sockets=[listener])


def main():
    parser = argparse.ArgumentParser(description="Atelier des cartes animées")
    parser.add_argument("--entree", required=True, help="Dossier surveillé : les images à transformer")
    parser.add_argument("--sortie", required=True, help="Dossier des cartes produites")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--sans-navigateur", action="store_true")
    parser.add_argument("--desktop", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if sys.platform == "win32":
        preload_scipy()
    queue = Queue(args.entree, args.sortie)
    queue.entree.mkdir(parents=True, exist_ok=True)
    queue.sortie.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=worker, args=(queue,), daemon=True).start()
    if args.desktop:
        serve_desktop(queue)
        return
    if not args.sans_navigateur:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://localhost:{args.port}")).start()
    uvicorn.run(app_for(queue), host="127.0.0.1", port=args.port, log_level="warning")


def preload_scipy():
    # Charger les extensions BLAS et sparse sur le thread principal avant les requêtes.
    # Sous Windows, leur premier chargement peut bloquer la création d'un thread AnyIO.
    from scipy.sparse import csgraph, linalg  # noqa: F401


if __name__ == "__main__":
    main()
