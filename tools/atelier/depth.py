"""La profondeur d'une image, pour une parallaxe qui suit la scène.

Depth Anything V2 (petit modèle, une demi-seconde sur la carte graphique) estime une profondeur
relative par pixel. L'atelier en tire la parallaxe de chaque pièce et le décor proche (sol, herbes,
rochers de premier plan), qui devient un plan à part : un personnage posé sur le sol bouge avec lui.
"""

import numpy as np
from PIL import Image

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"


def estimate(card):
    """La profondeur de la source, de 0 (loin) à 1 (près), gardée dans `work/depth.npy`."""
    path = card.work / "depth.npy"
    if path.exists():
        raw = np.load(path).astype(np.float32)
        if raw.shape == (card.height, card.width):
            return raw
    import torch
    from transformers import pipeline

    from card_kit import release

    estimator = pipeline("depth-estimation", model=MODEL, device=0 if torch.cuda.is_available() else -1)
    try:
        out = estimator(Image.fromarray(card.rgb))["predicted_depth"]
        raw = np.asarray(out.squeeze().float().cpu().numpy(), np.float32)
    finally:
        del estimator
        release()
    raw = np.asarray(Image.fromarray(raw).resize((card.width, card.height), Image.BILINEAR), np.float32)
    # Depth Anything rend une disparité : plus grande quand c'est proche.
    low, high = np.percentile(raw, 1), np.percentile(raw, 99.5)
    depth = np.clip((raw - low) / max(high - low, 1e-6), 0, 1).astype(np.float32)
    np.save(path, depth.astype(np.float16))
    return depth
