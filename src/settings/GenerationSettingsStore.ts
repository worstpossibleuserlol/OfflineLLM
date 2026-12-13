import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_GENERATION_SETTINGS,
  normalizeGenerationSettings,
} from './GenerationSettings';
import type { GenerationSettings } from './GenerationSettings';

const SETTINGS_KEY = '@offlinellm/generation-settings/v1';

/** Persisted sampling/output preferences, separate from device-performance settings. */
export class GenerationSettingsStore {
  private writeQueue: Promise<void> = Promise.resolve();

  async get(): Promise<GenerationSettings> {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_GENERATION_SETTINGS, stopSequences: [] };
    try {
      return normalizeGenerationSettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_GENERATION_SETTINGS, stopSequences: [] };
    }
  }

  update(changes: Partial<GenerationSettings>): Promise<GenerationSettings> {
    const operation = this.writeQueue.then(async () => {
      const current = await this.get();
      const next = normalizeGenerationSettings({ ...current, ...changes });
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  reset(): Promise<GenerationSettings> {
    const operation = this.writeQueue.then(async () => {
      const defaults = { ...DEFAULT_GENERATION_SETTINGS, stopSequences: [] };
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(defaults));
      return defaults;
    });
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
