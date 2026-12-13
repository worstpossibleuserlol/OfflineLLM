# OfflineLLM — integration core

This branch is the **backend/core integration stage** for a mobile offline-LLM project. It deliberately contains no app screens, navigation, styling, or Android native binaries yet.

Six upstream LLM projects contribute selected feature ideas and integration boundaries. The goal is to build a coherent core rather than blindly combine six unrelated app codebases with incompatible runtimes and model formats.

## Six upstreams

| Project | Integrated direction |
|---|---|
| [jegly/OfflineLLM](https://github.com/jegly/OfflineLLM) | Android offline-first operation, device-aware resource controls and local privacy |
| [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai) | Model management, assistant profiles, speech workflows, tool workflows and benchmark ideas |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | GGUF runtime target, quantized model support, embeddings and structured generation |
| [MLC LLM](https://github.com/mlc-ai/mlc-llm) | Compiled runtime packages and Android GPU backend extension point |
| [MNN / MNN-LLM](https://github.com/alibaba/MNN) | Lightweight mobile runtime and multimodal backend extension point |
| [LocalAI](https://github.com/mudler/LocalAI) | Optional OpenAI-compatible local-server connection |

See [upstream integration details](docs/UPSTREAM_INTEGRATIONS.md) for feature mapping, licenses, and what is currently implemented versus waiting on native runtime work.

## Core features in this branch

- **Backend registry:** explicit model-format and runtime compatibility for GGUF, MLC packages, MNN-converted models and API-served models. No silent backend fallback.
- **Model library:** register local GGUF, MLC and MNN assets; validate formats, app-private storage location and file sizes; optionally record SHA-256 and verify file integrity. Removing a record does not delete the model file unless explicitly requested.
- **LocalAI connector:** model listing and non-streaming chat completions, JSON/JSON-schema response options, and tool-call return support. Private/loopback HTTP is allowed; public endpoints require HTTPS and explicit opt-in.
- **Assistant profiles:** local storage adapter for reusable assistants with system prompts, preferred model URI, tool allow-lists and per-profile generation settings.
- **Safe tool calling:** tool allow-list, restricted JSON argument schema validation, and explicit host approval before a model-proposed tool runs.
- **Local RAG:** document chunking, pluggable on-device embeddings, persistent vector index, cosine retrieval and source-labelled context. Embeddings are pinned to an embedding-model key to prevent mixing incompatible vector spaces.
- **GGUF compatibility and fit estimation:** reads architecture metadata, estimates KV-cache size, and assesses model memory against an explicit reserve.
- **Mali / Adreno optimization:** prefers Mali Vulkan/OpenCL or Adreno OpenCL/Vulkan only when the installed runtime reports a matching device. GPU offload requires opt-in, known free memory and safe thermals; otherwise CPU is selected.
- **Offline voice adapter registry:** defines and validates local ASR/TTS providers, language support, memory requirements and offline-only restrictions. Actual speech engines must be supplied by native adapters.
- **Benchmark history analytics:** group measured runs by model, device and backend and compare median throughput without inventing missing measurements.

## Runtime status

This repository currently contains TypeScript core logic only. Native inference and speech adapters are not installed in this branch:

| Runtime | Current status |
|---|---|
| llama.cpp | Adapter required; GGUF runtime target |
| MLC LLM | Adapter and converted MLC model package required |
| MNN-LLM | Adapter and converted MNN model required |
| LocalAI | Optional external server; not an embedded/offline engine |
| ASR / TTS | Adapter contracts present; native speech engines not bundled |

The backend registry will not report a native runtime as available until its adapter is registered. A GPU name alone never enables acceleration.

## Validate

Requires Node.js 22+.

```sh
npm install
npm run validate
```

No Android APK, native inference, real-device GPU benchmark, bundled speech runtime, or UI is claimed in this core-only milestone.
