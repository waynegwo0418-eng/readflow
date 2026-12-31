package app.baybook.data.speech

/** Receives what the voice says, as it says it: 16-bit little-endian mono PCM at [NativeTts.SAMPLE_RATE]. */
interface PcmSink {
    /** Asked before every frame, fifteen to a second of sound: the one way to stop it. */
    fun isWanted(): Boolean

    fun onPcm(pcm: ByteArray)

    /**
     * A passage is over: the next begins [end] bytes from the start.
     */
    fun onPassage(end: Int) = Unit
}

/**
 * ZONOS3-Mini native JNI bridge matching the shipped Baybook v3.6.2-beta.1
 * `libbaybook_tts.so` ABI (5 exported JNI symbols; cancellation is via [PcmSink.isWanted]).
 */
internal object NativeTts {
    const val SAMPLE_RATE = 44_100
    const val STATUS_OK = 0
    const val STATUS_CANCELLED = -5

    init {
        System.loadLibrary("baybook_tts")
    }

    /** Returns 0 on failure. */
    external fun init(backbone: String, codec: String, threads: Int, npu: Boolean): Long

    /** 0 on a device without a supported Hexagon NPU generation. */
    external fun npuGeneration(): Int

    /** Whether the open handle actually runs its codec on the NPU. */
    external fun onNpu(handle: Long): Boolean

    /**
     * Blocks until all passages are spoken, [PcmSink.isWanted] turns false, or synthesis fails.
     */
    external fun synthesize(
        handle: Long,
        texts: Array<String>,
        voice: String,
        language: String,
        seed: Long,
        maxFrames: Int,
        leadFrames: Int,
        sink: PcmSink,
    ): Int

    external fun free(handle: Long)
}
