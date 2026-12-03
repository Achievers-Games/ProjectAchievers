import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const root = 'static/season-banners/finish-them-arena';
const out = 'output/finish-them-banner';
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const name of ['background', 'doors']) {
    const data = (await readFile(`${root}/source-${name}.png`)).toString('base64');
    const encoded = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.9).split(',')[1];
    }, data);
    await writeFile(`${root}/${name}.webp`, Buffer.from(encoded, 'base64'));
  }
  const source = (await readFile('src/lib/season-banners/finish-them-arena.js', 'utf8')).replaceAll(
    'export ',
    '',
  );
  await page.addScriptTag({ content: source + '\nwindow.createArenaBanner=createArenaBanner;' });
  await page.evaluate(
    async ({ background, doors }) => {
      window.canvas = document.createElement('canvas');
      window.canvas.width = 1200;
      window.canvas.height = 400;
      document.body.append(window.canvas);
      window.renderer = await window.createArenaBanner(window.canvas, { background, doors });
    },
    Object.fromEntries(
      await Promise.all(
        ['background', 'doors'].map(async (name) => [
          name,
          'data:image/webp;base64,' + (await readFile(`${root}/${name}.webp`)).toString('base64'),
        ]),
      ),
    ),
  );
  const render = async (time, mode) =>
    Buffer.from(
      await page.evaluate(
        ({ time, mode }) => {
          window.renderer.render(time, mode);
          return window.canvas.toDataURL('image/png').split(',')[1];
        },
        { time, mode },
      ),
      'base64',
    );
  for (const [name, time, mode] of [
    ['closed', 0, 'intro'],
    ['opening', 1.45, 'intro'],
    ['open', 0, 'idle'],
    ['end', 3.2, 'intro'],
    ['loop-end', 6, 'idle'],
  ]) {
    await writeFile(`${out}/${name}.png`, await render(time, mode));
  }
  // Export a compact preview: introduction followed by one calm atmospheric cycle.
  await mkdir(`${out}/frames`, { recursive: true });
  for (let i = 0; i < 184; i++) {
    await writeFile(
      `${out}/frames/${String(i).padStart(3, '0')}.png`,
      await render(i / 20, 'auto'),
    );
  }
  console.log('Assets and 184 preview frames saved in ' + out);
} finally {
  await browser.close();
}
