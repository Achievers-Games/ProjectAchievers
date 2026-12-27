import type { ReportTarget } from '#prisma';
import { db } from '../db';
import { unlockHref } from '#lib/activity';

/** Les signalements ouverts, avec le contenu visé et le lien qui y mène. */
export async function openReports() {
  const reports = await db.report.findMany({
    where: { resolvedAt: null },
    orderBy: { createdAt: 'asc' },
    take: 50,
    include: { reporter: { select: { handle: true } } },
  });

  const guideIds = reports.filter((r) => r.targetType === 'GUIDE').map((r) => r.targetId);
  const commentIds = reports.filter((r) => r.targetType === 'COMMENT').map((r) => r.targetId);
  const messageIds = reports.filter((r) => r.targetType === 'MESSAGE').map((r) => r.targetId);
  const reviewIds = reports.filter((r) => r.targetType === 'REVIEW').map((r) => r.targetId);
  const [guides, comments, messages, reviews] = await Promise.all([
    db.guide.findMany({
      where: { id: { in: guideIds } },
      select: {
        id: true,
        title: true,
        contentMd: true,
        achievementId: true,
        game: { select: { slug: true } },
        status: true,
      },
    }),
    db.comment.findMany({
      where: { id: { in: commentIds } },
      select: {
        id: true,
        contentMd: true,
        achievementId: true,
        status: true,
        guide: { select: { id: true, game: { select: { slug: true } } } },
        profile: { select: { handle: true } },
        unlock: { select: { achievementId: true, user: { select: { handle: true } } } },
      },
    }),
    // Seul le message signalé est lu, jamais le reste de la discussion.
    db.message.findMany({
      where: { id: { in: messageIds } },
      select: { id: true, content: true },
    }),
    db.gameReview.findMany({
      where: { id: { in: reviewIds } },
      select: { id: true, contentMd: true, game: { select: { slug: true } } },
    }),
  ]);
  // Le lien mène au succès, ou à la page du guide complet du jeu.
  const context = (t: {
    id: string;
    achievementId: string | null;
    game?: { slug: string } | null;
  }) =>
    t.achievementId
      ? `/succes/${t.achievementId}`
      : t.game
        ? `/jeux/${t.game.slug}/guides/${t.id}`
        : null;
  const targets = new Map<string, { contentMd: string; href: string | null }>([
    // Le titre d'un guide de jeu fait partie de ce qui est signalé.
    ...guides.map((t) => {
      const contentMd = [t.title, t.contentMd].filter(Boolean).join('\n\n');
      return [t.id, { contentMd, href: context(t) }] as const;
    }),
    // Un commentaire de guide mène au guide qu'il commente.
    ...comments.map((t) => {
      const href = t.unlock
        ? unlockHref(t.unlock.user.handle, t.unlock.achievementId)
        : t.profile
          ? `/u/${t.profile.handle}#discussion`
          : context(t.guide ? { ...t.guide, achievementId: null } : t);
      return [t.id, { contentMd: t.contentMd, href }] as const;
    }),
    ...messages.map((t) => [t.id, { contentMd: t.content, href: null }] as const),
    ...reviews.map(
      (t) => [t.id, { contentMd: t.contentMd ?? '', href: `/jeux/${t.game.slug}#avis` }] as const,
    ),
  ]);
  return reports.map((report) => ({
    id: report.id,
    reason: report.reason,
    reporter: report.reporter.handle,
    targetType: report.targetType,
    createdAt: report.createdAt,
    target: targets.get(report.targetId) ?? null,
  }));
}

/** Clôt tous les signalements ouverts sur le même contenu ; `hide` retire aussi ce contenu. */
export async function resolveReport(id: string, hide: boolean) {
  const report = await db.report.findUnique({ where: { id } });
  if (!report) return false;

  await db.$transaction(async (tx) => {
    if (hide) {
      if (report.targetType === 'MESSAGE') {
        await tx.message.deleteMany({ where: { id: report.targetId } });
      } else if (report.targetType === 'GUIDE') {
        await tx.guide.updateMany({ where: { id: report.targetId }, data: { status: 'HIDDEN' } });
      } else if (report.targetType === 'REVIEW') {
        await tx.gameReview.updateMany({
          where: { id: report.targetId },
          data: { status: 'HIDDEN' },
        });
      } else {
        await tx.comment.updateMany({
          where: { id: report.targetId },
          data: { status: 'HIDDEN' },
        });
      }
    }
    await tx.report.updateMany({
      where: { targetType: report.targetType, targetId: report.targetId, resolvedAt: null },
      data: { resolvedAt: new Date(), upheld: hide },
    });
  });
  return true;
}

/** Un signalement par joueur et par contenu : le renvoyer met seulement la raison à jour. */
export async function fileReport(
  reporterId: string,
  targetType: ReportTarget,
  targetId: string,
  reason: string,
) {
  await db.report.upsert({
    where: { reporterId_targetType_targetId: { reporterId, targetType, targetId } },
    update: { reason },
    create: { reporterId, targetType, targetId, reason },
  });
}

/** Signale un guide ou un commentaire, s'il existe encore. */
export async function reportContent(
  reporterId: string,
  targetType: 'GUIDE' | 'COMMENT',
  targetId: string,
  reason: string,
) {
  const where = { id: targetId };
  const exists =
    targetType === 'GUIDE' ? await db.guide.count({ where }) : await db.comment.count({ where });
  if (!exists) return false;
  await fileReport(reporterId, targetType, targetId, reason);
  return true;
}
