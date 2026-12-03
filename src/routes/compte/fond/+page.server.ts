import { fail } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages';
import { requireLogin } from '#lib/server/auth';
import { db } from '#lib/server/db';
import {
  APPEARANCE_FIELDS,
  appearanceTarget,
  appearanceMode,
  refreshSteamBackground,
  setAppearanceMode,
  chooseAppearanceGame,
  equipSeasonBanner,
} from '#lib/server/appearance';
import { userProfile, type ProfileBackground } from '#lib/server/queries';
import { appearanceGames } from '#lib/server/appearance-games';
import type { Actions, PageServerLoad } from './$types';
import { rewardedSeasonStats } from '#lib/server/season';

const requireUser = (locals: App.Locals) => requireLogin(locals, '/compte/fond');

/** L'image affichée aujourd'hui, réduite à ce que l'aperçu dessine : ses images et son jeu. */
const shown = (art: ProfileBackground | null) =>
  art ? { images: art.images, name: art.kind === 'game' ? art.name : null } : null;

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireUser(locals);
  const q = url.searchParams.get('q')?.trim().slice(0, 80) || '';
  const target = appearanceTarget(url.searchParams.get('cible'));
  const fields = APPEARANCE_FIELDS[target];
  await rewardedSeasonStats();

  const [profile, steam, look, banners] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        handle: true,
        backgroundOff: true,
        backgroundSteam: true,
        backgroundGameId: true,
        bannerOff: true,
        bannerReward: true,
        bannerSteam: true,
        bannerGameId: true,
      },
    }),
    refreshSteamBackground(user.id),
    // Le profil tel qu'un visiteur le voit : l'aperçu montre exactement la même chose.
    userProfile(user.handle, user.id, user.showAdult),
    db.userBanner.findMany({ where: { userId: user.id }, select: { banner: true } }),
  ]);
  const chosen = profile[fields.game];
  return {
    q,
    banners: banners.map(({ banner }) => banner),
    bannerReward: profile.bannerReward,
    target,
    handle: profile.handle,
    mode: appearanceMode(profile, target),
    chosen,
    steam,
    preview: {
      person: look?.user ?? null,
      banner: { mode: appearanceMode(profile, 'banniere'), art: shown(look?.banner ?? null) },
      background: { mode: appearanceMode(profile, 'fond'), art: shown(look?.background ?? null) },
    },
    ...(await appearanceGames(user.id, target, { q, chosen })),
  };
};

export const actions: Actions = {
  reward: async ({ request, locals }) => {
    const user = requireUser(locals);
    const banner = String((await request.formData()).get('banner') ?? '');
    if (!(await equipSeasonBanner(user.id, banner)))
      return fail(403, { error: m.season_banner_locked() });
    return { success: m.background_saved() };
  },
  mode: async ({ request, locals }) => {
    const user = requireUser(locals);
    const form = await request.formData();
    if (
      !(await setAppearanceMode(user.id, appearanceTarget(form.get('cible')), form.get('mode')))
    ) {
      return fail(400, { error: m.action_failed() });
    }
    return { success: m.background_saved() };
  },
  choose: async ({ request, locals }) => {
    const user = requireUser(locals);
    const form = await request.formData();
    const gameId = String(form.get('game') ?? '');
    if (!(await chooseAppearanceGame(user.id, appearanceTarget(form.get('cible')), gameId))) {
      return fail(403, { error: m.showcase_not_owned() });
    }
    return { success: m.background_saved() };
  },
};
