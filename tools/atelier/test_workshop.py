"""Contrats HTTP et tâches de fond, avec de vrais fichiers et sans modèles IA."""

import base64
from concurrent.futures import ThreadPoolExecutor
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from http_api import app_for  # noqa: E402
from project_store import load_mask, read_project, write_project  # noqa: E402
from work_queue import Queue  # noqa: E402
import pipeline  # noqa: E402
import processing  # noqa: E402


def png(size=(600, 300), alpha=128):
    buffer = io.BytesIO()
    Image.new("RGBA", size, (255, 255, 255, alpha)).save(buffer, "PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


class WorkshopTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.queue = Queue(self.root / "input", self.root / "output")
        source = self.queue.entree / "demo.jpg"
        Image.new("RGB", (600, 300), "gray").save(source)
        self.folder = self.queue.sortie / "demo"
        pipeline.initialize(source, self.folder, preserve_size=True)
        self.project = {"name": "demo", "pieces": [{"id": "body", "label": "Corps", "tag": "personnage"}],
                        "view": [24, 8, 552, 258], "mirror": False, "flat_v2": True}
        write_project(self.folder, self.project)
        Image.new("L", (600, 300), 0).save(self.folder / "masks" / "body.png")
        self.queue.scan()
        self.queue.set("demo", status="à revoir")
        self.client = TestClient(app_for(self.queue))
        self.addCleanup(self.client.close)

    def draft(self, **fields):
        return {"pieces": self.project["pieces"], "view": self.project["view"],
                "mirror": False, "masks": {"body": png()}, **fields}

    def test_existing_http_routes_are_preserved(self):
        expected = {
            "GET /", "GET /ui/{file}", "GET /api/queue", "POST /api/import-v2",
            "POST /api/queue/{name}/status", "POST /api/queue/{name}/retry",
            "GET /api/card/{name}", "POST /api/card/{name}/project",
            "POST /api/card/{name}/mask/{piece}", "POST /api/card/{name}/sam",
            "POST /api/card/{name}/rebuild", "POST /api/card/{name}/draft",
            "GET /api/card/{name}/vfx/presets", "POST /api/card/{name}/vfx",
            "POST /api/card/{name}/vfx/auto", "POST /api/card/{name}/rig",
            "POST /api/card/{name}/rig/auto", "GET /galerie", "GET /api/galerie",
            "GET /proto/{name}/{file:path}", "GET /_proto/{name}/{file:path}",
            "GET /cards/shared/card-engine.js", "GET /cards/{name}/{file:path}",
        }
        routes = {f"{method} {route.path}" for route in self.client.app.routes
                  if hasattr(route, "methods") for method in route.methods
                  if route.path not in ("/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc")}
        self.assertEqual(routes, expected)
        self.assertEqual(self.client.get("/api/card/demo").json(), self.project)
        self.assertEqual(self.client.get("/api/queue").json()[0]["checks"], {})

    def test_desktop_session_is_required_for_every_resource(self):
        with TestClient(app_for(self.queue, "desktop-test")) as client:
            for path in ("/", "/ui/app.js", "/api/queue", "/cards/demo/source.jpg"):
                with self.subTest(path=path):
                    self.assertEqual(client.get(path).status_code, 403)
                    self.assertEqual(client.get(path, headers={"X-Atelier-Session": "wrong"}).status_code, 403)
                    self.assertEqual(client.get(path, headers={"X-Atelier-Session": "desktop-test"}).status_code, 200)

    def test_static_routes_keep_cache_and_content_types(self):
        for path in ("/", "/galerie", "/ui/app.js", "/cards/demo/source.jpg", "/_proto/demo/source.jpg"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, path)
            self.assertEqual(response.headers["cache-control"], "no-store")
        engine = self.client.get("/cards/shared/card-engine.js")
        self.assertEqual(engine.status_code, 200)
        self.assertIn("javascript", engine.headers["content-type"])
        self.assertEqual(self.client.get("/cards/demo/%2e%2e/%2e%2e/queue.json").status_code, 404)

    def test_unknown_busy_and_invalid_operations_have_explicit_responses(self):
        self.assertEqual(self.client.get("/api/card/missing").status_code, 404)
        self.assertEqual(self.client.post("/api/queue/missing/retry").status_code, 404)
        self.assertEqual(self.client.post("/api/queue/demo/status", json={"status": "inconnu"}).status_code, 400)
        self.queue.set("demo", status="en cours")
        for path, body in (("/api/queue/demo/retry", {}), ("/api/card/demo/draft", self.draft()),
                           ("/api/card/demo/project", {"title": "Trop tôt"})):
            self.assertEqual(self.client.post(path, json=body).status_code, 409)
        self.assertEqual(read_project(self.folder), self.project)

    def test_draft_persists_alpha_order_and_rebuild_before_acknowledgement(self):
        response = self.client.post("/api/card/demo/draft", json=self.draft())
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json(), {"name": "demo", "status": "en attente"})
        self.assertEqual(read_project(self.folder)["order"], "manual")
        self.assertEqual(self.queue.get("demo")["rebuild"], ["body"])
        np.testing.assert_array_equal(load_mask(self.folder, "body", (300, 600)), np.full((300, 600), 128 / 255, np.float32))
        resumed = Queue(self.queue.entree, self.queue.sortie)
        self.assertEqual(resumed.get("demo")["rebuild"], ["body"])
        self.assertEqual(self.client.post("/api/card/demo/draft", json=self.draft()).status_code, 409)

    def test_invalid_mask_batch_keeps_the_previous_project_and_all_masks(self):
        before = (self.folder / "masks" / "body.png").read_bytes()
        pieces = self.project["pieces"] + [{"id": "head", "label": "Tête", "tag": "tête"}]
        response = self.client.post("/api/card/demo/draft", json=self.draft(
            pieces=pieces, masks={"body": png(alpha=255), "head": png(size=(10, 10))}))
        self.assertEqual(response.status_code, 400)
        self.assertEqual((self.folder / "masks" / "body.png").read_bytes(), before)
        self.assertFalse((self.folder / "masks" / "head.png").exists())
        self.assertEqual(read_project(self.folder), self.project)
        self.assertEqual(self.queue.get("demo")["status"], "à revoir")
        self.assertEqual(sorted(path.name for path in (self.folder / "masks").iterdir()), ["body.png"])

    def test_bad_identifiers_duplicate_pieces_and_invalid_png_are_rejected(self):
        for draft in (self.draft(pieces=[{"id": "../escape"}]),
                      self.draft(pieces=self.project["pieces"] * 2),
                      self.draft(masks={"body": "bad-png"})):
            self.assertEqual(self.client.post("/api/card/demo/draft", json=draft).status_code, 400)
        self.assertEqual(read_project(self.folder), self.project)

    def test_legacy_mask_upload_and_sam_keep_their_image_contracts(self):
        response = self.client.post("/api/card/demo/mask/body", json={"png": png(alpha=64)})
        self.assertEqual(response.json(), {"ok": True})
        with Image.open(self.folder / "masks" / "body.png") as image:
            self.assertEqual(image.getpixel((0, 0)), 64)
        with patch("http_api.pipeline.sam_mask", return_value=np.full((300, 600), 0.25)):
            response = self.client.post("/api/card/demo/sam", json={"box": [0, 0, 100, 100], "points": []})
        self.assertEqual(response.headers["content-type"], "image/png")
        with Image.open(io.BytesIO(response.content)) as image:
            self.assertEqual(image.getpixel((0, 0)), 64)

    def test_rig_validation_keeps_its_422_response(self):
        with patch("http_api.rig.save", side_effect=ValueError("Os invalide")):
            response = self.client.post("/api/card/demo/rig", json={})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json(), {"detail": "Os invalide"})

    def test_two_workers_claim_a_task_only_once(self):
        self.queue.set("demo", status="en attente", rebuild=["body"])
        with ThreadPoolExecutor(max_workers=2) as pool:
            claims = list(pool.map(lambda _: self.queue.claim_next(), range(2)))
        self.assertEqual(sum(item is not None for item in claims), 1)
        self.assertEqual(self.queue.get("demo")["status"], "en cours")
        restarted = Queue(self.queue.entree, self.queue.sortie)
        self.assertEqual(restarted.get("demo")["status"], "en attente")
        self.assertEqual(restarted.get("demo")["rebuild"], ["body"])
        self.assertEqual(json.loads(restarted.path.read_text())["demo"]["status"], "en attente")

    def test_queue_snapshots_do_not_expose_mutable_rebuild_lists(self):
        self.queue.set("demo", rebuild=["body"])
        self.queue.snapshot()["demo"]["rebuild"].append("wrong")
        self.assertEqual(self.queue.get("demo")["rebuild"], ["body"])

    def test_priority_keeps_rebuilds_then_v2_before_fifo_images(self):
        for name, fields in (("image", {}), ("bundle-v2", {"v2": True}),
                             ("retouch", {"rebuild": []})):
            self.queue.items[name] = {"name": name, "file": name, "added": 1,
                                      "status": "en attente", **fields}
        for expected in ("retouch", "bundle-v2", "image"):
            self.assertEqual(self.queue.claim_next()["name"], expected)
            self.queue.complete(expected)

    def test_review_moves_a_source_between_both_archives(self):
        for state, archive in (("validée", "traitées"), ("rejetée", "rejetées")):
            response = self.client.post("/api/queue/demo/status", json={"status": state})
            self.assertEqual(response.status_code, 200)
            self.assertTrue((self.queue.entree / archive / "demo.jpg").is_file())
        self.assertFalse((self.queue.entree / "traitées" / "demo.jpg").exists())
        self.client.post("/api/queue/demo/retry")
        self.assertTrue((self.queue.entree / "demo.jpg").is_file())

    def test_gallery_compares_only_ready_v2_references(self):
        for name in ("demo-v2", "demo-reference"):
            folder = self.queue.sortie / name
            folder.mkdir()
            Image.new("RGB", (10, 10), "gray").save(folder / "full.jpg")
            self.queue.items[name] = {"name": name, "file": name, "added": 1,
                                      "status": "à revoir", "v2": name.endswith("-v2")}
        rows = self.client.get("/api/galerie").json()
        self.assertEqual(next(row for row in rows if row["v2"])["comparison"], "demo-reference")
        self.queue.set("demo-reference", status="erreur")
        self.assertIsNone(self.client.get("/api/galerie").json()[0]["comparison"])

    def test_background_processing_keeps_failed_masks_for_retry(self):
        self.client.post("/api/card/demo/draft", json=self.draft())
        with patch("processing.pipeline.rebuild", side_effect=RuntimeError("failure")), \
             patch("processing.traceback.print_exc"):
            self.assertTrue(processing.run_next(self.queue))
        self.assertEqual(self.queue.get("demo")["status"], "erreur")
        self.assertEqual(self.queue.get("demo")["rebuild"], ["body"])
        self.assertEqual(self.client.post("/api/queue/demo/retry").status_code, 200)
        with patch("processing.pipeline.rebuild") as rebuild:
            self.assertTrue(processing.run_next(self.queue))
            rebuild.assert_called_once_with(self.queue.sortie / "demo", ["body"])
        self.assertEqual(self.queue.get("demo")["status"], "à revoir")
        self.assertNotIn("rebuild", self.queue.get("demo"))
        self.assertFalse(processing.run_next(self.queue))

    def test_image_jobs_are_dispatched_to_the_normal_pipeline(self):
        self.queue.set("demo", status="en attente")
        with patch("processing.pipeline.prepare") as prepare:
            self.assertTrue(processing.run_next(self.queue))
            prepare.assert_called_once_with(self.queue.entree / "demo.jpg", self.queue.sortie, "demo")
        self.assertEqual(self.queue.get("demo")["status"], "à revoir")

    def test_v2_import_copies_sources_then_dispatches_to_the_adapter(self):
        bundle = self.root / "bundle"
        (bundle / "masques").mkdir(parents=True)
        Image.new("RGB", (600, 300), "gray").save(bundle / "image.jpg")
        Image.new("L", (600, 300), 255).save(bundle / "masques" / "body.png")
        manifests = {"pieces.json": {"pieces": [{"id": "body", "mask": "masques/body.png"}]},
                     "rig.json": {}, "plan.json": {}, "controle.json": {"verdict": "à revoir"}}
        for name, value in manifests.items():
            (bundle / name).write_text(json.dumps(value), encoding="utf-8")
        self.assertEqual(self.client.post("/api/import-v2", json={"folder": str(bundle)}).status_code, 403)
        with TestClient(app_for(self.queue, "desktop-test")) as client:
            headers = {"X-Atelier-Session": "desktop-test"}
            response = client.post("/api/import-v2", json={"folder": str(bundle), "compare": True}, headers=headers)
            self.assertEqual(response.json(), {"count": 1})
        self.queue.scan()
        self.assertEqual((self.queue.entree / "bundle-v2" / "image.jpg").read_bytes(), (bundle / "image.jpg").read_bytes())
        self.assertTrue((self.queue.entree / "bundle-reference.jpg").is_file())
        with patch("processing.import_v2.prepare") as prepare:
            self.assertTrue(processing.run_next(self.queue))
            prepare.assert_called_once_with(self.queue.entree / "bundle-v2", self.queue.sortie, "bundle-v2")
        self.assertEqual(self.queue.get("bundle-v2")["status"], "à revoir")


if __name__ == "__main__":
    unittest.main()
