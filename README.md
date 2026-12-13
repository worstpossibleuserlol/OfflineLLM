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
| Local preferences | AsyncStorage |

## Core LLM capabilities

- Load and unload local GGUF models.
- Stream tokens, stop generation, and inspect completion status.
- Keep offline chat history with search, rename, delete, and JSON backup import/export.
- Build context-safe prompts that trim older whole messages while preserving system instructions and the newest request.
- Read GGUF model metadata and model chat-template capabilities.
- Show a loaded-model announcement (for example, “LLM model loaded: Qwen3 0.6B Instruct”) with a structured model-information summary and active runtime settings.
- Apply/list/remove LoRA adapters and initialize supported vision/audio projector models.
- Tool-call proposals and JSON response formats, subject to model support.
- llama.cpp benchmarks, embeddings, reranking, and session snapshots.
- Local model registry, optional Hugging Face catalog lookup, and HTTPS downloads.
- Prompt templates, stop sequences, thinking-mode requests, and validated generation settings.
- Vector similarity utilities and approximate KV-cache/model-fit estimates.

## Device-aware optimization

OfflineLLM includes separate safety profiles for **Mali, Adreno, Xclipse, and unknown GPUs**:

- Adreno 700+ OpenCL is eligible only when the installed native runtime reports a matching Adreno OpenCL device.
- Mali Vulkan is eligible only when a custom native build reports a matching Mali Vulkan device.
- Mali devices without that custom package use a tuned CPU profile; they are never routed to Adreno OpenCL or Qualcomm Hexagon.
- GPU offload is disabled by default and requires explicit opt-in, matching backend inventory, known free RAM, and safe thermal status.
- Reserve 768 MB for Android and other applications by default; tune context/batch/micro-batch using remaining RAM.
- Keep one parallel sequence, and cap mobile GPU layers conservatively (16 Adreno / 8 Mali) until model-specific testing supports higher values.
- Android power saver or low battery can automatically switch to Battery limits.
- Thermal and low-memory signals reduce workload or block model loading / generation when pressure is severe.
- Model-fit advice estimates model file, KV-cache, and compute memory against a configurable safety reserve; `createModelPreflight()` can block a clearly over-budget model before native allocation.

See [chat history and context budgeting](docs/CHAT_HISTORY.md), [model loading and runtime controls](docs/MODEL_LOADING.md), [LLM features](docs/LLM_FEATURES.md), [device tuning](docs/DEVICE_TUNING.md), [device optimization](docs/DEVICE_OPTIMIZATION.md), [Android acceleration](docs/ANDROID_ACCELERATION.md), and [generation settings](docs/GENERATION_SETTINGS.md).

## Install and validate the core

Requirements: Node.js 22.21+ and npm or Yarn.

```sh
npm install --legacy-peer-deps
npm run validate
```

Keep dependency lifecycle scripts enabled: llama.rn downloads its matching native artifacts during installation and verifies their SHA-256 hashes. Disabling dependency scripts can leave the native library unavailable.

The llama.rn Android package requires React Native's New Architecture. A future Android host project must enable it and configure the native module according to upstream Android build instructions.

## Android host contract

The eventual Android host must provide GPU/CPU identifiers, CPU cores, total and available RAM, Android API level, battery saver state, battery percentage, charging state, thermal status, and low-memory callbacks.

The host must call `DeviceTuningService.createPlan()`, display the resulting device profile and warnings, respect `canLoadModel`, and load through `LlamaEngine.loadModelForDevice()`. After loading, display actual `getRuntimeDetails().gpuActive` and `gpuDevices`; never present a requested backend as proof of active acceleration.

The host should call `GenerationSettingsStore.get()` and `toGenerateOptions()` to apply saved generation preferences to chat requests.

## Current status

This branch contains a typed LLM core, native llama.rn integration, GGUF registry/downloader utilities, prompt and retrieval helpers, offline conversation history and backup, context-window budgeting, device-aware resource planning, persisted device/generation preferences, model-fit advice, and automated regression tests.

It does **not** yet include a complete Android application shell, native Android hardware/thermal/battery bridge, custom Mali Vulkan build, distributable APK, or Infinix Note Edge benchmark results. Those require native host integration and physical-device validation.

## License and upstream notices

Review [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and each upstream dependency's license before redistribution.
