import { db } from '../db';

/** Les emblèmes sur lesquels l'analyse automatique n'a pas su trancher. */
export async function pendingEmblems() {
  const clans = await db.clan.findMany({
    where: { imagePending: true, imageAt: { not: null } },
    orderBy: { imageAt: 'asc' },
    take: 50,
    select: { id: true, name: true, slug: true, imageAt: true },
  });
  return clans.map((clan) => ({
    ...clan,
    url: `/clans/${clan.slug}/image?v=${clan.imageAt!.getTime()}`,
  }));
}

/** Garde l'emblème en attente, ou le retire. */
export async function reviewEmblem(clanId: string, keep: boolean) {
  await db.clan.updateMany({
    where: { id: clanId, imagePending: true },
    data: keep
      ? { imagePending: false }
      : { image: null, imageType: null, imageAt: null, imagePending: false },
  });
}
