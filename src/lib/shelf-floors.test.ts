import { describe, expect, it } from 'vitest';
import { floorLabel, floorLetter, floorOf, shelfFloors, type FloorSort } from './shelf-floors';

const NOW = Date.UTC(2027, 0, 1);
const game = {
  name: 'Hades',
  totalAchievements: 49,
  progress: { completion: 0 },
  tier: 0,
  target: 3,
  next: null,
  lastUnlockedAt: null as Date | null,
  review: null,
};
const label = (sort: FloorSort, changes: object, ongoing = false) =>
  floorLabel(floorOf({ ...game, ...changes }, { sort, ongoing, now: NOW }));
const at = (completion: number) => label('progression', { progress: { completion } });

describe('étages de l’étagère', () => {
  it('range chaque nom sous sa lettre', () => {
    expect(['élan', 'Œuvre', 'Łódź', ' Nine Sols', 'Ведьмак'].map(floorLetter)).toEqual([
      'E',
      'O',
      'L',
      'N',
      'В',
    ]);
    expect(['7 Days to Die', '½ Life'].map(floorLetter)).toEqual(['0–9', '0–9']);
    expect(['.hack', '원신', '🎮', ''].map(floorLetter)).toEqual(['#', '#', '#', '#']);
  });

  it('ne compte 100 % que les jeux vraiment finis', () => {
    expect(at(100)).toBe('100 %');
    expect(at(99.6)).toContain('Presque fini');
    expect(at(74.9)).toContain('En cours');
    expect(at(24.9)).toContain('À peine commencé');
    expect(at(0.4)).toContain('À peine commencé');
    expect(at(0)).toContain('Jamais commencé');
  });

  it('range une carte gagnée selon sa prochaine version parmi les jeux à finir', () => {
    const won = { progress: { completion: 100 }, tier: 2, next: { completion: 40 } };
    expect(label('progression', won)).toBe('100 %');
    expect(label('progression', won, true)).toContain('En cours');
  });

  it('compte les dates en jours, même à cheval sur deux années', () => {
    const ago = (days: number) =>
      label('recent', { lastUnlockedAt: new Date(NOW - days * 86_400_000) });
    expect([ago(3), ago(12), ago(200), ago(900)]).toEqual([
      '7 derniers jours',
      '30 derniers jours',
      '12 derniers mois',
      'Plus ancien',
    ]);
    expect(label('recent', {})).toBe('Aucun succès débloqué');
  });

  it('suit la note pondérée du classement', () => {
    const rated = (rating: number, count: number) =>
      label('note', { review: { rating, count, difficulty: null } });
    expect(rated(20, 1)).toBe('Les mieux notés');
    expect(rated(18, 1)).toBe('Bien notés');
    expect(rated(8, 4)).toBe('Moins bien notés');
    expect(label('note', {})).toBe('Sans avis');
  });

  it('réunit les petites lettres et donne son étage à une grande', () => {
    const named = (name: string) => ({ floor: { by: 'nom' as const, step: floorLetter(name) } });
    const floors = shelfFloors([
      named('Abzu'),
      ...Array.from({ length: 9 }, (_, i) => named(`Borderlands ${i}`)),
      named('Celeste'),
    ]);
    expect(floors.map(({ start, games, shared }) => [start, games.length, shared])).toEqual([
      [0, 1, true],
      [1, 9, false],
      [10, 1, true],
    ]);
  });
});
