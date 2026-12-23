import { db } from './db';
import { logger } from '#lib/logger';

const log = logger('Connexion');

type AuthEventKind = 'START' | 'SIGNUP' | 'LOGIN' | 'ERROR';
export type AuthErrorReason = 'expire' | 'annule' | 'fournisseur' | 'refuse' | 'deja_lie';

const KEEP_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Note une étape du parcours de connexion. Jamais bloquant : une panne de la base ne doit pas
 * empêcher quelqu'un de se connecter, l'étape est simplement perdue.
 */
export async function recordAuthEvent(
  provider: string,
  kind: AuthEventKind,
  reason: AuthErrorReason | null = null,
) {
  try {
    await db.authEvent.create({ data: { provider, kind, reason } });
  } catch (cause) {
    log.warn('suivi de connexion :', cause);
  }
}

/** Les événements de plus de 90 jours s'effacent au balayage horaire, pas à l'affichage. */
export const purgeAuthEvents = (now = new Date()) =>
  db.authEvent.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * DAY) } },
  });

const dayKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Le suivi des inscriptions pour la modération : les membres, et sur `days` jours, ce que
 * devient chaque départ vers un fournisseur.
 */
export async function signupStats(days = 14, now = new Date()) {
  const since = new Date(now.getTime() - days * DAY);
  const [members, week, month, events] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
    db.user.count({ where: { createdAt: { gte: new Date(now.getTime() - 30 * DAY) } } }),
    // Compté par la base : les robots laissent des centaines de milliers de départs, et les lire
    // un par un figeait tout le site plusieurs secondes.
    db.$queryRaw<
      { day: string; provider: string; kind: string; reason: string | null; count: number }[]
    >`
      SELECT "createdAt"::date::text AS day, provider, kind, reason, count(*)::int AS count
      FROM "AuthEvent" WHERE "createdAt" >= ${since}
      GROUP BY "createdAt"::date, provider, kind, reason`,
  ]);

  const empty = () => ({ starts: 0, signups: 0, logins: 0, errors: 0 });
  const add = (row: ReturnType<typeof empty>, kind: string, count: number) => {
    if (kind === 'START') row.starts += count;
    else if (kind === 'SIGNUP') row.signups += count;
    else if (kind === 'LOGIN') row.logins += count;
    else row.errors += count;
  };

  // Un jour par ligne, du plus récent au plus ancien, même les jours sans rien.
  const byDay = new Map<string, ReturnType<typeof empty>>();
  for (let i = 0; i < days; i++) byDay.set(dayKey(new Date(now.getTime() - i * DAY)), empty());
  const byProvider = new Map<string, ReturnType<typeof empty>>();
  const reasons = new Map<string, number>();
  for (const event of events) {
    const day = byDay.get(event.day);
    if (day) add(day, event.kind, event.count);
    if (!byProvider.has(event.provider)) byProvider.set(event.provider, empty());
    add(byProvider.get(event.provider)!, event.kind, event.count);
    if (event.kind === 'ERROR' && event.reason) {
      reasons.set(event.reason, (reasons.get(event.reason) ?? 0) + event.count);
    }
  }

  return {
    members,
    week,
    month,
    days: [...byDay].map(([day, counts]) => ({ day, ...counts })),
    providers: [...byProvider]
      .map(([provider, counts]) => ({ provider, ...counts }))
      .sort((a, b) => b.starts - a.starts),
    reasons: [...reasons]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
  };
}
