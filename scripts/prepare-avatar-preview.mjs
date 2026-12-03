import pg from 'pg';

const database = new URL(process.env.DATABASE_URL);
if (
  database.hostname !== '127.0.0.1' ||
  database.port !== '55439' ||
  database.pathname !== '/avatar_preview'
) {
  throw new Error('Cette préparation est réservée à la base locale avatar_preview.');
}
const client = new pg.Client({ connectionString: database.href });
await client.connect();
try {
  await client.query(
    'UPDATE "User" SET "avatarUrl" = $1, "avatarMotionUrl" = NULL, frame = $2, "frameMotionUrl" = NULL WHERE handle = $3',
    ['/saison/frames/finish-them/portrait-demo.png', 'scorpion', 'demo'],
  );
  await client.query('UPDATE "User" SET "avatarUrl" = $1 WHERE handle = $2', [
    '/saison/frames/finish-them/demo-avatar.jpg',
    'lea',
  ]);
} finally {
  await client.end();
}
