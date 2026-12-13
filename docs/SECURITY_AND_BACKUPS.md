# Local privacy and encrypted backups

## Conversation data at rest

New conversation writes are encrypted before they enter AsyncStorage. Android Keystore holds a non-exportable 256-bit AES key. The native module uses AES/GCM/NoPadding with a fresh 96-bit IV for each encryption and authenticated additional data identifying the OfflineLLM local vault format.

The encryption key is scoped to the app installation. It is not included in backup files and is not shared between devices.

### Legacy migration

Older versions stored conversations in plaintext under the legacy v1 AsyncStorage key. On first successful read, OfflineLLM validates those records, encrypts the data with the Android Keystore key, writes the encrypted v2 value, and removes the old key only after the encrypted write succeeds. If decryption or validation fails, existing encrypted data is not overwritten.

Android app backup is disabled in the manifest because the local Keystore key is installation-bound.

## Portable encrypted backup files

The export flow serializes conversation records in memory, encrypts the contents, and only then opens Android's Save Document picker. The resulting .offlinellm.enc envelope contains cryptographic parameters and ciphertext—not readable chat text.

Portable encryption uses:

- PBKDF2-HMAC-SHA256 with 210,000 iterations and a random 128-bit salt to derive a 256-bit key.
- AES-256-GCM with a fresh 96-bit IV and authenticated additional data.
- A minimum 12-character passphrase, which is never persisted by the backup service.
- Authentication-tag verification on import. A wrong password or altered file fails decryption.

Keep the passphrase separately. There is no password reset or recovery key; losing the passphrase makes that portable backup unreadable.

## Limits and operational notes

The portable backup payload is limited to 16 MiB before encryption; the encrypted envelope is limited to 24 MiB. The in-app conversation data also has a separate serialized-size limit.

Backups are not uploaded automatically. Export and import use Android's system document picker. The service does not create a plaintext JSON backup on disk. The in-memory JSON serialization is passed directly to the native encryption method and is not written as a file.

This implementation has not yet undergone an independent security audit or physical-device Keystore test. Treat the cryptographic format as an application implementation, not a certified audited vault.
