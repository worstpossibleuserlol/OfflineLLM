# Android inference and acceleration

## Backend truth, not GPU-name guessing

The app first queries `llama.rn.getBackendDevicesInfo()`. A GPU vendor name does not prove that the installed native library contains a compatible backend.

### Qualcomm Adreno

The upstream llama.rn Android documentation currently describes OpenCL support for tested Qualcomm Adreno 700+ devices. OfflineLLM only considers Adreno OpenCL eligible when:
- the device identifies as Adreno 700+;
- the runtime backend list actually reports an OpenCL Adreno device;
- available RAM is known and at least 2.4 GB;
- Android thermal status is none/light; and
- the user explicitly enables GPU offload.

The native runtime's `gpu`, `devices`, and `reasonNoGPU` fields are the post-load source of truth. Requested GPU layers alone are not proof of acceleration.

### ARM Mali

The current pinned llama.rn Android package documents Adreno OpenCL and experimental Qualcomm Hexagon HTP, not a ready-made Mali Vulkan backend. The checked Android CMake configuration builds CPU, OpenCL and Hexagon variants; it does not create a Vulkan variant.

OfflineLLM therefore:
- recognizes Mali GPUs, including Mali-G-series devices;
- applies memory/thread/context tuning to the CPU fallback;
- does not send Mali devices to Adreno OpenCL or Qualcomm HTP;
- enables Mali Vulkan only if a custom native build actually reports a Mali Vulkan backend, memory headroom is known, the thermal state allows it, and the user opts in.

A dedicated Mali Vulkan native fork/build and Infinix Note Edge validation are future native milestones. A JavaScript setting cannot install missing native backend code.

## Default resource policy

- CPU first; GPU layers default to zero.
- 2K preferred context, bounded by free-memory headroom.
- 128 preferred prompt batch and 64 micro-batch.
- One parallel sequence.
- Automatic CPU thread count capped by the selected preset.
- Memory mapping enabled; memory locking disabled.
- Flash attention disabled unless the user enables it for a detected GPU path.
- F16 KV cache by default; Q8_0 is optional.
- Automatic output-token caps and generation pause under severe thermal/critical memory pressure.

## Native build follow-up

For Mali Vulkan support, a dedicated llama.rn fork must add and package the llama.cpp Vulkan backend for Android `arm64-v8a`, preserve the matching llama.cpp revision, ship the required native libraries, report Vulkan devices through the backend inventory, and pass native load/inference tests. The existing published prebuilt package must not be described as Mali Vulkan-capable until that work is completed.

## Validation

1. Build/test CPU baseline on ARM64.
2. Confirm the backend inventory on an Adreno test device and check the runtime confirms OpenCL selection.
3. Build a separate Vulkan-enabled llama.rn native variant for a Mali device.
4. Confirm the runtime reports Mali/Vulkan and the context actually uses GPU layers.
5. Record load time, peak app memory, prompt tokens/s, generation tokens/s, device thermal state, and output correctness.
6. Repeat at multiple context/batch/GPU-layer settings before choosing new defaults.

No Mali Vulkan build, APK, or real-device benchmark is claimed in this repository yet.
