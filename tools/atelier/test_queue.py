"""Régressions de sauvegarde et de relance, sans modèle ni carte graphique.

Depuis la racine : ~/.venvs/cards/Scripts/python.exe -B -I tools/atelier/test_queue.py
"""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402
import pipeline  # noqa: E402


class QueueTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.inbox, self.output = self.root / "inbox", self.root / "output"
        self.inbox.mkdir()
        self.output.mkdir()
        self.queue = server.Queue(self.inbox, self.output)
        self.routes = {route.path: route.endpoint for route in server.app_for(self.queue).routes
                       if hasattr(route, "endpoint")}

    def add_item(self, filename="demo.jpg"):
        source = self.inbox / filename
        if filename.endswith("-v2"):
            source.mkdir()
            (source / "pieces.json").write_text("{}", encoding="utf-8")
        else:
            Image.new("RGB", (600, 300), "gray").save(source)
        self.queue.items["demo"] = {"name": "demo", "file": filename,
                                    "status": "à revoir", "added": 0}
        self.queue.save()
        return source

    def test_retry_restores_reviewed_images_and_v2_bundles(self):
        for state, archive, filename in (("validée", "traitées", "demo.jpg"),
                                         ("rejetée", "rejetées", "demo-v2")):
            with self.subTest(state=state):
                source = self.add_item(filename)
                self.routes["/api/queue/{name}/status"]("demo", {"status": state})
                self.assertFalse(source.exists())
                self.routes["/api/queue/{name}/retry"]("demo")
                self.assertTrue(source.exists())
                self.assertFalse((self.inbox / archive / filename).exists())
                self.assertEqual(self.queue.next()["status"], "en attente")
                # La source reste disponible si la passe échoue puis est relancée.
                self.queue.set("demo", status="erreur")
                self.routes["/api/queue/{name}/retry"]("demo")
                self.assertTrue(source.exists())

    def test_missing_source_does_not_enqueue_a_broken_job(self):
        self.add_item().unlink()
        response = TestClient(server.app_for(self.queue)).post("/api/queue/demo/retry")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.queue.items["demo"]["status"], "à revoir")

    def test_rebuild_retry_does_not_require_the_original_input(self):
        self.add_item().unlink()
        self.queue.set("demo", status="erreur", rebuild=["body"])
        self.routes["/api/queue/{name}/retry"]("demo")
        self.assertEqual(self.queue.next()["rebuild"], ["body"])

    def test_saved_order_controls_rebuilt_layers_across_tags(self):
        source = self.add_item()
        folder = self.output / "demo"
        pipeline.initialize(source, folder, preserve_size=True)
        pieces = [{"id": "head", "label": "Tête", "tag": "tête"},
                  {"id": "body", "label": "Corps", "tag": "personnage"}]
        for n, piece in enumerate(pieces):
            mask = np.zeros((300, 600), np.uint8)
            mask[60:110, 50 + n * 100:100 + n * 100] = 255
            Image.fromarray(mask).save(folder / "masks" / f"{piece['id']}.png")
        project = {"name": "demo", "pieces": pieces, "view": [24, 8, 552, 258],
                   "mirror": False, "flat_v2": True}
        pipeline.write_project(folder, project)
        scenes = []

        def finish(card, _background):
            scenes.append(card.scene)
            return {"gap": 0, "bytes": 0}

        with patch.object(pipeline.Card, "finish", finish):
            initial = pipeline.rebuild(folder)
            self.assertEqual([p["id"] for p in initial["pieces"]], ["body", "head"])
            # La découpe asynchrone doit conserver l'ordre envoyé par l'éditeur.
            self.routes["/api/card/{name}/draft"]("demo", {
                "pieces": pieces, "view": project["view"], "mirror": False, "masks": {},
            })
            saved = pipeline.read_project(folder)
            self.assertEqual(saved["order"], "manual")
            pipeline.rebuild(folder, [])
            self.queue.complete("demo")
            self.assertEqual([layer["id"] for layer in scenes[-1]["layers"]], ["head", "body"])
            self.assertEqual([p["id"] for p in pipeline.read_project(folder)["pieces"]], ["head", "body"])
            # L'ancien point d'entrée de sauvegarde respecte le même contrat.
            self.routes["/api/card/{name}/project"]("demo", {"pieces": list(reversed(pieces))})
            pipeline.rebuild(folder, [])
            self.assertEqual([layer["id"] for layer in scenes[-1]["layers"]], ["body", "head"])


if __name__ == "__main__":
    unittest.main()
