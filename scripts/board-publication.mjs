// Lancé par .github/workflows/deploy.yml après une mise en ligne : dit au board quels commits sont
// en ligne. Il valide alors les tâches en review citées par « Board #12 ». Relire d'anciens commits
// est sans effet : le board se souvient de ceux qui ont déjà validé une tâche.
import { execFileSync } from 'node:child_process';

const { BOARD_SITE = 'https://achievers.games', ...env } = process.env;

async function call(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${new URL(url).host} : HTTP ${response.status} ${text.slice(0, 200)}`);
  }
  return JSON.parse(text);
}

const log = execFileSync('git', ['log', '-200', '--format=%H%x1f%B%x1e'], { encoding: 'utf8' });
const commits = log
  .split('\x1e')
  .map((entry) => entry.trim().split('\x1f'))
  .filter(([sha, message]) => sha && message)
  .map(([sha, message]) => ({
    sha,
    tasks: [
      ...new Set([...message.matchAll(/\bboard\s*#(\d+)/gi)].map((match) => Number(match[1]))),
    ],
  }))
  .filter(({ tasks }) => tasks.length);
if (!commits.length) {
  console.log('Aucun commit ne cite une tâche du board.');
  process.exit(0);
}

const { value } = await call(
  `${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(BOARD_SITE)}`,
  { headers: { authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } },
);
const { validated } = await call(`${BOARD_SITE}/api/board/publication`, {
  method: 'POST',
  headers: { authorization: `Bearer ${value}`, 'content-type': 'application/json' },
  body: JSON.stringify({ commits }),
});
console.log(
  validated.length
    ? `Tâches validées : ${validated.map((id) => `#${id}`).join(', ')}`
    : 'Aucune tâche en review à valider.',
);
