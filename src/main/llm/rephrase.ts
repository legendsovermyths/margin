import type { RephraseRequest, RephraseResponse } from '@shared/ipc';
import type { SettingsStore } from '../settings/store';

// Placeholder until the explanation layer lands; the feature is off by default.
export async function rephrase(_req: RephraseRequest, _settings: SettingsStore): Promise<RephraseResponse> {
  return { status: 'disabled' };
}
