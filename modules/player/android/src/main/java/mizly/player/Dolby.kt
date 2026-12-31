package mizly.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.FormatHolder
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.exoplayer.video.MediaCodecVideoRenderer
import androidx.media3.exoplayer.video.VideoRendererEventListener
import java.nio.ByteBuffer
import java.util.ArrayList

/** Rewrites the pictures of a 4K disc, whose Dolby Vision hardly any device takes, into the kind that most with Dolby Vision do. The work is in ../../dolby. */
object Dolby {
  /** What Discs calls a film that needs it. */
  const val DISC = "disc"

  /** Made by dolby.sh. Without it such a film shows as HDR10. */
  val here = runCatching { System.loadLibrary("mizlydolby") }.isSuccess

  /** Changes the picture where it is, and gives how long it is now. */
  @JvmStatic external fun rewrite(picture: ByteBuffer, length: Int): Int
}

/** ExoPlayer's own, except that sound goes through Calm, and each picture of a disc through Dolby first, just before the decoder gets it. */
@OptIn(UnstableApi::class)
class Renderers(context: Context, private val calm: Calm, private val timing: Timing) : DefaultRenderersFactory(context) {
  override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink =
    DefaultAudioSink.Builder(context).setEnableFloatOutput(enableFloatOutput).setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams).setAudioProcessors(arrayOf(calm)).build()

  override fun buildTextRenderers(context: Context, output: TextOutput, outputLooper: Looper, extensionRendererMode: Int, out: ArrayList<Renderer>) {
    val from = out.size
    super.buildTextRenderers(context, output, outputLooper, extensionRendererMode, out)
    for (i in from until out.size) out[i] = Shifted(out[i]) { timing.sound - timing.words }
  }

  override fun buildVideoRenderers(context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector, enableDecoderFallback: Boolean, eventHandler: Handler,
    eventListener: VideoRendererEventListener, allowedVideoJoiningTimeMs: Long, out: ArrayList<Renderer>) {
    val from = out.size
    pictures(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, allowedVideoJoiningTimeMs, out)
    for (i in from until out.size) out[i] = Shifted(out[i]) { timing.sound }
  }

  private fun pictures(context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector, enableDecoderFallback: Boolean, eventHandler: Handler,
    eventListener: VideoRendererEventListener, allowedVideoJoiningTimeMs: Long, out: ArrayList<Renderer>) {
    if (!Dolby.here) return super.buildVideoRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, allowedVideoJoiningTimeMs, out)
    out.add(object : MediaCodecVideoRenderer(Builder(context).setCodecAdapterFactory(codecAdapterFactory).setMediaCodecSelector(mediaCodecSelector).setAllowedJoiningTimeMs(allowedVideoJoiningTimeMs)
      .setEnableDecoderFallback(enableDecoderFallback).setEventHandler(eventHandler).setEventListener(eventListener).setMaxDroppedFramesToNotify(MAX_DROPPED_VIDEO_FRAME_COUNT_TO_NOTIFY)) {
      private var disc = false
      private var said = false

      override fun onInputFormatChanged(formatHolder: FormatHolder) = super.onInputFormatChanged(formatHolder).also { disc = formatHolder.format?.label == Dolby.DISC }

      override fun onQueueInputBuffer(buffer: DecoderInputBuffer) {
        val data = buffer.data
        if (disc && data != null && data.isDirect) {
          val before = data.limit(); data.limit(Dolby.rewrite(data, before))
          if (!said) { said = true; Log.i("mizly", "disc picture $before to ${data.limit()}") }
        }
        super.onQueueInputBuffer(buffer)
      }
    })
  }
}
