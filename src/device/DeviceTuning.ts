import type { NativeBackendDeviceInfo } from 'llama.rn';
import type { EngineConfig } from '../engine/types';

export type GpuFamily = 'adreno' | 'mali' | 'xclipse' | 'unknown';
export type PerformanceMode = 'battery' | 'balanced' | 'performance';
export type BackendKind = 'opencl' | 'vulkan' | 'hexagon' | 'cpu' | 'unknown';
export type ThermalStatus = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type DeviceHardwareSnapshot = {
  manufacturer?: string;
  model?: string;
  gpuName?: string;
  cpuCores?: number;
  totalMemoryMB?: number;
  availableMemoryMB?: number;
  androidApiLevel?: number;
  /** Android PowerManager thermal status: 0 (none) through 6 (shutdown). */
  thermalStatus?: ThermalStatus;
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
};

export type DeviceTuningPlan = {
  gpuFamily: GpuFamily;
  gpuName: string;
  selectedBackend: BackendKind;
  backendAvailable: boolean;
  gpuOffloadEnabled: boolean;
  engine: EngineConfig;
  maxOutputTokens: number;
  memoryTier: 'constrained' | 'moderate' | 'roomy' | 'unknown';
  thermalStatus: ThermalStatus | null;
  warnings: string[];
  reasons: string[];
};

function normalize(value: string | undefined): string {
  return (value ?? '').toLowerCase().replace(/[_-]+/g, ' ');
}

function detectGpuFamily(name: string): GpuFamily {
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

function memoryTier(facts: DeviceHardwareSnapshot): {
  tier: DeviceTuningPlan['memoryTier'];
  budgetMB: number | null;
} {
  const available = facts.availableMemoryMB;
  if (typeof available === 'number' && Number.isFinite(available) && available > 0) {
    if (available < 1800) return { tier: 'constrained', budgetMB: available };
    if (available < 3800) return { tier: 'moderate', budgetMB: available };
    return { tier: 'roomy', budgetMB: available };
  }
  const total = facts.totalMemoryMB;
  if (typeof total === 'number' && Number.isFinite(total) && total > 0) {
    if (total < 6000) return { tier: 'constrained', budgetMB: null };
    if (total < 10000) return { tier: 'moderate', budgetMB: null };
    return { tier: 'roomy', budgetMB: null };
  }
  return { tier: 'unknown', budgetMB: null };
}

function maxContextForMemory(
  tier: DeviceTuningPlan['memoryTier'],
  availableMemoryMB?: number,
): number {
  if (typeof availableMemoryMB === 'number' && availableMemoryMB > 0) {
    if (availableMemoryMB < 900) return 512;
    if (availableMemoryMB < 1600) return 1024;
    if (availableMemoryMB < 2800) return 2048;
    if (availableMemoryMB < 4200) return 4096;
    return 8192;
  }
  if (tier === 'constrained') return 1024;
  if (tier === 'moderate') return 2048;
  if (tier === 'roomy') return 4096;
  return 2048;
}

function maxBatchForMemory(
  tier: DeviceTuningPlan['memoryTier'],
  availableMemoryMB?: number,
): number {
  if (typeof availableMemoryMB === 'number' && availableMemoryMB > 0) {
    if (availableMemoryMB < 900) return 32;
    if (availableMemoryMB < 1600) return 64;
    if (availableMemoryMB < 2800) return 128;
    return 256;
  }
  if (tier === 'constrained') return 64;
  if (tier === 'moderate') return 128;
  return 256;
}

function normalizedThermal(status: number | undefined): ThermalStatus | null {
  if (status === undefined || !Number.isInteger(status)) return null;
  return Math.max(0, Math.min(6, status)) as ThermalStatus;
}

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
  const memory = memoryTier(facts);
  const thermal = normalizedThermal(facts.thermalStatus);
  const warnings: string[] = [];
  const reasons: string[] = [];

  const maxContext = maxContextForMemory(memory.tier, facts.availableMemoryMB);
  const maxBatch = maxBatchForMemory(memory.tier, facts.availableMemoryMB);
  const modeContextCap =
    settings.mode === 'battery' ? 2048 :
    settings.mode === 'balanced' ? 4096 : 8192;
  const modeBatchCap =
    settings.mode === 'battery' ? 64 :
    settings.mode === 'balanced' ? 128 : 256;

  const contextSize = Math.max(512, Math.min(
    settings.preferredContextTokens, maxContext, modeContextCap,
  ));
  const batchSize = Math.max(32, Math.min(
    settings.preferredBatchTokens, maxBatch, modeBatchCap,
  ));
  const microBatchSize = Math.max(16, Math.min(
    settings.preferredMicroBatchTokens,
    batchSize,
    settings.mode === 'battery' ? 32 : 128,
  ));

  const cpuCores = Number.isInteger(facts.cpuCores) && facts.cpuCores! > 0
    ? facts.cpuCores! : 4;
  const modeThreadCap = settings.mode === 'battery' ? 2 :
    settings.mode === 'balanced' ? 4 : 6;
  const threads = Math.max(1, Math.min(
    settings.cpuThreads ?? Math.max(1, cpuCores - 1),
    modeThreadCap,
    cpuCores,
  ));

  if (family === 'adreno') {
    if (!matching.available) {
      warnings.push('No compatible Adreno OpenCL device was reported by the installed native runtime; CPU inference will be used.');
    } else {
      reasons.push('A matching Adreno OpenCL backend was reported by llama.rn.');
    }
  } else if (family === 'mali') {
    if (!matching.available) {
      warnings.push('No Mali Vulkan backend was reported by the installed native runtime; CPU inference will be used.');
    } else {
      reasons.push('A Mali Vulkan backend was reported by the installed native runtime.');
    }
  } else if (family !== 'unknown') {
    warnings.push('This GPU family does not have a configured acceleration profile; CPU inference will be used.');
  } else {
    warnings.push('GPU family could not be identified; CPU inference will be used.');
  }

  // Unknown free RAM is not a reason to gamble on GPU allocation. Users can
  // still run CPU inference; GPU remains opt-in after the host reports headroom.
  const enoughMemoryForGpu =
    typeof facts.availableMemoryMB === 'number' &&
    Number.isFinite(facts.availableMemoryMB) &&
    facts.availableMemoryMB >= 2400;
  const coolEnoughForGpu = thermal === null || thermal <= 1;
  const gpuOffloadEnabled =
    settings.enableGpuOffload &&
    settings.gpuLayers > 0 &&
    matching.available &&
    enoughMemoryForGpu &&
    coolEnoughForGpu;

  if (settings.enableGpuOffload && !gpuOffloadEnabled) {
    warnings.push('GPU offload was requested but blocked by backend detection, unknown/low available memory, or thermal status. Keeping GPU layers at zero.');
  }
  if (memory.tier === 'constrained') {
    reasons.push('Conservative context, batch, and CPU-thread limits selected for limited memory headroom.');
  }
  if (thermal !== null && thermal >= 2) {
    warnings.push('Android thermal status is elevated; reduce the workload and allow the device to cool.');
  }

  const lowMemoryBuffers =
    settings.lowMemoryBuffers === 'on' ||
    (settings.lowMemoryBuffers === 'auto' && memory.tier === 'constrained');
  const outputLimit = settings.mode === 'battery'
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
  if (settings.mode === 'battery') {
    reasons.push('Battery mode reduces context, batch size, CPU threads, and output length.');
  }
  if (settings.mode === 'performance') {
    reasons.push('Performance mode raises workload caps but remains bounded by device memory and thermal signals.');
  }

  const engine: EngineConfig = {
    contextSize,
    batchSize,
    microBatchSize,
    parallelSequences: 1,
    gpuLayers: gpuOffloadEnabled ? settings.gpuLayers : 0,
    threads,
    useMmap: settings.useMmap,
    useMlock: settings.useMlock,
    noExtraBufferTypes: lowMemoryBuffers,
    flashAttention: gpuOffloadEnabled && settings.enableFlashAttention,
    cacheTypeK: settings.kvCacheType,
    cacheTypeV: settings.kvCacheType,
    maxOutputTokens: outputLimit,
  };

  return {
    gpuFamily: family,
    gpuName: matching.deviceName,
    selectedBackend: gpuOffloadEnabled ? matching.backend : 'cpu',
    backendAvailable: matching.available,
    gpuOffloadEnabled,
    engine,
    maxOutputTokens: outputLimit,
    memoryTier: memory.tier,
    thermalStatus: thermal,
    warnings,
    reasons,
  };
}
