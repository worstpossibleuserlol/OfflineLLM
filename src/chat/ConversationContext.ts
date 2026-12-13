import type { ChatMessage } from '../engine/types';

export type ChatContextBudgetOptions = {
  contextTokens: number;
  reservedOutputTokens: number;
  safetyMarginTokens?: number;
  /** Supply a native tokenizer estimate when the host has one; otherwise a conservative heuristic is used. */
  estimateTokens?: (message: ChatMessage) => number;
};

export type ChatContextBudgetResult = {
  canGenerate: boolean;
  messages: ChatMessage[];
  contextTokens: number;
  reservedOutputTokens: number;
  safetyMarginTokens: number;
  inputTokenBudget: number;
  estimatedInputTokens: number;
  droppedMessageCount: number;
  didTrimHistory: boolean;
  blockingReason: string | null;
  estimation: 'host' | 'heuristic';
};

/**
 * A conservative, approximate fallback. Actual tokenization depends on the
 * model tokenizer, so pass a native tokenizer-backed estimator when available.
 */
export function estimateChatMessageTokens(message: ChatMessage): number {
  const textTokens = Math.ceil(message.content.length / 3.5) + 4;
  const mediaTokens = (message.mediaParts ?? []).reduce((total, part) => {
    if (part.type === 'image_url') return total + 768;
    if (part.type === 'video_url') return total + 3072;
    return total;
  }, 0);
  return textTokens + mediaTokens;
}

/**
 * Keeps system instructions and the newest contiguous history that fits the
 * input budget. It never cuts text inside a message or silently drops the
 * newest request: an oversized newest message blocks generation instead.
 */
export function buildChatContextBudget(
  messages: ChatMessage[],
  options: ChatContextBudgetOptions,
): ChatContextBudgetResult {
  const contextTokens = options.contextTokens;
  const reservedOutputTokens = options.reservedOutputTokens;
  if (!Number.isInteger(contextTokens) || contextTokens < 256 || contextTokens > 32768) {
    throw new Error('Context budget must be an integer between 256 and 32768 tokens.');
  }
  if (
    !Number.isInteger(reservedOutputTokens) ||
    reservedOutputTokens < 1 ||
    reservedOutputTokens >= contextTokens
  ) {
    throw new Error('Reserved output tokens must be a positive integer smaller than the context size.');
  }

  const safetyMarginTokens = options.safetyMarginTokens ??
    Math.min(128, Math.max(16, Math.ceil(contextTokens * 0.05)));
  if (
    !Number.isInteger(safetyMarginTokens) ||
    safetyMarginTokens < 0 ||
    safetyMarginTokens >= contextTokens - reservedOutputTokens
  ) {
    throw new Error('Safety margin must be a non-negative integer that leaves an input budget.');
  }
  if (!Array.isArray(messages)) throw new Error('Chat messages must be an array.');

  const inputTokenBudget = contextTokens - reservedOutputTokens - safetyMarginTokens;
  const estimate = options.estimateTokens ?? estimateChatMessageTokens;
  const costs = messages.map((message) => {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string') {
      throw new Error('Every chat message must have a valid role and string content.');
    }
    const tokens = estimate(message);
    if (!Number.isFinite(tokens) || tokens < 0) {
      throw new Error('Token estimator must return a non-negative finite number.');
    }
    return Math.ceil(tokens);
  });

  const mandatoryIndexes = new Set<number>();
  const historyIndexes: number[] = [];
  let mandatoryCost = 0;
  for (let index = 0; index < messages.length; index += 1) {
    if (messages[index].role === 'system') {
      mandatoryIndexes.add(index);
      mandatoryCost += costs[index];
    } else {
      historyIndexes.push(index);
    }
  }

  const base = {
    contextTokens,
    reservedOutputTokens,
    safetyMarginTokens,
    inputTokenBudget,
    estimation: options.estimateTokens ? 'host' as const : 'heuristic' as const,
  };

  const blocked = (reason: string): ChatContextBudgetResult => ({
    ...base,
    canGenerate: false,
    messages: [],
    estimatedInputTokens: mandatoryCost,
    droppedMessageCount: messages.length,
    didTrimHistory: messages.length > 0,
    blockingReason: reason,
  });

  if (messages.length === 0) return blocked('At least one chat message is required before generation.');

  if (mandatoryCost > inputTokenBudget) {
    return blocked('System instructions exceed the available input-token budget. Shorten the system prompt or increase context size.');
  }

  const selectedIndexes = new Set<number>(mandatoryIndexes);
  let usedTokens = mandatoryCost;
  let selectedHistoryCount = 0;

  for (let position = historyIndexes.length - 1; position >= 0; position -= 1) {
    const index = historyIndexes[position];
    const messageCost = costs[index];
    if (usedTokens + messageCost > inputTokenBudget) {
      if (selectedHistoryCount === 0) {
        return blocked('The newest message alone exceeds the available input-token budget. Shorten it or increase context size.');
      }
      break;
    }
    selectedIndexes.add(index);
    selectedHistoryCount += 1;
    usedTokens += messageCost;
  }

  const selected = messages.filter((_message, index) => selectedIndexes.has(index));
  return {
    ...base,
    canGenerate: true,
    messages: selected,
    estimatedInputTokens: usedTokens,
    droppedMessageCount: messages.length - selected.length,
    didTrimHistory: selected.length !== messages.length,
    blockingReason: null,
  };
}
