package com.offlinellm

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.content.IntentFilter
import android.media.MediaMetadataRetriever
import android.database.Cursor
import android.net.Uri
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.Executors
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

class OfflineLLMNativeModule(
  private val appContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(appContext), ActivityEventListener {

  companion object {
    private const val REQUEST_PICK_GGUF = 7811
    private const val REQUEST_PICK_BACKUP = 7812
    private const val REQUEST_SAVE_BACKUP = 7813
    private const val REQUEST_PICK_IMAGE = 7814
    private const val REQUEST_PICK_VIDEO = 7815
    private const val REQUEST_PICK_FILE = 7816

    private const val MAX_IMAGE_ATTACHMENT_BYTES = 20L * 1024L * 1024L
    private const val MAX_VIDEO_ATTACHMENT_BYTES = 50L * 1024L * 1024L
    private const val MAX_TEXT_ATTACHMENT_BYTES = 512L * 1024L

    private const val LOCAL_KEY_ALIAS = "offline-llm-conversation-v1"
    private const val PORTABLE_ITERATIONS = 210_000
    private const val MAX_LOCAL_DATA_BYTES = 32 * 1024 * 1024
    private const val MAX_BACKUP_BYTES = 16 * 1024 * 1024
    private const val MAX_ENCRYPTED_BACKUP_BYTES = 24 * 1024 * 1024
    private const val PORTABLE_AAD = "OfflineLLM portable backup v1"
    private const val LOCAL_AAD = "OfflineLLM local conversation vault v1"
  }

  private data class PendingAction(
    val requestCode: Int,
    val promise: Promise,
    val payload: String? = null,
  )

  private var pendingAction: PendingAction? = null
  private val ioExecutor = Executors.newSingleThreadExecutor()
  private val random = SecureRandom()

  init {
    appContext.addActivityEventListener(this)
  }

  override fun getName(): String = "OfflineLLMNative"

  @ReactMethod
  fun getHardwareInfo(promise: Promise) {
    try {
      val activityManager =
        appContext.getSystemService(Activity.ACTIVITY_SERVICE) as ActivityManager
      val memory = ActivityManager.MemoryInfo()
      activityManager.getMemoryInfo(memory)

      val powerManager =
        appContext.getSystemService(Activity.POWER_SERVICE) as PowerManager
      val batteryManager =
        appContext.getSystemService(Activity.BATTERY_SERVICE) as BatteryManager
      val capacity = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
      val batteryIntent = appContext.registerReceiver(
        null,
        IntentFilter(Intent.ACTION_BATTERY_CHANGED),
      )
      val batteryStatus = batteryIntent?.getIntExtra(
        BatteryManager.EXTRA_STATUS,
        BatteryManager.BATTERY_STATUS_UNKNOWN,
      ) ?: BatteryManager.BATTERY_STATUS_UNKNOWN
      val charging =
        batteryStatus == BatteryManager.BATTERY_STATUS_CHARGING ||
        batteryStatus == BatteryManager.BATTERY_STATUS_FULL

      val result = Arguments.createMap()
      result.putString("manufacturer", Build.MANUFACTURER ?: "unknown")
      result.putString("model", Build.MODEL ?: "unknown")
      result.putString("device", Build.DEVICE ?: "unknown")
      result.putInt("androidApiLevel", Build.VERSION.SDK_INT)
      result.putInt("cpuCores", Runtime.getRuntime().availableProcessors().coerceAtLeast(1))
      result.putDouble("totalMemoryMB", memory.totalMem.toDouble() / (1024.0 * 1024.0))
      result.putDouble("availableMemoryMB", memory.availMem.toDouble() / (1024.0 * 1024.0))
      result.putBoolean("powerSaveMode", powerManager.isPowerSaveMode)
      result.putBoolean("lowMemoryWarning", memory.lowMemory)
      result.putBoolean("isCharging", charging)
      result.putString("primaryAbi", Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown")
      result.putString("hardwareChip", Build.HARDWARE ?: "unknown")
      val gpuInfo = readGpuInfo()
      result.putString("gpuVendor", gpuInfo.first)
      result.putString("gpuRenderer", gpuInfo.second)
      result.putString("openGlVersion", gpuInfo.third)
      val storage = StatFs(appContext.filesDir.absolutePath)
      result.putDouble("storageAvailableMB", storage.availableBytes.toDouble() / (1024.0 * 1024.0))
      result.putDouble("storageTotalMB", storage.totalBytes.toDouble() / (1024.0 * 1024.0))

      if (capacity in 0..100) result.putInt("batteryLevelPercent", capacity)
      else result.putNull("batteryLevelPercent")

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        result.putInt("thermalStatus", powerManager.currentThermalStatus)
      } else {
        result.putNull("thermalStatus")
      }

      promise.resolve(result)
    } catch (error: Exception) {
      promise.reject("E_HARDWARE", "Could not read Android hardware state.", error)
    }
  }

  /** Read actual GL renderer strings using a temporary off-screen ES2 context. */
  private fun readGpuInfo(): Triple<String, String, String> {
    var trackedDisplay: EGLDisplay? = null
    var trackedSurface: EGLSurface? = null
    var trackedContext: android.opengl.EGLContext? = null
    var initialized = false
    try {
      val display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
      trackedDisplay = display
      if (display == EGL14.EGL_NO_DISPLAY) return Triple("unknown", "unknown", "unknown")
      val versions = IntArray(2)
      initialized = EGL14.eglInitialize(display, versions, 0, versions, 1)
      if (!initialized) return Triple("unknown", "unknown", "unknown")

      val configAttributes = intArrayOf(
        EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
        EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
        EGL14.EGL_RED_SIZE, 8,
        EGL14.EGL_GREEN_SIZE, 8,
        EGL14.EGL_BLUE_SIZE, 8,
        EGL14.EGL_NONE,
      )
      val configs = arrayOfNulls<EGLConfig>(1)
      val count = IntArray(1)
      if (!EGL14.eglChooseConfig(display, configAttributes, 0, configs, 0, 1, count, 0) ||
          count[0] == 0) return Triple("unknown", "unknown", "unknown")
      val config = configs[0] ?: return Triple("unknown", "unknown", "unknown")

      val context = EGL14.eglCreateContext(
        display, config, EGL14.EGL_NO_CONTEXT,
        intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0,
      )
      trackedContext = context
      if (context == EGL14.EGL_NO_CONTEXT) return Triple("unknown", "unknown", "unknown")

      val surface = EGL14.eglCreatePbufferSurface(
        display, config,
        intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0,
      )
      trackedSurface = surface
      if (surface == EGL14.EGL_NO_SURFACE ||
          !EGL14.eglMakeCurrent(display, surface, surface, context)) {
        return Triple("unknown", "unknown", "unknown")
      }

      return Triple(
        GLES20.glGetString(GLES20.GL_VENDOR) ?: "unknown",
        GLES20.glGetString(GLES20.GL_RENDERER) ?: "unknown",
        GLES20.glGetString(GLES20.GL_VERSION) ?: "unknown",
      )
    } catch (_: Exception) {
      return Triple("unknown", "unknown", "unknown")
    } finally {
      val display = trackedDisplay
      if (display != null && display != EGL14.EGL_NO_DISPLAY && initialized) {
        EGL14.eglMakeCurrent(
          display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT,
        )
        val surface = trackedSurface
        if (surface != null && surface != EGL14.EGL_NO_SURFACE) {
          EGL14.eglDestroySurface(display, surface)
        }
        val context = trackedContext
        if (context != null && context != EGL14.EGL_NO_CONTEXT) {
          EGL14.eglDestroyContext(display, context)
        }
        EGL14.eglTerminate(display)
      }
    }
  }

  @ReactMethod
  fun pickGgufModel(promise: Promise) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      putExtra(
        Intent.EXTRA_MIME_TYPES,
        arrayOf("application/octet-stream", "application/x-gguf"),
      )
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    launchPicker(REQUEST_PICK_GGUF, promise, intent)
  }

  /** Android's Photo Picker/Storage Access Framework grants access only to selected media. */
  @ReactMethod
  fun pickImage(promise: Promise) {
    val intent = mediaPickerIntent("image/*")
    launchPicker(REQUEST_PICK_IMAGE, promise, intent)
  }

  @ReactMethod
  fun pickVideo(promise: Promise) {
    val intent = mediaPickerIntent("video/*")
    launchPicker(REQUEST_PICK_VIDEO, promise, intent)
  }

  @ReactMethod
  fun pickFile(promise: Promise) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      putExtra(
        Intent.EXTRA_MIME_TYPES,
        arrayOf(
          "text/*",
          "application/json",
          "application/xml",
          "application/javascript",
          "application/x-yaml",
          "application/csv",
        ),
      )
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    launchPicker(REQUEST_PICK_FILE, promise, intent)
  }

  private fun mediaPickerIntent(mimeType: String): Intent {
    return if (Build.VERSION.SDK_INT >= 33) {
      Intent(MediaStore.ACTION_PICK_IMAGES).apply {
        type = mimeType
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
    } else {
      Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = mimeType
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
    }
  }

  @ReactMethod
  fun pickEncryptedBackup(promise: Promise) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    launchPicker(REQUEST_PICK_BACKUP, promise, intent)
  }

  @ReactMethod
  fun saveEncryptedBackup(envelope: String, promise: Promise) {
    if (envelope.toByteArray(Charsets.UTF_8).size > MAX_ENCRYPTED_BACKUP_BYTES) {
      promise.reject("E_BACKUP_SIZE", "Encrypted backup exceeds the supported file size.")
      return
    }
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "application/octet-stream"
      putExtra(Intent.EXTRA_TITLE, "offline-llm-backup.offlinellm.enc")
      addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
    }
    launchPicker(REQUEST_SAVE_BACKUP, promise, intent, envelope)
  }

  private fun launchPicker(
    requestCode: Int,
    promise: Promise,
    intent: Intent,
    payload: String? = null,
  ) {
    if (pendingAction != null) {
      promise.reject("E_PICKER_BUSY", "Another Android document picker is already open.")
      return
    }
    val activity = currentActivity
    if (activity == null) {
      promise.reject("E_NO_ACTIVITY", "The Android activity is not available.")
      return
    }
    pendingAction = PendingAction(requestCode, promise, payload)
    try {
      activity.startActivityForResult(intent, requestCode)
    } catch (error: Exception) {
      pendingAction = null
      promise.reject("E_PICKER", "Could not open the Android document picker.", error)
    }
  }

  override fun onActivityResult(
    activity: Activity?,
    requestCode: Int,
    resultCode: Int,
    data: Intent?,
  ) {
    val pending = pendingAction
    if (pending == null || pending.requestCode != requestCode) return
    pendingAction = null

    val uri = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) {
      pending.promise.reject("E_CANCELLED", "Document selection was cancelled.")
      return
    }

    ioExecutor.execute {
      try {
        when (requestCode) {
          REQUEST_PICK_GGUF -> {
            val picked = copyGgufIntoPrivateStorage(uri)
            val result = Arguments.createMap()
            result.putString("name", picked.first)
            result.putString("path", picked.second)
            result.putString("uri", "file://" + picked.second)
            result.putDouble("sizeBytes", File(picked.second).length().toDouble())
            resolveOnUi(pending.promise, result)
          }
          REQUEST_PICK_BACKUP -> {
            val encrypted = readEncryptedBackup(uri)
            resolveOnUi(pending.promise, encrypted)
          }
          REQUEST_SAVE_BACKUP -> {
            val payload = pending.payload
              ?: throw IllegalStateException("Encrypted backup data is missing.")
            writeEncryptedBackup(uri, payload)
            resolveOnUi(pending.promise, true)
          }
          REQUEST_PICK_IMAGE, REQUEST_PICK_VIDEO, REQUEST_PICK_FILE -> {
            val expectedKind = when (requestCode) {
              REQUEST_PICK_IMAGE -> "image"
              REQUEST_PICK_VIDEO -> "video"
              else -> "file"
            }
            val picked = copyAttachmentIntoPrivateStorage(uri, expectedKind)
            resolveOnUi(pending.promise, picked)
          }
        }
      } catch (error: Exception) {
        rejectOnUi(pending.promise, "E_DOCUMENT", error.message ?: "Document operation failed.", error)
      }
    }
  }

  override fun onNewIntent(intent: Intent?) = Unit

  private fun resolveOnUi(promise: Promise, value: Any?) {
    appContext.runOnUiQueueThread { promise.resolve(value) }
  }

  private fun rejectOnUi(promise: Promise, code: String, message: String, error: Throwable) {
    appContext.runOnUiQueueThread { promise.reject(code, message, error) }
  }

  private fun queryDisplayName(uri: Uri): String? {
    var cursor: Cursor? = null
    return try {
      cursor = appContext.contentResolver.query(
        uri,
        arrayOf(OpenableColumns.DISPLAY_NAME),
        null,
        null,
        null,
      )
      if (cursor != null && cursor.moveToFirst()) {
        val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (index >= 0) cursor.getString(index) else null
      } else null
    } finally {
      cursor?.close()
    }
  }

  private fun copyAttachmentIntoPrivateStorage(uri: Uri, expectedKind: String): com.facebook.react.bridge.WritableMap {
    val originalName = queryDisplayName(uri)
      ?: throw IllegalArgumentException("The selected item has no readable filename.")
    val extension = originalName.substringAfterLast('.', "").lowercase()
    val detectedMime = appContext.contentResolver.getType(uri)
      ?: when (extension) {
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "mp4", "m4v" -> "video/mp4"
        "mov" -> "video/quicktime"
        "webm" -> "video/webm"
        "txt", "md", "log" -> "text/plain"
        "json" -> "application/json"
        "csv" -> "text/csv"
        else -> "application/octet-stream"
      }
    val actualKind = when {
      detectedMime.startsWith("image/") -> "image"
      detectedMime.startsWith("video/") -> "video"
      else -> "file"
    }
    if (actualKind != expectedKind) {
      throw IllegalArgumentException("The selected item is not a $expectedKind attachment.")
    }

    val supportedTextExtensions = setOf(
      "txt", "md", "markdown", "log", "csv", "tsv", "json", "yaml", "yml",
      "xml", "html", "htm", "css", "js", "jsx", "ts", "tsx", "mjs", "cjs",
      "py", "java", "kt", "kts", "c", "h", "cpp", "hpp", "rs", "go", "sh",
      "sql", "gradle", "toml", "ini", "properties", "env", "diff", "patch",
    )
    if (expectedKind == "file" && extension !in supportedTextExtensions) {
      throw IllegalArgumentException(
        "This build reads text and source-code files only. PDF and Office documents are not supported yet.",
      )
    }

    if (expectedKind == "video") {
      val retriever = MediaMetadataRetriever()
      try {
        retriever.setDataSource(appContext, uri)
        val durationMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
          ?: throw IllegalArgumentException("Could not read the selected video's duration.")
        if (durationMs > 15_000L) {
          throw IllegalArgumentException("Videos must be 15 seconds or shorter to protect mobile memory and context limits.")
        }
      } finally {
        retriever.release()
      }
    }

    val maximumBytes = when (expectedKind) {
      "image" -> MAX_IMAGE_ATTACHMENT_BYTES
      "video" -> MAX_VIDEO_ATTACHMENT_BYTES
      else -> MAX_TEXT_ATTACHMENT_BYTES
    }
    val safeName = originalName.replace(Regex("[^A-Za-z0-9._-]"), "_")
      .takeLast(180)
      .ifBlank { "attachment.$extension" }

    val directory = File(appContext.filesDir, "attachments")
    if (!directory.exists() && !directory.mkdirs()) {
      throw IllegalStateException("Could not create app-private attachment storage.")
    }
    val attachmentId = UUID.randomUUID().toString()
    val destination = File(directory, attachmentId + "_" + safeName)
    val input = appContext.contentResolver.openInputStream(uri)
      ?: throw IllegalStateException("Android could not open the selected attachment.")
    try {
      input.use { source ->
        FileOutputStream(destination).use { output ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val count = source.read(buffer)
            if (count < 0) break
            if (count == 0) continue
            total += count
            if (total > maximumBytes) {
              throw IllegalArgumentException(
                when (expectedKind) {
                  "image" -> "Images must be 20 MiB or smaller."
                  "video" -> "Videos must be 50 MiB or smaller."
                  else -> "Text and code files must be 512 KiB or smaller."
                },
              )
            }
            output.write(buffer, 0, count)
          }
          output.fd.sync()
        }
      }
      val finalSize = destination.length()
      if (finalSize <= 0L) throw IllegalArgumentException("The selected attachment is empty.")
      val result = Arguments.createMap()
      result.putString("id", attachmentId)
      result.putString("kind", expectedKind)
      result.putString("name", safeName)
      result.putString("mimeType", detectedMime)
      result.putString("uri", "file://" + destination.absolutePath)
      result.putString("path", destination.absolutePath)
      result.putDouble("sizeBytes", finalSize.toDouble())
      return result
    } catch (error: Exception) {
      if (destination.exists()) destination.delete()
      throw error
    }
  }

  private fun copyGgufIntoPrivateStorage(uri: Uri): Pair<String, String> {
    val originalName = queryDisplayName(uri)
      ?: throw IllegalArgumentException("The selected file has no readable name.")
    if (!originalName.lowercase().endsWith(".gguf")) {
      throw IllegalArgumentException("Choose a .gguf model file.")
    }
    val safeName = originalName.replace(Regex("[^A-Za-z0-9._-]"), "_")
      .takeLast(180)
      .takeIf { it.isNotBlank() && it.lowercase().endsWith(".gguf") }
      ?: throw IllegalArgumentException("The selected GGUF filename is invalid.")

    val directory = File(appContext.filesDir, "models")
    if (!directory.exists() && !directory.mkdirs()) {
      throw IllegalStateException("Could not create app-private model storage.")
    }

    val stat = StatFs(directory.absolutePath)
    val destinationName = if (File(directory, safeName).exists()) {
      safeName.removeSuffix(".gguf") + "_" + UUID.randomUUID().toString().take(8) + ".gguf"
    } else safeName
    val destination = File(directory, destinationName)

    val input = appContext.contentResolver.openInputStream(uri)
      ?: throw IllegalStateException("Android could not open the selected model.")
    try {
      input.use { source ->
        FileOutputStream(destination).use { output ->
          val buffer = ByteArray(1024 * 1024)
          var total = 0L
          while (true) {
            val count = source.read(buffer)
            if (count < 0) break
            if (count == 0) continue
            total += count
            if (stat.availableBytes < total + (128L * 1024L * 1024L)) {
              throw IllegalStateException("Not enough free app storage to safely copy this GGUF model.")
            }
            output.write(buffer, 0, count)
          }
          output.fd.sync()
        }
      }
      val finalSize = destination.length()
      if (finalSize <= 0L) throw IllegalStateException("The selected model file is empty.")
      return Pair(destinationName, destination.absolutePath)
    } catch (error: Exception) {
      if (destination.exists()) destination.delete()
      throw error
    }
  }

  private fun readEncryptedBackup(uri: Uri): String {
    val name = queryDisplayName(uri)
    if (name == null || !name.lowercase().endsWith(".offlinellm.enc")) {
      throw IllegalArgumentException("Choose an .offlinellm.enc encrypted backup.")
    }

    val input = appContext.contentResolver.openInputStream(uri)
      ?: throw IllegalStateException("Android could not open the encrypted backup.")
    val output = ByteArrayOutputStream()
    input.use { source ->
      val buffer = ByteArray(64 * 1024)
      var total = 0
      while (true) {
        val count = source.read(buffer)
        if (count < 0) break
        total += count
        if (total > MAX_ENCRYPTED_BACKUP_BYTES) {
          throw IllegalArgumentException("Encrypted backup exceeds the supported file size.")
        }
        output.write(buffer, 0, count)
      }
    }
    return output.toString(Charsets.UTF_8.name())
  }

  private fun writeEncryptedBackup(uri: Uri, envelope: String) {
    val bytes = envelope.toByteArray(Charsets.UTF_8)
    if (bytes.size > MAX_ENCRYPTED_BACKUP_BYTES) {
      throw IllegalArgumentException("Encrypted backup exceeds the supported file size.")
    }
    val output = appContext.contentResolver.openOutputStream(uri, "wt")
      ?: throw IllegalStateException("Android could not create the encrypted backup file.")
    output.use { stream ->
      stream.write(bytes)
      stream.flush()
    }
  }

  @ReactMethod
  fun encryptLocalData(plaintext: String, promise: Promise) {
    try {
      val bytes = plaintext.toByteArray(Charsets.UTF_8)
      if (bytes.size > MAX_LOCAL_DATA_BYTES) {
        throw IllegalArgumentException("Local conversation data exceeds the encrypted storage limit.")
      }
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, getOrCreateLocalKey())
      cipher.updateAAD(LOCAL_AAD.toByteArray(Charsets.UTF_8))
      val encrypted = cipher.doFinal(bytes)

      val envelope = JSONObject()
        .put("format", "offlinellm-local-vault")
        .put("version", 1)
        .put("algorithm", "AES-256-GCM-AndroidKeyStore")
        .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
        .put("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP))
      promise.resolve(envelope.toString())
    } catch (error: Exception) {
      promise.reject("E_LOCAL_ENCRYPT", "Could not encrypt local conversation history.", error)
    }
  }

  @ReactMethod
  fun decryptLocalData(envelopeText: String, promise: Promise) {
    try {
      val envelope = JSONObject(envelopeText)
      if (
        envelope.optString("format") != "offlinellm-local-vault" ||
        envelope.optInt("version") != 1 ||
        envelope.optString("algorithm") != "AES-256-GCM-AndroidKeyStore"
      ) {
        throw IllegalArgumentException("Unsupported local conversation vault format.")
      }
      val iv = Base64.decode(envelope.getString("iv"), Base64.DEFAULT)
      val ciphertext = Base64.decode(envelope.getString("ciphertext"), Base64.DEFAULT)
      if (iv.size != 12 || ciphertext.size > MAX_LOCAL_DATA_BYTES + 16) {
        throw IllegalArgumentException("Encrypted local conversation data is invalid.")
      }

      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, getOrCreateLocalKey(), GCMParameterSpec(128, iv))
      cipher.updateAAD(LOCAL_AAD.toByteArray(Charsets.UTF_8))
      val plaintext = cipher.doFinal(ciphertext)
      if (plaintext.size > MAX_LOCAL_DATA_BYTES) {
        throw IllegalArgumentException("Decrypted local conversation data exceeds the storage limit.")
      }
      promise.resolve(String(plaintext, Charsets.UTF_8))
    } catch (error: Exception) {
      promise.reject("E_LOCAL_DECRYPT", "Could not unlock local conversation history. Encrypted data was left untouched.", error)
    }
  }

  private fun getOrCreateLocalKey(): SecretKey {
    val keyStore = KeyStore.getInstance("AndroidKeyStore")
    keyStore.load(null)
    val existing = keyStore.getKey(LOCAL_KEY_ALIAS, null) as? SecretKey
    if (existing != null) return existing

    val generator = javax.crypto.KeyGenerator.getInstance(
      KeyProperties.KEY_ALGORITHM_AES,
      "AndroidKeyStore",
    )
    generator.init(
      KeyGenParameterSpec.Builder(
        LOCAL_KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .setRandomizedEncryptionRequired(true)
        .build(),
    )
    return generator.generateKey()
  }

  @ReactMethod
  fun encryptBackup(plaintext: String, passphrase: String, promise: Promise) {
    try {
      if (passphrase.length < 12 || passphrase.length > 256) {
        throw IllegalArgumentException("Backup passphrase must be between 12 and 256 characters.")
      }
      val plaintextBytes = plaintext.toByteArray(Charsets.UTF_8)
      if (plaintextBytes.size > MAX_BACKUP_BYTES) {
        throw IllegalArgumentException("Backup data exceeds the supported encrypted backup size.")
      }

      val salt = ByteArray(16).also { random.nextBytes(it) }
      val iv = ByteArray(12).also { random.nextBytes(it) }
      val key = derivePortableKey(passphrase, salt)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
      cipher.updateAAD(PORTABLE_AAD.toByteArray(Charsets.UTF_8))
      val ciphertext = cipher.doFinal(plaintextBytes)

      val envelope = JSONObject()
        .put("format", "offlinellm-encrypted-backup")
        .put("version", 1)
        .put("algorithm", "AES-256-GCM")
        .put("kdf", "PBKDF2-HMAC-SHA256")
        .put("iterations", PORTABLE_ITERATIONS)
        .put("salt", Base64.encodeToString(salt, Base64.NO_WRAP))
        .put("iv", Base64.encodeToString(iv, Base64.NO_WRAP))
        .put("ciphertext", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
      promise.resolve(envelope.toString())
    } catch (error: Exception) {
      promise.reject("E_BACKUP_ENCRYPT", "Could not encrypt the portable backup.", error)
    }
  }

  @ReactMethod
  fun decryptBackup(envelopeText: String, passphrase: String, promise: Promise) {
    try {
      if (passphrase.length < 12 || passphrase.length > 256) {
        throw IllegalArgumentException("Backup passphrase must be between 12 and 256 characters.")
      }
      if (envelopeText.toByteArray(Charsets.UTF_8).size > MAX_ENCRYPTED_BACKUP_BYTES) {
        throw IllegalArgumentException("Encrypted backup exceeds the supported file size.")
      }

      val envelope = JSONObject(envelopeText)
      if (
        envelope.optString("format") != "offlinellm-encrypted-backup" ||
        envelope.optInt("version") != 1 ||
        envelope.optString("algorithm") != "AES-256-GCM" ||
        envelope.optString("kdf") != "PBKDF2-HMAC-SHA256" ||
        envelope.optInt("iterations") != PORTABLE_ITERATIONS
      ) {
        throw IllegalArgumentException("Unsupported encrypted backup format.")
      }

      val salt = Base64.decode(envelope.getString("salt"), Base64.DEFAULT)
      val iv = Base64.decode(envelope.getString("iv"), Base64.DEFAULT)
      val ciphertext = Base64.decode(envelope.getString("ciphertext"), Base64.DEFAULT)
      if (salt.size != 16 || iv.size != 12 ||
          ciphertext.size < 16 || ciphertext.size > MAX_BACKUP_BYTES + 16) {
        throw IllegalArgumentException("Encrypted backup data is invalid.")
      }

      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, derivePortableKey(passphrase, salt), GCMParameterSpec(128, iv))
      cipher.updateAAD(PORTABLE_AAD.toByteArray(Charsets.UTF_8))
      val plaintext = try {
        cipher.doFinal(ciphertext)
      } catch (badTag: AEADBadTagException) {
        throw IllegalArgumentException("Wrong passphrase or damaged encrypted backup.", badTag)
      }
      if (plaintext.size > MAX_BACKUP_BYTES) {
        throw IllegalArgumentException("Decrypted backup exceeds the supported size.")
      }
      promise.resolve(String(plaintext, Charsets.UTF_8))
    } catch (error: Exception) {
      promise.reject("E_BACKUP_DECRYPT", error.message ?: "Could not decrypt the backup.", error)
    }
  }

  private fun derivePortableKey(passphrase: String, salt: ByteArray): SecretKeySpec {
    val spec = PBEKeySpec(passphrase.toCharArray(), salt, PORTABLE_ITERATIONS, 256)
    return try {
      val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
      SecretKeySpec(factory.generateSecret(spec).encoded, "AES")
    } finally {
      spec.clearPassword()
    }
  }

  override fun invalidate() {
    appContext.removeActivityEventListener(this)
    ioExecutor.shutdown()
    super.invalidate()
  }
}
