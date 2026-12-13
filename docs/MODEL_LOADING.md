# Model loading, identity, and runtime controls

## Loaded-model announcement

After `LlamaEngine.loadModel()` or `LlamaEngine.loadModelForDevice()` succeeds, OfflineLLM builds a display-ready `LoadedModelInfo` summary and invokes the optional `onModelLoaded` callback.

Example:

```ts
await engine.loadModel({
  modelUri: model.uri,
  onModelLoaded: ({ model, message }) => {
    // Display in a toast, banner, model header, or status panel.
    showNotification(message);
    setCurrentModel(model);
  },
});

const currentModel = engine.getLoadedModelInfo();
const announcement = engine.getLoadedModelAnnouncement();
```

The message uses the GGUF metadata `general.name` when available, then the native model description, then the filename. It does not invent a model name. The engine also exposes:
- `getLoadedModelInfo()`: name, file, architecture, quantization, context metadata, parameter count, embedding size, model bytes, actual GPU status, chat-template capabilities, and active load settings.
- `getLoadedModelAnnouncement()`: ready-to-display loaded-model message.
- `getActiveEngineConfig()`: a copy of the effective context/batch/thread/GPU/cache settings.
- `getEngineStatus()`: loading/ready/generating state, loaded model name, output limit, and last error.

The current repository is an inference core and does not contain the Android screen layer. The host app must render the callback message in its UI.

## Metadata behavior

The model summary reads scalar GGUF metadata only. It avoids copying token arrays or nested metadata objects into UI state. Quantization is read from an explicit string metadata field when present, otherwise recognized from a quantization suffix in the model filename. Context length is shown only when the architecture-specific metadata value is available.

Parameter count comes from llama.rn's loaded model runtime. The compact label is a presentation helper, not a separate estimate.

## LoRA adapters

The engine exposes `applyLoraAdapters()`, `getLoadedLoraAdapters()`, and `removeLoraAdapters()`. Adapter paths must be local files copied into app-private storage first. Adapter scales are validated and limited to 16 adapters per request. Adapters cannot be changed while generation is running.

## Multimodal projector

For a compatible base model and projector GGUF, the engine exposes:
- `getMultimodalSupport()`: query whether the native runtime reports vision/audio support.
- `initializeMultimodal()`: attach the local projector GGUF to the loaded base model.
- `isMultimodalEnabled()`: check whether projector initialization succeeded.
- `releaseMultimodal()`: release projector resources.

Image token defaults are bounded to 256 minimum / 512 maximum. Projector GPU offload defaults to off and can be requested only when the loaded model has an active GPU backend. A projector file does not automatically make an unsupported base model multimodal; the host should check native support and handle initialization failure.

## Conversation cache

`clearConversationCache()` now fully clears cache data by default. Pass `false` only when the host explicitly wants the faster metadata-only clear. Full clearing is the safer default between unrelated conversations, especially for hybrid/recurrent model architectures.
