import { describe, expect, it } from 'vitest';
import { baseLocale, locales, localizeUrl } from '#lib/paraglide/runtime';
import { linkFrom, localizedPath, withoutLocale } from './localized-path';

const PATHS = ['/', '/jeux', '/jeux/hotline-miami', '/u/exemple', '/clans/les-acharnes'];

describe('adresse d’une page dans une langue', () => {
  it('donne la même adresse que Paraglide, pour chaque langue hors du français', () => {
    for (const path of PATHS) {
      for (const locale of locales.filter((l) => l !== baseLocale)) {
        const expected = localizeUrl(new URL(path, 'https://achievers.games'), { locale }).pathname;
        expect(localizedPath(path, locale), `${locale} ${path}`).toBe(expected);
      }
    }
  });

  it('garde le français sans préfixe', () => {
    for (const path of PATHS) expect(localizedPath(path, baseLocale)).toBe(path);
  });
});

describe('lien gardé dans la langue de l’adresse', () => {
  it('préfixe chaque lien du site, sans toucher au chemin ni aux paramètres', () => {
    for (const locale of locales.filter((l) => l !== baseLocale)) {
      const from = `/${locale}/jeux/hades`;
      expect(linkFrom('/', from)).toBe(`/${locale}`);
      expect(linkFrom('/?ami=a', from)).toBe(`/${locale}?ami=a`);
      expect(linkFrom('/jeux?page=2#liste', from)).toBe(`/${locale}/jeux?page=2#liste`);
      expect(linkFrom('/clan?/discussion', from)).toBe(`/${locale}/clan?/discussion`);
      expect(linkFrom('/jeux', `/${locale}`)).toBe(`/${locale}/jeux`);
    }
  });

  it('laisse le français et les adresses sans préfixe tels quels', () => {
    for (const from of ['/', '/jeux', '/fr', '/fr/jeux', '/enfer', '/english/x']) {
      expect(linkFrom('/jeux', from), from).toBe('/jeux');
    }
  });

  it('ne change ni les autres sites, ni les adresses sans langue, ni un lien déjà préfixé', () => {
    const same = [
      'https://exemple.fr/jeux',
      '//exemple.fr',
      '#contenu',
      '?page=2',
      'mailto:a@b.c',
      '/api/v1/openapi.json',
      '/auth/steam/start?retour=%2Fen',
      '/oauth/authorize',
      '/cartes/hades/a.webp',
      '/de/jeux',
      '/en',
      null,
      undefined,
    ];
    for (const href of same) expect(linkFrom(href, '/en/jeux')).toBe(href);
  });

  it('reconnaît une page sous chaque langue', () => {
    expect(withoutLocale('/pt-BR/messages/1')).toBe('/messages/1');
    expect(withoutLocale('/en')).toBe('/');
    expect(withoutLocale('/enfer')).toBe('/enfer');
  });
});
