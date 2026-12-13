const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildChatContextBudget,
  estimateChatMessageTokens,
} = require('../node_modules/.cache/offlinellm-test/chat/ConversationContext.js');

test('context budget preserves system instructions and the newest contiguous history', () => {
  const messages = [
    { role: 'system', content: 's'.repeat(30) },
    { role: 'user', content: 'u'.repeat(80) },
    { role: 'assistant', content: 'a'.repeat(50) },
    { role: 'user', content: 'u'.repeat(70) },
    { role: 'assistant', content: 'a'.repeat(40) },
    { role: 'user', content: 'u'.repeat(50) },
  ];

  const result = buildChatContextBudget(messages, {
    contextTokens: 256,
    reservedOutputTokens: 32,
    safetyMarginTokens: 16,
    estimateTokens: (message) => message.content.length,
  });

  assert.equal(result.canGenerate, true);
  assert.equal(result.didTrimHistory, true);
  assert.equal(result.droppedMessageCount, 2);
  assert.deepEqual(result.messages.map((message) => message.content.length), [30, 70, 40, 50]);
  assert.equal(result.estimation, 'host');
  assert.ok(result.estimatedInputTokens <= result.inputTokenBudget);
});

test('an oversized newest message blocks generation instead of being silently dropped', () => {
  const result = buildChatContextBudget([
    { role: 'system', content: 'system' },
    { role: 'user', content: 'x'.repeat(300) },
  ], {
    contextTokens: 256,
    reservedOutputTokens: 32,
    safetyMarginTokens: 16,
    estimateTokens: (message) => message.content.length,
  });

  assert.equal(result.canGenerate, false);
  assert.deepEqual(result.messages, []);
  assert.match(result.blockingReason, /newest message/i);
});

test('system instructions that exceed the budget block generation', () => {
  const result = buildChatContextBudget([
    { role: 'system', content: 'x'.repeat(220) },
    { role: 'user', content: 'hello' },
  ], {
    contextTokens: 256,
    reservedOutputTokens: 32,
    safetyMarginTokens: 16,
    estimateTokens: (message) => message.content.length,
  });

  assert.equal(result.canGenerate, false);
  assert.match(result.blockingReason, /system instructions/i);
});

test('invalid token budgets and estimator output are rejected', () => {
  assert.throws(() => buildChatContextBudget([], {
    contextTokens: 128,
    reservedOutputTokens: 32,
  }), /context budget/i);
  assert.throws(() => buildChatContextBudget([{ role: 'user', content: 'hi' }], {
    contextTokens: 512,
    reservedOutputTokens: 128,
    estimateTokens: () => Number.NaN,
  }), /token estimator/i);
});

test('heuristic token estimates are positive and include message overhead', () => {
  assert.ok(estimateChatMessageTokens({ role: 'user', content: 'hello' }) > 0);
});


test('empty context cannot be submitted for generation', () => {
  const result = buildChatContextBudget([], {
    contextTokens: 512,
    reservedOutputTokens: 128,
  });
  assert.equal(result.canGenerate, false);
  assert.match(result.blockingReason, /at least one chat message/i);
});


test('small context windows can reserve output while leaving a non-empty input budget', () => {
  const result = buildChatContextBudget([
    { role: 'user', content: 'x' },
  ], {
    contextTokens: 256,
    reservedOutputTokens: 239,
    safetyMarginTokens: 16,
    estimateTokens: () => 1,
  });
  assert.equal(result.canGenerate, true);
  assert.equal(result.inputTokenBudget, 1);
  assert.equal(result.reservedOutputTokens, 239);
});
