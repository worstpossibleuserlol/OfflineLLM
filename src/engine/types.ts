import type {
  BenchResult,
  NativeBackendDeviceInfo,
  NativeCompletionResultTimings,
  NativeSessionLoadResult,
  RNLlamaOAICompatibleMessage,
  RNLlamaMessagePart,
} from 'llama.rn';

export type ChatRole = 'system' | 'user' | 'assistant';
export type ChatMessage = { role: ChatRole; content: string; mediaParts?: RNLlamaMessagePart[] };
export type EngineState = 'idle' | 'loading' | 'ready' | 'generating' | 'error';
export type KVCacheDataType = 'f16' | 'q8_0';

export type EngineConfig = {
  contextSize: number;
  batchSize: number;
  microBatchSize: number;
  parallelSequences: number;
  gpuLayers: number;
  threads?: number;
  useMmap: boolean;
  useMlock: boolean;
  noExtraBufferTypes: boolean;
  flashAttention: boolean;
  cacheTypeK: KVCacheDataType;
  cacheTypeV: KVCacheDataType;
  maxOutputTokens: number;
};

export type LoadModelOptions = Partial<EngineConfig> & {
  modelUri: string;
  onProgress?: (progress: number) => void;
  /** Fired after native initialization, with the display-ready model identity. */
  onModelLoaded?: (event: ModelLoadEvent) => void;
};

export type GenerateOptions = {
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
  repeatPenalty?: number;
  stop?: string[];
  /** Tool definitions are returned as model output; never auto-executed. */
  tools?: object;
  toolChoice?: string;
  responseFormat?: {
    type: 'text' | 'json_object' | 'json_schema';
    json_schema?: { strict?: boolean; schema: object };
    schema?: object;
  };
  enableThinking?: boolean;
  chatTemplateKwargs?: Record<string, string | number | boolean>;
};

export type ParsedToolCall = {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type GenerationResult = {
  text: string;
  reasoningContent: string;
  toolCalls: Array<{
    type: 'function';
    function: { name: string; arguments: string };
    id?: string;
  }>;
  timings: NativeCompletionResultTimings;
  inputTokens: number;
  outputTokens: number;
  interrupted: boolean;
  contextFull: boolean;
  truncated: boolean;
};

export type ModelChatCapabilities = {
  llamaChatTemplate: boolean;
  jinjaDefaultTemplate: boolean;
  jinjaToolUseTemplate: boolean;
  supportsToolCalls: boolean;
  supportsSystemRole: boolean;
  isRecurrent: boolean;
  isHybrid: boolean;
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
  chat: ModelChatCapabilities;
};

export type LoadedModelInfo = {
  modelName: string;
  loadedMessage: string;
  fileName: string;
  modelUri: string;
  loadedAt: string;
  architecture: string | null;
  quantization: string | null;
  contextLength: number | null;
  parameterCount: number;
  parameterCountLabel: string;
  embeddingSize: number;
  modelSizeBytes: number;
  gpuActive: boolean;
  gpuDevices: string[];
  gpuFallbackReason: string;
  chat: ModelChatCapabilities;
  engineConfig: EngineConfig;
  metadata: Record<string, string | number | boolean>;
};

export type ModelLoadEvent = {
  model: LoadedModelInfo;
  /** Example: "LLM model loaded: Qwen3 0.6B Q4_K_M" */
  message: string;
};

export type EngineStatus = {
  state: EngineState;
  modelLoaded: boolean;
  generationInProgress: boolean;
  generationAllowed: boolean;
  loadedModelName: string | null;
  activeOutputTokenLimit: number;
  lastError: string | null;
};

export type LoraAdapterInput = {
  path: string;
  scaled?: number;
};

export type MultimodalSupport = {
  vision: boolean;
  audio: boolean;
};

export type MultimodalInitOptions = {
  useGpu?: boolean;
  imageMinTokens?: number;
  imageMaxTokens?: number;
};

export type TokenCallback = (token: string) => void;
export type RuntimeBenchmark = BenchResult;
export type RuntimeBackendDevice = NativeBackendDeviceInfo;
export type RuntimeSessionLoad = NativeSessionLoadResult;

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  contextSize: 2048,
  batchSize: 128,
  microBatchSize: 64,
  parallelSequences: 1,
  gpuLayers: 0,
  useMmap: true,
  useMlock: false,
  noExtraBufferTypes: false,
  flashAttention: false,
  cacheTypeK: 'f16',
  cacheTypeV: 'f16',
  maxOutputTokens: 512,
};

export function toLocalFileUri(input: string): string {
  const value = input.trim();
  if (!value) throw new Error('A file path is required.');
  if (value.startsWith('file://')) return value;
  if (value.startsWith('/')) return `file://${value}`;
  if (value.startsWith('content://')) {
    throw new Error('Android content:// URIs must first be copied into OfflineLLM app storage.');
  }
  throw new Error('The path must be an app-local absolute path or a file:// URI.');
}

export function assertGgufPath(modelUri: string): void {
  const path = modelUri.split('?')[0].split('#')[0].toLowerCase();
  if (!path.endsWith('.gguf')) {
    throw new Error('OfflineLLM currently accepts .gguf model files only.');
  }
}

export function toLlamaMessages(messages: ChatMessage[]): RNLlamaOAICompatibleMessage[] {
  if (messages.length === 0) throw new Error('At least one chat message is required.');
  return messages.map((message) => ({
    role: message.role,
    content: message.mediaParts?.length
      ? [
          { type: 'text', text: message.content },
          ...message.mediaParts,
        ]
      : message.content,
  }));
}
