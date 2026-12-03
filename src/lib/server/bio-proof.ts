import { randomBytes } from 'node:crypto';

/** Code à publier sur le profil d'une plateforme sans connexion OAuth. */
export const newBioCode = () => `PA-${randomBytes(3).toString('hex').toUpperCase()}`;

/** Le code doit être un mot entier : PA-ABC123 ne valide pas XPA-ABC1234. */
export function bioContainsCode(bio: string, code: string): boolean {
  return new RegExp(`(^|[^A-Z0-9-])${code}($|[^A-Z0-9-])`, 'i').test(bio);
}
