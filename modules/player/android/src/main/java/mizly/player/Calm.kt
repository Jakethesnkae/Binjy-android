package mizly.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow

/** Night mode: loud scenes quieter, quiet ones louder. Mizly does it itself, because Android's own effect for it doesn't start on every device. */
@OptIn(UnstableApi::class)
class Calm : BaseAudioProcessor() {
  @Volatile var on = false
  private var level = 0.0   // how loud it is now, falling slowly
  private var gain = 1.0

  // ExoPlayer has already turned the sound into 16 bits here. It always goes through, so night mode starts without a pause.
  override fun onConfigure(inputAudioFormat: AudioFormat) = if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat else AudioFormat.NOT_SET

  override fun queueInput(inputBuffer: ByteBuffer) {
    if (!inputBuffer.hasRemaining()) return   // ExoPlayer asks with nothing too, and then in and out are the same empty buffer
    val out = replaceOutputBuffer(inputBuffer.remaining()); val many = inputAudioFormat.channelCount
    if (!on && gain == 1.0) out.put(inputBuffer) else {
      val sound = ShortArray(inputBuffer.remaining() / 2); inputBuffer.asShortBuffer().get(sound); inputBuffer.position(inputBuffer.limit())
      val fall = exp(-BLOCK / (0.25 * inputAudioFormat.sampleRate))
      for (from in sound.indices step BLOCK * many) {
        val to = minOf(from + BLOCK * many, sound.size); var peak = 0
        for (i in from until to) peak = max(peak, abs(sound[i].toInt()))
        level = max(peak / 32768.0, level * fall)
        val next = if (on) gainFor(level) else 1.0; val step = (next - gain) / ((to - from) / many)
        for (i in from until to) sound[i] = (sound[i] * (gain + step * ((i - from) / many + 1))).toInt().coerceIn(-32768, 32767).toShort()
        gain = next
      }
      out.asShortBuffer().put(sound); out.position(sound.size * 2)
    }
    out.flip()
  }

  override fun onReset() { level = 0.0; gain = 1.0 }

  companion object {
    private const val BLOCK = 64   // about a thousandth of a second
    /** Above -36 dB, six times louder comes out as only once louder. All of it is then 12 dB louder. */
    fun gainFor(level: Double) = 10.0.pow((12 - max(0.0, 20 * log10(max(level, 1e-6)) + 36) * 5 / 6) / 20)
  }
}
