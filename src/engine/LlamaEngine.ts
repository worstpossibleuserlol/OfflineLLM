import {
  initLlama,
  loadLlamaModelInfo,
} from 'llama.rn';
import type {
  CompletionParams,
  LlamaContext,
} from 'llama.rn';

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

  getState(): EngineState {
    return this.state;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  getLoadedModelUri(): string | null {
    return this.activeModelUri;
  }

  async inspectModel(modelUri: string): Promise<ModelInfo> {
    const fileUri = toLocalFileUri(modelUri);
    assertGgufPath(fileUri);
    return loadLlamaModelInfo(fileUri);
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
        contextSize: options.contextSize ?? DEFAULT_ENGINE_CONFIG.contextSize,
        batchSize: options.batchSize ?? DEFAULT_ENGINE_CONFIG.batchSize,
        gpuLayers: options.gpuLayers ?? DEFAULT_ENGINE_CONFIG.gpuLayers,
        threads: options.threads,
        useMemoryLock:
          options.useMemoryLock ?? DEFAULT_ENGINE_CONFIG.useMemoryLock,
      };

      if (!Number.isInteger(config.contextSize) || config.contextSize < 256) {
        throw new Error('Context size must be an integer of at least 256 tokens.');
      }
      if (!Number.isInteger(config.batchSize) || config.batchSize < 32) {
        throw new Error('Batch size must be an integer of at least 32.');
      }
      if (!Number.isInteger(config.gpuLayers) || config.gpuLayers < 0) {
        throw new Error('GPU layer count must be a non-negative integer.');
      }

      this.context = await initLlama(
        {
          model: fileUri,
          n_ctx: config.contextSize,
          n_batch: config.batchSize,
          n_gpu_layers: config.gpuLayers,
          use_mlock: config.useMemoryLock,
          ...(config.threads ? { n_threads: config.threads } : {}),
        },
        (progress) => {
          options.onProgress?.(Math.max(0, Math.min(1, progress)));
        },
      );

      this.activeModelUri = fileUri;
      this.state = 'ready';
    } catch (error) {
      this.context = null;
      this.activeModelUri = null;
      this.state = 'error';
      this.lastError =
        error instanceof Error ? error.message : 'Unknown model loading error.';
      throw error;
    }
  }

  async generate(
    messages: ChatMessage[],
    options: GenerateOptions = {},
    onToken?: TokenCallback,
  ): Promise<GenerationResult> {
    const context = this.context;

    if (!context) {
      throw new Error('No GGUF model is loaded.');
    }
    if (this.generationInProgress) {
      throw new Error('A generation is already running.');
    }

    this.generationInProgress = true;
    this.state = 'generating';

    try {
      const params: CompletionParams = {
        messages: toLlamaMessages(messages),
        n_predict: options.maxTokens ?? 512,
        temperature: options.temperature ?? 0.7,
        top_p: options.topP ?? 0.9,
        top_k: options.topK ?? 40,
        penalty_repeat: options.repeatPenalty ?? 1.05,
      };

      const result = await context.completion(params, (event) => {
        if (event.token) {
          onToken?.(event.token);
        }
      });

      return {
        text: result.text,
        timings: result.timings,
      };
    } finally {
      this.generationInProgress = false;
      this.state = this.context ? 'ready' : 'idle';
    }
  }

  async stopGeneration(): Promise<void> {
    if (this.context && this.generationInProgress) {
      await this.context.stopCompletion();
    }
  }

  async clearConversationCache(): Promise<void> {
    if (!this.context) {
      throw new Error('No GGUF model is loaded.');
    }
    await this.context.clearCache(false);
  }

  getRuntimeDetails(): RuntimeDetails | null {
    if (!this.context) {
      return null;
    }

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
    };
  }

  async unloadModel(): Promise<void> {
    if (this.generationInProgress) {
      await this.stopGeneration();
    }
    await this.releaseContext();
    this.activeModelUri = null;
    this.state = 'idle';
    this.lastError = null;
  }

  private async releaseContext(): Promise<void> {
    if (!this.context) {
      return;
    }

    const oldContext = this.context;
    this.context = null;
    await oldContext.release();
  }
}
