# Upstream LLM integrations

This branch uses six upstream projects as feature sources. It does **not** import all six application repositories or combine their native runtimes into one binary. They use different Android build systems, model formats and inference engines. The integration is split into reusable TypeScript services and explicit native-backend boundaries.

## Six upstream sources

| Upstream | License checked | Useful feature set | Integration state |
|---|---|---|---|
| [jegly/OfflineLLM](https://github.com/jegly/OfflineLLM) | Apache-2.0 | Android-first offline GGUF use, runtime controls, device-aware operation, privacy and local security | Device optimization and offline-first core patterns are represented. Native Android security remains a future platform task in this UI-free core. |
| [a-ghorbani/pocketpal-ai](https://github.com/a-ghorbani/pocketpal-ai) | MIT | Assistant profiles, model downloads, benchmarks, tool/agent workflows, voice and speech modules | Added reusable assistant profiles, local model library, tool registry, offline voice adapter contracts and benchmark analytics. Background Android downloads and native ASR/TTS need platform adapters. |
| [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | MIT | GGUF inference, quantized models, CPU/GPU backends, embeddings, reranking, structured generation and multimodal support | Added the GGUF metadata/fit layer and a runtime integration boundary. The native llama.cpp adapter is not included in this core-only branch. |
| [mlc-ai/mlc-llm](https://github.com/mlc-ai/mlc-llm) | Apache-2.0 | Compiled model deployment, ML compilation and mobile GPU execution, including Android OpenCL paths for Adreno and Mali in supported builds | Added explicit backend/model-format compatibility and MLC model-library records. MLC native binaries, model conversion and Android adapter are not installed. |
| [alibaba/MNN](https://github.com/alibaba/MNN) | Apache-2.0 | Lightweight mobile inference, multiple device backends, and local text/vision/audio workflows | Added explicit backend/model-format compatibility and MNN asset-library records. MNN libraries, conversion pipeline and Android adapter are not bundled. |
| [mudler/LocalAI](https://github.com/mudler/LocalAI) | MIT | OpenAI-compatible APIs, multiple model backends, embeddings, reranking, agents and tool-connected workflows | Added an optional OpenAI-compatible client. It connects only to an explicitly configured endpoint; LocalAI server is not embedded. |

## Implemented feature layers

- `ModelLibrary`: stores local GGUF, MLC and MNN model assets through injected storage/file adapters. It validates model formats, requires the file adapter to confirm app-private storage, records file size and optional SHA-256, verifies integrity, and makes physical file deletion opt-in.
- `AssistantProfileStore`: local assistant profiles with system prompts, optional model URI, allowed tool IDs and generation settings.
- `SafeToolRegistry`: tool names are allow-listed, arguments are validated against a restricted JSON-object schema, and execution requires explicit host approval by default.
- `KnowledgeBaseStore`: chunks imported text, accepts embeddings from the active local model, persists local vectors, ranks retrieval with cosine similarity, and formats source-labelled context. Retrieved material is marked untrusted so embedded instructions are not treated as system instructions. Set a stable embedding-model key when creating the store; indexes from different embedding models must not be mixed.
- `RuntimeBackendRegistry`: describes GGUF, MLC package, MNN model and API model compatibility. It never silently routes a model into a different engine.
- `LocalAIClient`: supports model listing and non-streaming chat completions, including structured output and tool definitions. HTTP is restricted to loopback/private LAN; public endpoints require HTTPS and explicit remote-access opt-in. API keys are supplied to the client instance and are not persisted by this module.
- `DeviceOptimizer`: chooses GPU backend order by GPU family but enables offload only when a matching device is present in the native backend inventory, free memory is known, thermals are safe, and the caller opts in.
- `GGUFCompatibility`: extracts common architecture metadata, estimates KV-cache memory when the required fields are available, and compares the estimate with an explicit memory reserve.
- `VoiceRuntimeRegistry`: native ASR/TTS adapters advertise supported locales, offline capability and minimum memory. The registry refuses network-backed speech engines in offline-only mode and requires local-file audio URIs. No speech engine binary is bundled yet.
- `summarizeBenchmarkHistory`: groups measured results by model, device and backend and reports medians. Invalid or missing measurements are ignored.

## Runtime compatibility boundary

| Runtime | State | Model format | Notes |
|---|---|---|---|
| llama.cpp | Native adapter required | GGUF | Target local inference runtime. |
| MLC LLM | Native adapter required | Compiled MLC package | Not GGUF-compatible without a separate conversion/build pipeline. |
| MNN-LLM | Native adapter required | MNN-converted model | Separate native runtime and conversion artifacts required. |
| LocalAI | External service | Server model ID | Optional network call to a user-managed server, not offline local inference. |
| ASR/TTS | Native adapter required | Local audio | Contracts are present; speech recognition/synthesis binaries are not bundled. |

Mali and Adreno GPU support is never inferred from a GPU name alone. A backend may only be selected when its native adapter is installed and reports the matching device. The plan falls back to CPU when that evidence is missing.

## UI and native runtime scope

No screens, navigation, styling, Android app shell or native inference/speech binaries were added. This is intentionally the core milestone before the UI milestone. MLC and MNN require native integration work and actual-device verification before they can be marked available.

## Validation

```sh
npm install
npm run validate
```

The tests cover model file registration/integrity, offline speech adapter selection, backend selection, endpoint privacy policy, assistant profile persistence, tool approval/schema checks, local RAG indexing and retrieval, GPU backend selection, GGUF fit estimates, and benchmark aggregation. No Android build or physical Mali/Adreno benchmark is claimed by this core change.
