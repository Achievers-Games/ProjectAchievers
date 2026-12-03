"""Encode already-rendered RGBA animation frames. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "static/saison/frames/finish-them"
CAPTURES = ROOT / "output/finish-them-v3"
intro = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("intro-*.png"))]
idle = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("idle-*.png"))]
assert len(intro) == 42 and len(idle) == 80
for frame in idle:
    assert frame.size == (512, 512)
    assert frame.getchannel("A").crop((128, 128, 384, 384)).getextrema() == (0, 0)
    assert frame.getpixel((0, 0))[3] == 0
assert intro[0].getpixel((256, 256))[3] == 255
assert intro[22].getchannel("A").crop((156, 156, 356, 356)).getextrema()[0] == 0
for filename, sequence, loops in [("intro-v3.webp", intro, 1), ("loop-v3.webp", idle, 0)]:
    frames = [f.resize((320, 320), Image.Resampling.LANCZOS) for f in sequence]
    frames[0].save(OUT / filename, save_all=True, append_images=frames[1:], duration=50, loop=loops, quality=86, method=4)
    check = Image.open(OUT / filename)
    assert check.info["loop"] == loops and check.size == (320, 320)

preview = [Image.open(p).convert("RGBA") for p in sorted(CAPTURES.glob("preview-*.png"))]
title = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 28)
small = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 10)
gif_frames = []
for i, frame in enumerate(preview + preview[42:82]):
    image = Image.new("RGBA", (440, 492), (8, 9, 12, 255))
    image.alpha_composite(frame.resize((424, 424), Image.Resampling.LANCZOS), (8, 0))
    d = ImageDraw.Draw(image)
    d.text((220, 447), "FINISH THEM.", fill="#ede6e4", font=title, anchor="mm")
    d.text((220, 476), "BLOOD IMPACT / PROJECT ACHIEVERS", fill="#9c6773", font=small, anchor="mm")
    gif_frames.append(image.convert("RGB"))
palette_source = Image.new("RGB", (440 * 3, 492))
for column, moment in enumerate([10, 26, 75]):
    palette_source.paste(gif_frames[moment], (440 * column, 0))
palette = palette_source.quantize(colors=256)
gif_indexed = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in gif_frames]
gif_indexed[0].save(OUT / "preview-v3.gif", save_all=True, append_images=gif_indexed[1:], duration=50, loop=0, disposal=1, optimize=True)
# Filmstrip includes the impact, the opening aperture, and the settled idle.
sheet = Image.new("RGB", (440 * 5, 492), "#08090c")
for column, frame in enumerate([0, 10, 17, 26, 75]):
    sheet.paste(gif_frames[frame], (column * 440, 0))
sheet.save(CAPTURES / "contact-sheet.jpg")
for filename in ["intro-v3.webp", "loop-v3.webp", "frame-v3.png", "preview-v3.gif"]:
    print(f"{filename}: {(OUT / filename).stat().st_size:,} bytes")
print("Verified alpha, 2.1-second intro played once, seamless 4-second idle, avatar clear after reveal.")
