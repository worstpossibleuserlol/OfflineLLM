# Third-party notices

OfflineLLM uses these upstream open-source projects. Their licenses and notices must be retained when redistributing the corresponding code or binaries.

## PocketPal AI

- Repository: https://github.com/a-ghorbani/pocketpal-ai
- License: MIT
- Use in this repository: architectural reference for a mobile local-LLM application and its use of llama.rn. PocketPal's UI/screens are not copied here.

## llama.rn

- Repository: https://github.com/mybigday/llama.rn
- Package: `llama.rn@0.13.0`
- License: MIT
- Copyright: Jhen-Jie Hong (2023)
- Use in this repository: React Native binding and Android native artifacts for llama.cpp.

## llama.cpp

- Repository: https://github.com/ggml-org/llama.cpp
- License: MIT
- Copyright: The ggml authors (2023-2026)
- Use in this repository: native GGUF inference engine provided through llama.rn.

## Distribution note

The `llama.rn` package downloads native artifacts as part of its installation process. When producing a distributable APK, verify the exact licenses and notices shipped in the installed package/artifacts and include all required notices in the application distribution. Model files are separate assets and retain their own model-specific licenses.
