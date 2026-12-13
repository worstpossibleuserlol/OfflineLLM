import type { NativeBackendDeviceInfo } from 'llama.rn';
import type { EngineConfig } from '../engine/types';

export type GpuFamily = 'adreno' | 'mali' | 'xclipse' | 'unknown';
export type PerformanceMode = 'battery' | 'balanced' | 'performance';
export type BackendKind = 'opencl' | 'vulkan' | 'hexagon' | 'cpu' | 'unknown';
export type ThermalStatus = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type DeviceProfileId =
  | 'adreno-opencl' | 'adreno-cpu'
  | 'mali-vulkan' | 'mali-cpu'
  | 'xclipse-cpu' | 'generic-cpu';

export type DeviceHardwareSnapshot = {
  manufacturer?: string;
  model?: string;
  gpuName?: string;
  cpuCores?: number;
  totalMemoryMB?: number;
  availableMemoryMB?: number;
  androidApiLevel?: number;
  thermalStatus?: ThermalStatus;
  powerSaveMode?: boolean;
  batteryLevelPercent?: number;
  isCharging?: boolean;
  lowMemoryWarning?: boolean;
  backendDevices?: NativeBackendDeviceInfo[];
};

export type DevicePerformanceSettings = {
  mode: PerformanceMode;
  preferredContextTokens: number;
  preferredBatchTokens: number;
  preferredMicroBatchTokens: number;
  cpuThreads: number | null;
  enableGpuOffload: boolean;
  gpuLayers: number;
  enableFlashAttention: boolean;
  maxOutputTokens: number;
  lowMemoryBuffers: 'auto' | 'on' | 'off';
  useMmap: boolean;
  useMlock: boolean;
  kvCacheType: 'f16' | 'q8_0';
  memoryReserveMB: number;
  minimumGpuFreeMemoryMB: number;
  requireThermalSignalForGpu: boolean;
  autoBatteryMode: boolean;
};

export const DEFAULT_DEVICE_PERFORMANCE_SETTINGS: DevicePerformanceSettings = {
  mode: 'balanced',
  preferredContextTokens: 2048,
  preferredBatchTokens: 128,
  preferredMicroBatchTokens: 64,
  cpuThreads: null,
  enableGpuOffload: false,
  gpuLayers: 8,
  enableFlashAttention: false,
  maxOutputTokens: 512,
  lowMemoryBuffers: 'auto',
  useMmap: true,
  useMlock: false,
  kvCacheType: 'f16',
  memoryReserveMB: 768,
  minimumGpuFreeMemoryMB: 3072,
  requireThermalSignalForGpu: true,
  autoBatteryMode: true,
};

export type DeviceTuningPlan = {
  gpuFamily: GpuFamily;
  gpuName: string;
  profileId: DeviceProfileId;
  selectedBackend: BackendKind;
  backendAvailable: boolean;
  gpuOffloadEnabled: boolean;
  engine: EngineConfig;
  maxOutputTokens: number;
  memoryTier: 'constrained' | 'moderate' | 'roomy' | 'unknown';
  availableMemoryMB: number | null;
  usableMemoryMB: number | null;
  thermalStatus: ThermalStatus | null;
  effectiveMode: PerformanceMode;
  canLoadModel: boolean;
  loadBlockReason: string | null;
  warnings: string[];
  reasons: string[];
};

function normalize(value: string | undefined): string {
  return (value ?? '').toLowerCase().replace(/[_-]+/g, ' ');
}

export function detectGpuFamily(name: string): GpuFamily {
  const value = normalize(name);
  if (value.includes('adreno') || value.includes('qualcomm')) return 'adreno';
  if (value.includes('mali') || value.includes('arm mali')) return 'mali';
  if (value.includes('xclipse') || value.includes('samsung xclipse')) return 'xclipse';
  return 'unknown';
}

function backendKind(value: string): BackendKind {
  const name = normalize(value);
  if (name.includes('opencl')) return 'opencl';
  if (name.includes('vulkan')) return 'vulkan';
  if (name.includes('hexagon') || name.includes('htp')) return 'hexagon';
  if (name.includes('cpu')) return 'cpu';
  return 'unknown';
}

function getAdrenoNumber(name: string): number | null {
  const match = name.match(/adreno[^0-9]*([0-9]{3})/i);
  return match ? Number(match[1]) : null;
}

function findMatchingBackend(
  family: GpuFamily,
  facts: DeviceHardwareSnapshot,
): { backend: BackendKind; deviceName: string; available: boolean } {
  const devices = facts.backendDevices ?? [];
  const allNames = devices.map((item) => `${item.deviceName} ${item.type}`).join(' ');
  const gpuName = facts.gpuName || allNames;
  const matchingFamily = devices.filter((item) =>
    detectGpuFamily(`${item.deviceName} ${item.type}`) === family,
  );

  if (family === 'adreno') {
    const openCl = matchingFamily.find((item) => backendKind(item.backend) === 'opencl');
    const adrenoNumber = getAdrenoNumber(gpuName) ??
      getAdrenoNumber(openCl?.deviceName ?? '');
    return {
      backend: openCl ? 'opencl' : 'unknown',
      deviceName: openCl?.deviceName || facts.gpuName || 'Adreno GPU',
      available: !!openCl && adrenoNumber !== null && adrenoNumber >= 700,
    };
  }

  if (family === 'mali') {
    const vulkan = matchingFamily.find((item) => backendKind(item.backend) === 'vulkan');
    return {
      backend: vulkan ? 'vulkan' : 'unknown',
      deviceName: vulkan?.deviceName || facts.gpuName || 'Mali GPU',
      available: !!vulkan,
    };
  }

  return {
    backend: 'unknown',
    deviceName: facts.gpuName || 'Unknown GPU',
    available: false,
  };
}

function finitePositive(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value : null;
}

function memoryTier(usableMemoryMB: number | null, totalMemoryMB?: number): {
  tier: DeviceTuningPlan['memoryTier'];
} {
  if (usableMemoryMB !== null) {
    if (usableMemoryMB < 1024) return { tier: 'constrained' };
    if (usableMemoryMB < 2560) return { tier: 'moderate' };
    return { tier: 'roomy' };
  }
  const total = finitePositive(totalMemoryMB);
  if (total !== null) {
    if (total < 6000) return { tier: 'constrained' };
    if (total < 10000) return { tier: 'moderate' };
    return { tier: 'roomy' };
  }
  return { tier: 'unknown' };
}

function maxContextForMemory(
  tier: DeviceTuningPlan['memoryTier'],
  usableMemoryMB: number | null,
): number {
  if (usableMemoryMB !== null) {
    if (usableMemoryMB < 512) return 512;
    if (usableMemoryMB < 900) return 1024;
    if (usableMemoryMB < 1600) return 2048;
    if (usableMemoryMB < 2800) return 4096;
    return 8192;
  }
  if (tier === 'constrained') return 1024;
  if (tier === 'moderate') return 2048;
  if (tier === 'roomy') return 4096;
  return 2048;
}

function maxBatchForMemory(
  tier: DeviceTuningPlan['memoryTier'],
  usableMemoryMB: number | null,
): number {
  if (usableMemoryMB !== null) {
    if (usableMemoryMB < 900) return 32;
    if (usableMemoryMB < 1600) return 64;
    if (usableMemoryMB < 2800) return 128;
    return 256;
  }
  if (tier === 'constrained') return 64;
  if (tier === 'moderate') return 128;
  return 256;
}

function normalizedThermal(status: number | undefined): ThermalStatus | null {
  if (status === undefined || !Number.isInteger(status) || status < 0 || status > 6) {
    return null;
  }
  return status as ThermalStatus;
}

function resolveEffectiveMode(
  facts: DeviceHardwareSnapshot,
  settings: DevicePerformanceSettings,
): PerformanceMode {
  if (!settings.autoBatteryMode) return settings.mode;
  const lowBattery = facts.batteryLevelPercent !== undefined &&
    Number.isFinite(facts.batteryLevelPercent) &&
    facts.batteryLevelPercent <= 20 &&
    facts.isCharging !== true;
  return facts.powerSaveMode === true || lowBattery ? 'battery' : settings.mode;
}

/**
 * Produces conservative mobile settings. GPU vendor detection never enables an
 * accelerator by itself: a matching backend must be present in llama.rn's
 * compiled-backend inventory, free RAM must be known, and thermal state must
 * be safe. The host remains responsible for supplying fresh Android signals.
 */
export function buildDeviceTuningPlan(
  facts: DeviceHardwareSnapshot,
  settings: DevicePerformanceSettings = DEFAULT_DEVICE_PERFORMANCE_SETTINGS,
): DeviceTuningPlan {
  const backendNames = (facts.backendDevices ?? [])
    .map((device) => `${device.backend} ${device.deviceName} ${device.type}`);
  const reportedGpuName = facts.gpuName || backendNames.find((item) =>
    detectGpuFamily(item) !== 'unknown') || '';
  const family = detectGpuFamily(reportedGpuName);
  const matching = findMatchingBackend(family, facts);
  const availableMemoryMB = finitePositive(facts.availableMemoryMB);
  const reserveMB = Math.max(256, Math.min(4096, Math.floor(settings.memoryReserveMB)));
  const usableMemoryMB = availableMemoryMB === null
    ? null : Math.max(0, availableMemoryMB - reserveMB);
  const memory = memoryTier(usableMemoryMB, facts.totalMemoryMB);
  const thermal = normalizedThermal(facts.thermalStatus);
  const effectiveMode = resolveEffectiveMode(facts, settings);
  const warnings: string[] = [];
  const reasons: string[] = [];

  const canLoadModel =
    facts.lowMemoryWarning !== true &&
    (availableMemoryMB === null || availableMemoryMB >= 512) &&
    (thermal === null || thermal < 4);
  const loadBlockReason = !canLoadModel
    ? facts.lowMemoryWarning === true
      ? 'Android reported a low-memory callback. Free memory or close other apps before loading a model.'
      : availableMemoryMB !== null && availableMemoryMB < 512
        ? 'Less than 512 MB of available RAM was reported. Model loading is blocked to reduce the risk of an out-of-memory crash.'
        : 'Android reported critical thermal pressure. Allow the device to cool before loading a model.'
    : null;

  if (availableMemoryMB === null) {
    warnings.push('Available RAM is unknown. CPU inference remains available, but GPU offload is disabled until Android reports memory headroom.');
  }
  if (facts.lowMemoryWarning === true) warnings.push('Android reported memory pressure; do not load another model.');
  if (thermal !== null && thermal >= 2) {
    warnings.push('Thermal pressure is elevated. Workload limits have been reduced.');
  }
  if (thermal === null) {
    warnings.push('Thermal status is unavailable. GPU offload is blocked by the default safety policy.');
  }

  const modeContextCap =
    effectiveMode === 'battery' ? 2048 :
    effectiveMode === 'balanced' ? 4096 : 8192;
  const modeBatchCap =
    effectiveMode === 'battery' ? 64 :
    effectiveMode === 'balanced' ? 128 : 256;
  const thermalContextCap = thermal !== null && thermal >= 3 ? 2048 : modeContextCap;
  const thermalBatchCap = thermal !== null && thermal >= 3 ? 64 : modeBatchCap;

  const maxContext = maxContextForMemory(memory.tier, usableMemoryMB);
  const maxBatch = maxBatchForMemory(memory.tier, usableMemoryMB);
  const contextSize = Math.max(512, Math.min(
    settings.preferredContextTokens, maxContext, thermalContextCap,
  ));
  const batchSize = Math.max(32, Math.min(
    settings.preferredBatchTokens, maxBatch, thermalBatchCap,
  ));
  const microBatchSize = Math.max(16, Math.min(
    settings.preferredMicroBatchTokens,
    batchSize,
    effectiveMode === 'battery' || (thermal !== null && thermal >= 3) ? 32 : 128,
  ));

  const cpuCores = Number.isInteger(facts.cpuCores) && facts.cpuCores! > 0
    ? facts.cpuCores! : 4;
  const modeThreadCap = effectiveMode === 'battery' ? 2 :
    effectiveMode === 'balanced' ? 4 : 6;
  const thermalThreadCap = thermal !== null && thermal >= 3 ? 2 : modeThreadCap;
  const threads = Math.max(1, Math.min(
    settings.cpuThreads ?? Math.max(1, cpuCores - 1),
    thermalThreadCap,
    cpuCores,
  ));

  if (family === 'adreno') {
    if (!matching.available) {
      warnings.push('No compatible Adreno 700+ OpenCL device was reported by the installed native runtime; CPU inference will be used.');
    } else {
      reasons.push('A matching Adreno 700+ OpenCL backend was reported by llama.rn.');
    }
  } else if (family === 'mali') {
    if (!matching.available) {
      warnings.push('No Mali Vulkan backend was reported by the installed native runtime; tuned CPU inference will be used.');
    } else {
      reasons.push('A matching Mali Vulkan backend was reported by llama.rn.');
    }
  } else if (family !== 'unknown') {
    warnings.push('This GPU family has no validated acceleration profile; CPU inference will be used.');
  } else {
    warnings.push('GPU family could not be identified; CPU inference will be used.');
  }

  const minimumGpuFreeMemoryMB = Math.max(
    2048, Math.min(8192, Math.floor(settings.minimumGpuFreeMemoryMB)),
  );
  const enoughMemoryForGpu = availableMemoryMB !== null &&
    availableMemoryMB >= minimumGpuFreeMemoryMB &&
    usableMemoryMB !== null && usableMemoryMB >= 1024;
  const coolEnoughForGpu = thermal !== null
    ? thermal <= 1
    : settings.requireThermalSignalForGpu !== true;
  const gpuOffloadEnabled =
    settings.enableGpuOffload &&
    settings.gpuLayers > 0 &&
    matching.available &&
    enoughMemoryForGpu &&
    coolEnoughForGpu &&
    canLoadModel;

  const layerSafetyCap = family === 'mali' ? 8 : 16;
  const effectiveGpuLayers = gpuOffloadEnabled
    ? Math.min(Math.max(0, Math.floor(settings.gpuLayers)), layerSafetyCap)
    : 0;
  if (gpuOffloadEnabled && settings.gpuLayers > layerSafetyCap) {
    warnings.push(`GPU layers were capped at ${layerSafetyCap} for this mobile profile. Increase only after model-specific memory and stability testing.`);
  }

  if (settings.enableGpuOffload && !gpuOffloadEnabled) {
    const blockers = [
      !matching.available ? 'no matching native backend' : null,
      !enoughMemoryForGpu ? 'insufficient or unknown free RAM' : null,
      !coolEnoughForGpu ? 'thermal status is elevated or unavailable' : null,
      !canLoadModel ? 'device safety guard blocked model loading' : null,
    ].filter(Boolean);
    warnings.push(`GPU offload was requested but blocked: ${blockers.join(', ')}. CPU inference remains selected.`);
  }

  if (memory.tier === 'constrained') {
    reasons.push('Conservative context, batch, and CPU-thread limits selected after reserving RAM for Android and other apps.');
  }
  if (effectiveMode === 'battery' && settings.mode !== 'battery') {
    reasons.push('Android power saver or low battery automatically activated Battery limits.');
  } else if (effectiveMode === 'battery') {
    reasons.push('Battery mode reduces context, batch size, CPU threads, and output length.');
  }
  if (effectiveMode === 'performance') {
    reasons.push('Performance mode raises workload caps but remains bounded by memory and thermal signals.');
  }

  const lowMemoryBuffers =
    settings.lowMemoryBuffers === 'on' ||
    (settings.lowMemoryBuffers === 'auto' && memory.tier === 'constrained');
  const outputLimit = effectiveMode === 'battery'
    ? Math.min(settings.maxOutputTokens, 256)
    : thermal !== null && thermal >= 3
      ? Math.min(settings.maxOutputTokens, 96)
      : thermal !== null && thermal >= 2
        ? Math.min(settings.maxOutputTokens, 192)
        : memory.tier === 'constrained'
          ? Math.min(settings.maxOutputTokens, 192)
          : settings.maxOutputTokens;

  if (lowMemoryBuffers) {
    reasons.push('Memory-saving tensor-buffer mode enabled; prompt processing may be slower.');
  }

  const engine: EngineConfig = {
    contextSize,
    batchSize,
    microBatchSize,
    parallelSequences: 1,
    gpuLayers: effectiveGpuLayers,
    threads,
    useMmap: settings.useMmap,
    useMlock: settings.useMlock,
    noExtraBufferTypes: lowMemoryBuffers,
    flashAttention: gpuOffloadEnabled && settings.enableFlashAttention,
    cacheTypeK: settings.kvCacheType,
    cacheTypeV: settings.kvCacheType,
    maxOutputTokens: outputLimit,
  };

  const profileId =
    family === 'adreno' ? (gpuOffloadEnabled ? 'adreno-opencl' : 'adreno-cpu') :
    family === 'mali' ? (gpuOffloadEnabled ? 'mali-vulkan' : 'mali-cpu') :
    family === 'xclipse' ? 'xclipse-cpu' : 'generic-cpu';

  if (gpuOffloadEnabled) {
    reasons.push('GPU offload is enabled only for a backend reported by the installed native runtime and after RAM/thermal checks.');
  }

  return {
    gpuFamily: family,
    gpuName: matching.deviceName,
    profileId,
    selectedBackend: gpuOffloadEnabled ? matching.backend : 'cpu',
    backendAvailable: matching.available,
    gpuOffloadEnabled,
    engine,
    maxOutputTokens: outputLimit,
    memoryTier: memory.tier,
    availableMemoryMB,
    usableMemoryMB,
    thermalStatus: thermal,
    effectiveMode,
    canLoadModel,
    loadBlockReason,
    warnings,
    reasons,
  };
}
