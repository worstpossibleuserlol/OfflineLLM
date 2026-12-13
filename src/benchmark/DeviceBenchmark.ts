import AsyncStorage from '@react-native-async-storage/async-storage';
import * as RNFS from '@dr.pogodin/react-native-fs';
import type { LocalModelRecord } from '../models/types';
import { LocalModelRegistry } from '../models/LocalModelRegistry';
import { DeviceTuningService } from '../device/DeviceTuningService';
import type { HostDeviceFacts } from '../device/DeviceTuningService';
import type { ThermalStatus } from '../device/DeviceTuning';
import { assessRuntimeSafety } from '../device/RuntimeSafety';
import { OfflineLLMNative } from '../native/OfflineLLMNative';
import type { AndroidHardwareInfo } from '../native/OfflineLLMNative';
import { LlamaEngine } from '../engine/LlamaEngine';
import type { RuntimeBenchmark } from '../engine/types';

const HISTORY_KEY = '@offlinellm/device-benchmarks/v1';
const MAX_HISTORY = 30;

export type DeviceBenchmarkRecord = {
  id: string;
  createdAt: string;
  modelId: string;
  modelName: string;
  modelFileName: string;
  modelSizeBytes: number;
  parameterCount: number;
  quantization: string | null;
  architecture: string | null;
  device: AndroidHardwareInfo;
  after: AndroidHardwareInfo;
  backend: string;
  gpuActive: boolean;
  gpuDevices: string[];
  native: RuntimeBenchmark;
  elapsedMs: number;
  benchmarkKind: 'llama.cpp native bench';
};

export type DeviceBenchmarkOutcome = {
  record: DeviceBenchmarkRecord;
  selectedModel: LocalModelRecord;
  wasAlreadyLoaded: boolean;
  tuningProfile: string;
};

function safeThermalStatus(value: number | null): ThermalStatus | undefined {
  return value !== null && Number.isInteger(value) && value >= 0 && value <= 6
    ? value as ThermalStatus
    : undefined;
}

function toHostFacts(
  hardware: AndroidHardwareInfo,
  gpuName?: string,
): HostDeviceFacts {
  return {
    manufacturer: hardware.manufacturer,
    model: hardware.model,
    gpuName,
    cpuCores: hardware.cpuCores,
    totalMemoryMB: hardware.totalMemoryMB,
    availableMemoryMB: hardware.availableMemoryMB,
    androidApiLevel: hardware.androidApiLevel,
    thermalStatus: safeThermalStatus(hardware.thermalStatus),
    powerSaveMode: hardware.powerSaveMode,
    batteryLevelPercent: hardware.batteryLevelPercent ?? undefined,
    isCharging: hardware.isCharging,
    lowMemoryWarning: hardware.lowMemoryWarning,
  };
}

function localPath(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

/** Prefer the loaded model; otherwise choose the latest locally imported model. */
export function selectBenchmarkModel(
  models: LocalModelRecord[],
  loadedModelUri: string | null,
): LocalModelRecord | null {
  if (models.length === 0) return null;
  if (loadedModelUri) {
    const loaded = models.find((model) => model.uri === loadedModelUri);
    if (loaded) return loaded;
  }
  return models.slice().sort((a, b) =>
    Date.parse(b.addedAt) - Date.parse(a.addedAt),
  )[0] ?? null;
}

function findGpuDeviceName(devices: Array<{ deviceName: string; type: string }>): string | undefined {
  const gpu = devices.find((device) =>
    /mali|adreno|xclipse/i.test(device.deviceName + ' ' + device.type),
  );
  return gpu?.deviceName;
}

/**
 * Runs only on the Android device where the model is imported. No benchmark
 * numbers are synthesized: the record stores llama.cpp's native result object.
 */
export class DeviceBenchmarkRunner {
  constructor(
    private readonly engine = new LlamaEngine(),
    private readonly registry = new LocalModelRegistry(),
    private readonly tuning = new DeviceTuningService(),
  ) {}

  async run(): Promise<DeviceBenchmarkOutcome> {
    const models = await this.registry.list();
    const selectedModel = selectBenchmarkModel(models, this.engine.getLoadedModelUri());
    if (!selectedModel) {
      throw new Error('Import a GGUF model before running a device benchmark.');
    }

    const before = await OfflineLLMNative.getHardwareInfo();
    const backendDevices = await this.engine.getAvailableBackendDevices();
    const gpuName = before.gpuRenderer && before.gpuRenderer !== 'unknown'
      ? before.gpuRenderer
      : findGpuDeviceName(backendDevices);
    const facts = toHostFacts(before, gpuName);
    const safety = assessRuntimeSafety({
      availableMemoryMB: before.availableMemoryMB,
      thermalStatus: safeThermalStatus(before.thermalStatus),
      lowMemoryWarning: before.lowMemoryWarning,
    }, 64);

    if (!safety.canStartGeneration) {
      throw new Error(
        'Benchmark paused by the device safety guard: ' + safety.reasons.join(' '),
      );
    }

    const wasAlreadyLoaded = this.engine.getLoadedModelUri() === selectedModel.uri;
    let tuningProfile = 'already-loaded model settings';

    const stat = await RNFS.stat(localPath(selectedModel.uri));
    const modelSizeBytes = Number(stat.size);
    if (!Number.isFinite(modelSizeBytes) || modelSizeBytes <= 0) {
      throw new Error('The imported GGUF file could not be measured on disk.');
    }

    if (!wasAlreadyLoaded) {
      const preflight = await this.tuning.createModelPreflight(facts, modelSizeBytes);
      if (!preflight.canLoadModel) {
        throw new Error(preflight.blockReason ?? 'Device safety checks blocked this benchmark.');
      }
      tuningProfile = preflight.tuningPlan.profileId;
      await this.engine.loadModelForDevice(
        selectedModel.uri,
        preflight.tuningPlan,
      );
    }

    const runtime = this.engine.getRuntimeDetails();
    if (!runtime) throw new Error('The model was not loaded successfully.');
    const startedAt = Date.now();
    const native = await this.engine.benchmark({
      promptTokens: 128,
      generationTokens: 64,
      parallel: 1,
      repetitions: 3,
    });
    const elapsedMs = Date.now() - startedAt;
    const after = await OfflineLLMNative.getHardwareInfo();
    const loadedInfo = this.engine.getLoadedModelInfo();

    const record: DeviceBenchmarkRecord = {
      id: 'benchmark-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      createdAt: new Date().toISOString(),
      modelId: selectedModel.id,
      modelName: loadedInfo?.modelName ?? selectedModel.name,
      modelFileName: selectedModel.uri.split('/').pop() ?? 'model.gguf',
      modelSizeBytes,
      parameterCount: runtime.parameterCount,
      quantization: loadedInfo?.quantization ?? null,
      architecture: loadedInfo?.architecture ?? null,
      device: before,
      after,
      backend: runtime.gpuActive
        ? runtime.gpuDevices.join(', ') || 'GPU backend active'
        : 'CPU',
      gpuActive: runtime.gpuActive,
      gpuDevices: [...runtime.gpuDevices],
      native,
      elapsedMs,
      benchmarkKind: 'llama.cpp native bench',
    };

    const existing = await this.history();
    await AsyncStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([record, ...existing].slice(0, MAX_HISTORY)),
    );
    return { record, selectedModel, wasAlreadyLoaded, tuningProfile };
  }

  async history(): Promise<DeviceBenchmarkRecord[]> {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is DeviceBenchmarkRecord =>
        typeof item === 'object' && item !== null &&
        typeof (item as DeviceBenchmarkRecord).id === 'string' &&
        typeof (item as DeviceBenchmarkRecord).modelName === 'string' &&
        typeof (item as DeviceBenchmarkRecord).native === 'object',
      ).slice(0, MAX_HISTORY);
    } catch {
      return [];
    }
  }

  async clearHistory(): Promise<void> {
    await AsyncStorage.removeItem(HISTORY_KEY);
  }
}
