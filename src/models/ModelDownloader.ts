import * as RNFS from '@dr.pogodin/react-native-fs';
import { loadLlamaModelInfo } from 'llama.rn';

export type DownloadProgress = {
  bytesWritten: number;
  totalBytes: number | null;
  percentage: number | null;
};
export type ModelDownloadOptions = {
  url: string;
  fileName: string;
  expectedBytes?: number;
  onProgress?: (progress: DownloadProgress) => void;
  /** Called when the native download job is registered, so the host can cancel it. */
  onStarted?: (downloadId: string) => void;
};
export type DownloadedModelFile = { path: string; uri: string; sizeBytes: number };

function sanitizeFileName(input: string): string {
  const name = input.trim().replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!name || !name.toLowerCase().endsWith('.gguf')) {
    throw new Error('The download filename must be a valid .gguf filename.');
  }
  return name;
}

function assertHttpsUrl(input: string): string {
  let parsed: URL;
  try { parsed = new URL(input); } catch {
    throw new Error('The model download URL is invalid.');
  }
  if (parsed.protocol !== 'https:') throw new Error('Model downloads must use HTTPS.');
  if (parsed.username || parsed.password) {
    throw new Error('Credentials must not be embedded in model download URLs.');
  }
  return parsed.toString();
}

export class ModelDownloader {
  private activeDownloads = new Map<string, number>();

  async download(options: ModelDownloadOptions): Promise<DownloadedModelFile> {
    const url = assertHttpsUrl(options.url);
    const fileName = sanitizeFileName(options.fileName);
    const directory = `${RNFS.DocumentDirectoryPath}/OfflineLLM/models`;
    await RNFS.mkdir(directory);

    const destination = `${directory}/${fileName}`;
    if (await RNFS.exists(destination)) {
      throw new Error(`A model named "${fileName}" already exists in app storage.`);
    }

    const downloadId = `download-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const task = RNFS.downloadFile({
      fromUrl: url,
      toFile: destination,
      progressDivider: 1,
      progress: (event) => {
        const totalBytes = event.contentLength > 0 ? event.contentLength : null;
        const bytesWritten = Math.max(0, event.bytesWritten);
        try {
          options.onProgress?.({
            bytesWritten,
            totalBytes,
            percentage: totalBytes ? Math.min(100, (bytesWritten / totalBytes) * 100) : null,
          });
        } catch {
          // UI progress callback failures must not abort the native transfer.
        }
      },
    });
    this.activeDownloads.set(downloadId, task.jobId);
    try {
      options.onStarted?.(downloadId);
    } catch {
      // A host notification failure must not abort the native transfer.
    }

    try {
      const result = await task.promise;
      if (result.statusCode < 200 || result.statusCode >= 300) {
        throw new Error(`Model download failed with HTTP status ${result.statusCode}.`);
      }
      const stat = await RNFS.stat(destination);
      const sizeBytes = Number(stat.size);
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
        throw new Error('The downloaded model file is empty or has an invalid size.');
      }
      if (options.expectedBytes !== undefined &&
          options.expectedBytes > 0 &&
          sizeBytes !== options.expectedBytes) {
        throw new Error(
          `Downloaded file size mismatch: expected ${options.expectedBytes} bytes, received ${sizeBytes} bytes.`,
        );
      }

      const uri = `file://${destination}`;
      await loadLlamaModelInfo(uri);
      return { path: destination, uri, sizeBytes };
    } catch (error) {
      if (await RNFS.exists(destination)) {
        await RNFS.unlink(destination).catch(() => undefined);
      }
      throw error;
    } finally {
      this.activeDownloads.delete(downloadId);
    }
  }

  async cancel(downloadId: string): Promise<boolean> {
    const jobId = this.activeDownloads.get(downloadId);
    if (jobId === undefined) return false;
    await RNFS.stopDownload(jobId);
    return true;
  }
}
