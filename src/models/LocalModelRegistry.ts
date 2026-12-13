import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadLlamaModelInfo } from 'llama.rn';

import { assertGgufPath, toLocalFileUri } from '../engine/types';
import type { LocalModelRecord } from './types';

const STORAGE_KEY = '@offlinellm/models/v1';

function createModelId(): string {
  return `model-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export class LocalModelRegistry {
  async list(): Promise<LocalModelRecord[]> {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    try {
      const value: unknown = JSON.parse(raw);
      if (!Array.isArray(value)) {
        return [];
      }
      return value.filter(
        (entry): entry is LocalModelRecord =>
          typeof entry === 'object' &&
          entry !== null &&
          typeof (entry as LocalModelRecord).id === 'string' &&
          typeof (entry as LocalModelRecord).uri === 'string',
      );
    } catch {
      return [];
    }
  }

  async inspectAndRegister(
    uri: string,
    name?: string,
    sizeBytes: number | null = null,
  ): Promise<LocalModelRecord> {
    const fileUri = toLocalFileUri(uri);
    assertGgufPath(fileUri);

    const info = await loadLlamaModelInfo(fileUri);
    const existing = await this.list();
    const alreadyRegistered = existing.find((item) => item.uri === fileUri);

    const record: LocalModelRecord = {
      id: alreadyRegistered?.id ?? createModelId(),
      name: name?.trim() || fileUri.split('/').pop() || 'Local GGUF model',
      uri: fileUri,
      sizeBytes,
      addedAt: alreadyRegistered?.addedAt ?? new Date().toISOString(),
      description: info.desc,
      parameterCount: info.nParams,
      embeddingSize: info.nEmbd,
    };

    const next = [
      record,
      ...existing.filter((item) => item.uri !== fileUri),
    ];
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return record;
  }

  async remove(modelId: string): Promise<void> {
    const existing = await this.list();
    const next = existing.filter((item) => item.id !== modelId);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  async clear(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEY);
  }
}
