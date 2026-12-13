# Android inference and acceleration

## Backend truth, not GPU-name guessing

OfflineLLM first classifies the GPU, then checks the native backend inventory returned by llama.rn. Vendor names alone never enable acceleration.

### Qualcomm Adreno

The current llama.rn Android package documents tested OpenCL support on compatible Qualcomm Adreno 700+ devices. OfflineLLM requires:
- Adreno 700+ identification;
- a matching Adreno OpenCL device reported by the installed native runtime;
- explicit GPU-offload opt-in;
- at least 3 GB free RAM by default and at least 1 GB remaining after the Android memory reserve;
- a known thermal status of none/light by default.

After model loading, `getRuntimeDetails()` exposes actual `gpuActive`, `gpuDevices`, and `gpuFallbackReason`. These runtime fields are the source of truth.

### ARM Mali

OfflineLLM recognizes Mali GPUs, including Mali-G-series devices, and applies the Mali CPU safety profile by default. The pinned llama.rn Android package does not include a ready-made Mali Vulkan build.

Mali Vulkan becomes eligible only when a custom native package reports a matching Mali Vulkan device and all memory, thermal, and opt-in checks pass. A JavaScript preference cannot install a missing Vulkan library or driver.

### Other GPUs

Samsung Xclipse and unknown GPU families use the CPU fallback until a backend has a separately tested native build and device profile.

## Anti-overload defaults

- GPU offload is disabled by default.
- Unknown free RAM or unknown thermal state blocks GPU acceleration by default.
- Reserve 768 MB for Android and other applications by default.
- Block model load following a low-memory callback, below 512 MB free RAM, or at critical thermal status.
- Keep one parallel sequence.
- Switch automatically to Battery limits during Android power saver or at 20% battery when not charging (configurable).
- Reduce output from thermal status 2; further reduce context, batch, micro-batch, and threads at status 3.
- Stop active generation and block model loading at critical thermal status.
- Keep mmap on, mlock off, and F16 KV cache by default; Q8_0 is an optional memory tradeoff.
- Start with mobile policy GPU layer ceilings of 16 for Adreno and 8 for Mali. Actual safe layers depend on the model and device.

## Mali Vulkan native work still required

A dedicated llama.rn fork/build must add and package llama.cpp's Vulkan backend for Android `arm64-v8a`, preserve the matching llama.cpp revision, package the required native libraries, report Vulkan devices through the backend inventory, and pass native model-load/inference/memory/thermal tests.

Do not claim Mali Vulkan support until that native artifact exists and runtime diagnostics show the GPU is actually active.

## Validation checklist

1. Build and test CPU baseline on ARM64.
2. Confirm backend inventory on a physical Adreno device.
3. Confirm actual OpenCL activation after context creation, not just a planned OpenCL backend.
4. Build a separate Vulkan-enabled llama.rn variant for a physical Mali device.
5. Confirm runtime reports Mali/Vulkan and actual GPU use.
6. Record load time, peak app RAM, prompt tokens/s, generation tokens/s, thermal state, battery/power state, and output correctness.
7. Repeat across multiple models, quantizations, context sizes, and batch sizes before changing defaults.

No Mali Vulkan native build, APK, or physical-device benchmark is included in this repository yet.
