"""Encode the blood reveal (once) and idle loop separately; requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "static/saison/frames/finish-them"
CAPTURES = ROOT / "output/finish-them-v2"
intro = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("intro-*.png"))]
idle = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("loop-*.png"))]
assert len(intro) == 36 and len(idle) == 80
assert intro[0].getpixel((256, 256))[3] == 255, "Intro must cover the portrait"
for frame in idle:
    assert frame.size == (512, 512)
    assert frame.getchannel("A").crop((128, 128, 384, 384)).getextrema() == (0, 0), "Portrait must stay clear in idle"
    assert frame.getpixel((0, 0))[3] == 0
for name, frames, loops in [("intro.webp", intro, 1), ("frame.webp", idle, 0)]:
    resized = [f.resize((320, 320), Image.Resampling.LANCZOS) for f in frames]
    resized[0].save(OUT / name, save_all=True, append_images=resized[1:], duration=50, loop=loops, quality=86, method=4)
    check = Image.open(OUT / name)
    assert check.size == (320, 320) and check.info["loop"] == loops

portrait = Image.open(OUT / "demo-avatar.jpg").convert("RGBA").resize((314, 314), Image.Resampling.LANCZOS)
mask = Image.new("L", portrait.size)
ImageDraw.Draw(mask).ellipse((0, 0, 313, 313), fill=255)
portrait.putalpha(mask)
title_font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 23)
small_font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 11)
previews = []
for i, frame in enumerate(intro + idle + idle[:40]):
    image = Image.new("RGBA", (440, 476), (13, 14, 18, 255))
    image.alpha_composite(portrait, (63, 54))
    image.alpha_composite(frame.resize((384, 384), Image.Resampling.LANCZOS), (28, 19))
    draw = ImageDraw.Draw(image)
    draw.text((220, 422), "FINISH THEM.", fill="#ded2d4", font=title_font, anchor="mm")
    label = "01 / BLOOD REVEAL" if i < 36 else "02 / BOUCLE — AVATAR VISIBLE"
    draw.text((220, 452), label, fill="#a16e79", font=small_font, anchor="mm")
    previews.append(image.convert("RGB"))
previews[0].save(OUT / "preview.gif", save_all=True, append_images=previews[1:], duration=50, loop=0, disposal=2)
sheet = Image.new("RGB", (440 * 4, 476), "#0d0e12")
for j, i in enumerate([0, 13, 28, 75]):
    sheet.paste(previews[i], (440 * j, 0))
sheet.save(CAPTURES / "contact-sheet.jpg")
for name in ["intro.webp", "frame.webp", "frame.svg", "preview.gif"]:
    print(f"{name}: {(OUT / name).stat().st_size:,} bytes")
print("Verified: 1.8s intro once, 4s idle loop, transparent portrait during idle.")
