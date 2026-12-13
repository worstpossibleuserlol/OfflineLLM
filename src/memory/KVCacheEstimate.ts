export type KVCacheShape = {
  layers: number;
  keyValueHeads: number;
  headDimension: number;
  contextTokens: number;
  /** Bytes per cache element: 2 for FP16, 4 for FP32, 1 for an 8-bit cache. */
  bytesPerElement: number;
};
export type MemoryEstimate = {
  weightsBytes: number;
  kvCacheBytes: number;
  computeReserveBytes: number;
  estimatedTotalBytes: number;
  isApproximation: true;
};

function positiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive finite number.`);
  }
}

/** Dense-transformer K/V cache formula; it is not a complete peak-RAM estimate. */
export function estimateKVCacheBytes(shape: KVCacheShape): number {
  for (const [label, value] of [
    ['layers', shape.layers],
    ['keyValueHeads', shape.keyValueHeads],
    ['headDimension', shape.headDimension],
    ['contextTokens', shape.contextTokens],
    ['bytesPerElement', shape.bytesPerElement],
  ] as const) positiveFinite(value, label);

  return Math.ceil(
    2 * shape.layers * shape.keyValueHeads * shape.headDimension *
    shape.contextTokens * shape.bytesPerElement,
  );
}

export function estimateResidentMemory(options: {
  modelFileBytes: number;
  kvCacheBytes: number;
  computeReserveBytes?: number;
}): MemoryEstimate {
  positiveFinite(options.modelFileBytes, 'modelFileBytes');
  if (!Number.isFinite(options.kvCacheBytes) || options.kvCacheBytes < 0) {
    throw new Error('kvCacheBytes must be a non-negative finite number.');
  }
  const reserve = options.computeReserveBytes ?? 0;
  if (!Number.isFinite(reserve) || reserve < 0) {
    throw new Error('computeReserveBytes must be a non-negative finite number.');
  }
  return {
    weightsBytes: options.modelFileBytes,
    kvCacheBytes: options.kvCacheBytes,
    computeReserveBytes: reserve,
    estimatedTotalBytes: options.modelFileBytes + options.kvCacheBytes + reserve,
    isApproximation: true,
  };
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[exponent]}`;
}
