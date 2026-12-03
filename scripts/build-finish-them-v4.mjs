import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'static/saison/frames/finish-them');
const captures = path.join(root, 'output/finish-them-v4');
await mkdir(captures, { recursive: true });
const texture =
  'data:image/png;base64,' +
  (await readFile(path.join(out, 'liquid-material-v4.png'))).toString('base64');
const portrait =
  'data:image/png;base64,' +
  (await readFile(path.join(out, 'portrait-demo.png'))).toString('base64');
const engine = await readFile(path.join(out, 'blood-v4.js'), 'utf8');
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finish Them / Blood Flow</title><style>
*{box-sizing:border-box}body{margin:0;background:#08090c;color:#eee9e8;font:14px system-ui,sans-serif}main{max-width:980px;margin:auto;padding:45px 30px}.eyebrow{font-size:10px;letter-spacing:.28em;color:#9e727b}h1{font-size:clamp(42px,8vw,82px);font-weight:900;letter-spacing:-.06em;line-height:1;margin:20px 0 12px}h1 span{color:#d61c35}p{color:#90878e;line-height:1.75}.stage{position:relative;display:grid;grid-template-columns:1.15fr 1fr;align-items:center;gap:40px;padding:24px 0 30px;border-bottom:1px solid #25171d;background:radial-gradient(ellipse at 23% 60%,#45081936,transparent 58%)}.hero{width:100%;height:auto}.tag{font-size:10px;letter-spacing:.15em;color:#b38c94}h2{font-size:25px;line-height:1.3;font-weight:500;letter-spacing:-.03em}.sizes{display:flex;gap:36px;align-items:center;flex-wrap:wrap;margin:40px 0}.sample{text-align:center}.sample canvas{display:block;width:calc(var(--size)*1.828571);height:calc(var(--size)*1.828571)}small{display:block;color:#867780;font-size:10px;margin-top:12px}button,a{background:#1b1017;border:1px solid #673240;border-radius:4px;padding:11px 16px;color:#edb9c3;text-decoration:none;font:inherit;cursor:pointer;margin:8px 8px 0 0}.footer{border-top:1px solid #25171d;padding-top:24px}@media(max-width:650px){main{padding:30px 22px}.stage{grid-template-columns:1fr;gap:0}.hero{max-width:400px;margin:auto}.stage>div{padding:0 12px 24px}.sizes{gap:26px}}
</style><main><div class="eyebrow">PROJECT ACHIEVERS / SEASON 01</div><h1>FINISH <span>THEM.</span></h1><p>Blood Flow · cadre animé</p><section class="stage"><canvas class="hero" width="640" height="640" aria-label="Aperçu du cadre animé avec avatar"></canvas><div><div class="tag" id="phase">01 / IMPACT</div><h2>Un dernier coup.<br>Puis votre apparition.</h2><p>Deux jets se croisent, se fragmentent et déposent des traces sur le cadre. Les filaments se rompent, les gouttes tombent.</p><button id="replay">Rejouer l’impact</button><button id="pause" aria-pressed="false">Pause</button></div></section><div class="sizes">${[28, 36, 64, 96, 112].map((s) => `<div class="sample" style="--size:${s}px"><canvas width="256" height="256" data-size="${s}" aria-label="Cadre sur un avatar de ${s} pixels"></canvas><small>${s} px</small></div>`).join('')}</div><div class="footer"><p>Introduction jouée une fois · boucle liquide de 4 secondes · cadre transparent<br>L’avatar de démonstration est indépendant du cadre.</p><a href="intro-v4.webp" download>Introduction</a><a href="loop-v4.webp" download>Boucle transparente</a><a href="frame-v4.png" download>Cadre fixe</a></div></main><script>${engine}</script><script>
window.config={texture:${JSON.stringify(texture)},portrait:${JSON.stringify(portrait)}};
(async()=>{const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;const hero=await BloodFrame.create(document.querySelector('.hero'),config);const samples=await Promise.all([...document.querySelectorAll('[data-size]')].map(c=>BloodFrame.create(c,config)));window.hero=hero;window.samples=samples;let start=performance.now(),paused=false,pausedAt=0;window.ready=true;function tick(now){const t=paused?pausedAt:(now-start)/1000;hero.render(reduced?3.2:t);samples.forEach(s=>s.render(reduced?0:t,'idle'));document.getElementById('phase').textContent=t<3.2&&!reduced?'01 / IMPACT ET RÉVÉLATION':'02 / BOUCLE — AVATAR VISIBLE';requestAnimationFrame(tick)}requestAnimationFrame(tick);document.getElementById('replay').onclick=()=>{start=performance.now();paused=false;document.getElementById('pause').textContent='Pause';document.getElementById('pause').setAttribute('aria-pressed','false')};document.getElementById('pause').onclick=function(){if(paused){start=performance.now()-pausedAt*1000}else{pausedAt=(performance.now()-start)/1000}paused=!paused;this.textContent=paused?'Reprendre':'Pause';this.setAttribute('aria-pressed',String(paused))};window.freeze=t=>{paused=true;pausedAt=t};})().catch(e=>{window.failure=String(e);console.error(e)});
</script></html>`;
await writeFile(path.join(out, 'index.html'), html);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 768, height: 768 },
    deviceScaleFactor: 1,
  });
  const failures = [];
  page.on('pageerror', (e) => failures.push(e.message));
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}canvas{display:block}</style><canvas width="768" height="768"></canvas><script>${engine}</script>`,
  );
  await page.evaluate(
    async (config) => {
      window.renderer = await BloodFrame.create(document.querySelector('canvas'), config);
    },
    { texture },
  );
  for (let i = 0; i < 64; i++) {
    await page.evaluate((t) => renderer.render(t, 'intro'), i * 0.05);
    await page.screenshot({
      path: path.join(captures, `intro-${String(i).padStart(3, '0')}.png`),
      omitBackground: true,
    });
  }
  for (let i = 0; i < 80; i++) {
    await page.evaluate((t) => renderer.render(t, 'idle'), i * 0.05);
    await page.screenshot({
      path: path.join(captures, `idle-${String(i).padStart(3, '0')}.png`),
      omitBackground: true,
    });
  }
  await page.evaluate(() => renderer.render(0, 'idle'));
  await page.screenshot({ path: path.join(out, 'frame-v4.png'), omitBackground: true });
  await page.evaluate(() => renderer.render(4, 'idle'));
  await page.screenshot({ path: path.join(captures, 'loop-end.png'), omitBackground: true });
  await page.evaluate(() => renderer.render(3.2, 'intro'));
  await page.screenshot({ path: path.join(captures, 'transition-end.png'), omitBackground: true });
  await page.evaluate(
    async (config) => {
      window.renderer = await BloodFrame.create(document.querySelector('canvas'), config);
    },
    { texture, portrait },
  );
  for (let i = 0; i < 64; i++) {
    await page.evaluate((t) => renderer.render(t, 'intro'), i * 0.05);
    await page.screenshot({
      path: path.join(captures, `preview-${String(i).padStart(3, '0')}.png`),
      omitBackground: true,
    });
  }
  for (let i = 0; i < 80; i++) {
    await page.evaluate((t) => renderer.render(t, 'idle'), i * 0.05);
    await page.screenshot({
      path: path.join(captures, `preview-${String(i + 64).padStart(3, '0')}.png`),
      omitBackground: true,
    });
  }
  await page.setViewportSize({ width: 1100, height: 1100 });
  await page.goto(new URL('../static/saison/frames/finish-them/index.html', import.meta.url).href);
  await page.waitForFunction(() => window.ready || window.failure);
  if (await page.evaluate(() => window.failure))
    throw new Error(await page.evaluate(() => window.failure));
  await page.evaluate(() => window.freeze(5));
  await page.screenshot({ path: path.join(captures, 'desktop.png'), fullPage: true });
  await page.locator('#replay').click();
  await page.waitForTimeout(500);
  await page.locator('#pause').click();
  if ((await page.locator('#pause').getAttribute('aria-pressed')) !== 'true')
    throw new Error('Pause failed');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(captures, 'mobile.png'), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Mobile overflow');
  if (failures.length) throw new Error(failures.join('\n'));
  console.log(
    'Rendered transparent intro and idle, composite preview; checked shader, replay, pause and mobile.',
  );
} finally {
  await browser.close();
}
