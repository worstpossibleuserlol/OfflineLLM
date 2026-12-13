import { ConversationStore } from '../chat/ConversationStore';
import { OfflineLLMNative } from '../native/OfflineLLMNative';

const MIN_PASSPHRASE_LENGTH = 12;

/**
 * Portable backups are encrypted on Android with PBKDF2-HMAC-SHA256 and
 * AES-256-GCM. The passphrase is never persisted by this service.
 */
export class SecureBackupService {
  constructor(private readonly conversations = new ConversationStore()) {}

  private assertPassphrase(passphrase: string): void {
    if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
      throw new Error('Use a backup passphrase with at least 12 characters.');
    }
    if (passphrase.length > 256) {
      throw new Error('Backup passphrase must be 256 characters or less.');
    }
  }

  async exportEncrypted(passphrase: string): Promise<void> {
    this.assertPassphrase(passphrase);
    const plaintext = await this.conversations.createPortableBackupPayloadForEncryption();
    const encrypted = await OfflineLLMNative.encryptBackup(plaintext, passphrase);
    await OfflineLLMNative.saveEncryptedBackup(encrypted);
  }

  async importEncrypted(passphrase: string): Promise<number> {
    this.assertPassphrase(passphrase);
    const encrypted = await OfflineLLMNative.pickEncryptedBackup();
    const plaintext = await OfflineLLMNative.decryptBackup(encrypted, passphrase);
    return this.conversations.restorePortableBackupPayloadAfterDecryption(plaintext, 'merge');
  }
}
