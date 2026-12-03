// Isolated local instance: own Postgres data, demo players, no connected service credentials.
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'output/avatar-integration/postgres');
await mkdir(dataDir, { recursive: true });
const postgres = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'avatar_preview',
  password: 'avatar_preview',
  port: 55439,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});
const fresh = !existsSync(path.join(dataDir, 'PG_VERSION'));
if (fresh) await postgres.initialise();
await postgres.start();
if (fresh) await postgres.createDatabase('avatar_preview');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://avatar_preview:avatar_preview@127.0.0.1:55439/avatar_preview',
  ORIGIN: 'http://127.0.0.1:3108',
  ENCRYPTION_KEY: 'a'.repeat(64),
  DEV_LOGIN: '1',
  VITE_CACHE_DIR: 'node_modules/.vite-avatar-preview',
  CARDS_DIR: path.join(root, 'cards'),
};
for (const name of [
  'ENCRYPTION_KEY_PREVIOUS',
  'BACKUP_DIR',
  'STEAM_API_KEY',
  'BLIZZARD_CLIENT_ID',
  'BLIZZARD_CLIENT_SECRET',
  'EPIC_CLIENT_ID',
  'EPIC_CLIENT_SECRET',
  'DISCORD_CLIENT_ID',
  'DISCORD_CLIENT_SECRET',
  'DISCORD_BOT_TOKEN',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'XBOX_CLIENT_ID',
  'XBOX_CLIENT_SECRET',
  'PSN_SERVICE_NPSSO',
  'RETRO_API_KEY',
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_CONTACT',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_AI_TOKEN',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'SMTP_FROM_NAME',
  'CONTACT_INBOX',
  'LURE_API_URL',
  'LURE_API_KEY',
])
  env[name] = '';
function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(output.slice(-5000)))));
  });
}
await run(['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
if (fresh) await run(['--import', 'tsx', 'prisma/seed.ts']);
await run(['scripts/prepare-avatar-preview.mjs']);
console.log('Base de démonstration isolée prête.');
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--port', '3108', '--strictPort'],
  { cwd: root, env, windowsHide: true, stdio: 'inherit' },
);
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  server.kill();
  await postgres.stop();
  process.exit(0);
};
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void stop());
server.on('exit', () => void stop());
