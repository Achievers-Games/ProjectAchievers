import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compile, parse, preprocess } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { localizedLinks, localizeLinks } from '../../localized-links.mjs';

const code = (source: string) => localizeLinks(source)?.code ?? source;

describe('liens localisés à la compilation', () => {
  it('enveloppe les liens écrits, calculés et mélangés', () => {
    expect(code('<a href="/jeux">x</a>')).toContain('href={__localHref(`/jeux`)}');
    expect(code('<a {href}>x</a>')).toContain('href={__localHref(href)}');
    expect(code('<a href="/u/{user.handle}?a=`">x</a>')).toContain(
      "href={__localHref(`/u/${(user.handle) ?? ''}?a=\\``)}",
    );
    expect(code('<form action="/clan?/discussion"></form>')).toContain(
      'action={__localHref(`/clan?/discussion`)}',
    );
  });

  it('laisse les autres adresses et les autres éléments', () => {
    for (const source of [
      '<a href="https://lureverse.fr">x</a>',
      '<a href="#contenu">x</a>',
      '<form action="?/send"></form>',
      '<link href="/favicon.svg" />',
      '<img src="/a.png" alt="" />',
    ]) {
      expect(code(source)).toBe(source);
    }
  });

  it('compile tous les composants du site, sans lien oublié', async () => {
    const root = path.resolve(import.meta.dirname, '..');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.svelte'),
    );
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      const source = readFileSync(path.join(root, file), 'utf8');
      const result = await preprocess(source, [localizedLinks()], { filename: file });
      expect(() => parse(result.code, { modern: true }), file).not.toThrow();
      expect(result.code, file).not.toMatch(/<a\b[^>]*\shref="\/(?!\/)/);
    }
  });

  it('rend un composant valide même sans script', () => {
    expect(() => compile(code('<a href="/jeux">x</a>'), {})).not.toThrow();
  });
});
