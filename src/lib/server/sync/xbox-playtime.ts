import { db } from '../db';
import { recordCompletionTimes } from '../completion-time';
import type { XboxSession } from '../providers/xbox';
import type { XboxTitle } from './xbox-data';
import { fetchXboxPlaytime } from './xbox-reader';

const STATS_BATCH = 100;

export async function syncXboxPlaytime(userId: string, session: XboxSession, titles: XboxTitle[]) {
  for (let offset = 0; offset < titles.length; offset += STATS_BATCH) {
    const batch = titles.slice(offset, offset + STATS_BATCH);
    const minutes = await fetchXboxPlaytime(
      session,
      batch.map((title) => title.titleId),
    );
    for (const [platformGameId, playtimeMinutes] of minutes) {
      await db.userGame.updateMany({
        where: {
          userId,
          playtimeMinutes: { not: playtimeMinutes },
          game: { platform: 'XBOX', platformGameId },
        },
        data: { playtimeMinutes },
      });
    }
    await recordCompletionTimes(
      db,
      userId,
      [...minutes].map(([id, minutes]) => ({ id, minutes })),
      'XBOX',
    );
  }
}
