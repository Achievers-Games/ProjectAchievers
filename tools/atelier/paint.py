"""La repeinture du décor refait : un modèle de diffusion redonne de la matière là où LaMa floute.

LaMa et la membrane posent la structure (horizon, masses, couleurs) ; DreamShaper 8 Inpainting
(Stable Diffusion 1.5, 2 Go) la repeint avec du vrai détail, dans le style de l'image, en interdisant
personnages et créatures. Sur une carte de 6 Go il tient entier : 3 à 4 s par zone. SDXL Inpainting
donne à peine mieux, mais déborde de la carte et met cinq minutes par zone.
"""

import cv2
import numpy as np
from PIL import Image

MODEL = "Lykon/dreamshaper-8-inpainting"
# Prolonger ce qui entoure, sans proposer de sujet : « paysage » faisait naître des lacs (ARK).
PROMPT = "seamless continuation of the surrounding background, same textures, same colors, same painting style"
NEGATIVE = ("person, people, character, soldier, figure, creature, animal, monster, face, lake, water, "
            "building, wall, text, watermark, frame, border, blurry, smudge")
STRENGTH = 0.55  # Assez pour redonner de la matière, assez peu pour garder la structure de LaMa.
SIZE = 768


def available():
    try:
        import diffusers  # noqa: F401
        import torch

        return torch.cuda.is_available()
    except ImportError:
        return False


def repaint(picture, hole, seed=7):
    """Repeint chaque zone de `hole` dans `picture` ; le reste de l'image ne change pas."""
    if not available() or not hole.any():
        return picture
    import torch
    from diffusers import StableDiffusionInpaintPipeline

    from card_kit import release

    height, width = hole.shape
    result = picture.copy()
    pipe = StableDiffusionInpaintPipeline.from_pretrained(MODEL, torch_dtype=torch.float16, safety_checker=None)
    pipe.set_progress_bar_config(disable=True)
    pipe = pipe.to("cuda")
    try:
        count, _, stats, _ = cv2.connectedComponentsWithStats(cv2.dilate(hole, np.ones((31, 31), np.uint8)))
        windows = []
        for k in range(1, count):
            x, y, w, h, area = stats[k]
            if area < 400:
                continue
            # Une zone plus large que l'image est haute se peint en fenêtres carrées qui se
            # chevauchent : une seule fenêtre la coupait net à son bord.
            side = int(min(max(min(w, h) * 1.5 + 64, 384), height, width))
            step = int(side * 0.6)
            for cx in range(x + side // 2, x + w + step, step) if w > side else [x + w // 2]:
                for cy in range(y + side // 2, y + h + step, step) if h > side else [y + h // 2]:
                    windows.append((int(np.clip(cx - side // 2, 0, width - side)),
                                    int(np.clip(cy - side // 2, 0, height - side)), side))
        for index, (x0, y0, side) in enumerate(windows):
            crop = result[y0:y0 + side, x0:x0 + side]
            mask = (hole[y0:y0 + side, x0:x0 + side] > 0).astype(np.uint8) * 255
            if mask.sum() < 255 * 200:
                continue
            out = pipe(prompt=PROMPT, negative_prompt=NEGATIVE,
                       image=Image.fromarray(crop).resize((SIZE, SIZE), Image.LANCZOS),
                       mask_image=Image.fromarray(cv2.dilate(mask, np.ones((9, 9), np.uint8))).resize((SIZE, SIZE)),
                       strength=STRENGTH, num_inference_steps=30, guidance_scale=5.0,
                       generator=torch.Generator("cpu").manual_seed(seed + index)).images[0]
            painted = np.asarray(out.resize((side, side), Image.LANCZOS)).astype(np.float32)
            # Le raccord se fond à l'intérieur de la zone, et vers les bords de la fenêtre : la
            # fenêtre suivante reprend ce qu'elle a peint sans laisser de couture.
            inside = cv2.GaussianBlur(cv2.dilate(mask, np.ones((5, 5), np.uint8)).astype(np.float32) / 255,
                                      (0, 0), 3) * (mask > 0)
            ramp = np.minimum(np.arange(side), np.arange(side)[::-1]).astype(np.float32)
            edge = np.clip(ramp / (side * 0.15), 0, 1)
            # Sur un bord d'image, rien ne viendra recouvrir la fenêtre : elle y peint pleinement.
            fx, fy = edge.copy(), edge.copy()
            if x0 == 0:
                fx[: side // 2] = 1
            if x0 + side == width:
                fx[side // 2:] = 1
            if y0 == 0:
                fy[: side // 2] = 1
            if y0 + side == height:
                fy[side // 2:] = 1
            soft = (inside * np.outer(fy, fx))[..., None]
            result[y0:y0 + side, x0:x0 + side] = (painted * soft + crop * (1 - soft)).round().astype(np.uint8)
    finally:
        del pipe
        release()
    return result
