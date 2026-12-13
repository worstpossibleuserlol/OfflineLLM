# OfflineLLM engine architecture

OfflineLLM intentionally starts with the local inference/core layer. PocketPal AI's UI and product screens are not copied into this repository.

## Runtime path

```text
Android app layer (to be added separately)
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
GGUF model stored in app-private storage
```

PocketPal AI uses the same general native route: its React Native application calls `llama.rn`, which binds to llama.cpp. OfflineLLM reuses that maintained binding instead of maintaining a second JNI/C++ inference implementation.

## Current core modules

- `LlamaEngine`: model lifecycle, generation, token streaming, cancellation, cache reset, and runtime telemetry.
- `LocalModelRegistry`: persistent registry for GGUF files already copied into app-private storage.
- `engine/types.ts`: typed message/config/result contracts, path validation, and conservative defaults.

## Model import contract

The document-picker / UI layer is responsible for selecting a document and copying it into an app-owned directory. It must then pass the resulting absolute path or `file://` URI to `LocalModelRegistry.inspectAndRegister`.

A raw Android `content://` URI is rejected deliberately: a transient document-provider URI is not a reliable long-lived model path. Do not store a content URI as though it were a stable local file.

## Runtime defaults

The initial defaults are conservative: 2,048 context tokens, 256 batch tokens, CPU-only offload (0 GPU layers), and memory locking disabled. These are starting values, not a benchmark claim. Device-specific profiles must be based on real memory, thermal, and throughput tests.

## Native dependency behavior

`llama.rn` installs native artifacts using its package lifecycle script and verifies downloaded archives with SHA-256 according to its upstream installation documentation. Keep package lifecycle scripts enabled during normal installation. For source builds, follow the upstream Android instructions and set `rnllamaBuildFromSource=true` in `android/gradle.properties`.

## Important boundary

This commit supplies the inference/core modules and runtime dependency. It does not yet include a complete React Native Android shell, document-picker screen, or distributable APK. Those require Android project scaffolding and an actual Android build/device verification.
