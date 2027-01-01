// Le site des tests de bout en bout : le même, mais avec une saison toujours en cours. Les vraies
// dates de `season.ts` passent ; un parcours qui en dépend échouait dès la saison finie.
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import site from '../vite.config';

const DAY = 86_400_000;

const runningSeason = (): Plugin => {
  const dates = {
    startsAt: new Date(Date.now() - 14 * DAY).toISOString(),
    endsAt: new Date(Date.now() + 14 * DAY).toISOString(),
  };
  return {
    name: 'e2e-running-season',
    enforce: 'pre',
    transform(code, id) {
      if (!id.split('?')[0].endsWith('/src/lib/season.ts')) return;
      let result = code;
      for (const [key, date] of Object.entries(dates)) {
        const next = result.replace(
          new RegExp(`(\\b${key}: new Date\\()'[^']+'`),
          (_, start: string) => `${start}'${date}'`,
        );
        if (next === result) throw new Error(`season.ts : date « ${key} » introuvable`);
        result = next;
      }
      return { code: result, map: null };
    },
  };
};

export default defineConfig(async (env) =>
  mergeConfig(await site(env), { plugins: [runningSeason()] }),
);
