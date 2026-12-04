import { describe, expect, it } from 'vitest';
import { gameScore, nextStep, rarityClassOf, stepOf } from './score';

describe('score du classement', () => {
  it('range un succès selon la part de joueurs qui l’ont', () => {
    expect(rarityClassOf(60)).toBe('common');
    expect(rarityClassOf(50)).toBe('uncommon');
    expect(rarityClassOf(20)).toBe('uncommon');
    expect(rarityClassOf(19.9)).toBe('rare');
    expect(rarityClassOf(5)).toBe('rare');
    expect(rarityClassOf(4.9)).toBe('epic');
    // Sans taux connu, un succès compte comme moyen.
    expect(rarityClassOf(null)).toBe('uncommon');
    expect(rarityClassOf(0)).toBe('uncommon');
  });

  it('ajoute le palier atteint en bonus du même pourcentage', () => {
    expect(stepOf(24.9)).toBe(0);
    expect(stepOf(50)).toBe(2);
    expect(stepOf(100)).toBe(4);
    expect(gameScore(100, 20)).toBe(100);
    expect(gameScore(100, 50)).toBe(150);
    expect(gameScore(55, 100)).toBe(110);
  });

  it('annonce les succès qui manquent pour le prochain palier, et son bonus', () => {
    // 51 succès sur 78 (65 %) : il en faut 59 pour 75 %.
    expect(nextStep({ completion: 65.4, unlocked: 51, total: 78 }, 325)).toEqual({
      percent: 75,
      missing: 8,
      bonus: 81,
    });
    expect(nextStep({ completion: 100, unlocked: 10, total: 10 }, 100)).toBeNull();
  });
});
