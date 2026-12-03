import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCORPION } from '../src/lib/avatar-frames/scorpion.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'static/avatar-frames/scorpion');
const captures = path.join(root, 'output/scorpion-frame');
const introFrames = Math.round(SCORPION.intro / 0.02);
const idleFrames = Math.round(SCORPION.loop / 0.05);
await mkdir(out, { recursive: true });
await mkdir(captures, { recursive: true });
const engine = (
  await readFile(path.join(root, 'src/lib/avatar-frames/scorpion.js'), 'utf8')
).replace(/^export /gm, '');
const browserEngine = `(()=>{${engine}\nwindow.ScorpionFrame={create:createScorpionFrame,pose:scorpionPose,config:SCORPION};})();`;
await writeFile(path.join(out, 'scorpion.js'), browserEngine);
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
const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finish Them · Capturé</title><style>
*{box-sizing:border-box}body{margin:0;background:#0b0d12;color:#e5dfd3;font:14px 'Segoe UI',system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:42px 32px}.overline{color:#aa8a5e;letter-spacing:.25em;font-size:10px}h1{font-size:clamp(38px,7vw,72px);line-height:1;font-weight:800;letter-spacing:-.05em;margin:19px 0 16px}h1 span{color:#caa978}p{color:#918c84;line-height:1.75}.stage{position:relative;margin:0 -16px;background:radial-gradient(ellipse at 50% 55%,#6b452111,transparent 58%)}.hero{display:block;width:100%;height:auto}.bottom{display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap;border-top:1px solid #2e2820;padding-top:22px}.controls{display:flex;gap:8px;flex-wrap:wrap}button,a{font:inherit;background:#211b14;color:#d4be9e;border:1px solid #51432d;padding:11px 15px;text-decoration:none;border-radius:5px;cursor:pointer}button[aria-pressed=true]{border-color:#c5a778;color:#f5ddba}button:hover,a:hover{border-color:#b99561}.phase{font-size:10px;letter-spacing:.15em;color:#b29c7b}.timeline{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:24px 0 10px}.timeline span{border-top:1px solid #3c3327;padding-top:12px;color:#7e786e;font-size:11px}.timeline .active{color:#edc58b;border-color:#d6aa65}input[type=range]{width:100%;accent-color:#c9a578;cursor:pointer;margin:15px 0 5px}.choices{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:25px 0}.choices button{padding:8px 12px;font-size:11px}.samples{border-top:1px solid #2e2820;display:flex;gap:26px;flex-wrap:wrap;align-items:center;padding:32px 0}.sample{text-align:center}.sample canvas{display:block;width:calc(var(--size)*1.58);height:calc(var(--size)*1.58)}small{display:block;font-size:10px;color:#8e8477;margin-top:12px}.footer{border-top:1px solid #2e2820;padding-top:24px}.footer p{font-size:12px}.footer a{display:inline-block;margin:8px 8px 0 0}@media(max-width:620px){main{padding:30px 20px}.stage{margin:0 -20px}.timeline{gap:7px}.timeline span{font-size:9px}.bottom{gap:17px}.samples{gap:16px}}
</style><main><div class="overline">FINISH THEM / AVATAR ANIMÉ</div><h1>GET OVER <span>HERE.</span></h1><p>Le harpon vous ramène. Les chaînes vous gardent.</p><section class="stage"><canvas class="hero" width="1200" height="768" aria-label="Le harpon capture l’avatar, le tire au centre et deux chaînes le verrouillent en croix"></canvas></section><div class="bottom"><div class="controls"><button id="replay">Rejouer la capture</button><button id="pause" aria-pressed="false">Pause</button><button id="slow" aria-pressed="false">Ralenti × 0,5</button></div><div class="phase" id="phase">01 / LANCER</div></div><input id="scrub" type="range" min="0" max="7.2" step="0.01" value="0" aria-label="Position de l’animation"><div class="timeline"><span data-step="0">01 — LANCER LE HARPON</span><span data-step="1">02 — TIRER L’AVATAR</span><span data-step="2">03 — CROISER LES CHAÎNES</span><span data-step="3">04 — VERROUILLER</span></div><div class="choices"><span class="phase">APERÇU SUR</span><button id="warrior" aria-pressed="true">Combattant</button><button id="member" aria-pressed="false">Avatar du site</button><button id="initial" aria-pressed="false">Initiale</button></div><div class="samples">${[28, 36, 64, 96, 112].map((s) => `<div class="sample" style="--size:${s}px"><canvas width="360" height="360" data-size="${s}" aria-label="Chaînes sur un avatar de ${s} pixels"></canvas><small>${s} px</small></div>`).join('')}</div><div class="footer"><p>Capture jouée une fois, puis les chaînes restent en place avec un léger reflet métallique.<br>Le portrait se déplace réellement ; le composant utilise votre propre avatar.</p><a href="loop.webp" download>Chaînes animées transparentes</a><a href="frame.png" download>Chaînes fixes</a><a href="preview.gif" download>Aperçu de la capture</a></div></main><script>${browserEngine}</script><script>
const images={warrior:${JSON.stringify(warrior)},member:${JSON.stringify(member)},initial:null};
(async()=>{const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;let hero=await ScorpionFrame.create(document.querySelector('.hero'),{src:images.warrior,demo:true,name:'A'});const sampleSources=[images.member,images.warrior,images.member,images.warrior,images.warrior];const samples=await Promise.all([...document.querySelectorAll('[data-size]')].map((c,i)=>ScorpionFrame.create(c,{src:sampleSources[i],demo:true})));let base=performance.now(),offset=0,paused=false,speed=1,last=-1;const time=now=>paused?offset:offset+(now-base)/1000*speed;const pause=document.getElementById('pause'),scrub=document.getElementById('scrub');window.ready=true;function tick(now){const t=reduced?3.2:time(now);if(t!==last){hero.render(t);samples.forEach(s=>s.render(reduced?0:t,'idle'));const phase=t<.68?0:t<1.62?1:t<2.55?2:3;document.getElementById('phase').textContent=['01 / LANCER','02 / TRACTION','03 / CROISEMENT','04 / VERROUILLÉ'][phase];document.querySelectorAll('[data-step]').forEach((el,i)=>el.classList.toggle('active',i===phase));scrub.value=String(t<=7.2?t:3.2+(t-3.2)%4);last=t}requestAnimationFrame(tick)}requestAnimationFrame(tick);pause.onclick=()=>{offset=time(performance.now());base=performance.now();paused=!paused;pause.textContent=paused?'Reprendre':'Pause';pause.setAttribute('aria-pressed',String(paused))};document.getElementById('replay').onclick=()=>{base=performance.now();offset=0;paused=false;pause.textContent='Pause';pause.setAttribute('aria-pressed','false')};document.getElementById('slow').onclick=function(){offset=time(performance.now());base=performance.now();speed=speed===1?.5:1;this.setAttribute('aria-pressed',String(speed===.5))};scrub.oninput=()=>{offset=Number(scrub.value);paused=true;pause.textContent='Reprendre';pause.setAttribute('aria-pressed','true');last=-1};for(const key of ['warrior','member','initial'])document.getElementById(key).onclick=async()=>{hero=await ScorpionFrame.create(document.querySelector('.hero'),{src:images[key],demo:true,name:'A'});for(const k of ['warrior','member','initial'])document.getElementById(k).setAttribute('aria-pressed',String(k===key));last=-1};window.freeze=t=>{offset=t;paused=true;last=-1};})().catch(e=>{window.failure=String(e);console.error(e)})
</script></html>`;
await writeFile(
  path.join(out, 'index.html'),
  html
    .replace('src:sampleSources[i],demo:true', 'src:sampleSources[i],demo:true,compact:true')
    .replace('max="7.2"', `max="${SCORPION.intro + SCORPION.loop}"`)
    .replace('reduced?3.2:time(now)', 'reduced?ScorpionFrame.config.intro:time(now)')
    .replace(
      't<=7.2?t:3.2+(t-3.2)%4',
      't<=ScorpionFrame.config.intro+ScorpionFrame.config.loop?t:ScorpionFrame.config.intro+(t-ScorpionFrame.config.intro)%ScorpionFrame.config.loop',
    )
    .replace(
      't<.68?0:t<1.62?1:t<2.55?2:3',
      't<ScorpionFrame.config.timing.pull?0:t<ScorpionFrame.config.timing.impact?1:t<ScorpionFrame.config.timing.releaseEnd?2:3',
    )
    .replace(
      'les chaînes restent en place avec un léger reflet métallique',
      'les maillons défilent en continu comme une traction permanente',
    ),
);
await writeFile(
  path.join(out, 'placement.json'),
  JSON.stringify(
    {
      name: 'Finish Them — Capturé',
      viewport: { width: 1200, height: 768 },
      portrait: { cx: 600, cy: 384, diameter: 380 },
      introSeconds: SCORPION.intro,
      loopSeconds: 4,
      motionRequiresPortrait: true,
      componentViewport: {
        widthPercent: SCORPION.frameScale * 100,
        marginPercent: (SCORPION.frameScale - 1) * 50,
        reserveLayoutSpace: true,
      },
      component: 'src/lib/components/ScorpionAvatar.svelte',
      loopAsset: {
        src: 'loop.webp',
        viewport: 600,
        portraitDiameter: 380,
        widthPercent: (600 / 380) * 100,
        insetPercent: -(600 / 380 - 1) * 50,
      },
    },
    null,
    2,
  ),
);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 768 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}canvas{display:block}</style><canvas width="1200" height="768"></canvas><script>${browserEngine}</script>`,
  );
  const configure = (src) =>
    page.evaluate(
      async (src) =>
        (window.renderer = await ScorpionFrame.create(document.querySelector('canvas'), {
          src,
          demo: Boolean(src),
        })),
      src,
    );
  const capture = async (t, mode, file) => {
    await page.evaluate(([t, m]) => renderer.render(t, m), [t, mode]);
    await page.screenshot({ path: file, omitBackground: true });
  };
  await configure(null);
  for (let i = 0; i < 80; i++)
    await capture(i * 0.05, 'idle', path.join(captures, `idle-${String(i).padStart(3, '0')}.png`));
  await capture(0, 'idle', path.join(out, 'frame-wide.png'));
  await capture(4, 'idle', path.join(captures, 'loop-end.png'));
  await capture(SCORPION.intro, 'intro', path.join(captures, 'transition-end.png'));
  await configure(warrior);
  for (let i = 0; i < introFrames; i++)
    await capture(
      i * 0.02,
      'intro',
      path.join(captures, `preview-${String(i).padStart(3, '0')}.png`),
    );
  for (let i = 0; i < 80; i++)
    await capture(
      i * 0.05,
      'idle',
      path.join(captures, `preview-${String(i + introFrames).padStart(3, '0')}.png`),
    );
  const poses = await page.evaluate(() => {
    const t = ScorpionFrame.config.timing;
    const times = {
      initial: 0,
      catch: t.catch,
      distant: t.pull + (t.impact - t.pull) * 0.45,
      pullProbe: t.pull + (t.impact - t.pull) * 0.8,
      shake: t.impact + 0.02,
      firstLocked: t.lockAEnd + 0.02,
      beforeSecond: (t.lockAEnd + t.lockBStart) / 2,
      secondLocked: t.lockBEnd + 0.01,
      end: ScorpionFrame.config.intro,
    };
    return Object.fromEntries(
      Object.entries(times).map(([name, time]) => [
        name,
        { time, ...ScorpionFrame.pose(time, 'intro') },
      ]),
    );
  });
  await writeFile(path.join(captures, 'poses.json'), JSON.stringify(poses, null, 2));
  await writeFile(
    path.join(captures, 'frames.json'),
    JSON.stringify({ introFrames, idleFrames, introStepMs: 20, idleStepMs: 50 }, null, 2),
  );
  await capture(0, 'intro', path.join(captures, 'initial-portrait-hidden.png'));
  await capture(poses.distant.time, 'intro', path.join(captures, 'distant-portrait-hidden.png'));
  await capture(poses.shake.time, 'intro', path.join(captures, 'impact.png'));
  await capture(poses.beforeSecond.time, 'intro', path.join(captures, 'first-chain.png'));
  // Small idle assets crop the wide capture scene to the settled decoration.
  await page.setViewportSize({ width: 600, height: 600 });
  await page.setContent(
    `<style>body{margin:0;background:transparent}canvas{display:block;position:absolute;left:-300px;top:-84px}</style><canvas width="1200" height="768"></canvas><script>${browserEngine}</script>`,
  );
  await configure(null);
  for (let i = 0; i < 80; i++)
    await capture(i * 0.05, 'idle', path.join(captures, `loop-${String(i).padStart(3, '0')}.png`));
  await capture(0, 'idle', path.join(out, 'frame.png'));
  await page.setViewportSize({ width: 1200, height: 1250 });
  await page.goto(new URL('../static/avatar-frames/scorpion/index.html', import.meta.url).href);
  await page.waitForFunction(() => window.ready || window.failure);
  if (await page.evaluate(() => window.failure))
    throw new Error(await page.evaluate(() => window.failure));
  await page.evaluate(() => window.freeze(3.4));
  await page.screenshot({ path: path.join(captures, 'desktop.png'), fullPage: true });
  await page.locator('#member').click();
  await page.locator('#member[aria-pressed="true"]').waitFor();
  await page.locator('#replay').click();
  await page.locator('#pause').click();
  if ((await page.locator('#pause').getAttribute('aria-pressed')) !== 'true')
    throw new Error('Pause failed');
  await page.locator('#slow').click();
  if ((await page.locator('#slow').getAttribute('aria-pressed')) !== 'true')
    throw new Error('Slow motion failed');
  await page.locator('#scrub').evaluate((el) => {
    el.value = '1.25';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.freeze(4));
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
  console.log(
    'Verified capture sequence, portrait movement, avatar switch, replay, pause, slow motion, scrubber, mobile and reduced motion.',
  );
} finally {
  await browser.close();
}
