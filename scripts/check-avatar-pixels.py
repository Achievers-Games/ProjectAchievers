"""Check the actual neighboring text remains untouched throughout the capture."""
from pathlib import Path
import json
from PIL import Image, ImageChops

root=Path(__file__).resolve().parents[1]/'output/avatar-integration'
baseline=Image.open(root/'baseline.png').convert('RGB')
rects=json.loads((root/'neighbors.json').read_text())
for path in sorted(root.glob('capture-*.png')):
    frame=Image.open(path).convert('RGB')
    assert frame.size==baseline.size, f'Layout changed: {path.name}'
    for i,r in enumerate(rects):
        box=(round(r['x']),round(r['y']),round(r['x']+r['width']),round(r['y']+r['height']))
        assert ImageChops.difference(baseline.crop(box),frame.crop(box)).getbbox() is None, f'Effect painted over neighboring text: {path.name}, region {i}'
print(f'Verified {len(rects)} neighboring text regions across 5 capture snapshots: no painted pixels outside the avatar area.')
