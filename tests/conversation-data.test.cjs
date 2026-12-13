const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeConversation,
  parseConversationBackup,
  parseStoredConversations,
  serializeConversationBackup,
  serializeStoredConversations,
} = require('../node_modules/.cache/offlinellm-test/chat/ConversationData.js');

const validConversation = {
  id: 'chat-1',
  title: 'Local test',
  modelName: 'Qwen3 0.6B',
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:01:00.000Z',
  messages: [
    {
      id: 'message-1',
      role: 'user',
      content: 'hello',
      createdAt: '2026-12-13T00:00:30.000Z',
    },
    {
      id: 'message-2',
      role: 'assistant',
      content: 'hi there',
      createdAt: '2026-12-13T00:01:00.000Z',
    },
  ],
};

test('conversation records normalize without losing messages or model identity', () => {
  const normalized = normalizeConversation(validConversation);
  assert.equal(normalized.title, 'Local test');
  assert.equal(normalized.modelName, 'Qwen3 0.6B');
  assert.equal(normalized.messages.length, 2);
});

test('conversation storage round-trips through a versioned envelope', () => {
  const serialized = serializeStoredConversations([validConversation]);
  const parsed = parseStoredConversations(serialized);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].messages[1].content, 'hi there');
});

test('conversation backup round-trips with a recognizable format marker', () => {
  const backup = serializeConversationBackup([validConversation]);
  const parsed = parseConversationBackup(backup);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'chat-1');
});

test('invalid message roles and oversized content invalidate a conversation', () => {
  assert.equal(normalizeConversation({
    ...validConversation,
    messages: [{ ...validConversation.messages[0], role: 'tool' }],
  }), null);
  assert.equal(normalizeConversation({
    ...validConversation,
    messages: [{ ...validConversation.messages[0], content: 'x'.repeat(65_537) }],
  }), null);
});

test('corrupt storage and unsupported backups fail closed', () => {
  assert.throws(() => parseStoredConversations('{bad json'), /invalid JSON/i);
  assert.throws(() => parseConversationBackup(JSON.stringify({
    format: 'other-app',
    version: 1,
    conversations: [],
  })), /unsupported/i);
});


test('duplicate message and conversation IDs are rejected', () => {
  const duplicateMessage = {
    ...validConversation,
    messages: [validConversation.messages[0], validConversation.messages[0]],
  };
  assert.equal(normalizeConversation(duplicateMessage), null);

  const envelope = JSON.stringify({
    version: 1,
    conversations: [validConversation, validConversation],
  });
  assert.throws(() => parseStoredConversations(envelope), /duplicate IDs/i);
});
