# LLM feature notes

## Model loading and identity

`LlamaEngine.loadModel()` and `loadModelForDevice()` now produce a `LoadedModelInfo` summary after native initialization. The optional `onModelLoaded` callback receives a message such as **“LLM model loaded: Qwen3 0.6B Instruct”** and structured model details. The GGUF `general.name` is preferred; the native description and filename are fallbacks.

The structured summary includes architecture, recognized quantization, context metadata, parameter count, embedding size, model file size, actual GPU activation/devices, chat-template capabilities, and the effective load settings. `getEngineStatus()` exposes state and the active model name. The Android app displays the loaded model identity, effective runtime configuration, and actual GPU activation.

See [model loading and runtime controls](MODEL_LOADING.md).

## Offline chat history and context budgeting

The Chat module includes a local ConversationStore with conversation CRUD, search, model tags, serialized writes, and encrypted backup import/export. Chat records are encrypted with Android Keystore before being persisted in AsyncStorage. Portable backups are encrypted with PBKDF2-HMAC-SHA256 and AES-256-GCM before the Android document picker writes them. The password is never stored. There is no plain-JSON backup file flow.

For long chats, LlamaEngine.generateWithContextBudget() reserves space for output and a safety margin, preserves system messages, and keeps the newest contiguous history that fits. It trims only whole older messages. An oversized system prompt or newest message blocks generation instead of silently discarding the user's latest request. The default token estimate is heuristic; supply a native tokenizer estimate when available.

See [chat history and context budgeting](CHAT_HISTORY.md).

## Generation

The engine passes messages to llama.rn and supports sampling controls, stop strings, Jinja template variables, tool schemas, and JSON response formats when the loaded model/template supports them.

Generation results include text, exposed reasoning text, tool-call payloads, prompt/output token counts, native timing data, and interrupted/context-full/truncated flags. Generation length is clamped by the active device token limit.

Tool calls are proposals from the model, not trusted actions. The host must allow-list tool names, validate argument schemas, and obtain user approval where an action affects user data or an external service.

## Adapters and multimodal models

The engine can apply, list, and remove native LoRA adapters. Adapter files must be local, and adapter changes are blocked during active generation.

The engine can query a model's native vision/audio support and initialize/release a compatible multimodal projector GGUF. Projector GPU offload defaults to off. A projector does not make an incompatible base model multimodal.

## Device-aware settings

`DeviceTuningService` combines host-provided CPU/GPU/RAM/thermal facts with llama.rn's backend inventory and saved preferences. See [DEVICE_TUNING.md](DEVICE_TUNING.md).

The settings are safe starting points, not benchmark results. GPU is opt-in and requires a detected matching backend. Mali devices use CPU tuning unless a custom Vulkan native build reports a compatible device. Adreno OpenCL is limited to compatible, runtime-reported devices.

## Model capabilities

Inspect `LlamaEngine.getModelChatCapabilities()` after loading a model. Jinja tool support and system-role support are model/template properties; do not assume all GGUF models provide them.

## Embeddings, reranking, and retrieval

Embedding and reranking require compatible model architectures. A normal text-generation model may reject these operations.

`VectorSearch` ranks precomputed embeddings using cosine similarity. It is a small in-memory helper, not a persistent vector database or complete document-ingestion/RAG pipeline.

## Benchmarking

`LlamaEngine.benchmark` calls llama.rn's native benchmark API. Label results with model hash, quantization, context/batch settings, backend, device model, Android version, and thermal/power conditions. Compare repeated runs.

## Android app and native integration

The app includes Chat, Models, Benchmark, and Settings screens. The Kotlin bridge reads GPU renderer strings through a temporary EGL context, CPU/RAM/storage/battery/thermal state, and uses Android document pickers for app-private GGUF import and encrypted backup files. See [ANDROID_APP.md](ANDROID_APP.md).

## Optional web search

Web search is opt-in. HTTPS search results are shown with source links and injected as untrusted context. On timeout, provider failure, or empty results, the app continues with the local model without web context. See [WEB_SEARCH.md](WEB_SEARCH.md).

## Downloads and catalog

Hugging Face search is optional and online. Downloads use HTTPS, app-private storage, status and size checks, then ask llama.cpp to parse the GGUF header before returning a usable file.

The Android app includes model import/load screens. Background-resumable downloads and authenticated private-repository downloads are not included.

## KV memory estimate

The estimator calculates the dense-transformer K/V cache formula from explicit model dimensions. It does not infer dimensions from arbitrary metadata and can be inaccurate for hybrid/recurrent attention, sliding windows, cache sharing, quantized packing, and backend work buffers. Treat it as a sizing aid, not a safety guarantee.
