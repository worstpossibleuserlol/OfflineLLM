# OfflineLLM

OfflineLLM is an Android app for running GGUF language models locally with llama.cpp. It combines a React Native chat/model interface, PocketPal AI-inspired non-UI runtime architecture, a native Android hardware/security bridge, and optional internet-assisted search.

**No PocketPal screens or branding are copied.** OfflineLLM owns its application layer.

## Stack

| Layer | Technology |
|---|---|
| Mobile runtime | React Native 0.87.1 |
| Native inference bridge | llama.rn 0.13.0 |
| Inference engine | llama.cpp / ggml |
| Model format | GGUF |
| Native inference bridge | TurboModule + JSI (`llama.rn`) |
| Android integration | Kotlin native module + Android Keystore |
| Model storage | App-private Android storage |
| Local preferences | AsyncStorage |

## Core LLM capabilities

- Load and unload local GGUF models.
- Stream tokens, stop generation, and inspect completion status.
- Keep offline chat history with search, rename, delete, and password-encrypted backup import/export.
- Encrypt chat history at rest with an Android Keystore AES-256-GCM key; encrypt portable backups with PBKDF2-HMAC-SHA256 and AES-256-GCM.
- Optionally search the web over HTTPS when internet is available, show source links, and fall back to local-only inference when search fails.
- Use the Android app screens for Chat, Models, Benchmark, and Settings.
- Attach images and short videos to vision-capable local models through llama.rn multimodal message parts; attach supported text/source files as local text context.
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

See [Android app](docs/ANDROID_APP.md), [security and encrypted backups](docs/SECURITY_AND_BACKUPS.md), [optional web search](docs/WEB_SEARCH.md), [physical device benchmarks](docs/DEVICE_BENCHMARKS.md), [chat history and context budgeting](docs/CHAT_HISTORY.md), [model loading and runtime controls](docs/MODEL_LOADING.md), [LLM features](docs/LLM_FEATURES.md), [device tuning](docs/DEVICE_TUNING.md), [device optimization](docs/DEVICE_OPTIMIZATION.md), [Android acceleration](docs/ANDROID_ACCELERATION.md), and [generation settings](docs/GENERATION_SETTINGS.md).

## Install and validate the core

Requirements: Node.js 22.21+ and npm or Yarn.

```sh
npm install --legacy-peer-deps
npm run validate
```

Keep dependency lifecycle scripts enabled: llama.rn downloads its matching native artifacts during installation and verifies their SHA-256 hashes. Disabling dependency scripts can leave the native library unavailable.

The llama.rn Android package requires React Native's New Architecture. The Android app module enables it, registers the OfflineLLM Kotlin bridge, and targets arm64-v8a and x86_64. See [Android app build instructions](docs/ANDROID_APP.md).

## Native Android integration

The Kotlin bridge reads the real OpenGL GPU vendor/renderer, CPU count, memory, internal storage, Android API level, battery and charging state, power-saver state, thermal status, and low-memory state. GGUF import uses Android's system document picker and copies selected models into app-private storage.

The app runs device preflight before model loading and uses the actual llama.rn backend report to determine whether GPU acceleration is active. GPU names alone never enable offload.

## Current status

This branch includes the Android Chat/Models/Benchmark/Settings UI, native telemetry and document picker, Keystore-encrypted local chat storage, password-encrypted portable backups, optional web search, imported-model device benchmarks, model registry/downloader, prompt/retrieval helpers, context-window budgeting, and automated validation.

Custom Mali Vulkan native artifacts are not included. Physical-device benchmark results are not prefilled: import a model, open Benchmark, and run the test on the phone to record actual results. A CI APK is not considered available until the Android workflow successfully builds and uploads its artifact.

## License and upstream notices

Review [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and each upstream dependency's license before redistribution.
