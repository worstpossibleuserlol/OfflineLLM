import { estimateResidentMemory, formatByteSize } from './KVCacheEstimate';

export type ModelFitStatus = 'unknown' | 'comfortable' | 'tight' | 'not-recommended';

export type ModelFitAssessment = {
  status: ModelFitStatus;
  availableMemoryBytes: number | null;
  safetyReserveBytes: number;
  usableMemoryBytes: number | null;
  estimatedTotalBytes: number;
  estimatedTotalLabel: string;
  remainingAfterEstimateBytes: number | null;
  message: string;
  isApproximation: true;
};

/**
 * Provides a conservative sizing hint before model load. GGUF mmap residency,
 * tensor placement, KV-cache layout, and driver allocations vary, so this is
 * guidance rather than a promise that a model will fit.
 */
export function assessModelFit(options: {
  modelFileBytes: number;
  availableMemoryMB?: number | null;
  kvCacheBytes?: number;
  computeReserveBytes?: number;
  safetyReserveMB?: number;
}): ModelFitAssessment {
  const estimate = estimateResidentMemory({
    modelFileBytes: options.modelFileBytes,
    kvCacheBytes: options.kvCacheBytes ?? 0,
    computeReserveBytes: options.computeReserveBytes ?? 0,
  });
  const safetyReserveMB = options.safetyReserveMB ?? 768;
  if (!Number.isFinite(safetyReserveMB) || safetyReserveMB < 0 || safetyReserveMB > 8192) {
    throw new Error('safetyReserveMB must be between 0 and 8192.');
  }

  const availableMemoryBytes =
    typeof options.availableMemoryMB === 'number' &&
    Number.isFinite(options.availableMemoryMB) &&
    options.availableMemoryMB > 0
      ? Math.floor(options.availableMemoryMB * 1024 * 1024)
      : null;
  const safetyReserveBytes = Math.floor(safetyReserveMB * 1024 * 1024);
  const usableMemoryBytes = availableMemoryBytes === null
    ? null : Math.max(0, availableMemoryBytes - safetyReserveBytes);

  if (usableMemoryBytes === null) {
    return {
      status: 'unknown',
      availableMemoryBytes: null,
      safetyReserveBytes,
      usableMemoryBytes: null,
      estimatedTotalBytes: estimate.estimatedTotalBytes,
      estimatedTotalLabel: formatByteSize(estimate.estimatedTotalBytes),
      remainingAfterEstimateBytes: null,
      message: 'Available RAM is unknown. Check device memory before loading this model.',
      isApproximation: true,
    };
  }

  const remaining = usableMemoryBytes - estimate.estimatedTotalBytes;
  const status: ModelFitStatus = remaining < 0
    ? 'not-recommended'
    : estimate.estimatedTotalBytes <= usableMemoryBytes * 0.7
      ? 'comfortable'
      : 'tight';

  const message =
    status === 'comfortable'
      ? 'The rough estimate leaves a useful memory margin, but actual peak RAM must still be tested.'
      : status === 'tight'
        ? 'This model may fit, but other apps, KV cache, and native work buffers could cause memory pressure.'
        : 'The rough estimate exceeds the memory budget after the Android safety reserve. Choose a smaller model or lower context.';
  return {
    status,
    availableMemoryBytes,
    safetyReserveBytes,
    usableMemoryBytes,
    estimatedTotalBytes: estimate.estimatedTotalBytes,
    estimatedTotalLabel: formatByteSize(estimate.estimatedTotalBytes),
    remainingAfterEstimateBytes: remaining,
    message,
    isApproximation: true,
  };
}
