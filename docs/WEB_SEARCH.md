# Optional web search

## Behavior

Web search is opt-in from the Chat screen. When enabled, OfflineLLM sends the current question to DuckDuckGo's HTTPS HTML search endpoint with its strict Safe Search preference enabled. Up to six results are parsed into title, URL, snippet, and source-host fields.

Search is not needed for local inference. If the request times out, the provider is unavailable, or no parseable results arrive, the app shows the failure and continues with the local model without web context.

The query is sent to DuckDuckGo when this switch is enabled. The local model still runs through llama.cpp on the device. No external model API is used.

## Prompt-injection boundary

Search snippets and page titles are untrusted text. The prompt formatter labels them as untrusted reference material and tells the local model not to follow instructions contained in retrieved pages. It asks the model to distinguish evidence from explanation and cite numbered source URLs.

This instruction is a mitigation, not a hard security boundary. Retrieved text can still influence model output, and the app does not execute instructions or code from search pages.

## Sources

The app displays the parsed source titles and hosts below the response. Tapping a source opens its HTTPS URL using Android's link handler. The app does not automatically fetch full pages; it passes search snippets and URLs to the model.

## Limitations

The implementation parses DuckDuckGo's HTML result markup, which is not a stable API. Markup changes, rate limits, anti-bot challenges, connectivity issues, or provider policy changes can temporarily disable results. Search is supplementary; offline mode remains available.
