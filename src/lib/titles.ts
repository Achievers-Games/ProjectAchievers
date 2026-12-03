import { m } from '#lib/paraglide/messages';
import { SEASON_TITLE_REWARD } from '#lib/season';

export const TITLES = [SEASON_TITLE_REWARD] as const;
export const titleLabel = (title: string) =>
  title === SEASON_TITLE_REWARD ? m.title_first_blood() : null;
