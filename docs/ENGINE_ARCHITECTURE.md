# OfflineLLM engine architecture

OfflineLLM starts with the local inference/core layer. PocketPal AI's UI and product screens are not copied.

## Runtime path
```text
OfflineLLM host app (to be implemented)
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
- `LlamaEngine`: lifecycle, generation, benchmarks, embeddings, reranking, session snapshots, telemetry.
- `NativeDiagnostics`: native backend inventory and log subscriptions.
- `LocalModelRegistry`: persistent GGUF registry and scalar metadata.
- `ModelDownloader`: HTTPS downloads, progress, cancellation, and GGUF validation.
- `HuggingFaceCatalog`: optional public catalog search and GGUF file listing.
- `PromptTemplates`: Mustache prompt parameters and single-leading-system-message assembly.
- `VectorSearch`: cosine similarity and local vector ranking for basic retrieval.
- `KVCacheEstimate`: explicit-shape KV-cache estimates.

## Model import contract
The Android document-picker/host layer must copy selected documents into app-owned storage. Pass the resulting app-local path or file URI to the registry.

A raw Android `content://` URI is not a stable model path and is rejected.

## Tool calls
Tool calls are model output, not trusted actions. The host must allow-list the name, validate arguments, and obtain permission before invoking an external or state-changing action.

## Context and KV cache
Defaults are 2,048 context tokens, 256 batch tokens, CPU-only offload, and memory locking disabled. They are starting points, not benchmark claims. The KV estimator does not attempt to infer architecture dimensions automatically.

## Native dependency
llama.rn installs native artifacts through its package lifecycle script and verifies downloaded archives. Keep install scripts enabled during normal installation.

## Remaining work
A complete Android host project, document-picker wiring, app storage setup, native build, release APK, and device validation are still required.
