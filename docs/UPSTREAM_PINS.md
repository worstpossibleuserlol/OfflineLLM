# Upstream runtime pins

These versions identify the native inference stack used by this branch.

| Project | Version / revision | Role |
|---|---|---|
| PocketPal AI | upstream repository | Architecture reference; no PocketPal UI copied |
| llama.rn | npm 0.13.0 | React Native binding and native Android runtime package |
| llama.cpp | b13151 / `f7c9e791ea1695e3c3ae5912e387d707d37284d3` | Native inference engine vendored by llama.rn |
| React Native | 0.87.1 | Host runtime for the native module |

## Why llama.cpp is not duplicated here

llama.rn already vendors and pins llama.cpp internally and uses that source to produce its native artifacts. Adding a second unrelated llama.cpp checkout would create two native engine copies and potential symbol/version conflicts. OfflineLLM therefore consumes the exact llama.cpp revision selected by llama.rn 0.13.0.

If OfflineLLM later needs a custom native backend (for example a tested Vulkan configuration for Mali), fork or build the llama.rn native package against a deliberate llama.cpp revision and update this pin document. Do not silently add a second independent engine.
