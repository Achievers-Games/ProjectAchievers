import type { Provider } from '#prisma';
import type { ProviderSync } from './types';
import { syncBlizzard } from './blizzard';
import { syncSteam } from './steam-import';
import { syncPsn } from './psn';
import { syncRetro } from './retro';
import { syncXbox } from './xbox';

export const SYNCERS: Partial<Record<Provider, ProviderSync>> = {
  BLIZZARD: syncBlizzard,
  STEAM: syncSteam,
  PSN: syncPsn,
  RETRO: syncRetro,
  XBOX: syncXbox,
};
