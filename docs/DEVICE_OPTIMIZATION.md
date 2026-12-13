# OfflineLLM mobile device optimization

## Separate profiles

- `adreno-opencl`: compatible Adreno 700+ OpenCL backend is reported and all opt-in, memory, and thermal checks pass.
- `adreno-cpu`: Adreno detected, but the installed native package cannot safely use its OpenCL backend.
- `mali-vulkan`: matching Mali Vulkan backend is reported by a custom native build and all safety gates pass.
- `mali-cpu`: Mali detected; tuned CPU inference is used until a custom Vulkan native package is available.
- `xclipse-cpu`: Xclipse recognized; CPU fallback until a validated backend profile exists.
- `generic-cpu`: unknown GPU; conservative CPU fallback.

## Optimization layers

1. Backend inventory verification rather than GPU-name guessing.
2. Available-RAM budgeting after reserving memory for Android.
3. Context, batch, micro-batch, CPU-thread, and output limits.
4. Thermal-aware workload reduction and critical-pressure blocking.
5. Battery-saver-aware performance mode.
6. GPU offload opt-in only with a real compatible backend and RAM/thermal headroom.
7. Model-fit estimate before model loading; `DeviceTuningService.createModelPreflight()` combines the fit estimate and device policy so the host can block clearly oversized models before calling llama.cpp.
8. Runtime verification after model load.

## Recommended device-validation workflow

- Start with CPU + Balanced mode.
- Import a small Q4 GGUF model.
- Begin at 2K context and default batch settings.
- Record available and peak memory plus device thermal state.
- Try GPU offload only if the native backend list confirms compatibility.
- Increase layer offload incrementally and repeat stability tests.
- If loading or generation fails, return to CPU and reduce context and batch sizes.

## Native Mali Vulkan work

To ship Mali Vulkan, maintain a llama.rn fork that pins the matching llama.cpp revision, enables the Android Vulkan backend in native CMake, packages required arm64-v8a libraries, reports the Vulkan device through llama.rn, and passes physical-device load/inference/thermal/memory tests.

The upstream CPU package cannot gain Vulkan support from a JavaScript toggle. Keep Mali CPU fallback until a custom native artifact is available and verified.
