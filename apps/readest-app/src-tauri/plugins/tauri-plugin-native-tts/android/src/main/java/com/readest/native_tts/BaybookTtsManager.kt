package com.readest.native_tts

import android.content.Context
import android.os.Build
import android.os.StatFs
import android.os.SystemClock
import android.util.Log
import app.baybook.data.speech.NativeTts
import app.baybook.data.speech.PcmSink
import app.tauri.plugin.JSObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.regex.Pattern
import kotlin.math.min

/**
 * Manages the Android-only Baybook (ZONOS3-Mini) on-device neural TTS runtime:
 * hardware gating, model downloads with mirror probing and SHA-256 checks,
 * voice embedding extraction, single-threaded synthesis into WAV files, and
 * idle model release.
 */
internal class BaybookTtsManager(
    private val context: Context,
    private val emitEvent: (event: String, data: JSObject) -> Unit,
) {
    data class ModelSpec(
        val fileName: String,
        val repoPath: String,
        val sizeBytes: Long,
        val sha256: String,
    )

    companion object {
        private const val TAG = "BaybookTtsManager"
        private const val EVENT_NAME = "baybook_events"
        private const val PREFS_NAME = "readflow_baybook_tts"
        private const val KEY_USE_NPU = "use_npu"
        private const val KEY_SOURCE = "download_source"
        private const val IDLE_RELEASE_MS = 90_000L
        private const val MAX_CACHE_WAV_FILES = 20
        private const val MIN_FREE_HEADROOM_BYTES = 200L * 1024L * 1024L
        private const val HF_REV = "8843977b1f3340c2bd8d7082692809ad5189e33c"
        private const val SILENCE_BYTES = NativeTts.SAMPLE_RATE * 2 * 15 / 100 // 0.15s

        val MODELS = listOf(
            ModelSpec(
                fileName = "backbone-ptq.gguf",
                repoPath = "gguf/backbone-ptq.gguf",
                sizeBytes = 663_150_624L,
                sha256 = "66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec",
            ),
            ModelSpec(
                fileName = "zac-keep2.gguf",
                repoPath = "gguf/zac-keep2.gguf",
                sizeBytes = 452_325_440L,
                sha256 = "834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd",
            ),
        )

        val TOTAL_MODEL_BYTES: Long = MODELS.sumOf { it.sizeBytes }

        val VOICE_IDS = setOf(
            "zh_male_1",
            "zh_male_2",
            "zh_female_1",
            "zh_female_2",
            "en_rupert",
            "en_wyatt",
            "en_imogen",
            "en_savannah",
        )

        private val I8MM_REGEX = Pattern.compile("\\bi8mm\\b")
        private val ASIMDDP_REGEX = Pattern.compile("\\basimddp\\b")
        private val CJK_UNIT_REGEX = Pattern.compile("[\\u4E00-\\u9FFF\\u3400-\\u4DBF\\u3040-\\u30FF\\uAC00-\\uD7AF]")
        private val WORD_UNIT_REGEX = Pattern.compile("[A-Za-z0-9]+")
    }

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val modelsDir = File(context.filesDir, "baybook-models").apply { mkdirs() }
    private val voicesDir = File(context.filesDir, "baybook-voices").apply { mkdirs() }
    private val cacheDir = File(context.cacheDir, "baybook-tts").apply { mkdirs() }

    private val synthExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "baybook-tts-synth").apply { isDaemon = true }
    }
    private val downloadExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "baybook-tts-dl").apply { isDaemon = true }
    }
    private val idleScheduler = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "baybook-tts-idle").apply { isDaemon = true }
    }

    @Volatile private var handle = 0L
    @Volatile private var askedNpu = false
    @Volatile private var actualOnNpu = false
    private var idleFuture: ScheduledFuture<*>? = null
    private val handleLock = Any()

    private val cancelGen = AtomicInteger(0)
    private val isDownloading = AtomicBoolean(false)
    @Volatile private var downloadCancelled = false
    @Volatile private var downloadState = "idle"
    @Volatile private var downloadFile = ""
    @Volatile private var downloadedBytes = 0L
    @Volatile private var downloadTotalBytes = TOTAL_MODEL_BYTES
    @Volatile private var downloadError: String? = null
    @Volatile private var lastSelectedSource = prefs.getString(KEY_SOURCE, "auto") ?: "auto"

    private val hardwareSupport: Pair<Boolean, String?> by lazy { checkHardwareSupport() }
    private val inferenceThreads: Int by lazy { detectInferenceThreads() }

    private fun checkHardwareSupport(): Pair<Boolean, String?> {
        if (Build.VERSION.SDK_INT < 31) {
            return false to "Android 12 (API 31) or newer is required"
        }
        if (!Build.SUPPORTED_ABIS.any { it == "arm64-v8a" }) {
            return false to "arm64-v8a CPU is required"
        }
        val cpuInfo = try {
            File("/proc/cpuinfo").readText()
        } catch (e: Exception) {
            return false to "Unable to inspect CPU features"
        }
        val hasI8mm = I8MM_REGEX.matcher(cpuInfo).find()
        val hasAsimddp = ASIMDDP_REGEX.matcher(cpuInfo).find()
        if (!hasI8mm || !hasAsimddp) {
            return false to "CPU lacks ARMv8.2 i8mm/asimddp instructions"
        }
        return true to null
    }

    private fun detectInferenceThreads(): Int {
        return try {
            val cpuDir = File("/sys/devices/system/cpu")
            val freqs = cpuDir.listFiles { f -> f.name.matches(Regex("cpu\\d+")) }
                ?.mapNotNull { f ->
                    val freqFile = File(f, "cpufreq/cpuinfo_max_freq")
                    if (freqFile.isFile) freqFile.readText().trim().toLongOrNull() else null
                } ?: emptyList()
            if (freqs.isEmpty()) return 4
            val maxFreq = freqs.maxOrNull() ?: return 4
            val threshold = (maxFreq * 3L) / 4L
            freqs.count { it >= threshold }.coerceIn(2, 6)
        } catch (_: Exception) {
            4
        }
    }

    private fun npuGenSafe(): Int {
        if (!hardwareSupport.first) return 0
        return try {
            NativeTts.npuGeneration()
        } catch (t: Throwable) {
            Log.w(TAG, "npuGeneration probe failed", t)
            0
        }
    }

    private fun isModelDownloaded(): Boolean = MODELS.all { spec ->
        val f = File(modelsDir, spec.fileName)
        f.isFile && f.length() == spec.sizeBytes
    }

    private fun currentDownloadedBytesOnDisk(): Long = MODELS.sumOf { spec ->
        val finalFile = File(modelsDir, spec.fileName)
        if (finalFile.isFile && finalFile.length() == spec.sizeBytes) {
            spec.sizeBytes
        } else {
            val partFile = File(modelsDir, "${spec.fileName}.part")
            if (partFile.isFile) partFile.length() else 0L
        }
    }

    fun getUseNpu(): Boolean {
        if (prefs.contains(KEY_USE_NPU)) return prefs.getBoolean(KEY_USE_NPU, false)
        // Match Baybook Npu.kt: Snapdragon 8 Gen 2 (v73) defaults OFF due to llama.cpp #31645/#33009
        return npuGenSafe() >= 75
    }

    fun setUseNpu(enabled: Boolean): JSObject {
        prefs.edit().putBoolean(KEY_USE_NPU, enabled).apply()
        synchronized(handleLock) {
            if (handle != 0L && askedNpu != enabled) {
                releaseModelLocked()
            }
        }
        return getStatus()
    }

    fun getStatus(): JSObject {
        val (supported, reason) = hardwareSupport
        val downloaded = isModelDownloaded()
        val npuGen = if (supported) npuGenSafe() else 0
        val effectiveDownloadState = when {
            isDownloading.get() -> downloadState
            downloaded -> "ready"
            downloadState == "error" || downloadState == "cancelled" -> downloadState
            else -> "idle"
        }
        return JSObject().apply {
            put("supported", supported)
            reason?.let { put("unsupportedReason", it) }
            put("downloaded", downloaded)
            put("downloading", isDownloading.get())
            put("downloadState", effectiveDownloadState)
            put("downloadFile", downloadFile)
            put("downloadedBytes", if (isDownloading.get()) downloadedBytes else currentDownloadedBytesOnDisk())
            put("totalBytes", TOTAL_MODEL_BYTES)
            downloadError?.let { put("error", it) }
            put("source", lastSelectedSource)
            put("useNpu", getUseNpu())
            put("npuGeneration", npuGen)
            put("onNpu", actualOnNpu)
            put("threads", inferenceThreads)
            put("modelLoaded", handle != 0L)
        }
    }

    private fun urlFor(source: String, spec: ModelSpec): String = when (source) {
        "modelscope" -> "https://modelscope.cn/models/Zyphra/ZONOS3-Mini/resolve/master/${spec.repoPath}"
        "hf-mirror" -> "https://hf-mirror.com/Zyphra/ZONOS3-Mini/resolve/$HF_REV/${spec.repoPath}"
        else -> "https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/$HF_REV/${spec.repoPath}"
    }

    fun probeSources(): JSObject {
        val candidates = listOf("modelscope", "hf-mirror", "huggingface")
        val maxProbeBytes = 512L * 1024L
        val maxProbeMs = 2_500L
        data class ProbeEntry(val src: String, val ok: Boolean, val latencyMs: Long, val bytesPerSec: Long)
        val results = candidates.map { src ->
            val started = SystemClock.elapsedRealtime()
            var ok = false
            var latencyMs = -1L
            var bytesPerSec = 0L
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(urlFor(src, MODELS.last())).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    setRequestProperty("Range", "bytes=0-${maxProbeBytes - 1}")
                    connectTimeout = 5_000
                    readTimeout = 5_000
                    instanceFollowRedirects = true
                }
                val code = conn.responseCode
                if (code in 200..299 || code == 206) {
                    ok = true
                    latencyMs = (SystemClock.elapsedRealtime() - started).coerceAtLeast(1L)
                    val readStart = SystemClock.elapsedRealtime()
                    var readTotal = 0L
                    val buf = ByteArray(32 * 1024)
                    conn.inputStream.use { input ->
                        while (readTotal < maxProbeBytes && SystemClock.elapsedRealtime() - readStart < maxProbeMs) {
                            val n = input.read(buf)
                            if (n < 0) break
                            readTotal += n
                        }
                    }
                    val elapsedMs = (SystemClock.elapsedRealtime() - readStart).coerceAtLeast(1L)
                    bytesPerSec = readTotal * 1000L / elapsedMs
                }
            } catch (_: Exception) {
                ok = false
            } finally {
                conn?.disconnect()
            }
            ProbeEntry(src, ok, latencyMs, bytesPerSec)
        }
        val best = results.filter { it.ok }
            .maxWithOrNull(compareBy<ProbeEntry> { it.bytesPerSec }.thenByDescending { -it.latencyMs })
            ?.src ?: "modelscope"
        val sourcesObj = JSObject()
        results.forEach { entry ->
            sourcesObj.put(entry.src, JSObject().apply {
                put("ok", entry.ok)
                put("latencyMs", entry.latencyMs)
                put("bytesPerSec", entry.bytesPerSec)
            })
        }
        return JSObject().apply {
            put("best", best)
            put("sources", sourcesObj)
        }
    }

    private fun emitStatus() {
        emitEvent(EVENT_NAME, getStatus())
    }

    fun startDownload(requestedSource: String?): JSObject {
        val (supported, reason) = hardwareSupport
        if (!supported) {
            throw IllegalStateException(reason ?: "Unsupported device")
        }
        if (isModelDownloaded()) {
            downloadState = "ready"
            downloadError = null
            emitStatus()
            return getStatus()
        }
        if (!isDownloading.compareAndSet(false, true)) {
            return getStatus()
        }
        downloadCancelled = false
        downloadError = null
        downloadState = "probing"
        val chosenPref = requestedSource?.takeIf { it in setOf("auto", "modelscope", "hf-mirror", "huggingface") }
            ?: lastSelectedSource
        lastSelectedSource = chosenPref
        prefs.edit().putString(KEY_SOURCE, chosenPref).apply()
        emitStatus()

        downloadExecutor.execute {
            try {
                // Ensure enough disk space for remaining bytes plus headroom.
                val remaining = MODELS.sumOf { spec ->
                    val existing = File(modelsDir, spec.fileName)
                    val part = File(modelsDir, "${spec.fileName}.part")
                    when {
                        existing.isFile && existing.length() == spec.sizeBytes -> 0L
                        part.isFile -> (spec.sizeBytes - part.length()).coerceAtLeast(0L)
                        else -> spec.sizeBytes
                    }
                }
                val free = StatFs(modelsDir.absolutePath).availableBytes
                if (free < remaining + MIN_FREE_HEADROOM_BYTES) {
                    throw IllegalStateException("Insufficient storage space")
                }

                val order = if (chosenPref == "auto") {
                    val best = probeSources().optString("best", "modelscope")
                    (listOf(best) + listOf("modelscope", "hf-mirror", "huggingface")).distinct()
                } else {
                    (listOf(chosenPref) + listOf("modelscope", "hf-mirror", "huggingface")).distinct()
                }

                var completedBytes = 0L
                for (spec in MODELS) {
                    val targetFile = File(modelsDir, spec.fileName)
                    if (targetFile.isFile && targetFile.length() == spec.sizeBytes) {
                        completedBytes += spec.sizeBytes
                        downloadedBytes = completedBytes
                        continue
                    }
                    downloadFile = spec.fileName
                    downloadState = "downloading"
                    emitStatus()

                    val partFile = File(modelsDir, "${spec.fileName}.part")
                    var fetched = false
                    var lastErr: Exception? = null
                    for (src in order) {
                        if (downloadCancelled) break
                        try {
                            lastSelectedSource = src
                            downloadFileWithResume(urlFor(src, spec), partFile, spec, completedBytes)
                            fetched = true
                            break
                        } catch (e: Exception) {
                            if (downloadCancelled) break
                            lastErr = e
                            Log.w(TAG, "Download of ${spec.fileName} from $src failed", e)
                        }
                    }
                    if (downloadCancelled) {
                        downloadState = "cancelled"
                        downloadFile = ""
                        emitStatus()
                        return@execute
                    }
                    if (!fetched) {
                        throw lastErr ?: IllegalStateException("Download failed")
                    }

                    downloadState = "verifying"
                    emitStatus()
                    val actualHash = sha256Of(partFile)
                    if (!actualHash.equals(spec.sha256, ignoreCase = true)) {
                        partFile.delete()
                        throw IllegalStateException("Model file checksum mismatch: ${spec.fileName}")
                    }
                    if (targetFile.exists()) targetFile.delete()
                    if (!partFile.renameTo(targetFile)) {
                        throw IllegalStateException("Failed to finalize model file: ${spec.fileName}")
                    }
                    completedBytes += spec.sizeBytes
                    downloadedBytes = completedBytes
                }

                downloadState = "ready"
                downloadFile = ""
                downloadError = null
                lastSelectedSource = chosenPref
            } catch (e: Exception) {
                downloadState = if (downloadCancelled) "cancelled" else "error"
                downloadError = e.message ?: "Download failed"
                Log.e(TAG, "Baybook model download failed", e)
            } finally {
                isDownloading.set(false)
                emitStatus()
            }
        }
        return getStatus()
    }

    private fun downloadFileWithResume(
        urlStr: String,
        partFile: File,
        spec: ModelSpec,
        completedBase: Long,
    ) {
        var existing = if (partFile.isFile) partFile.length() else 0L
        if (existing > spec.sizeBytes) {
            partFile.delete()
            existing = 0L
        }
        if (existing == spec.sizeBytes) return

        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15_000
            readTimeout = 30_000
            instanceFollowRedirects = true
            if (existing > 0L) {
                setRequestProperty("Range", "bytes=$existing-")
            }
        }
        try {
            val code = conn.responseCode
            val append = code == 206 && existing > 0L
            if (code !in 200..299 && code != 206) {
                throw IllegalStateException("HTTP $code")
            }
            val startOffset = if (append) existing else 0L
            var totalRead = startOffset
            var lastEmitMs = 0L
            conn.inputStream.use { input ->
                FileOutputStream(partFile, append).use { output ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (downloadCancelled) return
                        val n = input.read(buf)
                        if (n < 0) break
                        output.write(buf, 0, n)
                        totalRead += n
                        downloadedBytes = completedBase + totalRead
                        val now = SystemClock.elapsedRealtime()
                        if (now - lastEmitMs >= 300L) {
                            lastEmitMs = now
                            emitStatus()
                        }
                    }
                }
            }
            if (totalRead != spec.sizeBytes) {
                throw IllegalStateException("Incomplete download (${totalRead}/${spec.sizeBytes})")
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun sha256Of(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(1024 * 1024)
        FileInputStream(file).use { input ->
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                digest.update(buf, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    fun cancelDownload(): JSObject {
        downloadCancelled = true
        if (!isDownloading.get()) {
            downloadState = if (isModelDownloaded()) "ready" else "idle"
        }
        emitStatus()
        return getStatus()
    }

    fun deleteModels(): JSObject {
        downloadCancelled = true
        cancelSynth()
        synchronized(handleLock) {
            releaseModelLocked()
        }
        MODELS.forEach { spec ->
            File(modelsDir, spec.fileName).delete()
            File(modelsDir, "${spec.fileName}.part").delete()
        }
        cacheDir.listFiles()?.forEach { it.delete() }
        downloadState = "idle"
        downloadFile = ""
        downloadedBytes = 0L
        downloadError = null
        emitStatus()
        return getStatus()
    }

    fun cancelSynth() {
        cancelGen.incrementAndGet()
    }

    private fun scheduleIdleRelease() {
        synchronized(handleLock) {
            idleFuture?.cancel(false)
            idleFuture = idleScheduler.schedule(
                {
                    synchronized(handleLock) {
                        releaseModelLocked()
                    }
                },
                IDLE_RELEASE_MS,
                TimeUnit.MILLISECONDS,
            )
        }
    }

    private fun releaseModelLocked() {
        idleFuture?.cancel(false)
        idleFuture = null
        val h = handle
        handle = 0L
        actualOnNpu = false
        if (h != 0L) {
            try {
                NativeTts.free(h)
            } catch (t: Throwable) {
                Log.w(TAG, "Error freeing NativeTts handle", t)
            }
        }
    }

    private fun openModelLocked(): Long {
        val wantedNpu = getUseNpu()
        if (handle != 0L && askedNpu == wantedNpu) {
            return handle
        }
        releaseModelLocked()
        val (supported, reason) = hardwareSupport
        if (!supported) {
            throw IllegalStateException(reason ?: "Unsupported device")
        }
        if (!isModelDownloaded()) {
            throw IllegalStateException("Baybook model not downloaded")
        }
        val backbone = File(modelsDir, MODELS[0].fileName)
        val codec = File(modelsDir, MODELS[1].fileName)
        val started = SystemClock.elapsedRealtime()
        val h = NativeTts.init(backbone.absolutePath, codec.absolutePath, inferenceThreads, wantedNpu)
        if (h == 0L) {
            throw IllegalStateException("Failed to initialize Baybook runtime")
        }
        askedNpu = wantedNpu
        actualOnNpu = try {
            NativeTts.onNpu(h)
        } catch (_: Throwable) {
            false
        }
        handle = h
        Log.w(
            TAG,
            "Baybook model opened in ${SystemClock.elapsedRealtime() - started} ms, threads=$inferenceThreads, requestedNpu=$wantedNpu, actualOnNpu=$actualOnNpu",
        )
        return h
    }

    private fun ensureVoiceFile(voiceId: String): File {
        val safeId = if (voiceId in VOICE_IDS) voiceId else "zh_female_1"
        val assetPath = "voices/$safeId.npy"
        val outFile = File(voicesDir, "$safeId.npy")
        val assetBytes = context.assets.open(assetPath).use { it.readBytes() }
        if (!outFile.isFile || !outFile.readBytes().contentEquals(assetBytes)) {
            outFile.writeBytes(assetBytes)
        }
        return outFile
    }

    private fun countUnits(text: String): Int {
        var cjk = 0
        val cm = CJK_UNIT_REGEX.matcher(text)
        while (cm.find()) cjk++
        var words = 0
        val wm = WORD_UNIT_REGEX.matcher(text)
        while (wm.find()) words++
        return cjk + words
    }

    private fun writeWavHeader(raf: RandomAccessFile, dataSize: Int) {
        val sampleRate = NativeTts.SAMPLE_RATE
        val channels: Short = 1
        val bitsPerSample: Short = 16
        val byteRate = sampleRate * channels * bitsPerSample / 8
        val blockAlign: Short = (channels * bitsPerSample / 8).toShort()
        val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
            put('R'.code.toByte()); put('I'.code.toByte()); put('F'.code.toByte()); put('F'.code.toByte())
            putInt(36 + dataSize)
            put('W'.code.toByte()); put('A'.code.toByte()); put('V'.code.toByte()); put('E'.code.toByte())
            put('f'.code.toByte()); put('m'.code.toByte()); put('t'.code.toByte()); put(' '.code.toByte())
            putInt(16) // PCM fmt chunk size
            putShort(1) // PCM format
            putShort(channels)
            putInt(sampleRate)
            putInt(byteRate)
            putShort(blockAlign)
            putShort(bitsPerSample)
            put('d'.code.toByte()); put('a'.code.toByte()); put('t'.code.toByte()); put('a'.code.toByte())
            putInt(dataSize)
        }
        raf.seek(0)
        raf.write(header.array())
    }

    private fun pruneCache() {
        val files = cacheDir.listFiles { f -> f.isFile && f.name.endsWith(".wav") }
            ?.sortedByDescending { it.lastModified() } ?: return
        files.drop(MAX_CACHE_WAV_FILES).forEach { it.delete() }
    }

    fun synthesize(text: String, voiceId: String, lang: String, seed: Long = 0L): JSObject {
        val trimmed = text.trim()
        val myGen = cancelGen.get()
        val outFile = File(cacheDir, "synth_${UUID.randomUUID()}.wav")

        val future = synthExecutor.submit<JSObject> {
            val units = countUnits(trimmed)
            if (units == 0) {
                RandomAccessFile(outFile, "rw").use { raf ->
                    writeWavHeader(raf, SILENCE_BYTES)
                    raf.write(ByteArray(SILENCE_BYTES))
                }
                pruneCache()
                return@submit JSObject().apply {
                    put("path", outFile.absolutePath)
                    put("durationMs", SILENCE_BYTES * 1000L / (NativeTts.SAMPLE_RATE * 2L))
                    put("onNpu", actualOnNpu)
                    put("cancelled", false)
                }
            }

            val normLang = if (lang.lowercase().startsWith("zh")) "zh" else "en"
            val maxFrames = min(units * 7 + 30, 2400)
            var totalPcmBytes = 0

            val status: Int
            synchronized(handleLock) {
                idleFuture?.cancel(false)
                val h = openModelLocked()
                val voiceFile = ensureVoiceFile(voiceId)
                RandomAccessFile(outFile, "rw").use { raf ->
                    writeWavHeader(raf, 0)
                    val sink = object : PcmSink {
                        override fun isWanted(): Boolean = cancelGen.get() == myGen
                        override fun onPcm(pcm: ByteArray) {
                            if (pcm.isEmpty()) return
                            raf.write(pcm)
                            totalPcmBytes += pcm.size
                        }
                    }
                    status = NativeTts.synthesize(
                        h,
                        arrayOf(trimmed),
                        voiceFile.absolutePath,
                        normLang,
                        seed,
                        maxFrames,
                        0,
                        sink,
                    )
                    writeWavHeader(raf, totalPcmBytes)
                }
            }
            scheduleIdleRelease()

            if (status == NativeTts.STATUS_CANCELLED) {
                outFile.delete()
                return@submit JSObject().apply {
                    put("path", "")
                    put("durationMs", 0L)
                    put("onNpu", actualOnNpu)
                    put("cancelled", true)
                }
            }
            if (status != NativeTts.STATUS_OK) {
                outFile.delete()
                throw IllegalStateException("Baybook synthesis failed with status $status")
            }
            pruneCache()
            JSObject().apply {
                put("path", outFile.absolutePath)
                put("durationMs", totalPcmBytes * 1000L / (NativeTts.SAMPLE_RATE * 2L))
                put("onNpu", actualOnNpu)
                put("cancelled", false)
            }
        }
        return future.get()
    }

    fun destroy() {
        downloadCancelled = true
        cancelSynth()
        synchronized(handleLock) {
            releaseModelLocked()
        }
        synthExecutor.shutdownNow()
        downloadExecutor.shutdownNow()
        idleScheduler.shutdownNow()
    }
}
