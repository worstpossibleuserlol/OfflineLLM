# Upstream projects and fork candidates

OfflineLLM selectively reuses upstream components. These are source references and evaluation targets; this document does not claim GitHub forks have been created in the OfflineLLM owner's account.

## Selected stack

| Project | Link | Role |
|---|---|---|
| PocketPal AI | https://github.com/a-ghorbani/pocketpal-ai | Non-UI reference for model lifecycle, GGUF metadata, prompt templates, and native llama.rn integration |
| llama.rn | https://github.com/mybigday/llama.rn | Selected React Native binding; pinned npm package 0.13.0 |
| llama.cpp | https://github.com/ggml-org/llama.cpp | Native GGUF inference engine vendored by llama.rn |

## Forks evaluated

### PocketPal's llama.rn development line
- Repository: https://github.com/a-ghorbani/llama.rn
- Package version observed in its manifest: 0.13.0-rc.12.
- Its package manifest identifies `mybigday/llama.rn` as the upstream repository.
- Useful for comparing PocketPal-specific native changes and upcoming features.
- Decision: do not replace the stable 0.13.0 pin with a release candidate until changes are diffed, Android artifacts are verified, and device tests pass.

### CUI llama.rn
- Repository: https://github.com/Vali-98/cui-llama.rn
- Package version observed: 1.13.0.
- License observed: MIT.
- Evaluation: separate React Native llama.cpp binding fork with its own release and packaging path.
- Decision: research-only. Do not load it alongside llama.rn; duplicate native llama/ggml copies can introduce symbol conflicts and extra APK size.

## Official native source
### llama.cpp
- Repository: https://github.com/ggml-org/llama.cpp
- License observed: MIT.
- llama.rn vendors and pins its own llama.cpp source revision. OfflineLLM should not add a second independent llama.cpp checkout unless it deliberately builds a custom native backend.

## Forking strategy
1. Keep the stable npm llama.rn dependency while its engine API is sufficient.
2. If a native change is needed, fork llama.rn and pin OfflineLLM to a commit SHA rather than a moving branch.
3. Keep the llama.cpp revision under that fork pinned and documented.
4. Add build CI for every Android ABI/backend the fork claims to support.
5. Preserve upstream MIT notices.

Suggested GitHub fork pages:
- https://github.com/a-ghorbani/pocketpal-ai/fork
- https://github.com/mybigday/llama.rn/fork
- https://github.com/ggml-org/llama.cpp/fork

Actual fork creation is a separate account-side action.
