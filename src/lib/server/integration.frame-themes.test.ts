import 'dotenv/config';
import { expect, it } from 'vitest';
import type { Platform } from '#prisma';
import { db } from './db';
import { frameThemes } from './frame-themes';
import { upsertGame } from './sync/store';
import { PREFIX, setupIntegration } from './test-helpers';

setupIntegration();

it('donne à toutes les versions d’un jeu le cadre de sa version Steam', async () => {
  const familyKey = `${PREFIX}-cadre-${Math.random()}`;
  const version = async (platform: Platform, tags: number[], family = familyKey) => {
    const { id } = await upsertGame({
      name: `${PREFIX} cadre`,
      platform,
      platformGameId: `${PREFIX}-${Math.random()}`,
    });
    await db.game.update({ where: { id }, data: { familyKey: family, tags } });
    return id;
  };
  // Horreur sur Steam ; la version PSN n'a pas d'étiquettes.
  const steam = await version('STEAM', [1667, 3978]);
  const psn = await version('PSN', []);
  const alone = await version('XBOX', [], `${familyKey}-seul`);
  const themes = await frameThemes([steam, psn, alone]);
  expect(themes.get(steam)).toBe('shadow');
  expect(themes.get(psn)).toBe('shadow');
  expect(themes.get(alone)).toBe('classic');
  expect((await frameThemes([])).size).toBe(0);
});
