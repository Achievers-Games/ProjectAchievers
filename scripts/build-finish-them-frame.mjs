import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'static/saison/frames/finish-them');
const captures = path.join(root, 'output/finish-them-v2');
await mkdir(out, { recursive: true });
await mkdir(captures, { recursive: true });

// Avatar.svelte: overlay at 122%, inset -11%. Portrait radius: 209.84.
const pt = (r, a) => `${(256 + Math.cos(a) * r).toFixed(2)},${(256 + Math.sin(a) * r).toFixed(2)}`;
const edge = (inner) =>
  Array.from({ length: 240 }, (_, i) => {
    const a = (i / 240) * Math.PI * 2;
    const v = Math.sin(a * 7 + 0.6) * 1.4 + Math.sin(a * 19) * 0.65 + Math.sin(a * 31 + 1) * 0.35;
    return `${i ? 'L' : 'M'}${pt((inner ? 207 : 216) + v + Math.sin(a * 3) * (inner ? 1 : 2), a)}`;
  }).join('') + 'Z';
const droplets = [
  [112, 414, 34, 0],
  [148, 438, 46, -0.7],
  [361, 433, 32, -2.1],
  [391, 411, 19, -3.2],
  [410, 149, 32, -1.3],
  [126, 91, 23, -2.8],
]
  .map(
    ([x, y, h, d]) =>
      `<g transform="translate(${x} ${y})"><g class="tendril" style="animation-delay:${d}s"><path d="M-7 -5C-3 0 -3 8 -2 ${h - 7}C-5 ${h + 2} 5 ${h + 4} 3 ${h - 6}C1 8 4 0 7 -5Z" fill="url(#wet)"/><path d="M-1 0Q-1 ${h / 2} 0 ${h - 4}" stroke="#f05b61" stroke-opacity=".6" stroke-width=".8"/><ellipse class="fall" cx="1" cy="${h}" rx="2.4" ry="3.8" fill="#b60923"/></g></g>`,
  )
  .join('');
const stains = [
  [91, 118, 8, 14, -25],
  [76, 134, 5, 6, 12],
  [399, 378, 10, 4, -48],
  [134, 436, 15, 5, 34],
  [164, 453, 10, 4, 25],
  [370, 427, 6, 11, 45],
  [408, 133, 4, 9, -31],
  [421, 165, 5, 12, -16],
  [102, 392, 6, 15, -29],
]
  .map(
    ([x, y, rx, ry, r]) =>
      `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${r} ${x} ${y})" fill="url(#wet)"/>`,
  )
  .join('');
const spray = Array.from({ length: 42 }, (_, i) => {
  const a = i * 2.399,
    r = 220 + ((i * 13) % 25);
  return `<ellipse class="spray" cx="${256 + Math.cos(a) * r}" cy="${256 + Math.sin(a) * r}" rx="${0.6 + (i % 4) * 0.55}" ry="${1 + (i % 3) * 0.8}" fill="${i % 3 ? '#770c20' : '#c31a30'}" style="--dx:${Math.cos(a) * 7}px;--dy:${Math.sin(a) * 7}px"/>`;
}).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none">
<title>Finish Them — Blood Reveal</title><desc>Une entaille ouvre le voile de sang, puis le portrait reste visible dans un fin cercle de sang humide.</desc>
<defs>
<filter id="liquid" x="-8%" y="-8%" width="116%" height="116%"><feTurbulence type="fractalNoise" baseFrequency=".018 .026" numOctaves="2" seed="12" result="height"/><feSpecularLighting in="height" surfaceScale="3" specularConstant=".65" specularExponent="22" lighting-color="#e8959f" result="light"><feDistantLight azimuth="225" elevation="48"/></feSpecularLighting><feComposite in="light" in2="SourceAlpha" operator="in" result="shine"/><feBlend in="SourceGraphic" in2="shine" mode="screen"/></filter>
<linearGradient id="wet" x1="60" y1="70" x2="440" y2="450" gradientUnits="userSpaceOnUse"><stop stop-color="#e02b40"/><stop offset=".14" stop-color="#83091e"/><stop offset=".36" stop-color="#30030d"/><stop offset=".54" stop-color="#a90d29"/><stop offset=".7" stop-color="#e03544"/><stop offset=".8" stop-color="#590417"/><stop offset="1" stop-color="#940c24"/></linearGradient>
<radialGradient id="sheet" cx=".3" cy=".24" r=".85"><stop stop-color="#a6152c"/><stop offset=".32" stop-color="#660519"/><stop offset=".7" stop-color="#37030f"/><stop offset="1" stop-color="#16030a"/></radialGradient>
<linearGradient id="shine"><stop stop-color="#ffd4cc" stop-opacity=".7"/><stop offset=".3" stop-color="#f15161" stop-opacity=".6"/><stop offset="1" stop-color="#f15161" stop-opacity="0"/></linearGradient>
<clipPath id="portrait"><circle cx="256" cy="256" r="210"/></clipPath>
<mask id="clear"><rect width="512" height="512" fill="white"/><circle cx="256" cy="256" r="183" fill="black"/></mask>
</defs>
<style>
.veil-top{filter:url(#liquid);animation:open-top 1.8s cubic-bezier(.36,0,.2,1) both}.veil-bottom{filter:url(#liquid);animation:open-bottom 1.8s cubic-bezier(.36,0,.2,1) both}.cut{stroke-dasharray:650;animation:cut 1.8s linear both}.spray{animation:spray 1.8s ease-out both}.tendril{transform-box:fill-box;transform-origin:top;animation:flow 4s ease-in-out infinite}.fall{animation:fall 4s ease-in infinite}.gloss{animation:gloss 4s ease-in-out infinite}
@keyframes open-top{0%,15%{transform:translate(0,0)}30%{transform:translate(-5px,-12px)}100%{transform:translate(-52px,-470px)}}
@keyframes open-bottom{0%,15%{transform:translate(0,0)}30%{transform:translate(5px,12px)}100%{transform:translate(52px,470px)}}
@keyframes cut{0%,9%{stroke-dashoffset:650;opacity:0}10%{opacity:1}22%{stroke-dashoffset:0;opacity:1}35%,100%{stroke-dashoffset:0;opacity:0}}
@keyframes spray{0%,12%{opacity:0;transform:translate(0,0)}25%{opacity:.9}100%{opacity:.22;transform:translate(var(--dx),var(--dy))}}
@keyframes flow{0%,100%{transform:scaleY(.7)}55%{transform:scaleY(1)}}
@keyframes fall{0%,54%{opacity:0;transform:translateY(-3px)}58%{opacity:.95}88%{opacity:0;transform:translateY(17px)}100%{opacity:0;transform:translateY(17px)}}
@keyframes gloss{0%,100%{opacity:.3}45%{opacity:.8}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}.intro,.fall,.spray{display:none}.gloss{opacity:.5}}
</style>
<circle cx="256" cy="256" r="210" stroke="#1c1c20" stroke-width="6"/>
<path d="${edge(false)}${edge(true)}" fill="url(#wet)" fill-rule="evenodd"/>
<circle cx="256" cy="256" r="215" stroke="#3e0915" stroke-width="1"/>
<path d="M64 179 A209 209 0 0 1 152 74 M402 406 A210 210 0 0 1 293 463" stroke="url(#shine)" stroke-width="1.3" stroke-linecap="round" class="gloss"/>
<g mask="url(#clear)">${stains}${droplets}</g>${spray}
<g class="intro" clip-path="url(#portrait)"><g transform="rotate(-24 256 256)">
<g class="veil-top"><path d="M-80 -90H590V248C555 242 533 250 503 245C474 239 471 259 450 250C424 238 421 267 408 253C388 238 375 253 356 247C338 240 328 266 316 250C302 242 285 257 267 249C246 237 231 262 218 251C199 238 190 259 176 252C158 242 144 262 128 250C108 240 94 259 77 251C55 239 38 257 19 249C-3 240 -28 259 -80 249Z" fill="url(#sheet)"/><path d="M-30 248Q55 241 76 251T174 251T267 249T356 247T450 250T560 247" stroke="#e53d50" stroke-opacity=".7" stroke-width="2"/><path d="M128 249C131 267 123 295 130 300C138 304 135 276 140 250 M316 249C320 277 310 318 318 322C327 326 324 286 330 251" fill="url(#wet)"/></g>
<g class="veil-bottom"><path d="M-80 250C-28 260 -3 242 19 251C38 259 55 241 77 253C94 261 108 242 128 252C144 264 158 244 176 254C190 261 199 240 218 253C231 264 246 239 267 251C285 259 302 244 316 252C328 268 338 242 356 249C375 255 388 240 408 255C421 269 424 240 450 252C471 261 474 241 503 247C533 252 555 244 590 250V610H-80Z" fill="url(#sheet)"/><path d="M-20 251Q55 243 77 253T176 254T267 251T356 249T450 252T560 250" stroke="#f04756" stroke-opacity=".6" stroke-width="2"/><path d="M176 254C173 232 181 211 174 207C167 205 169 239 163 252 M408 255C404 227 413 203 406 198C396 192 402 232 392 250" fill="url(#wet)"/></g>
<path class="cut" d="M-20 251L545 249" stroke="#ffc6bd" stroke-width="2.2"/>
</g></g></svg>`;
await writeFile(path.join(out, 'frame.svg'), svg);
const avatar = (size, hero = false) =>
  `<div class="avatar ${hero ? 'hero' : ''}" style="--size:${size}px"><img class="face" src="demo-avatar.jpg" alt="Avatar de démonstration"><img class="frame" src="frame.svg" alt=""></div>`;
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finish Them · Blood Reveal</title><style>
*{box-sizing:border-box}body{margin:0;background:#0d0e12;color:#eee9e8;font:14px system-ui,sans-serif}main{max-width:920px;margin:auto;padding:60px 32px}.overline{color:#977f83;font-size:10px;letter-spacing:.22em}h1{font-size:clamp(34px,6vw,58px);letter-spacing:-.05em;margin:12px 0;font-weight:650}h1 span{color:#b31c35}p{color:#989397;line-height:1.75}.stage{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:50px;padding:70px 26px;margin:36px 0 40px;border-block:1px solid #252126}.avatar{width:var(--size);height:var(--size);position:relative;flex-shrink:0}.hero{margin:0 auto}.face{width:100%;height:100%;border-radius:50%;display:block}.frame{position:absolute;inset:-11%;width:122%;height:122%;max-width:none;pointer-events:none}.label{font-size:10px;letter-spacing:.16em;color:#a89297}.stage h2{font-size:24px;letter-spacing:-.03em;font-weight:500}.sizes{display:flex;align-items:center;flex-wrap:wrap;gap:36px;padding:32px 8px}.sample{text-align:center}.sample small{display:block;color:#766e75;font-size:10px;margin-top:24px}button,a{display:inline-block;background:transparent;color:#cdbdc0;font:inherit;border:1px solid #423039;border-radius:6px;padding:10px 15px;text-decoration:none;cursor:pointer;margin:8px 8px 0 0}button:hover,a:hover{border-color:#b31c35}.paused .frame{content:url('frame.png')}@media(prefers-reduced-motion:reduce){.frame{content:url('frame.png')}}@media(max-width:620px){main{padding:36px 25px}.stage{grid-template-columns:1fr;gap:54px;padding:56px 10px}.hero{--size:224px!important}.sizes{gap:30px}}
</style><main><div class="overline">PROJECT ACHIEVERS · FINISH THEM</div><h1>Blood <span>reveal.</span></h1><p>Une entaille. Le sang s’écarte. Vous apparaissez.</p><section class="stage">${avatar(248, true)}<div><div class="label">01 — IMPACT / 02 — RÉVÉLATION / 03 — BOUCLE</div><h2>Le calme après le coup.</h2><p>Une ouverture sanglante au démarrage, puis un liseré fin et des coulures lentes. Le portrait reste au centre.</p><button id="replay">Rejouer l’apparition</button><button id="pause" aria-pressed="false">Pause</button></div></section><div class="overline">AUX TAILLES DU SITE</div><div class="sizes">${[28, 36, 64, 96, 112].map((s) => `<div class="sample">${avatar(s)}<small>${s} px</small></div>`).join('')}</div><p>Introduction de 1,8 s jouée une fois, puis boucle de 4 s.<br>Cadre transparent · portrait dégagé après la révélation.</p><a href="intro.webp" download>Introduction WebP</a><a href="frame.webp" download>Boucle WebP</a><a href="frame.svg" download>SVG complet</a></main><script>
const frames=[...document.querySelectorAll('.frame')];const pause=document.getElementById('pause');let run=0;document.getElementById('replay').addEventListener('click',()=>{document.body.classList.remove('paused');pause.setAttribute('aria-pressed','false');pause.textContent='Pause';frames.forEach(f=>f.src='frame.svg?replay='+ ++run)});pause.addEventListener('click',()=>{const p=document.body.classList.toggle('paused');pause.setAttribute('aria-pressed',String(p));pause.textContent=p?'Reprendre':'Pause'});
</script></html>`;
await writeFile(path.join(out, 'index.html'), html);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 512, height: 512 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`,
  );
  await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
  const capture = async (ms, name) => {
    await page.evaluate(
      (t) =>
        document.getAnimations().forEach((a) => {
          a.currentTime = t;
        }),
      ms,
    );
    await page.screenshot({ path: path.join(captures, name), omitBackground: true });
  };
  for (let i = 0; i < 36; i++) await capture(i * 50, `intro-${String(i).padStart(3, '0')}.png`);
  for (let i = 0; i < 80; i++)
    await capture(4000 + i * 50, `loop-${String(i).padStart(3, '0')}.png`);
  await capture(5000, 'idle.png');
  await page.screenshot({ path: path.join(out, 'frame.png'), omitBackground: true });
  await page.setViewportSize({ width: 1000, height: 1020 });
  await page.goto(new URL('../static/saison/frames/finish-them/index.html', import.meta.url).href);
  await page.waitForTimeout(2100);
  await page.screenshot({ path: path.join(captures, 'desktop.png'), fullPage: true });
  const geometry = await page.locator('.hero').evaluate((el) => {
    const f = el.querySelector('.face').getBoundingClientRect(),
      r = el.querySelector('.frame').getBoundingClientRect();
    return { ratio: r.width / f.width, inset: (r.x - f.x) / f.width };
  });
  if (Math.abs(geometry.ratio - 1.22) > 0.001 || Math.abs(geometry.inset + 0.11) > 0.001)
    throw new Error('Overlay placement');
  await page.locator('#replay').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(captures, 'reveal.png'), fullPage: true });
  await page.locator('#pause').click();
  if ((await page.locator('#pause').getAttribute('aria-pressed')) !== 'true')
    throw new Error('Pause');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(captures, 'mobile.png'), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Mobile overflow');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setContent(svg);
  if ((await page.evaluate(() => document.getAnimations().length)) !== 0)
    throw new Error('Reduced motion');
  console.log('Verified intro, placement, replay, pause, mobile layout and reduced motion.');
} finally {
  await browser.close();
}
