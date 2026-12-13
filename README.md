# OfflineLLM

OfflineLLM is an Android-focused, on-device LLM runtime project. Its first code milestone is the **inference/core layer**, not a copied chat interface.

It uses the same native inference route used by PocketPal AI:

- **PocketPal AI** — upstream architectural reference for a mobile local-LLM application.
- **llama.rn 0.13.0** — React Native binding that exposes the native llama.cpp runtime.
- **llama.cpp** — C/C++ inference engine for GGUF models.
- **GGUF** — local model file format.

## What is in this branch

- `src/engine/LlamaEngine.ts` — loads/unloads a GGUF context, streams generated tokens, stops generation, clears conversation cache, and exposes native runtime telemetry.
- `src/models/LocalModelRegistry.ts` — validates a local GGUF by parsing its model metadata through llama.cpp and stores a persistent registry in AsyncStorage.
- `src/engine/types.ts` — typed chat messages, inference settings, path validation, and conservative defaults.
- `docs/ENGINE_ARCHITECTURE.md` — engine architecture and model import contract.
- `docs/ANDROID_ACCELERATION.md` — Android backend boundaries and Mali validation checklist.
- `docs/UPSTREAM_PINS.md` — pinned upstream runtime versions.
- `THIRD_PARTY_NOTICES.md` — upstream attribution and license links.

PocketPal's UI/screens are intentionally not copied. OfflineLLM owns its own application layer.

## Runtime versions

| Component | Pin |
|---|---|
| llama.rn | 0.13.0 |
| React Native | 0.87.1 |
| React | 19.2.3 |
| TypeScript | 5.9.3 |
| AsyncStorage | 2.2.0 |
| llama.cpp | b13151, commit `f7c9e791ea1695e3c3ae5912e387d707d37284d3` (vendored by the pinned llama.rn upstream) |

The llama.rn Android package uses React Native's New Architecture. A future Android app shell must enable it and follow the llama.rn Android installation instructions.

## Install the core dependencies

Requirements: Node.js 22.21+ and npm or Yarn.

```sh
npm install
npm run typecheck
```

Keep install lifecycle scripts enabled: llama.rn downloads its matching native Android artifacts during installation and validates the downloaded archives. Disabling dependency scripts can leave the native library unavailable.

## Use the engine

The model file must first be copied from the Android document picker into OfflineLLM's app-private files directory. Pass the resulting absolute path or `file://` URI, not a temporary `content://` URI.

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
  onProgress: (progress) => {
    // progress is between 0 and 1
  },
});

const result = await engine.generate(
  [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'Explain GGUF quantization.' },
  ],
  { maxTokens: 256, temperature: 0.7 },
  (token) => {
    // Append each token to the calling layer's message buffer.
  },
);

console.log(result.text);
console.log(engine.getRuntimeDetails());

await engine.unloadModel();
```

## Android acceleration policy

CPU inference is the baseline. GPU offload defaults to zero layers until a native backend is built and verified for the target device.

The upstream llama.rn Android documentation describes OpenCL on tested Qualcomm Adreno devices and experimental Hexagon HTP on selected Qualcomm platforms. Those are not Mali-G610 backends. Although upstream llama.cpp has a Vulkan backend, this repository does **not** yet contain a verified llama.rn Android Vulkan build for Mali. See [Android acceleration notes](docs/ANDROID_ACCELERATION.md).

## Current scope and honest status

This branch contains the engine dependency and TypeScript core modules. It does **not** yet contain a complete React Native Android project shell, model-picker UI, chat UI, generated APK, or device benchmark. No Android build or Infinix Note Edge runtime test is claimed yet.

See [engine architecture](docs/ENGINE_ARCHITECTURE.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
