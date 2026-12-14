// Modified in worstpossibleuserlol/OfflineLLM; derived from https://github.com/jegly/OfflineLLM under Apache-2.0.
package com.worstpossibleuserlol.offlinellm.smollm

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class GGUFReader : AutoCloseable {
    companion object {
        init {
            System.loadLibrary("ggufreader")
        }
    }

    private var nativeHandle: Long = 0L

    suspend fun load(modelPath: String) = withContext(Dispatchers.IO) {
        require(modelPath.isNotBlank()) { "A GGUF model path is required." }
        val newHandle = getGGUFContextNativeHandle(modelPath)
        check(newHandle != 0L) { "The selected file is not a readable GGUF model." }

        val previousHandle = synchronized(this@GGUFReader) {
            val previous = nativeHandle
            nativeHandle = newHandle
            previous
        }
        if (previousHandle != 0L) freeNativeHandle(previousHandle)
    }

    override fun close() {
        val handle = synchronized(this) {
            val current = nativeHandle
            nativeHandle = 0L
            current
        }
        if (handle != 0L) freeNativeHandle(handle)
    }

    fun getContextSize(): Long? {
        check(nativeHandle != 0L) { "Use GGUFReader.load() to initialize the reader" }
        val contextSize = getContextSize(nativeHandle)
        return if (contextSize == -1L) null else contextSize
    }

    fun getChatTemplate(): String? {
        check(nativeHandle != 0L) { "Use GGUFReader.load() to initialize the reader" }
        val chatTemplate = getChatTemplate(nativeHandle)
        return chatTemplate.ifEmpty { null }
    }

    private external fun getGGUFContextNativeHandle(modelPath: String): Long
    private external fun getContextSize(nativeHandle: Long): Long
    private external fun getChatTemplate(nativeHandle: Long): String
    private external fun freeNativeHandle(nativeHandle: Long)
}
