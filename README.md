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

## Android device-aware optimization

OfflineLLM now includes a device-tuning service for **Mali, Adreno, and other Android GPU families**:

- Detect GPU family from host hardware facts and cross-check the native backend list returned by llama.rn.
- Adreno acceleration is considered only when a compatible OpenCL backend is actually reported; the upstream Android documentation currently tests Adreno 700+.
- Mali acceleration is considered only when a Vulkan backend is actually reported by the native runtime. The pinned llama.rn Android package does not provide a ready-made Mali Vulkan path, so current Mali devices fall back to tuned CPU settings unless a custom native build adds Vulkan.
- Limit context, batch, micro-batch, CPU threads, output length, and parallel sequences according to available memory and the selected Battery/Balanced/Performance mode.
- Keep GPU offload disabled by default; unknown memory headroom or elevated thermal status blocks GPU opt-in.
- Use Android thermal and memory signals to reduce output limits or pause generation under severe pressure.
- Persist device and inference preferences in AsyncStorage.

The device-tuning code does not claim to read Android sensors by itself. The eventual Android host must provide RAM, CPU/GPU identifiers, thermal status, and low-memory callbacks.

See [device tuning and settings](docs/DEVICE_TUNING.md) and [Android acceleration support](docs/ANDROID_ACCELERATION.md).

## Install and validate the core

Requirements: Node.js 22.21+ and npm or Yarn.

```sh
npm install --legacy-peer-deps
npm run typecheck
```

The legacy peer flag is used because the Android-only app does not install the optional React Native Windows peer declared by the file-system package.

Keep install lifecycle scripts enabled: llama.rn downloads its matching native artifacts during installation and verifies their SHA-256 hashes. Disabling dependency scripts can leave the native library unavailable.

The llama.rn Android package requires React Native's New Architecture. A future Android host project must enable it and configure the native module according to upstream Android build instructions.

## Load a model with device-aware settings

The document-picker or download layer must copy a GGUF into app-private storage first. Do not persist a temporary Android `content://` URI.

```ts
import {
  DeviceTuningService,
  LlamaEngine,
  LocalModelRegistry,
} from './src';

const registry = new LocalModelRegistry();
const model = await registry.inspectAndRegister(localModelUri, 'Local model');

const tuning = new DeviceTuningService();
const plan = await tuning.createPlan({
  manufacturer: deviceManufacturer,
  model: deviceModel,
  gpuName: gpuName,
  cpuCores,
  totalMemoryMB,
  availableMemoryMB,
  androidApiLevel,
  thermalStatus,
});

console.log(plan.gpuFamily, plan.selectedBackend, plan.warnings);

const engine = new LlamaEngine();
await engine.loadModelForDevice(model.uri, plan);

const result = await engine.generate(
  [{ role: 'user', content: 'Explain GGUF quantization.' }],
  { maxTokens: 256 },
  (token) => appendToken(token),
);

console.log(result.text, result.timings);
await engine.unloadModel();
```

To change saved settings, use `DeviceTuningService.updateSettings()` or `setPerformanceMode('battery' | 'balanced' | 'performance')`. Defaults keep GPU offload disabled, context at 2K, batch at 128, one parallel sequence, memory mapping enabled, and memory locking disabled.

When Android reports a thermal or memory change, pass a fresh assessment to `engine.applyRuntimeSafetyAssessment(assessRuntimeSafety(snapshot))`. Severe pressure blocks new generations and stops an active generation.

## Optional online model discovery

The Hugging Face catalog module performs public API requests only when the host calls it. Inference remains local; catalog search is not required to load or run an already-imported GGUF model.

## Current status

This branch contains a typed LLM core and reusable device-tuning services. It does **not** yet include a complete Android application shell, a native Android hardware/thermal bridge, a distributable APK, or Infinix Note Edge benchmark results. Those require an Android build and device validation.

See [engine architecture](docs/ENGINE_ARCHITECTURE.md), [LLM feature notes](docs/LLM_FEATURES.md), [device tuning](docs/DEVICE_TUNING.md), and [upstream fork research](docs/UPSTREAM_FORKS.md).
