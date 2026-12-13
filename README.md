# OfflineLLM

OfflineLLM is an Android-focused, on-device LLM runtime project. It uses PocketPal AI's non-UI architecture patterns, the `llama.rn` native binding, and llama.cpp for local GGUF inference.

**No PocketPal screens or branding are copied.** OfflineLLM owns its application layer.

## Stack

| Layer | Technology |
|---|---|
| Mobile runtime | React Native 0.87.1 |
| Native inference bridge | llama.rn 0.13.0 |
| Inference engine | llama.cpp / ggml |
| Model format | GGUF |
| Native bridge | TurboModule + JSI |
| Model storage | App-private Android storage |
| Local metadata | AsyncStorage |
| Optional prompt variables | Mustache |

## Engine and LLM features

- Load and unload local GGUF models.
- Stream tokens and stop generation.
- Read model metadata through llama.cpp.
- Detect chat-template capabilities and Jinja tool support.
- Expose generation timings, token counts, stop state, and truncation.
- Tool-call and JSON-schema generation options; tool calls are returned for host-side approval and execution.
- llama.cpp benchmarking via `LlamaContext.bench`.
- Embeddings and reranking for models that implement those tasks.
- Native backend device discovery and native log subscriptions.
- Save and restore llama.cpp inference session snapshots.
- Persistent model registry with scalar GGUF metadata.
- Optional Hugging Face GGUF model discovery and file listing.
- HTTPS GGUF downloads to app-private storage with progress and native model validation.
- Mustache system-prompt templates with optional parameter schemas.
- Vector similarity ranking utilities for lightweight RAG.
- KV-cache memory estimation helpers.

## Install and validate the core

Requirements: Node.js 22.21+ and npm or Yarn.

```sh
npm install
npm run typecheck
```

Keep install lifecycle scripts enabled: llama.rn downloads its matching native artifacts during installation and verifies their SHA-256 hashes. Disabling dependency scripts can leave the native library unavailable.

The llama.rn Android package requires React Native's New Architecture. A future Android host project must enable it and configure the native module according to the upstream Android build instructions.

## Use the engine

Copy a GGUF file into OfflineLLM's app-private storage first. Do not persist a temporary Android `content://` URI.

```ts
import { LlamaEngine, LocalModelRegistry } from './src';

const registry = new LocalModelRegistry();
const model = await registry.inspectAndRegister(
  'file:///data/user/0/<application-id>/files/models/model.gguf',
  'Local model',
);

const engine = new LlamaEngine();
await engine.loadModel({
  modelUri: model.uri,
  contextSize: 2048,
  batchSize: 256,
  gpuLayers: 0,
});

const result = await engine.generate(
  [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'Explain GGUF quantization.' },
  ],
  { maxTokens: 256, temperature: 0.7 },
  (token) => {
    // Append each streamed token in the host application.
  },
);

console.log(result.text);
console.log(result.timings, result.inputTokens, result.outputTokens);
await engine.unloadModel();
```

## Optional online model discovery

The Hugging Face catalog module performs public API requests only when the host calls it. Inference remains local; catalog search is not required to load or run an already-imported GGUF model.

## Android acceleration policy

CPU inference is the correctness baseline. GPU offload defaults to zero layers. The upstream llama.rn Android documentation describes tested OpenCL devices primarily in the Qualcomm Adreno family and experimental Qualcomm Hexagon HTP. Those are not Mali-G610 backends.

Although llama.cpp has a Vulkan backend, this repository does **not** yet contain a verified llama.rn Android Vulkan build for Mali. See [Android acceleration notes](docs/ANDROID_ACCELERATION.md).

## Current status

This branch contains a typed LLM core and supporting services. It does **not** yet include a complete Android application shell, native Android document-picker integration, a distributable APK, or an Infinix Note Edge benchmark. Those require an Android build and device validation.

See [engine architecture](docs/ENGINE_ARCHITECTURE.md), [LLM feature notes](docs/LLM_FEATURES.md), and [upstream fork research](docs/UPSTREAM_FORKS.md).
