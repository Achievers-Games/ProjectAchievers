import type { Action } from 'svelte/action';

/**
 * Le repère d'une carte : son illustration garde le format des bandeaux Steam (1920 × 620), et le
 * nom prend la même place qu'avant dessous. Les styles reprennent ces nombres : les changer ensemble.
 */
export const CARD_WIDTH = 920;
export const CARD_HEIGHT = 466;

/**
 * Les cadres des cartes. Un cadre vaut pour une catégorie de jeux, jamais pour un seul : les noms
 * sont ceux que les cartes publiées portent déjà dans leur `edition.json`, ne pas les renommer.
 */
export const FRAME_THEMES = [
  'underworld',
  'forest',
  'maple',
  'laboratory',
  'neon',
  'kingdom',
  'shadow',
  'tactical',
  'abyss',
  'cosmos',
  'arcade',
  'frontier',
  'classic',
] as const;
export type CardFrameTheme = (typeof FRAME_THEMES)[number];

/** Laisse peindre le décor au repos avant de lancer le déploiement de révélation. */
export const unfoldOnReveal: Action<HTMLElement, boolean> = (node, reveal) => {
  if (!reveal) return;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => node.setAttribute('data-frame-open', ''));
  });
  return { destroy: () => cancelAnimationFrame(frame) };
};
