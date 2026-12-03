"""Encode the capture preview and reusable transparent locking chains (Pillow)."""
from pathlib import Path
import json
from shutil import copyfile
from PIL import Image,ImageChops,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'static/avatar-frames/scorpion'
CAPTURES=ROOT/'output/scorpion-frame'
idle=[Image.open(p).convert('RGBA') for p in sorted(CAPTURES.glob('idle-*.png'))]
loops=[Image.open(p).convert('RGBA') for p in sorted(CAPTURES.glob('loop-[0-9][0-9][0-9].png'))]
assert len(idle)==80 and len(loops)==80
for name in ['loop-end.png','transition-end.png']:
    delta=ImageChops.difference(idle[0],Image.open(CAPTURES/name).convert('RGBA'))
    assert max(max(pair) for pair in delta.getextrema())<=2, name
poses=json.loads((CAPTURES/'poses.json').read_text())
assert poses['initial']['x']<-1000 and abs(poses['end']['x']-600)<.001
assert poses['catch']['headX']<-1000 and poses['catch']['x']<-1000
assert poses['pullProbe']['velocity']>10000
assert poses['shake']['shock']>.5 and abs(poses['shake']['x']-600)>1
assert poses['firstLocked']['lockA']==1 and poses['firstLocked']['lockB']==0
assert poses['beforeSecond']['lockA']==1 and poses['beforeSecond']['lockB']==0
assert poses['secondLocked']['lockA']==1 and poses['secondLocked']['lockB']==1
assert poses['end']['lockA']==1 and poses['end']['lockB']==1 and poses['end']['release']==1
assert ImageChops.difference(idle[0],idle[2]).getbbox() is not None, 'Chains are not moving'
hidden=Image.open(CAPTURES/'initial-portrait-hidden.png').convert('RGBA')
assert hidden.getchannel('A').getextrema()==(0,0), 'Portrait visible before capture'
hidden=Image.open(CAPTURES/'distant-portrait-hidden.png').convert('RGBA')
assert hidden.getpixel((600,384))[3]==0, 'Distant portrait leaked into the central slot'
for frame in loops:
    assert frame.size==(600,600)
    assert frame.getpixel((0,0))[3]==0
    # The diagonals cross the middle but the four intervening areas remain clear.
    for point in [(300,210),(210,300),(390,300),(300,390)]:assert frame.getpixel(point)[3]==0
resized=[f.resize((360,360),Image.Resampling.LANCZOS) for f in loops]
resized[0].save(OUT/'loop.webp',save_all=True,append_images=resized[1:],duration=50,loop=0,quality=92,method=4)
timing=json.loads((CAPTURES/'frames.json').read_text())
intro_count=timing['introFrames']
previews=[Image.open(CAPTURES/f'preview-{i:03}.png').convert('RGBA') for i in range(intro_count+80)]
title=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',26)
small=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',10)
frames=[]
for i,preview in enumerate(previews+previews[intro_count:intro_count+40]):
    im=Image.new('RGBA',(600,448),(11,13,18,255));im.alpha_composite(preview.resize((600,384),Image.Resampling.LANCZOS))
    d=ImageDraw.Draw(im);d.text((300,405),'GET OVER HERE.',font=title,fill='#d8be90',anchor='mm');d.text((300,433),'FINISH THEM / CAPTURE ET VERROUILLAGE',font=small,fill='#9e8a6c',anchor='mm');frames.append(im.convert('RGB'))
palette_source=Image.new('RGB',(600*3,448))
for col,moment in enumerate([29,45,intro_count+20]):palette_source.paste(frames[moment],(600*col,0))
palette=palette_source.quantize(colors=256)
indexed=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
indexed[0].save(OUT/'preview.gif',save_all=True,append_images=indexed[1:],duration=[20]*intro_count+[50]*(len(indexed)-intro_count),loop=0,disposal=1,optimize=True)
copyfile(OUT/'preview.gif', OUT/'preview-impact.gif')
copyfile(OUT/'preview.gif', OUT/'preview-traction.gif')
sheet=Image.new('RGB',(600*5,448))
for col,moment in enumerate([10,29,40,52,intro_count+20]):sheet.paste(frames[moment],(600*col,0))
sheet.save(CAPTURES/'contact-sheet.jpg')
for name in ['loop.webp','frame.png','preview.gif']:print(f'{name}: {(OUT/name).stat().st_size:,} bytes')
print('Verified: right-to-left throw, portrait pulled to center, two diagonal chains, retracted harpoon, seamless intro and idle.')
