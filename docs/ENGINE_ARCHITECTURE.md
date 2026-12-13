# OfflineLLM engine architecture

OfflineLLM starts with the local inference/core layer. PocketPal AI's UI and product screens are not copied.

## Runtime path
```text
OfflineLLM Android host (to be implemented)
        |
        +--> DeviceTuningService <--- Android hardware / memory / thermal bridge
        |
        +--> Model registry / downloader / prompt utilities
        |
        v
src/engine/LlamaEngine.ts
        |
        v
llama.rn 0.13.0 (React Native TurboModule + JSI bridge)
        |
        v
llama.cpp / ggml native runtime
        |
        v
GGUF file in app-private storage
```

PocketPal uses the same general native route: its React Native app calls llama.rn, which binds to llama.cpp. OfflineLLM reuses that maintained binding instead of maintaining a duplicate JNI/C++ inference engine.

## Core modules
- `LlamaEngine`: lifecycle, generation, benchmarks, embeddings, reranking, session snapshots, telemetry and runtime safety limits.
- `NativeDiagnostics`: native backend inventory and log subscriptions.
- `DeviceTuningService`: saved performance settings plus hardware/backend-aware engine configuration.
- `RuntimeSafety`: thermal/memory assessments that bound output and stop generation under critical pressure.
- `LocalModelRegistry`: persistent GGUF registry and scalar metadata.
- `ModelDownloader`: HTTPS downloads, progress, cancellation and GGUF validation.
- `HuggingFaceCatalog`: optional public catalog search and GGUF file listing.
- `PromptTemplates`: Mustache prompt parameters and single-leading-system-message assembly.
- `VectorSearch`: cosine similarity and local vector ranking for basic retrieval.
- `KVCacheEstimate`: explicit-shape KV-cache estimates.
- `DeviceSettingsStore`: persisted Battery/Balanced/Performance and inference preferences.

## Model import contract
The Android document-picker/host layer must copy selected documents into app-owned storage. Pass the resulting app-local path or file URI to the registry.

A raw Android `content://` URI is not a stable model path and is rejected.

## Device facts and backend policy
The native Android host must provide GPU/CPU identity, CPU core count, total/available memory, Android API level, and thermal status. The tuning service separately queries llama.rn's actual backend inventory. Vendor names alone never enable GPU offload.

Adreno OpenCL is considered only when a compatible Adreno OpenCL device is reported. Mali Vulkan is considered only when a custom native build reports a Mali Vulkan device; the pinned llama.rn Android package does not ship a ready-made Mali Vulkan variant.

## Tool calls
Tool calls are model output, not trusted actions. The host must allow-list the name, validate arguments, and obtain permission before invoking an external or state-changing action.

## Remaining work
A complete React Native Android host project, native hardware/thermal bridge, document-picker wiring, app storage setup, native builds, release APK, and device validation are still required.
