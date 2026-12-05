import { describe, expect, it } from 'vitest';
import { familyKey } from '../family';
import { episodeKey, twinKey } from './content';

describe('version Steam d’un jeu console', () => {
  it('reconnaît un épisode écrit en chiffres romains', () => {
    const key = (name: string) => episodeKey(familyKey(name));
    expect(key('Assassin’s Creed II™')).toBe(key("Assassin's Creed 2"));
    expect(key('Final Fantasy VII')).toBe(key('FINAL FANTASY 7'));
    expect(key('Assassin’s Creed II™')).not.toBe(key("Assassin's Creed III"));
  });

  it('cherche un titre sans ponctuation ni mention de console', () => {
    expect(twinKey('Test Drive Unlimited - Solar Crown')).toBe('test drive unlimited solar crown');
    expect(twinKey('Test Drive Unlimited - Solar Crown')).toBe(
      twinKey('Test Drive Unlimited Solar Crown'),
    );
    expect(twinKey('RAGE 2 Trophies')).toBe(twinKey('RAGE 2'));
    expect(twinKey('Green Hell Trophy Set')).toBe(twinKey('Green Hell'));
    expect(twinKey('The Quarry pour Xbox Series X|S')).toBe(twinKey('The Quarry'));
    expect(twinKey('Prison Architect: PlayStation®4 Edition')).toBe(twinKey('Prison Architect'));
    expect(twinKey('Monster Sanctuary (Windows Version)')).toBe(twinKey('Monster Sanctuary'));
    expect(twinKey('Assassin’s Creed® Rogue Remastered')).toBe(twinKey('Assassin’s Creed® Rogue'));
    // Un autre épisode reste un autre jeu.
    expect(twinKey('RAGE 2 Trophies')).not.toBe(twinKey('RAGE'));
  });
});
