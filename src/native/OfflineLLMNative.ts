import { NativeModules, Platform } from 'react-native';

export type AndroidHardwareInfo = {
  manufacturer: string;
  model: string;
  device: string;
  androidApiLevel: number;
  cpuCores: number;
  totalMemoryMB: number;
  availableMemoryMB: number;
  thermalStatus: number | null;
  powerSaveMode: boolean;
  batteryLevelPercent: number | null;
  isCharging: boolean;
  lowMemoryWarning: boolean;
  primaryAbi: string;
  hardwareChip: string;
  gpuVendor: string;
  gpuRenderer: string;
  openGlVersion: string;
  storageAvailableMB: number;
  storageTotalMB: number;
};

export type ImportedGgufFile = {
  name: string;
  uri: string;
  path: string;
  sizeBytes: number;
};

export type ImportedAttachment = {
  id: string;
  kind: 'image' | 'video' | 'file';
  name: string;
  mimeType: string;
  uri: string;
  path: string;
  sizeBytes: number;
};

type OfflineLLMNativeSpec = {
  getHardwareInfo(): Promise<AndroidHardwareInfo>;
  pickGgufModel(): Promise<ImportedGgufFile>;
  pickImage(): Promise<ImportedAttachment>;
  pickVideo(): Promise<ImportedAttachment>;
  pickFile(): Promise<ImportedAttachment>;
  encryptLocalData(plaintext: string): Promise<string>;
  decryptLocalData(envelope: string): Promise<string>;
  encryptBackup(plaintext: string, passphrase: string): Promise<string>;
  decryptBackup(envelope: string, passphrase: string): Promise<string>;
  saveEncryptedBackup(envelope: string): Promise<boolean>;
  pickEncryptedBackup(): Promise<string>;
};

function requireNative(): OfflineLLMNativeSpec {
  if (Platform.OS !== 'android') {
    throw new Error('OfflineLLM currently requires its Android native module.');
  }
  const native = NativeModules.OfflineLLMNative as OfflineLLMNativeSpec | undefined;
  if (!native) {
    throw new Error('OfflineLLM Android native module is missing. Rebuild the Android app after installing native changes.');
  }
  return native;
}

export const OfflineLLMNative = {
  getHardwareInfo(): Promise<AndroidHardwareInfo> {
    return requireNative().getHardwareInfo();
  },
  pickGgufModel(): Promise<ImportedGgufFile> {
    return requireNative().pickGgufModel();
  },
  pickImage(): Promise<ImportedAttachment> {
    return requireNative().pickImage();
  },
  pickVideo(): Promise<ImportedAttachment> {
    return requireNative().pickVideo();
  },
  pickFile(): Promise<ImportedAttachment> {
    return requireNative().pickFile();
  },
  encryptLocalData(plaintext: string): Promise<string> {
    return requireNative().encryptLocalData(plaintext);
  },
  decryptLocalData(envelope: string): Promise<string> {
    return requireNative().decryptLocalData(envelope);
  },
  encryptBackup(plaintext: string, passphrase: string): Promise<string> {
    return requireNative().encryptBackup(plaintext, passphrase);
  },
  decryptBackup(envelope: string, passphrase: string): Promise<string> {
    return requireNative().decryptBackup(envelope, passphrase);
  },
  saveEncryptedBackup(envelope: string): Promise<boolean> {
    return requireNative().saveEncryptedBackup(envelope);
  },
  pickEncryptedBackup(): Promise<string> {
    return requireNative().pickEncryptedBackup();
  },
};
