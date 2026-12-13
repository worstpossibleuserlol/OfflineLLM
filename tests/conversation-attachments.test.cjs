const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createConversationMessage,
  createConversationRecord,
  normalizeConversation,
} = require('../node_modules/.cache/offlinellm-test/chat/ConversationData.js');

const imageAttachment = {
  id: 'attachment-image-1',
  kind: 'image',
  name: 'diagram.png',
  mimeType: 'image/png',
  uri: 'file:///data/user/0/com.offlinellm/files/attachments/diagram.png',
  sizeBytes: 1024,
};

test('conversation messages preserve image and video attachment references', () => {
  const videoAttachment = {
    id: 'attachment-video-1',
    kind: 'video',
    name: 'clip.mp4',
    mimeType: 'video/mp4',
    uri: 'file:///data/user/0/com.offlinellm/files/attachments/clip.mp4',
    sizeBytes: 2048,
  };
  const message = createConversationMessage(
    'user',
    'Describe these.',
    new Date().toISOString(),
    [imageAttachment, videoAttachment],
  );
  assert.deepEqual(message.attachments, [imageAttachment, videoAttachment]);
});

test('text file attachments retain extracted text for private local inference', () => {
  const fileAttachment = {
    id: 'attachment-file-1',
    kind: 'file',
    name: 'notes.md',
    mimeType: 'text/markdown',
    uri: 'file:///data/user/0/com.offlinellm/files/attachments/notes.md',
    sizeBytes: 64,
    textContent: '# Local notes',
  };
  const message = createConversationMessage('user', 'Summarize this file.', undefined, [fileAttachment]);
  assert.equal(message.attachments[0].textContent, '# Local notes');
});

test('invalid or unsafe attachment references are rejected', () => {
  assert.throws(() => createConversationMessage('user', 'Check this', undefined, [{
    ...imageAttachment,
    uri: 'content://provider/private/item',
  }]), /attachments are invalid/i);

  assert.throws(() => createConversationMessage('user', 'Read this', undefined, [{
    id: 'file-1',
    kind: 'file',
    name: 'notes.txt',
    mimeType: 'text/plain',
    uri: 'file:///tmp/notes.txt',
    sizeBytes: 2,
  }]), /attachments are invalid/i);
});

test('legacy conversation records without attachments remain valid', () => {
  const record = createConversationRecord({ title: 'Old chat' });
  const normalized = normalizeConversation({
    ...record,
    messages: [{
      id: 'legacy-message',
      role: 'user',
      content: 'A message from an earlier app version.',
      createdAt: new Date().toISOString(),
    }],
  });
  assert.ok(normalized);
  assert.equal(normalized.messages[0].attachments, undefined);
});
