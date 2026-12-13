import {
  getBackendDevicesInfo,
  initLlama,
  loadLlamaModelInfo,
} from 'llama.rn';
import type {
  BenchResult,
  CompletionParams,
  EmbeddingParams,
  LlamaContext,
  NativeBackendDeviceInfo,
  NativeEmbeddingResult,
  NativeSessionLoadResult,
  RerankParams,
  RerankResult,
} from 'llama.rn';

import type { DeviceTuningPlan } from '../device/DeviceTuning';
import type { RuntimeSafetyAssessment } from '../device/RuntimeSafety';
import { buildChatContextBudget } from '../chat/ConversationContext';
import type { ChatContextBudgetResult } from '../chat/ConversationContext';
import {
  assertGgufPath,
  DEFAULT_ENGINE_CONFIG,
  toLocalFileUri,
  toLlamaMessages,
} from './types';
import { formatParameterCount, summarizeModelIdentity } from './ModelIdentity';
import type {
  ChatMessage,
  EngineConfig,
  EngineState,
  EngineStatus,
  GenerateOptions,
  GenerationResult,
  LoadedModelInfo,
  LoadModelOptions,
  LoraAdapterInput,
  ModelChatCapabilities,
  ModelLoadEvent,
  MultimodalInitOptions,
  MultimodalSupport,
  RuntimeDetails,
  TokenCallback,
} from './types';

type ModelInfo = Awaited<ReturnType<typeof loadLlamaModelInfo>>;

function assertFiniteRange(value: number, label: string, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
}

export class LlamaEngine {
  private context: LlamaContext | null = null;
  private state: EngineState = 'idle';
  private activeModelUri: string | null = null;
  private lastError: string | null = null;
  private generationInProgress = false;
  private generationAllowed = true;
  private baseMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
  private activeMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
  private loadedModelInfo: LoadedModelInfo | null = null;
  private activeConfig: EngineConfig | null = null;

  getState(): EngineState { return this.state; }
  getLastError(): string | null { return this.lastError; }
  getLoadedModelUri(): string | null { return this.activeModelUri; }

  /** Returns the model's GGUF-derived identity and the settings used to load it. */
  getLoadedModelInfo(): LoadedModelInfo | null {
    const info = this.loadedModelInfo;
    if (!info) return null;
    return {
      ...info,
      gpuDevices: [...info.gpuDevices],
      engineConfig: { ...info.engineConfig },
      metadata: { ...info.metadata },
      chat: { ...info.chat },
    };
  }

  /** Ready-to-display text for a toast, banner, or model header. */
  getLoadedModelAnnouncement(): string | null {
    return this.loadedModelInfo?.loadedMessage ?? null;
  }

  getActiveEngineConfig(): EngineConfig | null {
    return this.activeConfig ? { ...this.activeConfig } : null;
  }

  getEngineStatus(): EngineStatus {
    return {
      state: this.state,
      modelLoaded: this.context !== null,
      generationInProgress: this.generationInProgress,
      generationAllowed: this.generationAllowed,
      loadedModelName: this.loadedModelInfo?.modelName ?? null,
      activeOutputTokenLimit: this.activeMaxOutputTokens,
      lastError: this.lastError,
    };
  }

  async inspectModel(modelUri: string): Promise<ModelInfo> {
    const fileUri = toLocalFileUri(modelUri);
    assertGgufPath(fileUri);
    return loadLlamaModelInfo(fileUri);
  }

  /** Loads using the bounded plan produced by buildDeviceTuningPlan(). */
  async loadModelForDevice(
    modelUri: string,
    plan: DeviceTuningPlan,
    onProgress?: (progress: number) => void,
    onModelLoaded?: (event: ModelLoadEvent) => void,
  ): Promise<void> {
    if (!plan.canLoadModel) {
      throw new Error(plan.loadBlockReason ?? 'Device safety checks blocked model loading.');
    }
    await this.loadModel({ modelUri, ...plan.engine, onProgress, onModelLoaded });
  }

  async loadModel(options: LoadModelOptions): Promise<void> {
    const {
      modelUri: requestedModelUri,
      onProgress,
      onModelLoaded,
      ...requestedEngineConfig
    } = options;
    const fileUri = toLocalFileUri(requestedModelUri);
    assertGgufPath(fileUri);
    if (this.generationInProgress) {
      throw new Error('Stop the current generation before switching models.');
    }

    this.state = 'loading';
    this.lastError = null;
    try {
      await this.releaseContext();
      const config: EngineConfig = {
        ...DEFAULT_ENGINE_CONFIG,
        ...requestedEngineConfig,
      };

      if (!Number.isInteger(config.contextSize) || config.contextSize < 256 || config.contextSize > 32768) {
        throw new Error('Context size must be an integer between 256 and 32768 tokens.');
      }
      if (!Number.isInteger(config.batchSize) || config.batchSize < 32 || config.batchSize > 2048) {
        throw new Error('Batch size must be an integer between 32 and 2048 tokens.');
      }
      if (!Number.isInteger(config.microBatchSize) ||
          config.microBatchSize < 16 ||
          config.microBatchSize > config.batchSize) {
        throw new Error('Micro-batch size must be at least 16 and no larger than batch size.');
      }
      if (!Number.isInteger(config.parallelSequences) || config.parallelSequences !== 1) {
        throw new Error('OfflineLLM mobile inference currently supports one parallel sequence.');
      }
      if (!Number.isInteger(config.gpuLayers) || config.gpuLayers < 0 || config.gpuLayers > 999) {
        throw new Error('GPU layer count must be an integer between 0 and 999.');
      }
      if (config.threads !== undefined &&
          (!Number.isInteger(config.threads) || config.threads < 1 || config.threads > 64)) {
        throw new Error('Thread count must be an integer between 1 and 64.');
      }
      if (!Number.isInteger(config.maxOutputTokens) ||
          config.maxOutputTokens < 1 || config.maxOutputTokens > 8192) {
        throw new Error('Maximum output tokens must be an integer between 1 and 8192.');
      }

      this.context = await initLlama({
        model: fileUri,
        n_ctx: config.contextSize,
        n_batch: config.batchSize,
        n_ubatch: config.microBatchSize,
        n_parallel: config.parallelSequences,
        ctx_shift: false,
        n_gpu_layers: config.gpuLayers,
        use_mmap: config.useMmap,
        use_mlock: config.useMlock,
        no_extra_bufts: config.noExtraBufferTypes,
        cache_type_k: config.cacheTypeK,
        cache_type_v: config.cacheTypeV,
        ...(config.flashAttention ? { flash_attn_type: 'on' } : {}),
        ...(config.threads ? { n_threads: config.threads } : {}),
      }, (progress) => {
        onProgress?.(Math.max(0, Math.min(1, progress)));
      });

      const context = this.context;
      if (!context) throw new Error('Native model initialization returned no context.');

      const identity = summarizeModelIdentity({
        modelUri: fileUri,
        modelDescription: context.model.desc,
        metadata: context.model.metadata,
      });
      const parameterCount = context.model.nParams;
      const loadedMessage = `LLM model loaded: ${identity.modelName}`;

      this.activeModelUri = fileUri;
      this.activeConfig = { ...config };
      this.loadedModelInfo = {
        modelName: identity.modelName,
        loadedMessage,
        fileName: identity.fileName,
        modelUri: fileUri,
        loadedAt: new Date().toISOString(),
        architecture: identity.architecture,
        quantization: identity.quantization,
        contextLength: identity.contextLength,
        parameterCount,
        parameterCountLabel: formatParameterCount(parameterCount),
        embeddingSize: context.model.nEmbd,
        modelSizeBytes: context.model.size,
        gpuActive: context.gpu,
        gpuDevices: [...(context.devices ?? [])],
        gpuFallbackReason: context.reasonNoGPU,
        chat: this.getModelChatCapabilities()!,
        engineConfig: { ...config },
        metadata: { ...identity.metadata },
      };
      this.baseMaxOutputTokens = config.maxOutputTokens;
      this.activeMaxOutputTokens = config.maxOutputTokens;
      this.generationAllowed = true;
      this.state = 'ready';

      // Host UI can show this message immediately after the model is ready.
      // A notification callback failure must not tear down a successfully loaded model.
      try {
        onModelLoaded?.({
          model: this.getLoadedModelInfo()!,
          message: loadedMessage,
        });
      } catch {
        // UI callback failures are isolated from native model loading.
      }
    } catch (error) {
      const failedContext = this.context;
      this.context = null;
      this.activeModelUri = null;
      this.loadedModelInfo = null;
      this.activeConfig = null;
      if (failedContext) {
        await failedContext.release().catch(() => undefined);
      }
      this.state = 'error';
      this.lastError = error instanceof Error ? error.message : 'Unknown model loading error.';
      throw error;
    }
  }

  async applyRuntimeSafetyAssessment(assessment: RuntimeSafetyAssessment): Promise<void> {
    this.generationAllowed = assessment.canStartGeneration;
    this.activeMaxOutputTokens = Math.max(
      1,
      Math.min(this.baseMaxOutputTokens, assessment.suggestedMaxOutputTokens),
    );
    if (!assessment.canStartGeneration && this.generationInProgress) {
      await this.stopGeneration();
    }
  }

  getActiveOutputTokenLimit(): number {
    return this.activeMaxOutputTokens;
  }

  async generate(
    messages: ChatMessage[],
    options: GenerateOptions = {},
    onToken?: TokenCallback,
  ): Promise<GenerationResult> {
    const context = this.context;
    if (!context) throw new Error('No GGUF model is loaded.');
    if (!this.generationAllowed) {
      throw new Error('Generation is paused by the device memory/thermal safety guard.');
    }
    if (this.generationInProgress) throw new Error('A generation is already running.');

    const requestedTokens = options.maxTokens ?? this.activeMaxOutputTokens;
    if (!Number.isInteger(requestedTokens) || requestedTokens < 1) {
      throw new Error('Maximum output tokens must be a positive integer.');
    }
    const maxTokens = Math.min(requestedTokens, this.activeMaxOutputTokens);
    const temperature = options.temperature ?? 0.7;
    const topP = options.topP ?? 0.9;
    const topK = options.topK ?? 40;
    const repeatPenalty = options.repeatPenalty ?? 1.05;
    assertFiniteRange(temperature, 'Temperature', 0, 2);
    assertFiniteRange(topP, 'Top-P', 0.01, 1);
    if (!Number.isInteger(topK) || topK < 0 || topK > 200) {
      throw new Error('Top-K must be an integer between 0 and 200.');
    }
    assertFiniteRange(repeatPenalty, 'Repeat penalty', 0.8, 2);
    if (options.stop && (
      options.stop.length > 8 ||
      options.stop.some((item) => typeof item !== 'string' || item.length === 0 || item.length > 128)
    )) {
      throw new Error('Stop sequences must contain at most 8 non-empty strings of 128 characters or less.');
    }

    this.generationInProgress = true;
    this.state = 'generating';
    try {
      const params: CompletionParams = {
        messages: toLlamaMessages(messages),
        n_predict: maxTokens,
        temperature,
        top_p: topP,
        top_k: topK,
        penalty_repeat: repeatPenalty,
        ...(options.stop ? { stop: options.stop } : {}),
        ...(options.tools ? { tools: options.tools } : {}),
        ...(options.toolChoice ? { tool_choice: options.toolChoice } : {}),
        ...(options.responseFormat ? { response_format: options.responseFormat } : {}),
        ...(options.enableThinking !== undefined ? { enable_thinking: options.enableThinking } : {}),
        ...(options.chatTemplateKwargs ? { chat_template_kwargs: options.chatTemplateKwargs } : {}),
      };
      const result = await context.completion(params, (event) => {
        if (event.token) onToken?.(event.token);
      });

      return {
        text: result.text,
        reasoningContent: result.reasoning_content ?? '',
        toolCalls: result.tool_calls ?? [],
        timings: result.timings,
        inputTokens: result.tokens_evaluated,
        outputTokens: result.tokens_predicted,
        interrupted: result.interrupted,
        contextFull: result.context_full,
        truncated: result.truncated,
      };
    } finally {
      this.generationInProgress = false;
      this.state = this.context ? 'ready' : 'idle';
    }
  }

  /**
   * Explicit context-safe generation path. Older history is trimmed only at
   * message boundaries; system messages and the newest request are preserved.
   */
  async generateWithContextBudget(
    messages: ChatMessage[],
    options: GenerateOptions = {},
    onToken?: TokenCallback,
  ): Promise<{ generation: GenerationResult; context: ChatContextBudgetResult }> {
    if (!this.context || !this.activeConfig) {
      throw new Error('Load a GGUF model before building a context window.');
    }
    const requestedOutputTokens = options.maxTokens ?? this.activeMaxOutputTokens;
    if (!Number.isInteger(requestedOutputTokens) || requestedOutputTokens < 1) {
      throw new Error('Maximum output tokens must be a positive integer.');
    }

    const contextTokens = this.activeConfig.contextSize;
    const safetyMarginTokens = Math.min(128, Math.max(16, Math.ceil(contextTokens * 0.05)));
    const maximumOutputForContext = Math.max(1, contextTokens - safetyMarginTokens - 1);
    const reservedOutputTokens = Math.min(
      requestedOutputTokens,
      this.activeMaxOutputTokens,
      maximumOutputForContext,
    );
    const context = buildChatContextBudget(messages, {
      contextTokens,
      reservedOutputTokens,
      safetyMarginTokens,
    });
    if (!context.canGenerate) {
      throw new Error(context.blockingReason ?? 'The conversation does not fit the active context window.');
    }

    const generation = await this.generate(
      context.messages,
      { ...options, maxTokens: reservedOutputTokens },
      onToken,
    );
    return { generation, context };
  }

  async stopGeneration(): Promise<void> {
    if (this.context && this.generationInProgress) await this.context.stopCompletion();
  }

  async clearConversationCache(clearData = true): Promise<void> {
    if (!this.context) throw new Error('No GGUF model is loaded.');
    if (this.generationInProgress) throw new Error('Stop generation before clearing the conversation cache.');
    // Full clearing is the safe default for hybrid/recurrent models and new chats.
    await this.context.clearCache(clearData);
  }

  async applyLoraAdapters(
    adapters: LoraAdapterInput[],
  ): Promise<Array<{ path: string; scaled?: number }>> {
    const context = this.context;
    if (!context) throw new Error('Load a GGUF model before applying LoRA adapters.');
    if (this.generationInProgress) throw new Error('Stop generation before changing LoRA adapters.');
    if (!Array.isArray(adapters) || adapters.length === 0 || adapters.length > 16) {
      throw new Error('Provide between 1 and 16 LoRA adapters.');
    }

    const seen = new Set<string>();
    const normalized = adapters.map((adapter) => {
      if (!adapter || typeof adapter.path !== 'string' || !adapter.path.trim()) {
        throw new Error('Every LoRA adapter needs a valid local file path.');
      }
      const path = toLocalFileUri(adapter.path);
      if (seen.has(path)) throw new Error('The same LoRA adapter cannot be added twice.');
      seen.add(path);
      if (adapter.scaled !== undefined &&
          (!Number.isFinite(adapter.scaled) || Math.abs(adapter.scaled) > 4)) {
        throw new Error('LoRA scale must be between -4 and 4.');
      }
      return {
        path,
        ...(adapter.scaled !== undefined ? { scaled: adapter.scaled } : {}),
      };
    });

    await context.applyLoraAdapters(normalized);
    return context.getLoadedLoraAdapters();
  }

  async removeLoraAdapters(): Promise<void> {
    const context = this.context;
    if (!context) throw new Error('No GGUF model is loaded.');
    if (this.generationInProgress) throw new Error('Stop generation before removing LoRA adapters.');
    await context.removeLoraAdapters();
  }

  async getLoadedLoraAdapters(): Promise<Array<{ path: string; scaled?: number }>> {
    if (!this.context) throw new Error('No GGUF model is loaded.');
    return this.context.getLoadedLoraAdapters();
  }

  async getMultimodalSupport(): Promise<MultimodalSupport> {
    if (!this.context) throw new Error('No GGUF model is loaded.');
    return this.context.getMultimodalSupport();
  }

  async isMultimodalEnabled(): Promise<boolean> {
    if (!this.context) throw new Error('No GGUF model is loaded.');
    return this.context.isMultimodalEnabled();
  }

  async initializeMultimodal(
    projectorUri: string,
    options: MultimodalInitOptions = {},
  ): Promise<boolean> {
    const context = this.context;
    if (!context) throw new Error('Load the base GGUF model before its multimodal projector.');
    if (this.generationInProgress) throw new Error('Stop generation before initializing multimodal support.');

    const projectorPath = toLocalFileUri(projectorUri);
    assertGgufPath(projectorPath);
    const imageMinTokens = options.imageMinTokens ?? 256;
    const imageMaxTokens = options.imageMaxTokens ?? 512;
    if (
      !Number.isInteger(imageMinTokens) || imageMinTokens < 1 ||
      !Number.isInteger(imageMaxTokens) || imageMaxTokens < imageMinTokens ||
      imageMaxTokens > 4096
    ) {
      throw new Error('Image token limits must be integers with 1 <= minimum <= maximum <= 4096.');
    }
    if (options.useGpu === true && !context.gpu) {
      throw new Error('Multimodal GPU offload was requested, but the loaded model has no active GPU backend.');
    }

    return context.initMultimodal({
      path: projectorPath,
      use_gpu: options.useGpu ?? false,
      image_min_tokens: imageMinTokens,
      image_max_tokens: imageMaxTokens,
    });
  }

  async releaseMultimodal(): Promise<void> {
    if (!this.context) throw new Error('No GGUF model is loaded.');
    if (this.generationInProgress) throw new Error('Stop generation before releasing multimodal resources.');
    await this.context.releaseMultimodal();
  }

  getModelChatCapabilities(): ModelChatCapabilities | null {
    if (!this.context) return null;
    const templates = this.context.model.chatTemplates;
    const jinja = templates.jinja;
    return {
      llamaChatTemplate: !!templates.llamaChat,
      jinjaDefaultTemplate: !!jinja?.default,
      jinjaToolUseTemplate: !!jinja?.toolUse,
      supportsToolCalls: !!(jinja?.toolUseCaps?.toolCalls || jinja?.defaultCaps?.toolCalls),
      supportsSystemRole: !!(jinja?.toolUseCaps?.systemRole || jinja?.defaultCaps?.systemRole),
      isRecurrent: !!this.context.model.is_recurrent,
      isHybrid: !!this.context.model.is_hybrid,
    };
  }

  getRuntimeDetails(): RuntimeDetails | null {
    if (!this.context) return null;
    return {
      modelDescription: this.context.model.desc,
      parameterCount: this.context.model.nParams,
      embeddingSize: this.context.model.nEmbd,
      modelSizeBytes: this.context.model.size,
      gpuActive: this.context.gpu,
      gpuDevices: this.context.devices ?? [],
      gpuFallbackReason: this.context.reasonNoGPU,
      androidLibrary: this.context.androidLib,
      systemInfo: this.context.systemInfo,
      chat: this.getModelChatCapabilities()!,
    };
  }

  async getAvailableBackendDevices(): Promise<NativeBackendDeviceInfo[]> {
    return getBackendDevicesInfo();
  }

  async benchmark(options: {
    promptTokens?: number;
    generationTokens?: number;
    parallel?: number;
    repetitions?: number;
  } = {}): Promise<BenchResult> {
    if (!this.context) throw new Error('Load a GGUF model before running a benchmark.');
    if (this.generationInProgress) throw new Error('Stop generation before benchmarking.');
    const pp = options.promptTokens ?? 128;
    const tg = options.generationTokens ?? 64;
    const pl = options.parallel ?? 1;
    const nr = options.repetitions ?? 1;
    for (const [label, value] of [
      ['promptTokens', pp],
      ['generationTokens', tg],
      ['parallel', pl],
      ['repetitions', nr],
    ] as const) {
      if (!Number.isInteger(value) || value < 1) {
        throw new Error(`${label} must be a positive integer.`);
      }
    }
    if (pl !== 1 || pp > 2048 || tg > 1024 || nr > 10) {
      throw new Error('Mobile benchmarks are limited to 1 sequence, 2048 prompt tokens, 1024 output tokens, and 10 repetitions.');
    }
    return this.context.bench(pp, tg, pl, nr);
  }

  async createEmbedding(text: string, params?: EmbeddingParams): Promise<NativeEmbeddingResult> {
    if (!this.context) throw new Error('Load an embedding-capable GGUF model first.');
    if (this.generationInProgress) throw new Error('Stop generation before running embeddings.');
    if (!text.trim()) throw new Error('Embedding input cannot be empty.');
    return this.context.embedding(text, params);
  }

  async rerankDocuments(
    query: string,
    documents: string[],
    params?: RerankParams,
  ): Promise<RerankResult[]> {
    if (!this.context) throw new Error('Load a reranking-capable GGUF model first.');
    if (this.generationInProgress) throw new Error('Stop generation before reranking documents.');
    if (!query.trim() || documents.length === 0) {
      throw new Error('A query and at least one document are required.');
    }
    if (documents.length > 128) throw new Error('Reranking is limited to 128 documents per request on mobile.');
    return this.context.rerank(query, documents, params);
  }

  async saveSession(filePath: string): Promise<number> {
    if (!this.context) throw new Error('Load a model before saving its inference session.');
    if (this.generationInProgress) throw new Error('Stop generation before saving a session.');
    return this.context.saveSession(toLocalFileUri(filePath));
  }

  async loadSession(filePath: string): Promise<NativeSessionLoadResult> {
    if (!this.context) throw new Error('Load a model before restoring an inference session.');
    if (this.generationInProgress) throw new Error('Stop generation before restoring a session.');
    return this.context.loadSession(toLocalFileUri(filePath));
  }

  async unloadModel(): Promise<void> {
    if (this.generationInProgress) await this.stopGeneration();
    await this.releaseContext();
    this.activeModelUri = null;
    this.loadedModelInfo = null;
    this.activeConfig = null;
    this.baseMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
    this.activeMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
    this.generationAllowed = true;
    this.state = 'idle';
    this.lastError = null;
  }

  private async releaseContext(): Promise<void> {
    this.loadedModelInfo = null;
    this.activeConfig = null;
    this.activeModelUri = null;
    if (!this.context) return;
    const oldContext = this.context;
    this.context = null;
    await oldContext.release();
  }
}
