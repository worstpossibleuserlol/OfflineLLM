export type GGUFScalarMetadata = string | number | boolean;

export type LocalModelRecord = {
  id: string;
  name: string;
  /** Must point to a GGUF file copied into app-private storage. */
  uri: string;
  sizeBytes: number | null;
  addedAt: string;
  description?: string;
  parameterCount?: number;
  embeddingSize?: number;
  /** Only scalar GGUF metadata is persisted to avoid bloating AsyncStorage. */
  ggufMetadata?: Record<string, GGUFScalarMetadata>;
};
