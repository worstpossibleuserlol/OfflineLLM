import AsyncStorage from '@react-native-async-storage/async-storage';
import { OfflineLLMNative } from '../native/OfflineLLMNative';
import type { ChatRole } from '../engine/types';
import {
  createConversationMessage,
  createConversationRecord,
  MAX_CONVERSATIONS,
  MAX_MESSAGES_PER_CONVERSATION,
  MAX_TITLE_CHARS,
  parseConversationBackup,
  parseStoredConversations,
  serializeConversationBackup,
  serializeStoredConversations,
  toConversationSummary,
} from './ConversationData';
import type {
  Conversation,
  ConversationAttachment,
  ConversationSummary,
} from './ConversationData';

const STORAGE_KEY = '@offlinellm/conversations/encrypted/v2';
const LEGACY_PLAINTEXT_STORAGE_KEY = '@offlinellm/conversations/v1';

export type ConversationImportStrategy = 'merge' | 'replace';

function cloneConversation(conversation: Conversation): Conversation {
  return {
    ...conversation,
    messages: conversation.messages.map((message) => ({
      ...message,
      ...(message.attachments ? { attachments: message.attachments.map((attachment) => ({ ...attachment })) } : {}),
    })),
  };
}

/**
 * Offline-only chat history. Local records are encrypted by Android Keystore
 * before they enter AsyncStorage. Writes are serialized to prevent lost updates.
 */
export class ConversationStore {
  private writeQueue: Promise<void> = Promise.resolve();

  private async readAll(): Promise<Conversation[]> {
    const encrypted = await AsyncStorage.getItem(STORAGE_KEY);
    if (encrypted) {
      const plaintext = await OfflineLLMNative.decryptLocalData(encrypted);
      const conversations = parseStoredConversations(plaintext);
      // Clean up a legacy plaintext copy left behind by an interrupted migration.
      await AsyncStorage.removeItem(LEGACY_PLAINTEXT_STORAGE_KEY);
      return conversations;
    }

    // One-time migration for installations created before local encryption.
    // Plaintext is removed only after encryption and the encrypted write succeed.
    const legacy = await AsyncStorage.getItem(LEGACY_PLAINTEXT_STORAGE_KEY);
    if (!legacy) return [];
    const conversations = parseStoredConversations(legacy);
    await this.writeAll(conversations);
    await AsyncStorage.removeItem(LEGACY_PLAINTEXT_STORAGE_KEY);
    return conversations;
  }

  private async writeAll(conversations: Conversation[]): Promise<void> {
    const plaintext = serializeStoredConversations(conversations);
    const encrypted = await OfflineLLMNative.encryptLocalData(plaintext);
    await AsyncStorage.setItem(STORAGE_KEY, encrypted);
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(operation);
    this.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  async list(): Promise<ConversationSummary[]> {
    const conversations = await this.readAll();
    return conversations
      .slice()
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map(toConversationSummary);
  }

  async get(conversationId: string): Promise<Conversation | null> {
    const conversation = (await this.readAll()).find((item) => item.id === conversationId);
    return conversation ? cloneConversation(conversation) : null;
  }

  create(options: { title?: string; modelName?: string | null } = {}): Promise<Conversation> {
    return this.enqueue(async () => {
      const conversations = await this.readAll();
      if (conversations.length >= MAX_CONVERSATIONS) {
        throw new Error('Conversation limit reached. Export an encrypted backup or delete an older chat.');
      }
      const conversation = createConversationRecord(options);
      await this.writeAll([conversation, ...conversations]);
      return cloneConversation(conversation);
    });
  }

  appendMessage(
    conversationId: string,
    role: ChatRole,
    content: string,
    attachments: ConversationAttachment[] = [],
  ): Promise<ConversationMessageResult> {
    return this.enqueue(async () => {
      const conversations = await this.readAll();
      const index = conversations.findIndex((item) => item.id === conversationId);
      if (index < 0) throw new Error('Conversation was not found.');
      const current = conversations[index];
      if (current.messages.length >= MAX_MESSAGES_PER_CONVERSATION) {
        throw new Error('This conversation reached 500 messages. Start a new chat to continue.');
      }

      const message = createConversationMessage(role, content, undefined, attachments);
      const messages = [...current.messages, message];
      const firstUserMessage = messages.find((item) => item.role === 'user');
      const title = current.title === 'New chat' && firstUserMessage
        ? firstUserMessage.content.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_CHARS)
        : current.title;
      const updated: Conversation = {
        ...current,
        title: title || 'New chat',
        updatedAt: message.createdAt,
        messages,
      };

      const next = conversations.slice();
      next[index] = updated;
      await this.writeAll(next);
      return { conversation: cloneConversation(updated), message: { ...message } };
    });
  }

  rename(conversationId: string, title: string): Promise<Conversation> {
    return this.enqueue(async () => {
      const normalizedTitle = title.trim();
      if (!normalizedTitle || normalizedTitle.length > MAX_TITLE_CHARS) {
        throw new Error('Conversation title must be between 1 and 120 characters.');
      }
      const conversations = await this.readAll();
      const index = conversations.findIndex((item) => item.id === conversationId);
      if (index < 0) throw new Error('Conversation was not found.');
      const updated = {
        ...conversations[index],
        title: normalizedTitle,
        updatedAt: new Date().toISOString(),
      };
      const next = conversations.slice();
      next[index] = updated;
      await this.writeAll(next);
      return cloneConversation(updated);
    });
  }

  setModelName(conversationId: string, modelName: string | null): Promise<Conversation> {
    return this.enqueue(async () => {
      const normalizedName = modelName?.trim() || null;
      if (normalizedName && normalizedName.length > 160) {
        throw new Error('Model name must be 160 characters or less.');
      }
      const conversations = await this.readAll();
      const index = conversations.findIndex((item) => item.id === conversationId);
      if (index < 0) throw new Error('Conversation was not found.');
      const updated = {
        ...conversations[index],
        modelName: normalizedName,
        updatedAt: new Date().toISOString(),
      };
      const next = conversations.slice();
      next[index] = updated;
      await this.writeAll(next);
      return cloneConversation(updated);
    });
  }

  async search(query: string): Promise<ConversationSummary[]> {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return this.list();
    const conversations = await this.readAll();
    return conversations
      .filter((conversation) =>
        conversation.title.toLowerCase().includes(normalized) ||
        conversation.messages.some((message) => message.content.toLowerCase().includes(normalized)),
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map(toConversationSummary);
  }

  remove(conversationId: string): Promise<boolean> {
    return this.enqueue(async () => {
      const conversations = await this.readAll();
      const next = conversations.filter((item) => item.id !== conversationId);
      if (next.length === conversations.length) return false;
      await this.writeAll(next);
      return true;
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      await AsyncStorage.multiRemove([STORAGE_KEY, LEGACY_PLAINTEXT_STORAGE_KEY]);
    });
  }

  /** In-memory payload only; callers must encrypt it before writing or sharing. */
  async createPortableBackupPayloadForEncryption(): Promise<string> {
    const conversations = await this.readAll();
    return serializeConversationBackup(conversations);
  }

  restorePortableBackupPayloadAfterDecryption(
    serialized: string,
    strategy: ConversationImportStrategy = 'merge',
  ): Promise<number> {
    const imported = parseConversationBackup(serialized);
    return this.enqueue(async () => {
      const current = strategy === 'replace' ? [] : await this.readAll();
      const merged = new Map(current.map((item) => [item.id, item]));
      for (const item of imported) {
        const existing = merged.get(item.id);
        if (!existing || Date.parse(item.updatedAt) > Date.parse(existing.updatedAt)) {
          merged.set(item.id, cloneConversation(item));
        }
      }
      const next = [...merged.values()]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      if (next.length > MAX_CONVERSATIONS) {
        throw new Error('Backup would exceed the 100-conversation limit. Delete older chats first.');
      }
      await this.writeAll(next);
      return imported.length;
    });
  }
}

export type ConversationMessageResult = {
  conversation: Conversation;
  message: Conversation['messages'][number];
};
