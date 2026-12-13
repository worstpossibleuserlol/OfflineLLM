# Offline chat history and context budgeting

## Local conversation history

The ConversationStore keeps chat records encrypted in app-local AsyncStorage. Before data is written, the Android native bridge encrypts it using a non-exportable AES-256-GCM key held in Android Keystore. It supports create, read, rename, search, model tagging, message append, delete, clear, and encrypted backup restore. Writes are serialized to avoid overlapping updates from UI callbacks.

Default limits are 100 conversations, 500 messages per conversation, 65,536 characters per message, and 120 characters per title. The store has an 8 MiB serialized-data safety limit. Corrupt or unsupported stored data fails closed rather than being silently replaced.

Portable backups are never written as plain JSON. OfflineLLM serializes the backup in memory, encrypts it with PBKDF2-HMAC-SHA256 and AES-256-GCM, then saves only the encrypted .offlinellm.enc envelope through Android's document picker. The passphrase is not saved. The JSON serialization exists only briefly in memory as the input to native encryption. The Android Keystore key for local history is installation-bound and is not included in portable backups.

Import defaults to merge: matching conversation IDs keep whichever record has the newer updatedAt timestamp. Replace explicitly replaces the current local history with the imported backup.

## Context-window budgeting

buildChatContextBudget() keeps all system messages and the newest contiguous history that fits the configured input budget. It reserves output tokens and an additional safety margin. It trims only whole messages; it never cuts a message in half or silently removes an oversized newest request. When the system prompt or newest message cannot fit, it returns canGenerate=false with a blocking reason.

LlamaEngine.generateWithContextBudget() uses the active model's configured context size, reserves output tokens and a safety margin, and caps the requested output allowance when needed to leave room for input. It then calls normal generation and returns both the generation result and a context summary, including how many older messages were dropped.

The default token estimate is a heuristic based on message length and role overhead. It is not the model's tokenizer and can be inaccurate, particularly for code, non-English text, and unusual tokenizers. Hosts should pass a native tokenizer-backed estimateTokens callback to buildChatContextBudget() when one is available. The utility is a context-window guard, not a guarantee against all native memory pressure.

## Host integration

The Android app renders the conversation list and message timeline, exposes encrypted backup export/import in Settings, and shows context-budget warnings. The store's portable backup payload methods are intended only for the SecureBackupService encryption path; do not write their in-memory string payloads to disk. Use generateWithContextBudget() for chat requests that should trim older history safely; use generate() only when the host has already performed its own context management.
