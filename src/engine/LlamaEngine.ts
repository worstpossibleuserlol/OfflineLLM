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
import {
  assertGgufPath,
  DEFAULT_ENGINE_CONFIG,
  toLocalFileUri,
  toLlamaMessages,
} from './types';
import type {
  ChatMessage,
  EngineConfig,
  EngineState,
  GenerateOptions,
  GenerationResult,
  LoadModelOptions,
  ModelChatCapabilities,
  RuntimeDetails,
  TokenCallback,
} from './types';

type ModelInfo = Awaited<ReturnType<typeof loadLlamaModelInfo>>;

export class LlamaEngine {
  private context: LlamaContext | null = null;
  private state: EngineState = 'idle';
  private activeModelUri: string | null = null;
  private lastError: string | null = null;
  private generationInProgress = false;
  private generationAllowed = true;
  private baseMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
  private activeMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;

  getState(): EngineState { return this.state; }
  getLastError(): string | null { return this.lastError; }
  getLoadedModelUri(): string | null { return this.activeModelUri; }

  async inspectModel(modelUri: string): Promise<ModelInfo> {
    const fileUri = toLocalFileUri(modelUri);
    assertGgufPath(fileUri);
    return loadLlamaModelInfo(fileUri);
  }

  /**
   * Loads using the bounded plan produced by buildDeviceTuningPlan().
   * This is an explicit convenience method; callers still supply device facts.
   */
  async loadModelForDevice(
    modelUri: string,
    plan: DeviceTuningPlan,
    onProgress?: (progress: number) => void,
  ): Promise<void> {
    await this.loadModel({ modelUri, ...plan.engine, onProgress });
  }

  async loadModel(options: LoadModelOptions): Promise<void> {
    const fileUri = toLocalFileUri(options.modelUri);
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
        ...options,
      };

      if (!Number.isInteger(config.contextSize) || config.contextSize < 256) {
        throw new Error('Context size must be an integer of at least 256 tokens.');
      }
      if (!Number.isInteger(config.batchSize) || config.batchSize < 32) {
        throw new Error('Batch size must be an integer of at least 32 tokens.');
      }
      if (!Number.isInteger(config.microBatchSize) ||
          config.microBatchSize < 16 ||
          config.microBatchSize > config.batchSize) {
        throw new Error('Micro-batch size must be at least 16 and no larger than batch size.');
      }
      if (!Number.isInteger(config.parallelSequences) || config.parallelSequences < 1 ||
          config.parallelSequences > 2) {
        throw new Error('Parallel sequences must be 1 or 2 on this mobile profile.');
      }
      if (!Number.isInteger(config.gpuLayers) || config.gpuLayers < 0) {
        throw new Error('GPU layer count must be a non-negative integer.');
      }
      if (config.threads !== undefined &&
          (!Number.isInteger(config.threads) || config.threads < 1)) {
        throw new Error('Thread count must be a positive integer.');
      }
      if (!Number.isInteger(config.maxOutputTokens) || config.maxOutputTokens < 1) {
        throw new Error('Maximum output tokens must be a positive integer.');
      }

      this.context = await initLlama({
        model: fileUri,
        n_ctx: config.contextSize,
        n_batch: config.batchSize,
        n_ubatch: config.microBatchSize,
        n_parallel: config.parallelSequences,
        n_gpu_layers: config.gpuLayers,
        use_mmap: config.useMmap,
        use_mlock: config.useMlock,
        no_extra_bufts: config.noExtraBufferTypes,
        cache_type_k: config.cacheTypeK,
        cache_type_v: config.cacheTypeV,
        ...(config.flashAttention ? { flash_attn_type: 'on' } : {}),
        ...(config.threads ? { n_threads: config.threads } : {}),
      }, (progress) => {
        options.onProgress?.(Math.max(0, Math.min(1, progress)));
      });

      this.activeModelUri = fileUri;
      this.baseMaxOutputTokens = config.maxOutputTokens;
      this.activeMaxOutputTokens = config.maxOutputTokens;
      this.generationAllowed = true;
      this.state = 'ready';
    } catch (error) {
      this.context = null;
      this.activeModelUri = null;
      this.state = 'error';
      this.lastError = error instanceof Error ? error.message : 'Unknown model loading error.';
      throw error;
    }
  }

  /**
   * Apply new Android thermal/memory signals from the host app. Critical
   * pressure blocks new generations and stops an active one; a recovery
   * snapshot restores the configured output limit.
   */
  async applyRuntimeSafetyAssessment(
    assessment: RuntimeSafetyAssessment,
  ): Promise<void> {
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

    this.generationInProgress = true;
    this.state = 'generating';
    try {
      const params: CompletionParams = {
        messages: toLlamaMessages(messages),
        n_predict: maxTokens,
        temperature: options.temperature ?? 0.7,
        top_p: options.topP ?? 0.9,
        top_k: options.topK ?? 40,
        penalty_repeat: options.repeatPenalty ?? 1.05,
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

  async stopGeneration(): Promise<void> {
    if (this.context && this.generationInProgress) await this.context.stopCompletion();
  }

  async clearConversationCache(): Promise<void> {
    if (!this.context) throw new Error('No GGUF model is loaded.');
    await this.context.clearCache(false);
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
    return this.context.bench(pp, tg, pl, nr);
  }

  async createEmbedding(text: string, params?: EmbeddingParams): Promise<NativeEmbeddingResult> {
    if (!this.context) throw new Error('Load an embedding-capable GGUF model first.');
    if (!text.trim()) throw new Error('Embedding input cannot be empty.');
    return this.context.embedding(text, params);
  }

  async rerankDocuments(
    query: string,
    documents: string[],
    params?: RerankParams,
  ): Promise<RerankResult[]> {
    if (!this.context) throw new Error('Load a reranking-capable GGUF model first.');
    if (!query.trim() || documents.length === 0) {
      throw new Error('A query and at least one document are required.');
    }
    return this.context.rerank(query, documents, params);
  }

  async saveSession(filePath: string): Promise<number> {
    if (!this.context) throw new Error('Load a model before saving its inference session.');
    return this.context.saveSession(toLocalFileUri(filePath));
  }

  async loadSession(filePath: string): Promise<NativeSessionLoadResult> {
    if (!this.context) throw new Error('Load a model before restoring an inference session.');
    return this.context.loadSession(toLocalFileUri(filePath));
  }

  async unloadModel(): Promise<void> {
    if (this.generationInProgress) await this.stopGeneration();
    await this.releaseContext();
    this.activeModelUri = null;
    this.baseMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
    this.activeMaxOutputTokens = DEFAULT_ENGINE_CONFIG.maxOutputTokens;
    this.generationAllowed = true;
    this.state = 'idle';
    this.lastError = null;
  }

  private async releaseContext(): Promise<void> {
    if (!this.context) return;
    const oldContext = this.context;
    this.context = null;
    await oldContext.release();
  }
}
