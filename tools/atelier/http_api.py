"""Adaptation HTTP de l'atelier ; les projets et la file restent dans leurs modules métier."""

import hmac
import io
from pathlib import Path
import traceback

import numpy as np
from fastapi import Body, FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image

import pipeline
import rig
import vfx
from project_store import WORKSHOP, read_project
from workshop import Workshop
from work_queue import WorkshopError, UnknownItem, BusyItem

HERE = Path(__file__).resolve().parent
NO_CACHE = {"Cache-Control": "no-store"}


def asset(root, *parts):
    root = Path(root).resolve()
    path = root.joinpath(*parts).resolve()
    if root not in path.parents or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers=NO_CACHE)


def app_for(queue, desktop_token=None):
    app = FastAPI()
    workshop = Workshop(queue)

    if desktop_token:
        @app.middleware("http")
        async def desktop_session(request, call_next):
            token = request.headers.get("X-Atelier-Session", "")
            if not hmac.compare_digest(token.encode(), desktop_token.encode()):
                return Response(status_code=403)
            return await call_next(request)

    @app.exception_handler(WorkshopError)
    def rejected(_, error):
        status = 404 if isinstance(error, UnknownItem) else 409 if isinstance(error, BusyItem) else 400
        return JSONResponse({"detail": str(error)}, status_code=status)

    @app.exception_handler(Exception)
    def failure(_, error):
        traceback.print_exception(error)
        return JSONResponse({"detail": str(error)[:400]}, status_code=500)

    @app.get("/")
    def index():
        return asset(HERE / "ui", "index.html")

    @app.get("/ui/{file}")
    def ui(file: str):
        return asset(HERE / "ui", file)

    @app.get("/api/queue")
    def items():
        return workshop.items()

    @app.post("/api/import-v2")
    def enqueue_v2(body: dict = Body(...)):
        if not desktop_token:
            raise HTTPException(403, "Utilise la commande --import-v2 en mode développement.")
        if not isinstance(body.get("folder"), str):
            raise HTTPException(400, "Choisis un dossier de cartes v2.")
        return {"count": workshop.import_bundle(body["folder"], bool(body.get("compare")))}

    @app.post("/api/queue/{name}/status")
    def status(name: str, body: dict = Body(...)):
        return queue.review(name, body.get("status"))

    @app.post("/api/queue/{name}/retry")
    def retry(name: str):
        return queue.retry(name)

    @app.get("/api/card/{name}")
    def card(name: str):
        return read_project(workshop.folder(name))

    @app.post("/api/card/{name}/project")
    def update(name: str, body: dict = Body(...)):
        return workshop.update_project(name, body)

    @app.post("/api/card/{name}/mask/{piece}")
    def mask(name: str, piece: str, body: dict = Body(...)):
        workshop.save_mask(name, piece, body.get("png"))
        return {"ok": True}

    @app.post("/api/card/{name}/draft", status_code=202)
    def save_draft(name: str, body: dict = Body(...)):
        return workshop.save_draft(name, body)

    @app.post("/api/card/{name}/sam")
    def sam(name: str, body: dict = Body(...)):
        with queue.work:
            mask = pipeline.sam_mask(workshop.folder(name), body["box"], body["points"])
        buffer = io.BytesIO()
        Image.fromarray((np.clip(mask, 0, 1) * 255).round().astype(np.uint8)).save(buffer, format="PNG")
        return Response(buffer.getvalue(), media_type="image/png")

    @app.post("/api/card/{name}/rebuild")
    def rebuild(name: str, body: dict = Body(default={})):
        with queue.work:
            return pipeline.rebuild(workshop.folder(name), body.get("masks"))

    @app.get("/api/card/{name}/vfx/presets")
    def vfx_presets(name: str):
        project = read_project(workshop.folder(name))
        return {"effects": vfx.presets(project["view"]), "flows": vfx.FLOWS}

    @app.post("/api/card/{name}/vfx")
    def vfx_save(name: str, body: dict = Body(...)):
        with queue.work:
            return vfx.save(workshop.folder(name), body)

    @app.post("/api/card/{name}/vfx/auto")
    def vfx_auto(name: str):
        with queue.work:
            return vfx.auto_effects(workshop.folder(name))

    @app.post("/api/card/{name}/rig")
    def rig_save(name: str, body: dict = Body(...)):
        with queue.work:
            try:
                return rig.save(workshop.folder(name), body)
            except ValueError as error:
                raise HTTPException(422, str(error)) from error

    @app.post("/api/card/{name}/rig/auto")
    def rig_auto(name: str):
        with queue.work:
            return rig.auto_rig(workshop.folder(name))

    @app.get("/galerie")
    def gallery():
        return asset(HERE / "ui", "galerie.html")

    @app.get("/api/galerie")
    def gallery_items():
        return workshop.gallery()

    @app.get("/proto/{name}/{file:path}")
    def proto(name: str, file: str):
        if not (WORKSHOP / name / "scene.json").is_file():
            raise HTTPException(404)
        return asset(WORKSHOP, name, file)

    @app.get("/_proto/{name}/{file:path}")
    def preview(name: str, file: str):
        roots = [WORKSHOP] if name == "shared" else [queue.sortie, WORKSHOP]
        for root in roots:
            try:
                return asset(root, name, file)
            except HTTPException as error:
                if error.status_code != 404:
                    raise
        raise HTTPException(404)

    @app.get("/cards/shared/card-engine.js")
    def engine():
        return FileResponse(WORKSHOP / "shared" / "card-engine.js", media_type="text/javascript", headers=NO_CACHE)

    @app.get("/cards/{name}/{file:path}")
    def files(name: str, file: str):
        return asset(queue.sortie, name, file)

    return app
