import { getUserPlayedGames, getUserTrophiesForSpecificTitle, type TrophyTitle } from 'psn-api';
import { db } from '../db';
import { recordCompletionTimes } from '../completion-time';
import { psnAuthorization } from '../providers/psn';
import { noteLaunch, assertPsnResponse } from './psn-data';

export async function syncPsnPlaytime(userId: string, accountId: string, titles: TrophyTitle[]) {
  const authorization = await psnAuthorization();
  const trophyIds = new Set(titles.map((title) => title.npCommunicationId));
  const played = new Map<string, number>();
  // Le dernier lancement de chaque jeu, que Sony donne avec le temps de jeu : la date des
  // trophées ne bouge pas quand on joue sans en gagner, et le rail des amis restait figé.
  const launched = new Map<string, Date>();
  const limit = 100;
  for (let offset = 0; ;) {
    const page = await getUserPlayedGames(authorization, accountId, {
      categories: 'ps4_game,ps5_native_game',
      limit,
      offset,
    });
    assertPsnResponse(page);
    for (const { titleId, playDuration, lastPlayedDateTime } of page.titles) {
      if (!/^(?:CUSA|PPSA)\d+(?:_\d+)?$/u.test(titleId)) continue;
      noteLaunch(launched, titleId, lastPlayedDateTime);
      const duration = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/u.exec(playDuration);
      if (!duration || !duration.slice(1).some(Boolean)) continue;
      const seconds =
        Number(duration[1] ?? 0) * 3600 + Number(duration[2] ?? 0) * 60 + Number(duration[3] ?? 0);
      if (Number.isFinite(seconds))
        played.set(titleId, Math.max(played.get(titleId) ?? 0, seconds));
    }
    const next = page.nextOffset ?? offset + page.titles.length;
    if (offset + page.titles.length >= page.totalItemCount || !page.titles.length) break;
    if (!Number.isSafeInteger(next) || next <= offset) {
      throw new Error('PSN : pagination du temps de jeu sans progression');
    }
    offset = next;
  }

  const totals = new Map<string, { ps4?: number; ps5?: number }>();
  const lastPlayed = new Map<string, Date>();
  // Sony peut donner le lancement sans durée : il doit quand même mettre à jour la présence.
  const ids = [...new Set([...played.keys(), ...launched.keys()])];
  for (let offset = 0; offset < ids.length; offset += 5) {
    const batch = ids.slice(offset, offset + 5);
    const response = await getUserTrophiesForSpecificTitle(authorization, accountId, {
      npTitleIds: batch.join(','),
    });
    assertPsnResponse(response);
    for (const titleId of batch) {
      const matches = new Set(
        response.titles
          .filter((title) => title.npTitleId === titleId)
          .flatMap((title) => (title.trophyTitles ?? []).map((trophy) => trophy.npCommunicationId))
          .filter((id) => trophyIds.has(id)),
      );
      if (matches.size !== 1) continue;
      const [id] = matches;
      if (!id) continue;
      if (played.has(titleId)) {
        const total = totals.get(id) ?? {};
        const console = titleId.startsWith('CUSA') ? 'ps4' : 'ps5';
        total[console] = (total[console] ?? 0) + played.get(titleId)!;
        totals.set(id, total);
      }
      // Les versions PS4 et PS5 d'une même liste de trophées : la plus récente compte.
      const at = launched.get(titleId);
      if (at && at > (lastPlayed.get(id) ?? new Date(0))) lastPlayed.set(id, at);
    }
  }

  const readings: { id: string; minutes: number }[] = [];
  const previous = await db.userGame.findMany({
    where: { userId, game: { platform: 'PSN', platformGameId: { in: [...totals.keys()] } } },
    select: {
      ps4PlaytimeMinutes: true,
      ps5PlaytimeMinutes: true,
      game: { select: { platformGameId: true } },
    },
  });
  const known = new Map(previous.map((row) => [row.game.platformGameId, row]));
  for (const [platformGameId, seconds] of totals) {
    const saved = known.get(platformGameId);
    const ps4PlaytimeMinutes =
      seconds.ps4 === undefined ? (saved?.ps4PlaytimeMinutes ?? 0) : Math.floor(seconds.ps4 / 60);
    const ps5PlaytimeMinutes =
      seconds.ps5 === undefined ? (saved?.ps5PlaytimeMinutes ?? 0) : Math.floor(seconds.ps5 / 60);
    const playtimeMinutes = ps4PlaytimeMinutes + ps5PlaytimeMinutes;
    if (playtimeMinutes > 2_147_483_647) continue;
    readings.push({ id: platformGameId, minutes: playtimeMinutes });
    await db.userGame.updateMany({
      where: {
        userId,
        OR: [
          { playtimeMinutes: { not: playtimeMinutes } },
          { ps4PlaytimeMinutes: { not: ps4PlaytimeMinutes } },
          { ps5PlaytimeMinutes: { not: ps5PlaytimeMinutes } },
        ],
        game: { platform: 'PSN', platformGameId },
      },
      data: { playtimeMinutes, ps4PlaytimeMinutes, ps5PlaytimeMinutes },
    });
  }
  await recordCompletionTimes(db, userId, readings, 'PSN');

  // Une date connue plus récente (un trophée gagné depuis) reste en place.
  for (const [platformGameId, at] of lastPlayed) {
    await db.userGame.updateMany({
      where: {
        userId,
        game: { platform: 'PSN', platformGameId },
        OR: [{ lastPlayedAt: null }, { lastPlayedAt: { lt: at } }],
      },
      data: { lastPlayedAt: at },
    });
  }
}
