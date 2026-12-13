# Offline chat history and context budgeting

## Local conversation history

The ConversationStore keeps chat records in app-local AsyncStorage. It supports create, read, rename, search, model tagging, message append, delete, clear, and JSON backup import/export. Writes are serialized to avoid overlapping updates from UI callbacks.

Default limits are 100 conversations, 500 messages per conversation, 65,536 characters per message, and 120 characters per title. The store has an 8 MiB serialized-data safety limit. Corrupt or unsupported stored data fails closed rather than being silently replaced.

Backups are plain JSON. They are not encrypted by this module. The Android host should save or share them only through user-selected destinations and should warn users that chat text may contain private information. No conversation data is sent to Hugging Face or another service by this store.

Import defaults to merge: matching conversation IDs keep whichever record has the newer updatedAt timestamp. Replace explicitly replaces the current local history with the imported backup.

## Context-window budgeting

buildChatContextBudget() keeps all system messages and the newest contiguous history that fits the configured input budget. It reserves output tokens and an additional safety margin. It trims only whole messages; it never cuts a message in half or silently removes an oversized newest request. When the system prompt or newest message cannot fit, it returns canGenerate=false with a blocking reason.

LlamaEngine.generateWithContextBudget() uses the active model's configured context size, reserves output tokens and a safety margin, and caps the requested output allowance when needed to leave room for input. It then calls normal generation and returns both the generation result and a context summary, including how many older messages were dropped.

The default token estimate is a heuristic based on message length and role overhead. It is not the model's tokenizer and can be inaccurate, particularly for code, non-English text, and unusual tokenizers. Hosts should pass a native tokenizer-backed estimateTokens callback to buildChatContextBudget() when one is available. The utility is a context-window guard, not a guarantee against all native memory pressure.

## Host integration

The repository still has no Android UI shell. The host app is responsible for rendering the conversation list and message timeline, calling ConversationStore methods, choosing where backups are written, and showing context-budget warnings to the user. Use generateWithContextBudget() for chat requests that should trim older history safely; use generate() only when the host has already performed its own context management.
