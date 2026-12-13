# Upstream runtime pins

| Component | Pin | Role |
|---|---|---|
| PocketPal AI | upstream repository | Non-UI architectural reference |
| llama.rn | npm 0.13.0 | React Native binding and native Android runtime |
| llama.cpp | b13151 / `f7c9e791ea1695e3c3ae5912e387d707d37284d3` | Engine revision vendored by the pinned llama.rn upstream |
| React Native | 0.87.1 | Host runtime |
| react-native-fs | 2.36.0 | Local storage and downloads |
| mustache | 4.2.0 | Prompt templates |

llama.rn vendors and pins llama.cpp internally. Do not add a second unrelated llama.cpp checkout; it can introduce duplicate native libraries, symbol conflicts, and larger APKs.

For fork candidates and rationale, see [UPSTREAM_FORKS.md](UPSTREAM_FORKS.md).
