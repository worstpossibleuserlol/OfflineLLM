# Android device tuning and inference settings

## Goals

OfflineLLM uses separate tuning profiles for **Mali**, **Adreno**, Xclipse, and unknown GPUs. The profile selects safe llama.cpp engine parameters; it does not claim a GPU backend exists just because Android reports a vendor string.

The Android host supplies hardware/resource facts. `DeviceTuningService` separately asks llama.rn for its compiled backend inventory and combines that inventory with saved preferences.

## GPU-family policy

| Device family | Eligible backend | Current policy |
|---|---|---|
| Qualcomm Adreno 700+ | OpenCL | Eligible only when llama.rn reports a matching Adreno OpenCL device |
| ARM Mali | Vulkan | Eligible only when a custom native build reports a matching Mali Vulkan device |
| Samsung Xclipse | Not enabled | CPU fallback until a tested native backend profile exists |
| Unknown GPU | Not enabled | CPU fallback |

Mali and Adreno are not interchangeable. A Mali device is never routed to Adreno OpenCL or Qualcomm Hexagon. The pinned llama.rn Android package does not ship a ready-made Mali Vulkan variant, so Mali currently uses its tuned CPU profile unless a custom Vulkan package is installed.

## Memory and overload protection

- Keep 768 MB reserved for Android and other applications by default. The setting is configurable from 256 to 4096 MB.
- Calculate usable memory as reported free RAM minus the configured reserve.
- Reduce context, batch, and micro-batch using the remaining usable memory.
- Block model loading after an Android low-memory callback, below 512 MB reported free RAM, or critical thermal status.
- Keep one parallel sequence on mobile.
- Keep GPU offload disabled by default.
- GPU offload requires explicit opt-in, a matching native backend, at least 3 GB reported free RAM by default, at least 1 GB remaining after the reserve, and a known thermal status of none/light.
- Cap requested GPU layers at 16 for Adreno and 8 for Mali in this initial mobile policy. These are ceilings, not a guarantee a model fits.
- Memory mapping stays enabled; memory locking stays disabled.
- F16 KV cache is the default; Q8_0 is an optional memory tradeoff.
- Automatic low-memory tensor buffers are enabled on constrained devices.

`assessModelFit()` estimates model-file size + K/V cache + compute reserve against available RAM after a safety reserve. `DeviceTuningService.createModelPreflight()` combines that estimate with the device tuning plan before native allocation. A `not-recommended` fit blocks the plan; a `tight` fit is a warning. It is a sizing hint only; mmap residency, model architecture, tensor placement, GPU allocation, driver behavior, and native work buffers can change peak memory.

## Performance and power modes

| Setting | Battery | Balanced | Performance |
|---|---:|---:|---:|
| Context ceiling | 2K | 4K | 8K |
| Batch ceiling | 64 | 128 | 256 |
| CPU thread ceiling | 2 | 4 | 6 |
| Parallel sequences | 1 | 1 | 1 |
| Default max output | 256 | 512 | 512 |

These values are ceilings, not measured throughput. RAM and thermal limits can reduce them further.

When Android power saver is enabled, or battery reaches 20% while not charging, the planner automatically selects Battery limits if `autoBatteryMode` is enabled.

Thermal status 2 or above lowers output length. Status 3 or above also lowers context, batch, micro-batch, and CPU thread limits. Critical thermal status (4+) blocks model loading and the runtime guard stops active generation.

## Advanced settings

`DeviceSettingsStore` persists performance mode, preferred context/batch/micro-batch, CPU threads, GPU opt-in/layers, flash attention, output cap, memory buffers, mmap/mlock, KV cache type, memory reserve, GPU free-memory threshold, thermal-signal requirement, and automatic Battery mode.

`GenerationSettingsStore` separately persists temperature, top-p, top-k, repetition penalty, stop sequences, thinking-mode request, and output-token preference. Normalization clamps invalid imported or manually entered values before they reach llama.cpp.

## Host integration contract

The Android host must provide:
1. GPU name, CPU core count, total and available RAM, and Android API level.
2. Thermal status through Android's thermal service.
3. Power saver, battery percentage, and charging state.
4. Low-memory / trim-memory callbacks.
5. A call to `DeviceTuningService.createPlan()` before model load.
6. Respect for `canLoadModel` and `loadBlockReason`; use `LlamaEngine.loadModelForDevice()`.
7. Live runtime reporting from `getRuntimeDetails()`. Display actual `gpuActive` and `gpuDevices`, never the requested backend alone.

The host must refresh the safety assessment when memory or thermal signals change, and remove Android event listeners when their owning component is destroyed.

## Current implementation boundary

The device-policy, preference-storage, model-fit, and validation-test code are in this repository. A complete Android host, native hardware/thermal/battery bridge, custom Mali Vulkan build, APK, and physical-device benchmark data are not included or claimed.
