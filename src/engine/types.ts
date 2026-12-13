import type { RNLlamaOAICompatibleMessage } from 'llama.rn';

export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type EngineState = 'idle' | 'loading' | 'ready' | 'generating' | 'error';

export type EngineConfig = {
  /** Starting point for mobile devices. Increase only after memory testing. */
  contextSize: number;
  batchSize: number;
  /** Keep CPU as the safe default; GPU offload must be tested per device/backend. */
  gpuLayers: number;
  threads?: number;
  useMemoryLock: boolean;
};

export type LoadModelOptions = Partial<EngineConfig> & {
  modelUri: string;
  onProgress?: (progress: number) => void;
};

export type GenerateOptions = {
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
  repeatPenalty?: number;
};

export type GenerationResult = {
  text: string;
  timings?: unknown;
};

export type RuntimeDetails = {
  modelDescription: string;
  parameterCount: number;
  embeddingSize: number;
  modelSizeBytes: number;
  gpuActive: boolean;
  gpuDevices: string[];
  gpuFallbackReason: string;
  androidLibrary?: string;
  systemInfo: string;
};

export type TokenCallback = (token: string) => void;

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  contextSize: 2048,
  batchSize: 256,
  gpuLayers: 0,
  useMemoryLock: false,
};

export function toLocalFileUri(input: string): string {
  const value = input.trim();

  if (!value) {
    throw new Error('A model file path is required.');
  }

  if (value.startsWith('file://')) {
    return value;
  }

  if (value.startsWith('/')) {
    return `file://${value}`;
  }

  if (value.startsWith('content://')) {
    throw new Error(
      'Android content:// URIs must be copied into OfflineLLM app storage first. Pass the resulting file:// URI or absolute path.',
    );
  }

  throw new Error(
    'The model path must be an app-local absolute path or a file:// URI.',
  );
}

export function assertGgufPath(modelUri: string): void {
  const path = modelUri.split('?')[0].split('#')[0].toLowerCase();

  if (!path.endsWith('.gguf')) {
    throw new Error('OfflineLLM currently accepts .gguf model files only.');
  }
}

export function toLlamaMessages(messages: ChatMessage[]): RNLlamaOAICompatibleMessage[] {
  if (messages.length === 0) {
    throw new Error('At least one chat message is required.');
  }

  return messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
}
