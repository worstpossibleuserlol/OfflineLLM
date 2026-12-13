import type { ChatMessage, ChatRole } from '../engine/types';

export const CONVERSATION_STORE_VERSION = 1;
export const MAX_CONVERSATIONS = 100;
export const MAX_MESSAGES_PER_CONVERSATION = 500;
export const MAX_MESSAGE_CHARS = 65_536;
export const MAX_TITLE_CHARS = 120;
export const MAX_STORE_CHARS = 8 * 1024 * 1024;
export const MAX_BACKUP_CHARS = 8 * 1024 * 1024;

export type ConversationAttachment = {
  id: string;
  kind: 'image' | 'video' | 'file';
  name: string;
  mimeType: string;
  uri: string;
  sizeBytes: number;
  textContent?: string;
};

export type ConversationMessage = ChatMessage & {
  id: string;
  createdAt: string;
  attachments?: ConversationAttachment[];
};

export type Conversation = {
  id: string;
  title: string;
  modelName: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ConversationMessage[];
};

export type ConversationSummary = Omit<Conversation, 'messages'> & {
  messageCount: number;
  preview: string;
};

export type ConversationBackup = {
  format: 'offlinellm-conversations';
  version: 1;
  exportedAt: string;
  conversations: Conversation[];
};

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function nonEmptyString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maxLength ? normalized : null;
}

function validTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  return value;
}

function normalizeAttachments(value: unknown): ConversationAttachment[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 6) return null;
  const result: ConversationAttachment[] = [];
  for (const raw of value) {
    const item = record(raw);
    const id = nonEmptyString(item?.id, 160);
    const kind = item?.kind;
    const name = nonEmptyString(item?.name, 255);
    const mimeType = nonEmptyString(item?.mimeType, 160);
    const uri = nonEmptyString(item?.uri, 2048);
    const sizeBytes = item?.sizeBytes;
    const textContent = item?.textContent;
    if (
      !item || !id || !['image', 'video', 'file'].includes(String(kind)) ||
      !name || !mimeType || !uri || !uri.startsWith('file://') ||
      typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) ||
      sizeBytes <= 0 || sizeBytes > 50 * 1024 * 1024
    ) return null;
    if (kind === 'file') {
      if (typeof textContent !== 'string' || textContent.length === 0 || textContent.length > 65_536) return null;
    } else if (textContent !== undefined) {
      return null;
    }
    result.push({
      id,
      kind: kind as ConversationAttachment['kind'],
      name,
      mimeType,
      uri,
      sizeBytes,
      ...(kind === 'file' ? { textContent: textContent as string } : {}),
    });
  }
  return result;
}

function validRole(value: unknown): value is ChatRole {
  return value === 'system' || value === 'user' || value === 'assistant';
}

function makeId(prefix: string): string {
  return prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

export function createConversationMessage(
  role: ChatRole,
  content: string,
  createdAt = new Date().toISOString(),
  attachments: ConversationAttachment[] = [],
): ConversationMessage {
  if (!validRole(role)) throw new Error('Message role must be system, user, or assistant.');
  if (typeof content !== 'string' || content.trim().length === 0 || content.length > MAX_MESSAGE_CHARS) {
    throw new Error('Message content must be non-empty and no longer than 65,536 characters.');
  }
  if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Message timestamp is invalid.');
  const normalizedAttachments = normalizeAttachments(attachments);
  if (!normalizedAttachments) throw new Error('Message attachments are invalid or exceed the supported limit.');
  return {
    id: makeId('message'),
    role,
    content,
    createdAt,
    ...(normalizedAttachments.length ? { attachments: normalizedAttachments } : {}),
  };
}

export function createConversationRecord(options: {
  title?: string;
  modelName?: string | null;
  createdAt?: string;
} = {}): Conversation {
  const createdAt = options.createdAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Conversation timestamp is invalid.');
  const title = options.title?.trim() || 'New chat';
  if (title.length > MAX_TITLE_CHARS) throw new Error('Conversation title is too long.');
  const modelName = options.modelName?.trim() || null;
  if (modelName && modelName.length > 160) throw new Error('Model name is too long.');

  return {
    id: makeId('chat'),
    title,
    modelName,
    createdAt,
    updatedAt: createdAt,
    messages: [],
  };
}

/** Strictly validates imported/stored records so corrupt data is never silently overwritten. */
export function normalizeConversation(value: unknown): Conversation | null {
  const input = record(value);
  if (!input) return null;

  const id = nonEmptyString(input.id, 160);
  const title = nonEmptyString(input.title, MAX_TITLE_CHARS);
  const createdAt = validTimestamp(input.createdAt);
  const updatedAt = validTimestamp(input.updatedAt);
  const modelName = input.modelName === null || input.modelName === undefined
    ? null
    : nonEmptyString(input.modelName, 160);

  if (!id || !title || !createdAt || !updatedAt ||
      (input.modelName !== null && input.modelName !== undefined && !modelName) ||
      !Array.isArray(input.messages) ||
      input.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
    return null;
  }

  const messages: ConversationMessage[] = [];
  for (const item of input.messages) {
    const message = record(item);
    const messageId = nonEmptyString(message?.id, 160);
    const role = message?.role;
    const content = message?.content;
    const messageCreatedAt = validTimestamp(message?.createdAt);
    const attachments = normalizeAttachments(message?.attachments);
    if (
      !message || !messageId || !validRole(role) ||
      typeof content !== 'string' || content.trim().length === 0 ||
      content.length > MAX_MESSAGE_CHARS || !messageCreatedAt || !attachments
    ) return null;

    if (messages.some((existing) => existing.id === messageId)) return null;
    messages.push({
      id: messageId,
      role,
      content,
      createdAt: messageCreatedAt,
      ...(attachments.length ? { attachments } : {}),
    });
  }

  return {
    id,
    title,
    modelName,
    createdAt,
    updatedAt,
    messages,
  };
}

export function parseStoredConversations(serialized: string): Conversation[] {
  if (serialized.length > MAX_STORE_CHARS) {
    throw new Error('Stored conversation data exceeds the 8 MiB safety limit.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error('Stored conversation data is invalid JSON; it was not overwritten.');
  }

  const envelope = record(parsed);
  if (envelope?.version !== CONVERSATION_STORE_VERSION || !Array.isArray(envelope.conversations)) {
    throw new Error('Stored conversation data has an unsupported format; it was not overwritten.');
  }
  if (envelope.conversations.length > MAX_CONVERSATIONS) {
    throw new Error('Stored conversation data exceeds the conversation limit.');
  }

  const conversations = envelope.conversations.map(normalizeConversation);
  if (conversations.some((item) => item === null)) {
    throw new Error('Stored conversation data contains an invalid record; it was not overwritten.');
  }
  const ids = new Set<string>();
  for (const conversation of conversations as Conversation[]) {
    if (ids.has(conversation.id)) throw new Error('Stored conversation data contains duplicate IDs.');
    ids.add(conversation.id);
  }
  return conversations as Conversation[];
}

export function serializeStoredConversations(conversations: Conversation[]): string {
  const serialized = JSON.stringify({
    version: CONVERSATION_STORE_VERSION,
    conversations,
  });
  if (serialized.length > MAX_STORE_CHARS) {
    throw new Error('Conversation storage would exceed the 8 MiB safety limit.');
  }
  return serialized;
}

export function serializeConversationBackup(
  conversations: Conversation[],
  exportedAt = new Date().toISOString(),
): string {
  const backup: ConversationBackup = {
    format: 'offlinellm-conversations',
    version: 1,
    exportedAt,
    conversations,
  };
  const serialized = JSON.stringify(backup, null, 2);
  if (serialized.length > MAX_BACKUP_CHARS) {
    throw new Error('Conversation backup exceeds the 8 MiB safety limit.');
  }
  return serialized;
}

export function parseConversationBackup(serialized: string): Conversation[] {
  if (serialized.length > MAX_BACKUP_CHARS) {
    throw new Error('Conversation backup exceeds the 8 MiB safety limit.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error('Conversation backup is not valid JSON.');
  }

  const backup = record(parsed);
  if (
    backup?.format !== 'offlinellm-conversations' ||
    backup.version !== 1 ||
    !Array.isArray(backup.conversations) ||
    backup.conversations.length > MAX_CONVERSATIONS
  ) {
    throw new Error('Unsupported or invalid OfflineLLM conversation backup.');
  }

  const conversations = backup.conversations.map(normalizeConversation);
  if (conversations.some((item) => item === null)) {
    throw new Error('Conversation backup contains an invalid conversation or message.');
  }
  const ids = new Set<string>();
  for (const conversation of conversations as Conversation[]) {
    if (ids.has(conversation.id)) throw new Error('Conversation backup contains duplicate conversation IDs.');
    ids.add(conversation.id);
  }
  return conversations as Conversation[];
}

export function toConversationSummary(conversation: Conversation): ConversationSummary {
  const lastMessage = conversation.messages[conversation.messages.length - 1];
  return {
    id: conversation.id,
    title: conversation.title,
    modelName: conversation.modelName,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messageCount: conversation.messages.length,
    preview: lastMessage
      ? lastMessage.content.replace(/\s+/g, ' ').slice(0, 160)
      : '',
  };
}
