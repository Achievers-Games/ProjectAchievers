"""Encode the Éclipse frame and verify the intro/loop transition. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'static/avatar-frames/eclipse'
CAPTURES=ROOT/'output/eclipse-frame'
intro=[Image.open(p).convert('RGBA') for p in sorted(CAPTURES.glob('intro-*.png'))]
idle=[Image.open(p).convert('RGBA') for p in sorted(CAPTURES.glob('idle-*.png'))]
assert len(intro)==48 and len(idle)==120
for frame in idle:
    assert frame.size==(768,768)
    assert frame.getchannel('A').crop((254,254,514,514)).getextrema()==(0,0)
for name in ['loop-end.png','transition-end.png']:
    delta=ImageChops.difference(idle[0],Image.open(CAPTURES/name).convert('RGBA'))
    assert max(max(pair) for pair in delta.getextrema())<=2, name
for name,frames,plays in [('intro.webp',intro,1),('loop.webp',idle,0)]:
    resized=[f.resize((384,384),Image.Resampling.LANCZOS) for f in frames]
    resized[0].save(OUT/name,save_all=True,append_images=resized[1:],duration=50,loop=plays,quality=90,method=4)
previews=[Image.open(p).convert('RGBA') for p in sorted(CAPTURES.glob('preview-*.png'))]
font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',32)
small=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',10)
frames=[]
for preview in previews:
    im=Image.new('RGBA',(480,548),(9,12,21,255));im.alpha_composite(preview.resize((480,480),Image.Resampling.LANCZOS))
    d=ImageDraw.Draw(im);d.text((240,505),'Éclipse.',font=font,fill='#dce7fa',anchor='mm');d.text((240,535),'ANIMATED AVATAR FRAME',font=small,fill='#8f9fc1',anchor='mm');frames.append(im.convert('RGB'))
palette_source=Image.new('RGB',(480*3,548))
for col,moment in enumerate([20,62,118]):palette_source.paste(frames[moment],(480*col,0))
palette=palette_source.quantize(colors=256)
indexed=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
indexed[0].save(OUT/'preview.gif',save_all=True,append_images=indexed[1:],duration=50,loop=0,disposal=1,optimize=True)
sheet=Image.new('RGB',(480*4,548))
for col,moment in enumerate([10,22,44,90]):sheet.paste(frames[moment],(480*col,0))
sheet.save(CAPTURES/'contact-sheet.jpg')
for name in ['intro.webp','loop.webp','frame.png','preview.gif']:print(f'{name}: {(OUT/name).stat().st_size:,} bytes')
print('Verified: transparent portrait; seamless intro-to-loop and loop endpoints.')
