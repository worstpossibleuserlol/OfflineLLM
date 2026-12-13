import { getAvailableBackendDevices } from '../engine/NativeDiagnostics';
import { DeviceSettingsStore } from '../settings/DeviceSettingsStore';
import { buildDeviceTuningPlan } from './DeviceTuning';
import type {
  DeviceHardwareSnapshot,
  DevicePerformanceSettings,
  DeviceTuningPlan,
} from './DeviceTuning';

export type HostDeviceFacts = Omit<DeviceHardwareSnapshot, 'backendDevices'>;

/**
 * Joins host-provided Android hardware/resource facts with llama.rn's actual
 * compiled-backend inventory and persisted preferences.
 */
export class DeviceTuningService {
  constructor(private readonly settingsStore = new DeviceSettingsStore()) {}

  async createPlan(
    facts: HostDeviceFacts,
    overrideSettings?: DevicePerformanceSettings,
  ): Promise<DeviceTuningPlan> {
    const [backendDevices, savedSettings] = await Promise.all([
      getAvailableBackendDevices(),
      overrideSettings
        ? Promise.resolve(overrideSettings)
        : this.settingsStore.get(),
    ]);

    return buildDeviceTuningPlan(
      { ...facts, backendDevices },
      savedSettings,
    );
  }

  getSettings(): Promise<DevicePerformanceSettings> {
    return this.settingsStore.get();
  }

  updateSettings(
    changes: Partial<DevicePerformanceSettings>,
  ): Promise<DevicePerformanceSettings> {
    return this.settingsStore.update(changes);
  }

  setPerformanceMode(
    mode: DevicePerformanceSettings['mode'],
  ): Promise<DevicePerformanceSettings> {
    return this.settingsStore.setPerformanceMode(mode);
  }
}
