# LLM feature notes

## Generation
The engine passes messages to llama.rn and supports sampling controls, stop strings, Jinja template variables, tool schemas, and JSON response formats when the loaded model/template supports them.

Generation results include text, exposed reasoning text, tool-call payloads, prompt/output token counts, native timing data, and interrupted/context-full/truncated flags. Generation length is clamped by the active device token limit.

Tool calls are proposals from the model, not trusted actions. The host must allow-list tool names, validate argument schemas, and obtain user approval where an action affects user data or an external service.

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

## Downloads and catalog
Hugging Face search is optional and online. Downloads use HTTPS, app-private storage, status and size checks, then ask llama.cpp to parse the GGUF header before returning a usable file.

This implementation does not yet provide background-resumable downloads, authenticated private-repository downloads, checksum verification, or a UI.

## KV memory estimate
The estimator calculates the dense-transformer K/V cache formula from explicit model dimensions. It does not infer dimensions from arbitrary metadata and can be inaccurate for hybrid/recurrent attention, sliding windows, cache sharing, quantized packing, and backend work buffers. Treat it as a sizing aid, not a safety guarantee.
