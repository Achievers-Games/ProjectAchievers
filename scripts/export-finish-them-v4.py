"""Encode rendered liquid animation. Requires Pillow; no source texture editing."""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "static/saison/frames/finish-them"
CAPTURES = ROOT / "output/finish-them-v4"
intro = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("intro-*.png"))]
idle = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("idle-*.png"))]
assert len(intro) == 64 and len(idle) == 80
for frame in idle:
    assert frame.size == (768, 768)
    assert frame.getchannel("A").crop((252, 252, 516, 516)).getextrema() == (0, 0), "Portrait must stay clear"
    assert frame.getpixel((0, 0))[3] == 0
assert intro[0].getpixel((384, 384))[3] == 255
for name in ["loop-end.png", "transition-end.png"]:
    delta = ImageChops.difference(idle[0], Image.open(CAPTURES / name).convert("RGBA"))
    assert max(max(pair) for pair in delta.getextrema()) <= 2, f"Discontinuous transition: {name}"
for filename, sequence, loops in [("intro-v4.webp", intro, 1), ("loop-v4.webp", idle, 0)]:
    frames = [f.resize((384, 384), Image.Resampling.LANCZOS) for f in sequence]
    frames[0].save(OUT / filename, save_all=True, append_images=frames[1:], duration=50, loop=loops, quality=88, method=4)
    check = Image.open(OUT / filename)
    assert check.info["loop"] == loops and check.size == (384, 384)
preview = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("preview-*.png"))]
title = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 28)
small = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 11)
gif_frames = []
for frame in preview + preview[64:104]:
    image = Image.new("RGBA", (512, 574), (8, 9, 12, 255))
    image.alpha_composite(frame.resize((512, 512), Image.Resampling.LANCZOS))
    d = ImageDraw.Draw(image)
    d.text((256, 530), "FINISH THEM.", fill="#ede6e4", font=title, anchor="mm")
    d.text((256, 559), "BLOOD FLOW / PROJECT ACHIEVERS", fill="#9c6773", font=small, anchor="mm")
    gif_frames.append(image.convert("RGB"))
palette_source = Image.new("RGB", (512 * 3, 574))
for column, moment in enumerate([15, 30, 95]):
    palette_source.paste(gif_frames[moment], (512 * column, 0))
palette = palette_source.quantize(colors=256)
indexed = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in gif_frames]
indexed[0].save(OUT / "preview-v4.gif", save_all=True, append_images=indexed[1:], duration=50, loop=0, disposal=1, optimize=True)
sheet = Image.new("RGB", (512 * 5, 574), "#08090c")
for column, moment in enumerate([12, 24, 40, 58, 95]):
    sheet.paste(gif_frames[moment], (column * 512, 0))
sheet.save(CAPTURES / "contact-sheet.jpg")
for filename in ["intro-v4.webp", "loop-v4.webp", "frame-v4.png", "preview-v4.gif"]:
    print(f"{filename}: {(OUT / filename).stat().st_size:,} bytes")
print("Verified alpha, portrait clearance, 3.2s intro, 4s idle, intro-to-idle continuity and loop continuity.")
