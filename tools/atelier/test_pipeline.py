"""Contrôle déterministe des scènes produites, sans télécharger ni lancer de modèle."""

import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline  # noqa: E402


def scene_fingerprint(flat):
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary) / "fixture"
        source = Path(temporary) / "source.png"
        y, x = np.mgrid[:300, :600]
        pixels = np.stack((x % 256, y % 256, (x + y) % 256), axis=-1).astype(np.uint8)
        Image.fromarray(pixels).save(source)
        pipeline.initialize(source, folder, preserve_size=True)
        pieces = [{"id": "body", "label": "Corps", "tag": "personnage"},
                  {"id": "head", "label": "Tête", "tag": "tête"}]
        for piece, rect in zip(pieces, ((150, 100, 240, 240), (180, 60, 220, 100))):
            mask = np.zeros((300, 600), np.uint8)
            x0, y0, x1, y1 = rect
            mask[y0:y1, x0:x1] = 255
            Image.fromarray(mask).save(folder / "masks" / f"{piece['id']}.png")
        project = {"name": "fixture", "pieces": pieces, "view": [24, 8, 552, 258],
                   "mirror": False, "flat_v2": flat}
        pipeline.write_project(folder, project)
        scenes = []

        def finish(card, _background):
            scenes.append(card.scene)
            return {"gap": 0, "bytes": 0}

        with patch.object(pipeline.Card, "finish", finish), \
             patch.object(pipeline.depth, "estimate", return_value=y.astype(np.float32) / 300), \
             patch.object(pipeline, "collage", return_value=False), \
             patch.object(pipeline, "background_for", side_effect=lambda card, hole: (card.rgb.copy(), "fixture")), \
             patch.object(pipeline.Card, "fill", side_effect=lambda colors, hole: colors), \
             patch.object(pipeline.Card, "check", return_value={"seam": 0, "worst": 0, "at": [0, 0]}):
            saved = pipeline.rebuild(folder)
        payload = json.dumps({"scene": scenes[0], "project": saved}, sort_keys=True)
        return hashlib.sha256(payload.encode()).hexdigest()


class PipelineTests(unittest.TestCase):
    def test_flat_scene_matches_the_reference(self):
        self.assertEqual(scene_fingerprint(True), "f7896336e8de44ebc8c9ddab18f4ec3080cb9279619ad5043236d24b4d6a9556")

    def test_depth_scene_matches_the_reference(self):
        self.assertEqual(scene_fingerprint(False), "bd2745394d9dcb4e7c9485befd68a892b5c183a0b6848db6352c78d84238a510")


if __name__ == "__main__":
    unittest.main()
