import { getAvailableBackendDevices } from '../engine/NativeDiagnostics';
import { DeviceSettingsStore } from '../settings/DeviceSettingsStore';
import { assessModelFit } from '../memory/ModelFitAdvisor';
import type { ModelFitAssessment } from '../memory/ModelFitAdvisor';
import { buildDeviceTuningPlan } from './DeviceTuning';
import type {
  DeviceHardwareSnapshot,
  DevicePerformanceSettings,
  DeviceTuningPlan,
} from './DeviceTuning';

export type HostDeviceFacts = Omit<DeviceHardwareSnapshot, 'backendDevices'>;

export type DeviceModelPreflightOptions = {
  kvCacheBytes?: number;
  computeReserveBytes?: number;
  safetyReserveMB?: number;
};

export type DeviceModelPreflight = {
  tuningPlan: DeviceTuningPlan;
  fit: ModelFitAssessment;
  canLoadModel: boolean;
  blockReason: string | null;
};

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

  /**
   * Performs device safety planning and a rough model-memory fit check before
   * model allocation. A "not-recommended" fit blocks load; a "tight" fit is
   * returned as a warning for the host to show to the user.
   */
  async createModelPreflight(
    facts: HostDeviceFacts,
    modelFileBytes: number,
    fitOptions: DeviceModelPreflightOptions = {},
    overrideSettings?: DevicePerformanceSettings,
  ): Promise<DeviceModelPreflight> {
    const settings = overrideSettings ?? await this.settingsStore.get();
    const tuningPlan = await this.createPlan(facts, settings);
    const fit = assessModelFit({
      modelFileBytes,
      availableMemoryMB: facts.availableMemoryMB,
      kvCacheBytes: fitOptions.kvCacheBytes,
      computeReserveBytes: fitOptions.computeReserveBytes,
      safetyReserveMB: fitOptions.safetyReserveMB ?? settings.memoryReserveMB,
    });

    const fitBlockReason = fit.status === 'not-recommended'
      ? 'The approximate model memory requirement exceeds available RAM after the Android safety reserve. Choose a smaller model or reduce context/cache requirements.'
      : null;
    const canLoadModel = tuningPlan.canLoadModel && fitBlockReason === null;
    const blockReason = tuningPlan.loadBlockReason ?? fitBlockReason;

    return {
      tuningPlan: {
        ...tuningPlan,
        canLoadModel,
        loadBlockReason: canLoadModel ? null : blockReason,
      },
      fit,
      canLoadModel,
      blockReason,
    };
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
