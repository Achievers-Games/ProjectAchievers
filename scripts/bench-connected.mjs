// Mesure les pages d'un joueur connecté, toujours de la même façon, avant et après un changement.
// À lancer dans le conteneur du site, depuis la racine du dépôt :
//   ssh nas "docker exec -i -e BENCH_HANDLE=pseudo project-achievers-site-1 \
//     node --input-type=module -" < scripts/bench-connected.mjs
// Il ouvre une session le temps de la mesure et l'efface en partant. Le jeton ne quitte pas la
// mémoire du script, et seules des lectures de page (GET) sont faites.
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

const handle = process.env.BENCH_HANDLE;
if (!handle) throw new Error('BENCH_HANDLE manque');
const base = process.env.BENCH_URL ?? 'http://127.0.0.1:3000';
const PASSES = 6;
const PAUSE = 1_500;
const DAY = 24 * 60 * 60 * 1000;
/** Une navigation par clic lit `__data.json`, pas la page entière. */
const PAGES = {
  accueil: '/__data.json',
  communaute: '/communaute/__data.json',
  profil: `/u/${handle}/__data.json`,
};

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const token = randomBytes(32).toString('hex');
const id = createHash('sha256').update(token).digest('hex');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function measure(path) {
  const started = performance.now();
  const response = await fetch(`${base}${path}`, {
    headers: { cookie: `pa_session=${token}`, 'cf-connecting-ip': '127.0.0.1' },
    redirect: 'manual',
  });
  const first = performance.now() - started;
  const body = await response.text();
  if (response.status !== 200) throw new Error(`${path} a répondu ${response.status}`);
  return { first, total: performance.now() - started, bytes: body.length };
}

// Le premier `fetch` du script charge son propre client HTTP (0,5 s sur le NAS) : hors mesure.
await fetch(`${base}/robots.txt`).then((response) => response.text());

try {
  const { rows } = await client.query('SELECT id FROM "User" WHERE handle = $1', [handle]);
  if (!rows[0]) throw new Error('Joueur introuvable');
  // Plus de quinze jours : en dessous, le site prolongerait la session à la première lecture.
  await client.query(
    `INSERT INTO "Session" (id, "userId", "expiresAt", "userAgent") VALUES ($1, $2, $3, 'mesure')`,
    [id, rows[0].id, new Date(Date.now() + 16 * DAY)],
  );
  for (const [name, path] of Object.entries(PAGES)) {
    const passes = [];
    for (let pass = 0; pass < PASSES; pass++) {
      passes.push(await measure(path));
      await wait(PAUSE);
    }
    const [cold, ...warm] = passes;
    const middle = (key) => warm.map((row) => row[key]).sort((a, b) => a - b)[warm.length >> 1];
    console.log(
      JSON.stringify({
        page: name,
        premierMs: Math.round(cold.first),
        premierCompletMs: Math.round(cold.total),
        ensuiteMs: Math.round(middle('first')),
        ensuiteCompletMs: Math.round(middle('total')),
        passes: passes.map((row) => Math.round(row.first)),
        ko: Math.round(cold.bytes / 1024),
      }),
    );
  }
} finally {
  await client.query('DELETE FROM "Session" WHERE id = $1', [id]);
  await client.end();
}
