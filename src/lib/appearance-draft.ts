/**
 * Le brouillon du mode personnalisation : ce que le joueur essaie, gardé dans la page jusqu'à
 * « Valider ». Rien ne part au serveur avant : chaque clic ne fait que changer l'aperçu.
 */

/** Une image de bannière ou de fond, telle que l'aperçu la dessine. */
export type ArtChoice =
  | { kind: 'auto' }
  | { kind: 'off' }
  | { kind: 'reward' }
  | { kind: 'steam'; url: string; motion: string | null }
  | { kind: 'game'; id: string; name: string; image: string };

export interface ProfileDraft {
  avatar?: { url: string; motion: string | null };
  /** `value` part au serveur (« compte:STEAM », un cadre du site, ou vide) ; le reste dessine. */
  frame?: { value: string; frame: string | null; motion: string | null };
  title?: string;
  banniere?: ArtChoice;
  fond?: ArtChoice;
}

export interface ClanDraft {
  emblem?: { file: File; preview: string } | { remove: true };
  /** Vide pour le plus beau gagné, « none » pour aucun ; `shown` est le cadre dessiné. */
  frame?: { value: string; shown: string | null };
  banniere?: ArtChoice;
  fond?: ArtChoice;
}

/**
 * Les onglets du panneau de personnalisation. L'avatar et son cadre, comme l'emblème et le sien,
 * se lisent ensemble au serveur mais se choisissent chacun dans son onglet.
 */
export const PROFILE_TABS = ['avatar', 'cadre', 'titre', 'banniere', 'fond'] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export const CLAN_TABS = ['embleme', 'cadre', 'banniere', 'fond'] as const;
export type ClanTab = (typeof CLAN_TABS)[number];

/** L'élément de la page qu'un onglet change : le cadre se pose sur l'avatar ou l'emblème. */
export const tabZone = (tab: string, owner: 'avatar' | 'embleme') =>
  tab === 'cadre' ? owner : tab;

/** La valeur qu'attend l'action d'enregistrement pour une image de profil. */
export const artValue = (choice: ArtChoice) =>
  choice.kind === 'game' ? `game:${choice.id}` : choice.kind;

/** Deux choix d'image désignent-ils la même chose ? Sert à cocher la tuile choisie. */
export const sameArt = (a: ArtChoice, b: ArtChoice) =>
  a.kind === b.kind && (a.kind !== 'game' || (b.kind === 'game' && a.id === b.id));

/** Ce qu'un clic dans un élément modifiable laisse faire : ses liens, boutons et champs. */
const CONTROLS = 'a[href], button, input, select, textarea, summary, label, form';

/**
 * L'élément modifiable visé, le plus petit, sauf si le clic tombe sur un lien ou un bouton qu'il
 * contient : ceux-là gardent leur rôle.
 */
export function editZone(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const zone = target.closest<HTMLElement>('[data-edit]');
  if (!zone) return null;
  const control = target.closest(CONTROLS);
  return control && control !== zone && zone.contains(control) ? null : zone;
}

/**
 * Le fond de la page : là où le pointeur ne touche aucun bloc (les côtés de la page, les espaces
 * entre ses blocs). L'image du fond, elle, laisse passer les clics.
 */
export function onBackground(target: EventTarget | null) {
  return (
    target instanceof Element &&
    (target === document.documentElement ||
      target === document.body ||
      target.id === 'contenu' ||
      target.hasAttribute('data-editing'))
  );
}

/** L'élément que désigne le pointeur ou le focus : un élément modifiable, le fond, ou rien. */
export function pointedZone(target: EventTarget | null): string | null {
  if (onBackground(target)) return 'fond';
  return editZone(target)?.dataset.edit ?? null;
}

/**
 * Un clic en mode personnalisation : sur un élément modifiable ou sur le fond de la page, le
 * panneau passe à son onglet (et s'ouvre s'il était fermé). Ailleurs, la page réagit comme
 * d'habitude. Le panneau et les boutons Valider et Réinitialiser ne comptent pas.
 */
export function editClick(event: MouseEvent, open: (zone: string) => void) {
  const target = event.target;
  if (!(target instanceof Element) || target.closest('.side-panel, .edit-actions, dialog')) return;
  if (onBackground(target)) return open('fond');
  const zone = editZone(target);
  if (zone?.dataset.edit) {
    event.preventDefault();
    event.stopPropagation();
    open(zone.dataset.edit);
  }
}

/** Entrée ou Espace sur un élément modifiable ouvre son panneau, comme un clic. */
export function editKey(event: KeyboardEvent, open: (zone: string) => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const zone = event.target instanceof HTMLElement ? event.target : null;
  if (!zone?.dataset.edit) return;
  event.preventDefault();
  open(zone.dataset.edit);
}

/**
 * Sur téléphone, le panneau monte du bas et couvre le bas de l'écran : l'élément qu'on change
 * remonte juste sous l'en-tête du site, pour rester visible pendant les essais.
 */
export function revealZone(which: string) {
  if (which === 'fond' || !matchMedia('(max-width: 639px)').matches) return;
  const zone = document.querySelector(`[data-edit="${which}"]:not(.sr-only)`);
  if (!zone) return;
  const top = zone.getBoundingClientRect().top + scrollY - 72;
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
}
