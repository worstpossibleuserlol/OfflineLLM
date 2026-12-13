export type ModelMetadataScalar = string | number | boolean;

export type ModelIdentity = {
  fileName: string;
  modelName: string;
  architecture: string | null;
  quantization: string | null;
  contextLength: number | null;
  metadata: Record<string, ModelMetadataScalar>;
};

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  return cleaned.length > 0 ? cleaned : null;
}

function positiveInteger(value: unknown): number | null {
  const number = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : NaN;
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function firstString(
  metadata: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    const value = cleanText(metadata[key]);
    if (value) return value;
  }
  return null;
}

function firstPositiveInteger(
  metadata: Record<string, unknown>,
  keys: string[],
): number | null {
  for (const key of keys) {
    const value = positiveInteger(metadata[key]);
    if (value !== null) return value;
  }
  return null;
}

function fileNameFromUri(modelUri: string): string {
  const withoutSuffix = modelUri.split(/[?#]/, 1)[0];
  const lastSegment = withoutSuffix.split('/').filter(Boolean).pop();
  return lastSegment || 'local-model.gguf';
}

function quantizationFromFileName(fileName: string): string | null {
  const match = fileName.match(
    /(?:^|[-_.])(IQ[1-4]_[A-Z0-9_]+|Q[2-8](?:_[A-Z0-9]+)+|TQ[1-2](?:_[A-Z0-9]+)+|BF16|F16|F32)(?=\.|$|[-_])/i,
  );
  return match ? match[1].toUpperCase() : null;
}

/** Extracts only scalar metadata; large tensor/token arrays are never copied. */
export function extractModelMetadataScalars(
  value: unknown,
): Record<string, ModelMetadataScalar> {
  const source = asRecord(value);
  const result: Record<string, ModelMetadataScalar> = {};
  for (const [key, item] of Object.entries(source)) {
    if (
      key.length <= 160 &&
      (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
    ) {
      result[key] = item;
    }
    if (Object.keys(result).length >= 256) break;
  }
  return result;
}

/**
 * Builds a user-facing model identity from GGUF metadata and safe fallbacks.
 * The filename is used only when the GGUF does not include a display name.
 */
export function summarizeModelIdentity(options: {
  modelUri: string;
  modelDescription?: string;
  metadata?: unknown;
}): ModelIdentity {
  const metadata = asRecord(options.metadata);
  const fileName = fileNameFromUri(options.modelUri);
  const modelName =
    firstString(metadata, [
      'general.name',
      'general.basename',
      'model.name',
      'model_name',
      'name',
    ]) ||
    cleanText(options.modelDescription) ||
    fileName.replace(/\.gguf$/i, '') ||
    'Unnamed GGUF model';

  const architecture = firstString(metadata, [
    'general.architecture',
    'architecture',
  ]);

  const explicitQuantization = firstString(metadata, [
    'general.quantization',
    'general.quantization_type',
    'general.file_type_name',
    'quantization',
  ]);

  const contextLengthKeys = [
    ...(architecture ? [`${architecture}.context_length`] : []),
    'llama.context_length',
    'context_length',
  ];

  return {
    fileName,
    modelName,
    architecture,
    quantization: explicitQuantization || quantizationFromFileName(fileName),
    contextLength: firstPositiveInteger(metadata, contextLengthKeys),
    metadata: extractModelMetadataScalars(metadata),
  };
}

/** Converts llama.cpp's parameter count to a compact label for a model badge. */
export function formatParameterCount(parameterCount: number): string {
  if (!Number.isFinite(parameterCount) || parameterCount <= 0) return 'Unknown size';
  if (parameterCount >= 1_000_000_000) {
    return `${(parameterCount / 1_000_000_000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}B parameters`;
  }
  if (parameterCount >= 1_000_000) {
    return `${(parameterCount / 1_000_000).toFixed(1).replace(/\.0$/, '')}M parameters`;
  }
  if (parameterCount >= 1_000) {
    return `${Math.round(parameterCount / 1_000)}K parameters`;
  }
  return `${Math.round(parameterCount)} parameters`;
}
