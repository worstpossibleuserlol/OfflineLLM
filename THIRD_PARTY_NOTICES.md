# Third-party notices

OfflineLLM uses these upstream open-source projects. Retain their notices when redistributing corresponding code or binaries.

## PocketPal AI
- Repository: https://github.com/a-ghorbani/pocketpal-ai
- License: MIT
- Use: architectural reference for local model management, prompt templates, GGUF metadata, and native llama.rn integration. PocketPal UI/screens are not copied.

## llama.rn
- Repository: https://github.com/mybigday/llama.rn
- Package: `llama.rn@0.13.0`
- License: MIT
- Copyright: Jhen-Jie Hong (2023)
- Use: React Native binding and Android native artifacts for llama.cpp.

## llama.cpp
- Repository: https://github.com/ggml-org/llama.cpp
- License: MIT
- Copyright: The ggml authors (2023-2026)
- Use: native GGUF inference engine provided through llama.rn.

## react-native-fs
- Package: `@dr.pogodin/react-native-fs@2.36.0`
- Upstream: https://github.com/itinance/react-native-fs
- License: MIT
- Copyright: Johannes Lumpe (2015)
- Use: app-private storage, HTTPS downloads, file stats, and cancellation.

## mustache.js
- Package: `mustache@4.2.0`
- Upstream: https://github.com/janl/mustache.js
- License: MIT
- Copyright: Chris Wanstrath, Jan Lehnardt, and the mustache.js community
- Use: parameterized system-prompt templates.

The llama.rn package downloads native artifacts during installation. Verify the exact notices included in installed native artifacts before distributing an APK. Model files are separate assets and retain their own model-specific licenses.
