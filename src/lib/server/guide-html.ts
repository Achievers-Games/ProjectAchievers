import { createHash } from 'node:crypto';
import { resolveGuideTerms } from '#lib/guide-term-markup';
import { db } from './db';
import { renderGuide } from './markdown';

/**
 * La version du rendu : à changer dès que `renderGuide` ou une de ses bibliothèques produit un
 * autre HTML, sinon l'ancien reste servi. `guide-html.test.ts` échoue tant que ce n'est pas fait.
 */
export const GUIDE_FORMAT = '1 marked@18.1.3 sanitize-html@2.18.1';

const keyOf = (text: string) =>
  createHash('sha256').update(GUIDE_FORMAT).update('\0').update(text).digest('hex');

/**
 * Met en forme des textes d'un guide, une seule fois chacun. La clé est l'empreinte du texte :
 * une correction, une traduction ou le filtre de vocabulaire donnent un autre texte, donc une
 * autre clé, et rien n'est à invalider.
 */
export async function guideHtml(guideId: string, texts: string[]): Promise<string[]> {
  const plain = texts.map((text) => resolveGuideTerms(text));
  const keys = plain.map(keyOf);
  const stored = await db.guideHtml.findMany({
    where: { guideId, key: { in: [...new Set(keys)] } },
    select: { key: true, html: true },
  });
  const known = new Map(stored.map(({ key, html }) => [key, html]));
  const missing = new Map<string, string>();
  keys.forEach((key, rank) => {
    if (known.has(key)) return;
    const html = renderGuide(plain[rank]!);
    known.set(key, html);
    missing.set(key, html);
  });
  if (missing.size) {
    await db.guideHtml.createMany({
      data: [...missing].map(([key, html]) => ({ guideId, key, html })),
      skipDuplicates: true,
    });
  }
  return keys.map((key) => known.get(key)!);
}
