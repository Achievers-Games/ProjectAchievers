import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EditionManifest } from './animated-card';
import { EDITIONS } from './boosters';
import { servedFiles, WORKSHOP_DIR } from '../../scripts/card-files.mjs';
import {
  ART_FOCUS,
  CARD_CATALOGUE,
  CARD_DRAFTS,
  cardPosition,
  catalogueFolders,
} from './card-catalogue';
import artworkData from './card-artworks.json';

import { EFFECT_TYPES, INTRO_TYPES, sceneStrain } from '../../static/_proto/shared/card-engine.js';

const CARD_ARTWORKS: Record<string, { name: string; url: string }> = artworkData.artworks;

interface DataScene {
  engine: number;
  view: number[];
  background: { file: string };
  curves?: Record<string, number[]>;
  sprites?: Record<string, { file: string }>;
  layers: {
    id: string;
    file?: string;
    parent?: string;
    clip?: { frame: string };
    motion?: { curve?: string }[];
  }[];
  effects?: { type: string; before?: string; attach?: string; frame?: string; sprite?: string }[];
  intro?: { type: string; revealAt: number };
}

/**
 * Chaque carte du catalogue est vérifiée avant de partir en production : une carte cassée ne
 * se voit pas (l'image fixe la remplace), donc la CI doit la refuser.
 */
const FRAMES = ['forest', 'underworld', 'maple', 'laboratory'];
/** Le poids publié d'un dossier de carte. Cible : 3 Mo pour Relief et Vivante, 6 Mo en Mythique. */
const MAX_FOLDER_BYTES = 6 * 1024 * 1024;

const folders = [
  ...new Set([
    ...CARD_CATALOGUE.flatMap(catalogueFolders),
    ...CARD_DRAFTS.flatMap(catalogueFolders),
  ]),
];
const folderOf = (folder: string) => join(process.cwd(), WORKSHOP_DIR, folder);
/** Une scène pour le moteur commun (`shared/card-engine.js`), et non un rendu fait à la main. */
const isDataScene = (folder: string) => {
  const path = join(folderOf(folder), 'scene.json');
  return (
    existsSync(path) && (JSON.parse(readFileSync(path, 'utf8')) as { engine?: number }).engine === 2
  );
};
const servedBytes = (dir: string) =>
  servedFiles(dir).reduce((sum, file) => sum + statSync(join(dir, file)).size, 0);

describe('le catalogue de cartes', () => {
  it('donne ses trois raretés à chaque jeu, une seule fois', () => {
    const appIds = CARD_CATALOGUE.map((game) => game.steamAppId);
    expect(new Set(appIds).size).toBe(appIds.length);
    for (const game of CARD_CATALOGUE) {
      expect(game.steamAppId, game.name).toMatch(/^\d+$/);
      expect(Number.isInteger(game.version) && game.version > 0, game.name).toBe(true);
      for (const kind of EDITIONS)
        expect(game.editions[kind], `${game.name} ${kind}`).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('nomme chaque illustration d’un jeu qui en a plusieurs', () => {
    for (const game of [...CARD_CATALOGUE, ...CARD_DRAFTS]) {
      const illustrations = game.illustrations ?? [];
      const ids = illustrations.map((illustration) => illustration.id);
      expect(new Set(ids).size, `${game.name} : identifiants uniques`).toBe(ids.length);
      expect(ids, game.name).not.toContain('base');
      if (illustrations.length) expect(game.artwork, `${game.name} : nom de la base`).toBeTruthy();
      const names = [game, ...illustrations].map((entry) => entry.artwork);
      expect(new Set(names).size, `${game.name} : noms différents`).toBe(names.length);
      for (const { id, artwork, version, editions } of illustrations) {
        expect(id, game.name).toMatch(/^[a-z0-9-]+$/);
        expect(artwork.trim(), `${game.name} ${id}`).not.toBe('');
        expect(Number.isInteger(version) && version > 0, `${game.name} ${id}`).toBe(true);
        expect(Object.keys(editions).length, `${game.name} ${id}`).toBeGreaterThan(0);
        for (const [kind, folder] of Object.entries(editions)) {
          expect(EDITIONS).toContain(kind);
          expect(folder, `${game.name} ${id}`).toMatch(/^[a-z0-9-]+$/);
        }
      }
    }
  });

  it('garde les brouillons hors du catalogue, avec une partie seulement des raretés', () => {
    const appIds = CARD_DRAFTS.map((game) => game.steamAppId);
    expect(new Set(appIds).size).toBe(appIds.length);
    for (const game of CARD_DRAFTS) {
      expect(game.steamAppId, game.name).toMatch(/^\d+$/);
      expect(Number.isInteger(game.version) && game.version > 0, game.name).toBe(true);
      expect(CARD_CATALOGUE.some((made) => made.steamAppId === game.steamAppId)).toBe(false);
      const kinds = Object.keys(game.editions);
      expect(kinds.length, game.name).toBeGreaterThan(0);
      expect(kinds.length, game.name).toBeLessThan(EDITIONS.length);
      for (const kind of kinds) expect(EDITIONS).toContain(kind);
    }
  });

  it.each(folders)('%s : manifeste, script, image fixe et poids', (folder) => {
    const dir = folderOf(folder);
    expect(existsSync(dir), dir).toBe(true);
    expect(existsSync(join(dir, 'full.jpg')), 'full.jpg').toBe(true);
    const manifest = JSON.parse(readFileSync(join(dir, 'edition.json'), 'utf8')) as EditionManifest;
    expect(manifest.id).toMatch(/^[a-z0-9-]+$/);
    expect(Array.isArray(manifest.shots)).toBe(true);
    if (manifest.sound) expect(existsSync(join(dir, manifest.sound)), manifest.sound).toBe(true);
    if (manifest.frame) expect(FRAMES).toContain(manifest.frame);
    if (manifest.title) expect(['fantasy', 'plaque']).toContain(manifest.title);
    if (manifest.intro) {
      // Le booster affiche le titre deux secondes après la date annoncée, au plus tard.
      expect(manifest.intro.revealAt).toBeGreaterThanOrEqual(1000);
      expect(manifest.intro.revealAt).toBeLessThanOrEqual(6000);
    }
    // Le script enregistre la carte sous l'identifiant du manifeste.
    const script = readFileSync(join(dir, 'cards.js'), 'utf8');
    const registered = [`'${manifest.id}'`, `"${manifest.id}"`, `.${manifest.id} =`];
    expect(
      registered.some((form) => script.includes(form)),
      'identifiant dans cards.js',
    ).toBe(true);
    expect(servedBytes(dir)).toBeLessThanOrEqual(MAX_FOLDER_BYTES);
  });

  // Une carte décrite par des données (moteur commun) : chaque référence doit exister.
  it.each(folders.filter((folder) => isDataScene(folder)))(
    '%s : scène du moteur commun',
    (folder) => {
      const dir = folderOf(folder);
      const scene = JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8')) as DataScene;
      expect(scene.view).toHaveLength(4);
      expect(existsSync(join(dir, scene.background.file)), scene.background.file).toBe(true);
      const ids = new Set(scene.layers.map((layer) => layer.id));
      expect(ids.size, 'identifiants de calques uniques').toBe(scene.layers.length);
      const curves = new Set(Object.keys(scene.curves ?? {}));
      for (const layer of scene.layers) {
        if (layer.file) expect(existsSync(join(dir, layer.file)), layer.file).toBe(true);
        if (layer.parent) expect(ids, `parent de ${layer.id}`).toContain(layer.parent);
        if (layer.clip) expect(ids, `découpage de ${layer.id}`).toContain(layer.clip.frame);
        for (const term of layer.motion ?? []) {
          if (term.curve) expect(curves, `courbe de ${layer.id}`).toContain(term.curve);
        }
      }
      for (const sprite of Object.values(scene.sprites ?? {})) {
        expect(existsSync(join(dir, sprite.file)), sprite.file).toBe(true);
      }
      for (const fx of scene.effects ?? []) {
        expect(EFFECT_TYPES).toContain(fx.type);
        for (const id of [fx.before, fx.attach, fx.frame])
          if (id) expect(ids, `${fx.type} → ${id}`).toContain(id);
        if (fx.sprite) expect(Object.keys(scene.sprites ?? {})).toContain(fx.sprite);
      }
      if (scene.intro) {
        expect(INTRO_TYPES).toContain(scene.intro.type);
        expect(scene.intro.revealAt).toBeGreaterThanOrEqual(1000);
        expect(scene.intro.revealAt).toBeLessThanOrEqual(6000);
        // Le manifeste annonce le même dévoilement au booster.
        const manifest = JSON.parse(
          readFileSync(join(dir, 'edition.json'), 'utf8'),
        ) as EditionManifest;
        expect(manifest.intro?.revealAt).toBe(scene.intro.revealAt);
      }
    },
  );

  // Une matière qui se tord se voit tout de suite : visage étiré, arme molle, aile écrasée.
  // Une carte exportée par create-achievers-card n'a pas de scène : son atelier fait ce contrôle.
  it.each(CARD_DRAFTS.flatMap(catalogueFolders).filter(isDataScene))(
    '%s : ne déforme ni ses pièces rigides ni sa matière',
    (folder) => {
      const scene = JSON.parse(readFileSync(join(folderOf(folder), 'scene.json'), 'utf8'));
      for (const layer of scene.layers) {
        for (const term of layer.motion ?? []) {
          const flap = Math.max(Math.abs(term.sx ?? 0), Math.abs(term.sy ?? 0));
          expect(flap, `${layer.id} : une aile se plie, elle ne s'écrase pas`).toBeLessThan(0.05);
        }
      }
      for (const result of sceneStrain(scene)) {
        expect(result.stretch, `${result.layer} vers ${result.at}`).toBeLessThan(0.36);
        for (const guard of result.guards)
          expect(guard.strain, `${result.layer} : ${guard.id}`).toBeLessThan(0.03);
      }
    },
    30_000,
  );

  it('ne partage aucun identifiant de carte entre deux dossiers', () => {
    const ids = folders.map(
      (folder) =>
        (
          JSON.parse(readFileSync(join(folderOf(folder), 'edition.json'), 'utf8')) as {
            id: string;
          }
        ).id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('artworks Mythique', () => {
  it('note chaque artwork par identifiant Steam, avec une adresse https', () => {
    for (const [appId, artwork] of Object.entries(CARD_ARTWORKS)) {
      expect(appId, artwork.name).toMatch(/^\d+$/);
      expect(artwork.name.trim(), appId).not.toBe('');
      expect(artwork.url, artwork.name).toMatch(/^https:\/\/\S+$/);
    }
  });
});

describe('cadrage des illustrations', () => {
  it('sait où regarder dans chaque illustration large', () => {
    for (const game of [...CARD_CATALOGUE, ...CARD_DRAFTS])
      for (const entry of [game, ...(game.illustrations ?? [])])
        if (entry.wide)
          for (const folder of Object.values(entry.editions))
            expect(ART_FOCUS[folder]?.focus, folder).toBeTypeOf('number');
  });

  it('centre la carte sur son sujet sans sortir de l’image', () => {
    expect(cardPosition('/cartes/little-nightmares/2/full.jpg')).toBe(0);
    expect(cardPosition('/cartes/horizon-zero-dawn/2/')).toBe(100);
    expect(cardPosition('/cartes/hades/1/')).toBe(50);
    expect(cardPosition('https://cdn.example/header.jpg')).toBe(50);
    expect(cardPosition(null)).toBe(50);
  });
});
