# Android device tuning and inference settings

## Purpose

Different mobile SoCs expose different llama.cpp backends and have different memory/thermal limits. OfflineLLM separates **GPU identity**, **backend availability**, and **runtime resource headroom**. A GPU brand string alone never enables offload.

## Detection and safe backend policy

The host provides device facts (manufacturer, model, GPU name, CPU cores, total/available RAM, Android API level and thermal status). `DeviceTuningService` obtains the actual compiled backend inventory from `llama.rn.getBackendDevicesInfo()` and combines it with saved settings.

| GPU family | Eligible backend | Policy |
|---|---|---|
| Qualcomm Adreno 700+ | OpenCL | Eligible only when llama.rn reports the matching Adreno OpenCL device |
| ARM Mali | Vulkan | Eligible only when a custom native build reports the matching Mali Vulkan device |
| Samsung Xclipse | Not configured | CPU fallback until an explicitly tested backend profile exists |
| Unknown GPU | Not configured | CPU fallback |

The pinned llama.rn Android documentation describes tested OpenCL acceleration on Qualcomm Adreno 700+ devices. Its Android build configuration currently creates CPU/OpenCL/Hexagon variants; it does not ship a ready-made Mali Vulkan variant. A Mali phone therefore receives a conservative CPU profile with the current native package.

A Vulkan-capable llama.cpp build is a separate native-engine task. Merely enabling a JavaScript setting cannot add a missing Vulkan library, driver, or CMake backend.

## Workload controls

The device planner bounds:

- Context length using available RAM first, total RAM as a fallback.
- Prompt batch and micro-batch sizes.
- CPU threads, leaving at least one core unused where possible.
- Parallel sequences to one by default.
- Maximum generated tokens.
- Memory-saving tensor buffers on constrained devices.
- GPU opt-in based on backend detection, at least 2.4 GB reported free memory, and low thermal pressure.

GPU offload remains disabled unless the user explicitly opts in and a matching backend is reported. The configured GPU layer count is a requested limit, not a proof that a model fits in GPU memory. Model architecture, tensor placement, driver allocation and model size can still change memory use.

Flash attention remains off by default and is only passed to llama.cpp when GPU offload is active and the setting is enabled. F16 KV cache is the default; Q8_0 is an opt-in memory tradeoff. Memory mapping is on by default; memory locking is off.

## Performance presets

| Setting | Battery | Balanced | Performance |
|---|---:|---:|---:|
| Context upper cap | 2K | 4K | 8K |
| Batch upper cap | 64 | 128 | 256 |
| CPU thread cap | 2 | 4 | 6 |
| Parallel sequences | 1 | 1 | 1 |
| Output upper limit | 256 | Saved limit, default 512 | Saved limit, default 512 |

These are limits, not guaranteed throughput targets. The available-RAM guard may lower them further. Selecting Performance does not force context to 8K; the preferred context setting and actual memory headroom remain in effect.

## Thermal and memory guard

The app host should provide Android thermal status and available memory. The Android Thermal API exposes status callbacks; ActivityManager memory information and low-memory callbacks can provide memory-pressure signals.

`assessRuntimeSafety()` produces an assessment:
- Caution: reduce response length under moderate thermal pressure or low free RAM.
- High: block new generation under severe thermal pressure.
- Critical: block new generation and stop an active completion for critical thermal or very low-memory conditions.

The guard does not read sensors itself. A native Android bridge is still required to provide timely updates.

## Host integration checklist

1. Obtain CPU/GPU names, CPU core count, RAM totals/availability, and Android API level from Android APIs or a tested device-info module.
2. Obtain thermal status from Android's thermal service on supported API levels.
3. Forward `onTrimMemory` / `onLowMemory` notifications to the JavaScript controller.
4. Call `DeviceTuningService.createPlan()` before loading a model.
5. Load with `LlamaEngine.loadModelForDevice()`.
6. Apply fresh `assessRuntimeSafety()` results while the model is loaded.
7. Log the actual runtime `gpu`, `devices`, and `reasonNoGPU` fields. Never report GPU acceleration from the requested settings alone.
8. Run repeated benchmarks across model sizes, quantizations, context lengths, thermal states, and devices before changing defaults.

## Known limitation

The JavaScript tuning layer is implemented and type-checked, but no Android native host bridge, Mali Vulkan build, or real-device performance benchmark has been committed yet.
