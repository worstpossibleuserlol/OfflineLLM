# OfflineLLM Android app

## What is in this branch

This branch now includes a React Native Android app shell with four screens:

- Chat: local model chat, streaming output, conversation history, and optional web search.
- Models: Android document-picker GGUF import, app-private model storage, device preflight, and model loading.
- Benchmark: on-device llama.cpp benchmark runner with saved result history.
- Settings: performance profile, GPU offload opt-in, generation controls, and encrypted backup.

The Kotlin bridge reads device identity, ABI, CPU count, RAM, internal storage, power-saver state, battery level/charging, low-memory state, Android thermal status, and actual OpenGL GPU vendor/renderer/version where an EGL context can be created. GPU backend activation is still verified through llama.rn.

## Build prerequisites

- Node.js 22.21 or newer.
- JDK 17 or newer.
- Android SDK platform 36 and Build Tools 36.0.0.
- Android NDK 27.1.12297006.
- Gradle 9.4.1.
- An Android device or emulator using arm64-v8a or x86_64.

Install dependencies:

    npm install --legacy-peer-deps

Start the Metro development server in one terminal:

    npm run start

Build and install on a connected Android device in another terminal:

    gradle -p android :app:installDebug

Build a debug APK without installing:

    gradle -p android :app:assembleDebug

The debug APK is written to:

    android/app/build/outputs/apk/debug/app-debug.apk

The Android CI workflow also builds this APK and uploads an artifact named OfflineLLM-debug-apk for 14 days.

## Importing a model

Use Models → Import GGUF model. Android's system document picker grants access to the selected file; the native bridge copies it into app-private storage and validates the .gguf filename. The app does not request broad shared-storage access.

Model loading first runs memory-fit and thermal/device checks. A matching GPU backend is still required before offload is selected. The model details screen displays actual native GPU activation after load, not just the requested setting.

## Device compatibility notes

The native app target enables React Native's New Architecture, as required by the current llama.rn integration. The app is configured for arm64-v8a and x86_64. Older 32-bit-only Android devices are not supported by this native build.

The current native bridge does not add a custom Mali Vulkan llama.cpp build. Mali devices without a compatible native Vulkan backend continue using the conservative CPU profile. Qualcomm OpenCL is used only when llama.rn reports a compatible backend and the device policy accepts it.

## Current validation boundaries

CI can compile the Android target, run TypeScript checks, and execute pure JavaScript tests. It cannot validate model loading, performance, GPU stability, thermals, or encrypted Android Keystore behavior on every physical phone. Run the app on the target device and use its Benchmark screen to collect those results.
