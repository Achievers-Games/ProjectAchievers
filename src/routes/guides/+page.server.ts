import { allGuides } from '#lib/server/guides';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => allGuides(locals.user?.showAdult);
