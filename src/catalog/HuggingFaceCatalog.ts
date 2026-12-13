export type HuggingFaceModelSummary = {
  id: string;
  downloads: number | null;
  likes: number | null;
  lastModified: string | null;
  pipelineTag: string | null;
  tags: string[];
  gated: boolean | null;
};
export type HuggingFaceGGUFFile = {
  path: string;
  sizeBytes: number | null;
  downloadUrl: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}
async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Hugging Face request failed with HTTP ${response.status}.`);
  }
  return response.json();
}

/** Optional online discovery. It is not needed for local model inference. */
export class HuggingFaceCatalog {
  async searchGGUFModels(query: string, limit = 20): Promise<HuggingFaceModelSummary[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('Catalog limit must be an integer between 1 and 100.');
    }
    const url = new URL('https://huggingface.co/api/models');
    if (query.trim()) url.searchParams.set('search', query.trim());
    url.searchParams.set('filter', 'gguf');
    url.searchParams.set('sort', 'downloads');
    url.searchParams.set('direction', '-1');
    url.searchParams.set('limit', String(limit));

    const payload = await getJson(url.toString());
    if (!Array.isArray(payload)) {
      throw new Error('Hugging Face returned an unexpected model catalog response.');
    }
    return payload.flatMap((item): HuggingFaceModelSummary[] => {
      const model = asRecord(item);
      const id = typeof model?.id === 'string'
        ? model.id
        : typeof model?.modelId === 'string'
          ? model.modelId
          : null;
      if (!id) return [];
      return [{
        id,
        downloads: numberOrNull(model?.downloads),
        likes: numberOrNull(model?.likes),
        lastModified: typeof model?.lastModified === 'string' ? model.lastModified : null,
        pipelineTag: typeof model?.pipeline_tag === 'string' ? model.pipeline_tag : null,
        tags: stringArray(model?.tags),
        gated: typeof model?.gated === 'boolean' ? model.gated : null,
      }];
    });
  }

  async listGGUFFiles(modelId: string, revision = 'main'): Promise<HuggingFaceGGUFFile[]> {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(modelId)) {
      throw new Error('Model ID must use the owner/repository format.');
    }
    if (!revision.trim() || revision.includes('..')) {
      throw new Error('Model revision is invalid.');
    }
    const url =
      `https://huggingface.co/api/models/${modelId}/tree/${encodeURIComponent(revision)}?recursive=true&expand=false`;
    const payload = await getJson(url);
    if (!Array.isArray(payload)) throw new Error('Hugging Face returned an unexpected file listing.');

    return payload.flatMap((item): HuggingFaceGGUFFile[] => {
      const file = asRecord(item);
      if (typeof file?.path !== 'string' || !file.path.toLowerCase().endsWith('.gguf')) {
        return [];
      }
      const size = numberOrNull(file.size) ?? numberOrNull(asRecord(file.lfs)?.size);
      const encodedPath = file.path.split('/').map(encodeURIComponent).join('/');
      return [{
        path: file.path,
        sizeBytes: size,
        downloadUrl:
          `https://huggingface.co/${modelId}/resolve/${encodeURIComponent(revision)}/${encodedPath}`,
      }];
    });
  }
}
