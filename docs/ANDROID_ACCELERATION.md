# Android inference and acceleration

## Baseline

Use the llama.cpp CPU backend first. This establishes correctness independently of optional GPU drivers, vendor libraries, or device-specific delegate support.

## GPU / NPU status

Do not infer acceleration from the phone's GPU brand alone. The native library must actually be built with a compatible backend, the Android device must expose the required vendor library, and runtime telemetry must confirm that the backend was selected.

The current upstream `llama.rn` Android documentation describes OpenCL support for tested Qualcomm Adreno GPUs and experimental Hexagon HTP support on certain Qualcomm platforms. These are not a match for the Infinix Note Edge's Mali-G610 GPU.

Therefore:

- OfflineLLM defaults to `n_gpu_layers: 0`.
- Do not enable OpenCL or Hexagon on the Mali-G610.
- Vulkan is a possible llama.cpp backend in the upstream project, but this repository does not yet contain a verified llama.rn Android Vulkan build.
- Do not label Mali Vulkan acceleration as supported until a matching native build is produced and runtime tests confirm GPU offload.

## Mali-G610 validation checklist

1. Build the Android native runtime for `arm64-v8a`.
2. Confirm the APK loads on the target Android version.
3. Load a small, known-compatible GGUF model with CPU-only settings.
4. Record model load success, peak memory, prompt processing, decode speed, and thermal behavior.
5. Investigate a Vulkan-enabled native build as a separate backend task.
6. Confirm runtime backend/device details and compare output correctness before enabling it by default.

## Memory guidance

Model file size is not the same as peak runtime RAM. Weights, KV cache, compute buffers, context length, tokenizer, and Android process overhead all contribute. Start with a smaller context, test one model at a time, and allow explicit unloading to release the native context.
