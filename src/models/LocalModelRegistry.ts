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
    if (!raw) return [];

    try {
      const value: unknown = JSON.parse(raw);
      if (!Array.isArray(value)) return [];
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

    // Parse the GGUF header with llama.cpp. The current llama.rn declaration
    // exposes this metadata result as Object, so don't assume undocumented keys.
    await loadLlamaModelInfo(fileUri);

    const existing = await this.list();
    const previous = existing.find((item) => item.uri === fileUri);
    const record: LocalModelRecord = {
      id: previous?.id ?? createModelId(),
      name: name?.trim() || fileUri.split('/').pop() || 'Local GGUF model',
      uri: fileUri,
      sizeBytes,
      addedAt: previous?.addedAt ?? new Date().toISOString(),
    };

    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([record, ...existing.filter((item) => item.uri !== fileUri)]),
    );
    return record;
  }

  async remove(modelId: string): Promise<void> {
    const next = (await this.list()).filter((item) => item.id !== modelId);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  async clear(): Promise<void> {
    await AsyncStorage.removeItem(STORAGE_KEY);
  }
}
