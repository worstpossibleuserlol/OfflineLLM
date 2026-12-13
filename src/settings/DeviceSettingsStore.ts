import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_DEVICE_PERFORMANCE_SETTINGS } from '../device/DeviceTuning';
import type { DevicePerformanceSettings, PerformanceMode } from '../device/DeviceTuning';

const SETTINGS_KEY = '@offlinellm/device-settings/v2';

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function normalizeSettings(value: unknown): DevicePerformanceSettings {
  const input = typeof value === 'object' && value !== null
    ? value as Partial<DevicePerformanceSettings>
    : {};
  const defaults = DEFAULT_DEVICE_PERFORMANCE_SETTINGS;
  const mode: PerformanceMode =
    input.mode === 'battery' || input.mode === 'performance'
      ? input.mode : 'balanced';

  return {
    mode,
    preferredContextTokens: boundedInteger(input.preferredContextTokens, defaults.preferredContextTokens, 512, 32768),
    preferredBatchTokens: boundedInteger(input.preferredBatchTokens, defaults.preferredBatchTokens, 32, 2048),
    preferredMicroBatchTokens: boundedInteger(input.preferredMicroBatchTokens, defaults.preferredMicroBatchTokens, 16, 1024),
    cpuThreads: input.cpuThreads === null || input.cpuThreads === undefined
      ? null : boundedInteger(input.cpuThreads, 4, 1, 16),
    enableGpuOffload: input.enableGpuOffload === true,
    gpuLayers: boundedInteger(input.gpuLayers, defaults.gpuLayers, 0, 999),
    enableFlashAttention: input.enableFlashAttention === true,
    maxOutputTokens: boundedInteger(input.maxOutputTokens, defaults.maxOutputTokens, 16, 8192),
    lowMemoryBuffers:
      input.lowMemoryBuffers === 'on' || input.lowMemoryBuffers === 'off'
        ? input.lowMemoryBuffers : 'auto',
    useMmap: input.useMmap !== false,
    useMlock: input.useMlock === true,
    kvCacheType: input.kvCacheType === 'q8_0' ? 'q8_0' : 'f16',
    memoryReserveMB: boundedInteger(input.memoryReserveMB, defaults.memoryReserveMB, 256, 4096),
    minimumGpuFreeMemoryMB: boundedInteger(
      input.minimumGpuFreeMemoryMB, defaults.minimumGpuFreeMemoryMB, 2048, 8192,
    ),
    requireThermalSignalForGpu: input.requireThermalSignalForGpu !== false,
    autoBatteryMode: input.autoBatteryMode !== false,
  };
}

/** Serializes writes so two quick settings changes cannot overwrite each other. */
export class DeviceSettingsStore {
  private writeQueue: Promise<void> = Promise.resolve();

  async get(): Promise<DevicePerformanceSettings> {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_DEVICE_PERFORMANCE_SETTINGS };
    try {
      return normalizeSettings(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_DEVICE_PERFORMANCE_SETTINGS };
    }
  }

  update(changes: Partial<DevicePerformanceSettings>): Promise<DevicePerformanceSettings> {
    const operation = this.writeQueue.then(async () => {
      const current = await this.get();
      const next = normalizeSettings({ ...current, ...changes });
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  setPerformanceMode(mode: PerformanceMode): Promise<DevicePerformanceSettings> {
    return this.update({ mode });
  }

  reset(): Promise<DevicePerformanceSettings> {
    const operation = this.writeQueue.then(async () => {
      const defaults = { ...DEFAULT_DEVICE_PERFORMANCE_SETTINGS };
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(defaults));
      return defaults;
    });
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
