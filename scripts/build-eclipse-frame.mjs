import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'static/avatar-frames/eclipse');
const captures = path.join(root, 'output/eclipse-frame');
await mkdir(captures, { recursive: true });
const engine = await readFile(path.join(out, 'eclipse.js'), 'utf8');
const photo =
  'data:image/jpeg;base64,' +
  (await readFile(path.join(root, 'static/saison/frames/finish-them/demo-avatar.jpg'))).toString(
    'base64',
  );
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Éclipse · cadre animé</title><style>
*{box-sizing:border-box}body{margin:0;background:#090c15;color:#e3eaf7;font:14px 'Segoe UI',system-ui,sans-serif}main{max-width:1080px;margin:auto;padding:45px 32px}.overline{font-size:10px;letter-spacing:.3em;color:#8b9ac0}h1{font-size:clamp(54px,8vw,88px);letter-spacing:-.06em;line-height:1;font-weight:450;margin:22px 0 16px}p{color:#8794ad;line-height:1.85}h1 span{color:#a7b3ff}.stage{display:grid;grid-template-columns:1.2fr 1fr;align-items:center;gap:40px;margin-top:8px}.hero{display:block;width:100%;height:auto}.description{max-width:320px}h2{font-size:25px;line-height:1.4;font-weight:400;letter-spacing:-.025em}.tag{color:#9baed9;letter-spacing:.16em;font-size:10px}button,a{font:inherit;display:inline-block;padding:11px 16px;color:#c5d6f1;background:#131c2c;border:1px solid #33425f;border-radius:7px;cursor:pointer;text-decoration:none;margin:8px 8px 0 0}button:hover,a:hover{border-color:#9bb8f9}.switch{display:flex;gap:8px;margin:12px 0}.switch button{font-size:11px;padding:8px 12px;color:#8e9fbd}.switch button[aria-pressed=true]{border-color:#8f9ee0;color:#d0def5}.sizes{display:flex;gap:28px;flex-wrap:wrap;align-items:center;border-top:1px solid #1e273b;margin:20px 0;padding:36px 0}.sample{text-align:center}.sample canvas{display:block;width:calc(var(--size)*1.81132);height:calc(var(--size)*1.81132)}small{font-size:10px;color:#8291ac;display:block;margin-top:10px}.footer{border-top:1px solid #1e273b;padding-top:20px}.footer p{font-size:12px}@media(max-width:680px){main{padding:30px 22px}.stage{grid-template-columns:1fr;gap:0}.hero{max-width:480px;margin:auto}.description{margin:0 12px 20px;max-width:none}.sizes{gap:20px}}
</style><main><div class="overline">AVATAR DECORATION / 01</div><h1>É<span>clipse.</span></h1><p>Une apparition dans la lumière.</p><section class="stage"><canvas class="hero" width="640" height="640" aria-label="Cadre Éclipse animé"></canvas><div class="description"><div class="tag">CYAN / VIOLET / OBSIDIENNE</div><h2>Un trait de lumière.<br>Tout le reste s’efface.</h2><p>Une ombre glisse et révèle le portrait. Deux traînées lumineuses poursuivent leur orbite, entre étoiles et reflets.</p><button id="replay">Rejouer l’apparition</button><button id="pause" aria-pressed="false">Pause</button><div class="switch"><button id="initial" aria-pressed="true">Initiale</button><button id="photo" aria-pressed="false">Avatar du site</button></div></div></section><div class="sizes">${[28, 36, 64, 96, 112].map((s) => `<div class="sample" style="--size:${s}px"><canvas width="256" height="256" data-size="${s}" aria-label="Aperçu sur un avatar de ${s} pixels"></canvas><small>${s} px</small></div>`).join('')}</div><div class="footer"><p>Introduction de 2,4 secondes, puis orbite continue de 6 secondes.<br>Portrait indépendant du cadre · centre transparent · animations réduites prises en charge.</p><a href="intro.webp" download>Introduction</a><a href="loop.webp" download>Boucle transparente</a><a href="frame.png" download>Cadre fixe</a></div></main><script>${engine}</script><script>
(async()=>{const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;let hero=await EclipseFrame.create(document.querySelector('.hero'),{demo:true});const samples=await Promise.all([...document.querySelectorAll('[data-size]')].map(c=>EclipseFrame.create(c,{portrait:${JSON.stringify(photo)}})));let start=performance.now(),paused=false,at=0,previous=-1;window.ready=true;function tick(now){const t=reduced?2.4:paused?at:(now-start)/1000;if(t!==previous){hero.render(t);samples.forEach(s=>s.render(reduced?0:t,'idle'));previous=t}requestAnimationFrame(tick)}requestAnimationFrame(tick);const pause=document.getElementById('pause');document.getElementById('replay').onclick=()=>{start=performance.now();paused=false;pause.textContent='Pause';pause.setAttribute('aria-pressed','false')};pause.onclick=()=>{if(paused)start=performance.now()-at*1000;else at=(performance.now()-start)/1000;paused=!paused;pause.textContent=paused?'Reprendre':'Pause';pause.setAttribute('aria-pressed',String(paused))};document.getElementById('initial').onclick=async()=>{hero=await EclipseFrame.create(document.querySelector('.hero'),{demo:true});previous=-1;document.getElementById('initial').setAttribute('aria-pressed','true');document.getElementById('photo').setAttribute('aria-pressed','false')};document.getElementById('photo').onclick=async()=>{hero=await EclipseFrame.create(document.querySelector('.hero'),{portrait:${JSON.stringify(photo)}});previous=-1;document.getElementById('photo').setAttribute('aria-pressed','true');document.getElementById('initial').setAttribute('aria-pressed','false')};window.freeze=t=>{at=t;paused=true;previous=-1}})().catch(e=>{window.failure=String(e);console.error(e)})
</script></html>`;
await writeFile(path.join(out, 'index.html'), html);
await writeFile(
  path.join(out, 'placement.json'),
  JSON.stringify(
    {
      name: 'Éclipse',
      viewport: 768,
      portraitDiameter: 424,
      overlayWidthPercent: (768 / 424) * 100,
      insetPercent: -(768 / 424 - 1) * 50,
      introMs: 2400,
      loopMs: 6000,
    },
    null,
    2,
  ),
);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 768, height: 768 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}canvas{display:block}</style><canvas width="768" height="768"></canvas><script>${engine}</script>`,
  );
  const configure = (demo) =>
    page.evaluate(
      async (demo) =>
        (window.renderer = await EclipseFrame.create(document.querySelector('canvas'), { demo })),
      demo,
    );
  const capture = async (t, mode, file) => {
    await page.evaluate(([t, m]) => renderer.render(t, m), [t, mode]);
    await page.screenshot({ path: file, omitBackground: true });
  };
  await configure(false);
  for (let i = 0; i < 48; i++)
    await capture(
      i * 0.05,
      'intro',
      path.join(captures, `intro-${String(i).padStart(3, '0')}.png`),
    );
  for (let i = 0; i < 120; i++)
    await capture(i * 0.05, 'idle', path.join(captures, `idle-${String(i).padStart(3, '0')}.png`));
  await capture(0, 'idle', path.join(out, 'frame.png'));
  await capture(6, 'idle', path.join(captures, 'loop-end.png'));
  await capture(2.4, 'intro', path.join(captures, 'transition-end.png'));
  await configure(true);
  for (let i = 0; i < 48; i++)
    await capture(
      i * 0.05,
      'intro',
      path.join(captures, `preview-${String(i).padStart(3, '0')}.png`),
    );
  for (let i = 0; i < 120; i++)
    await capture(
      i * 0.05,
      'idle',
      path.join(captures, `preview-${String(i + 48).padStart(3, '0')}.png`),
    );
  await page.setViewportSize({ width: 1150, height: 1100 });
  await page.goto(new URL('../static/avatar-frames/eclipse/index.html', import.meta.url).href);
  await page.waitForFunction(() => window.ready || window.failure);
  if (await page.evaluate(() => window.failure))
    throw new Error(await page.evaluate(() => window.failure));
  await page.evaluate(() => window.freeze(3));
  await page.screenshot({ path: path.join(captures, 'desktop.png'), fullPage: true });
  await page.locator('#photo').click();
  await page.locator('#photo[aria-pressed="true"]').waitFor();
  await page.locator('#replay').click();
  await page.locator('#pause').click();
  if ((await page.locator('#pause').getAttribute('aria-pressed')) !== 'true')
    throw new Error('Pause failed');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(captures, 'mobile.png'), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Mobile overflow');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await page.waitForFunction(() => window.ready || window.failure);
  await page.waitForTimeout(100);
  const first = await page.locator('.hero').evaluate((c) => c.toDataURL());
  await page.waitForTimeout(100);
  const second = await page.locator('.hero').evaluate((c) => c.toDataURL());
  if (first !== second) throw new Error('Reduced motion failed');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Verified preview, photo switch, replay, pause, mobile layout and reduced motion.');
} finally {
  await browser.close();
}
