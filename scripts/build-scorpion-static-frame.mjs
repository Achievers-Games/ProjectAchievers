import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'static/avatar-frames/scorpion-static');
const captures = path.join(root, 'output/scorpion-static');
await mkdir(out, { recursive: true });
await mkdir(captures, { recursive: true });
const TAU = Math.PI * 2,
  C = 256;
function point(a) {
  // The portrait radius is 209.84: the chain now winds across its edge instead of floating outside.
  // More, tighter waves keep the outer gaps small while making the serpentine shape legible.
  const radius = 210 + 12 * Math.sin(a * 9 + 1.73) + 1.5 * Math.sin(a * 3 - 0.5);
  return [C + Math.cos(a) * radius, C + Math.sin(a) * radius];
}
const points = Array.from({ length: 2401 }, (_, i) => point(-Math.PI / 2 + (i / 2400) * TAU));
const lengths = [0];
for (let i = 1; i < points.length; i++)
  lengths.push(
    lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
  );
const total = lengths.at(-1);
let count = Math.round(total / 13.2);
if (count % 2) count++;
let section = 1;
const links = [];
for (let i = 0; i < count; i++) {
  const d = (total * i) / count;
  while (section < points.length - 1 && lengths[section] < d) section++;
  const a = points[section - 1],
    b = points[section],
    t = (d - lengths[section - 1]) / (lengths[section] - lengths[section - 1]);
  const x = a[0] + (b[0] - a[0]) * t,
    y = a[1] + (b[1] - a[1]) * t;
  const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const polar = Math.atan2(y - C, x - C);
  // The harpoon joins the two chain ends at the lower right.
  if (Math.abs(Math.atan2(Math.sin(polar - 0.68), Math.cos(polar - 0.68))) < 0.125) continue;
  links.push(
    `<use href="#${i % 2 ? 'edge' : 'face'}" transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) rotate(${angle.toFixed(3)})"/>`,
  );
}
const spear = point(0.68),
  next = point(0.681),
  angle = (Math.atan2(next[1] - spear[1], next[0] - spear[0]) * 180) / Math.PI;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none">
<title>Finish Them — chaîne ondulée</title><desc>Cadre fixe en chaîne d’acier ondulée, fermé par le harpon de Scorpion. Fond et centre transparents.</desc>
<defs>
<linearGradient id="metal" x1="-3" y1="-8" x2="3" y2="8" gradientUnits="userSpaceOnUse"><stop stop-color="#e1d8be"/><stop offset=".17" stop-color="#98978d"/><stop offset=".39" stop-color="#343842"/><stop offset=".53" stop-color="#90949a"/><stop offset=".7" stop-color="#3b3a3b"/><stop offset="1" stop-color="#14151c"/></linearGradient>
<linearGradient id="steel" x1="0" y1="-19" x2="0" y2="19" gradientUnits="userSpaceOnUse"><stop stop-color="#e6d4a0"/><stop offset=".28" stop-color="#5d6163"/><stop offset=".47" stop-color="#d0c8b3"/><stop offset=".54" stop-color="#4e4b46"/><stop offset="1" stop-color="#141821"/></linearGradient>
<g id="face"><ellipse rx="10.7" ry="6.4" stroke="#050609" stroke-width="6"/><ellipse rx="10.7" ry="6.4" stroke="url(#metal)" stroke-width="3.4"/><path d="M-10.7 -.6A10.7 6.05 0 0 1 9 -3.4" stroke="#f2dfb6" stroke-opacity=".62" stroke-width=".95" stroke-linecap="round"/><path d="M9.1 .4A8.6 4.8 0 0 1 -8.1 .4" stroke="#06080d" stroke-opacity=".8" stroke-width=".8"/></g>
<g id="edge"><ellipse rx="10.4" ry="2.45" stroke="#050609" stroke-width="5.9"/><ellipse rx="10.4" ry="2.45" stroke="url(#metal)" stroke-width="3.5"/><path d="M-10.2 -.5Q0 -4.5 9.5 -1.3" stroke="#e9d8b8" stroke-opacity=".56" stroke-width=".85" stroke-linecap="round"/></g>
</defs>
${links.join('\n')}
<g transform="translate(${spear[0].toFixed(3)} ${spear[1].toFixed(3)}) rotate(${angle.toFixed(3)})">
<path d="M-44 0L-8 -12L3 -21L0 -5L25 -4L25 4L0 5L3 21L-8 12Z" fill="url(#steel)" stroke="#14151b" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M-40 0H-3L21 -2" stroke="#f9e4b5" stroke-width="1"/>
<ellipse cx="29" rx="7" ry="5" stroke="#80735a" stroke-width="3.5"/>
<path d="M6 -4L9 4M16 -4L19 4" stroke="#262931" stroke-width="2"/><path d="M11 -4L14 4" stroke="#b29a6e" stroke-width="2"/>
</g></svg>`;
await writeFile(path.join(out, 'frame.svg'), svg);
await writeFile(
  path.join(out, 'placement.json'),
  JSON.stringify(
    {
      name: 'Finish Them — chaîne ondulée',
      animated: false,
      sourceSize: 512,
      portraitDiameter: 512 / 1.22,
      overlayWidthPercent: 122,
      insetPercent: -11,
      svg: 'frame.svg',
      png: 'frame.png',
    },
    null,
    2,
  ),
);
const warrior =
  'data:image/png;base64,' +
  (await readFile(path.join(root, 'static/saison/frames/finish-them/portrait-demo.png'))).toString(
    'base64',
  );
const member =
  'data:image/jpeg;base64,' +
  (await readFile(path.join(root, 'static/saison/frames/finish-them/demo-avatar.jpg'))).toString(
    'base64',
  );
const avatar = (size, source = warrior, hero = false) =>
  `<div class="avatar ${hero ? 'hero' : ''}" style="--size:${size}px"><img class="portrait" src="${source}" alt="Avatar de démonstration"><img class="frame" src="frame.svg" alt="Cadre fixe en chaîne ondulée"></div>`;
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finish Them · Chaîne ondulée</title><style>
*{box-sizing:border-box}body{margin:0;background:#0b0d12;color:#e5dfd3;font:14px 'Segoe UI',system-ui,sans-serif}main{max-width:980px;margin:auto;padding:52px 32px}.overline{color:#aa8a5e;letter-spacing:.25em;font-size:10px}h1{font-size:clamp(34px,6vw,57px);font-weight:600;line-height:1.1;letter-spacing:-.04em;margin:19px 0 15px}h1 span{color:#caa978}p{color:#918c84;line-height:1.8}.stage{display:grid;grid-template-columns:1fr 1fr;gap:60px;align-items:center;margin:48px 0;padding:40px 12px 55px;border-bottom:1px solid #2e2820}.avatar{position:relative;flex-shrink:0;width:var(--size);height:var(--size)}.hero{margin:0 auto}.portrait{display:block;width:100%;height:100%;border-radius:50%;object-fit:cover}.frame{position:absolute;inset:-11%;width:122%;height:122%;max-width:none;pointer-events:none}h2{font-size:25px;line-height:1.4;font-weight:400}.tag{font-size:10px;letter-spacing:.15em;color:#ac9676}.sizes{display:flex;align-items:center;gap:36px;flex-wrap:wrap;padding:16px 10px 38px}.sample{text-align:center}small{display:block;font-size:10px;color:#8e8477;margin-top:22px}button,a{font:inherit;display:inline-block;background:#211b14;color:#d4be9e;border:1px solid #51432d;padding:11px 15px;text-decoration:none;border-radius:5px;cursor:pointer;margin:8px 8px 0 0}button[aria-pressed=true]{border-color:#c5a778;color:#f5ddba}button:hover,a:hover{border-color:#b99561}.switch{margin-top:22px}.footer{border-top:1px solid #2e2820;padding-top:22px}.footer p{font-size:12px}@media(max-width:640px){main{padding:32px 22px}.stage{grid-template-columns:1fr;gap:48px;padding:24px 0 36px}.hero{--size:224px!important}.sizes{gap:30px}}
</style><main><div class="overline">FINISH THEM / CADRE FIXE</div><h1>Chaîne <span>ondulée.</span></h1><p>Une chaîne d’acier souple, refermée par le harpon.</p><section class="stage">${avatar(256, warrior, true)}<div><div class="tag">ACIER / MAILLONS / HARPON</div><h2>Le même univers.<br>Une silhouette plus souple.</h2><p>Les maillons suivent un contour ondulé autour du portrait. Le harpon s’intègre à la chaîne, sur le côté.</p><div class="switch"><button id="warrior" aria-pressed="true">Combattant</button><button id="member" aria-pressed="false">Avatar du site</button></div></div></section><div class="tag">AUX TAILLES DU SITE</div><div class="sizes">${[28, 36, 64, 96, 112].map((s, i) => `<div class="sample">${avatar(s, i % 2 ? member : warrior)}<small>${s} px</small></div>`).join('')}</div><div class="footer"><p>Image fixe · centre et fond transparents · source vectorielle 512 × 512<br>Placement compatible avec les cadres du site : largeur 122 %, décalage −11 %.</p><a href="frame.svg" download>Cadre SVG</a><a href="frame.png" download>Cadre PNG transparent</a><a href="../scorpion/index.html">Version animée validée</a></div></main><script>
const photos={warrior:${JSON.stringify(warrior)},member:${JSON.stringify(member)}};for(const key of Object.keys(photos))document.getElementById(key).onclick=()=>{document.querySelector('.hero .portrait').src=photos[key];for(const k of Object.keys(photos))document.getElementById(k).setAttribute('aria-pressed',String(k===key))};
</script></html>`;
await writeFile(path.join(out, 'index.html'), html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 512, height: 512 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`,
  );
  await page.screenshot({ path: path.join(out, 'frame.png'), omitBackground: true });
  if ((await page.evaluate(() => document.getAnimations().length)) !== 0)
    throw new Error('Static frame contains an animation');
  await page.setViewportSize({ width: 600, height: 650 });
  await page.setContent(
    `<style>body{margin:0;background:#0b0d12;color:#d8be90;font:14px 'Segoe UI',sans-serif}.face{position:absolute;left:100px;top:80px;width:400px;height:400px;border-radius:50%}.overlay{position:absolute;left:56px;top:36px;width:488px;height:488px}h1{position:absolute;top:540px;width:100%;text-align:center;letter-spacing:.02em;font:600 27px 'Segoe UI',sans-serif}p{position:absolute;top:595px;width:100%;text-align:center;color:#9e8a6c;font-size:10px;letter-spacing:.13em}</style><img class="face" src="${warrior}" alt=""><div class="overlay">${svg.replace('width="512" height="512"', 'width="488" height="488"')}</div><h1>FINISH THEM.</h1><p>CADRE FIXE / CHAÎNE ONDULÉE</p>`,
  );
  await page.locator('.face').evaluate((img) => img.decode());
  await page.screenshot({ path: path.join(out, 'preview.png') });
  await copyFile(path.join(out, 'preview.png'), path.join(out, 'preview-serpentine.png'));
  await page.setViewportSize({ width: 1100, height: 1100 });
  await page.goto(
    new URL('../static/avatar-frames/scorpion-static/index.html', import.meta.url).href,
  );
  await page.locator('.hero .portrait').evaluate((img) => img.decode());
  await page.screenshot({ path: path.join(captures, 'desktop.png'), fullPage: true });
  const geometry = await page.locator('.hero').evaluate((el) => {
    const a = el.querySelector('.portrait').getBoundingClientRect(),
      b = el.querySelector('.frame').getBoundingClientRect();
    return { ratio: b.width / a.width, inset: (b.x - a.x) / a.width };
  });
  if (Math.abs(geometry.ratio - 1.22) > 0.001 || Math.abs(geometry.inset + 0.11) > 0.001)
    throw new Error('Incorrect avatar overlay placement');
  await page.locator('#member').click();
  if ((await page.locator('#member').getAttribute('aria-pressed')) !== 'true')
    throw new Error('Avatar switch failed');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(captures, 'mobile.png'), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Mobile overflow');
  console.log(
    `Created static SVG and PNG (${count} interlocking links), preview and responsive gallery. Verified static rendering, 122% placement and avatar switch.`,
  );
} finally {
  await browser.close();
}
