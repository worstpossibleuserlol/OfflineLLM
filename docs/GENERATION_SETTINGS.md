# Generation settings

OfflineLLM stores user-facing sampling settings independently from device-performance settings.

| Setting | Default | Accepted range |
|---|---:|---:|
| Maximum output | 512 | 16–4096 |
| Temperature | 0.7 | 0–2 |
| Top-P | 0.9 | 0.01–1 |
| Top-K | 40 | 0–200 |
| Repetition penalty | 1.05 | 0.8–2 |
| Stop sequences | None | Up to 8, max 128 characters each |
| Thinking mode | Off | On / Off |

Use `GenerationSettingsStore.get()` to read saved values, `.update()` to persist changes, and `.reset()` to restore defaults. Use `toGenerateOptions()` to translate the stored preferences into options for `LlamaEngine.generate()`.

Values are normalized before being sent to the engine and validated again at the native boundary. Thinking mode is only a request; the loaded model and chat template must support the behavior.
