# Physical Android device benchmarks

## Automatic imported-model selection

The benchmark runner searches the local GGUF registry. If the currently loaded model is also present in the registry, it uses that model. Otherwise it selects the newest imported model by its import timestamp and loads it through the normal device preflight path.

The benchmark does not download a model or call a remote inference service.

## Test profile

The current mobile profile uses llama.cpp's native benchmark with:

- 128 prompt-processing tokens.
- 64 generation tokens.
- One parallel sequence.
- Three native repetitions.

The native result is stored with prompt-processing speed (tokens/second), generation speed (tokens/second), model identity and file size, backend/device information, and Android readings captured before and after the run. Up to 30 records are kept locally.

## Safety

The runner checks available RAM, low-memory status, and thermal status before beginning. It refuses to start when the runtime safety assessment blocks inference. When the chosen model is not already loaded, the normal model-fit and device tuning preflight must approve it before native allocation.

Benchmarking creates load and heat. Stop other heavy workloads and let the phone return to a normal thermal state before comparing runs. Results should be compared only with matching model quantization, context settings, backend, and similar thermal/power conditions.

## What counts as a measured result

The app does not include fabricated or guessed benchmark numbers. The Benchmark screen stays empty until the native benchmark is actually executed on the physical device or emulator. The repository/CI environment cannot produce results for a user's phone.

The first run is a functional performance sample, not a standardized cross-device ranking. Repeat later under the same conditions to check consistency.
