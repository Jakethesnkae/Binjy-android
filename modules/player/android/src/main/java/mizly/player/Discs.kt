package mizly.player

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo.CodecProfileLevel
import android.net.Uri
import android.view.Display
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ForwardingExtractor
import androidx.media3.extractor.ForwardingExtractorOutput
import androidx.media3.extractor.ForwardingExtractorsFactory
import androidx.media3.extractor.ForwardingTrackOutput

/**
 * Films from 4K discs have Dolby Vision's profile 7: a normal HDR10 picture with Dolby's part on top. Hardly any device takes that, and ExoPlayer
 * then says it can't play the film. The HDR10 picture is all there, so this calls it what it is, and decoders pass over the rest.
 */
@OptIn(UnstableApi::class)
class Discs(private val context: Context) : ForwardingExtractorsFactory(DefaultExtractorsFactory()) {
  override fun createExtractors() = super.createExtractors().map { Plain(it) }.toTypedArray<Extractor>()
  override fun createExtractors(uri: Uri, headers: Map<String, List<String>>) = super.createExtractors(uri, headers).map { Plain(it) }.toTypedArray<Extractor>()

  private val takesDiscs by lazy {
    val screen = context.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    screen?.hdrCapabilities?.supportedHdrTypes?.contains(Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION) == true &&
      runCatching { MediaCodecUtil.getDecoderInfos(MimeTypes.VIDEO_DOLBY_VISION, false, false) }.getOrDefault(emptyList())
        .any { decoder -> decoder.profileLevels.any { it.profile == CodecProfileLevel.DolbyVisionProfileDvheDtb } }
  }

  private fun plain(format: Format) =
    if (format.sampleMimeType != MimeTypes.VIDEO_DOLBY_VISION || format.codecs?.matches(Regex("dv(he|h1)\\.07.*")) != true || takesDiscs) format
    else format.buildUpon().setSampleMimeType(MimeTypes.VIDEO_H265).setCodecs(null).build()

  private inner class Plain(film: Extractor) : ForwardingExtractor(film) {
    override fun init(output: ExtractorOutput) = super.init(object : ForwardingExtractorOutput(output) {
      override fun track(id: Int, type: Int) = super.track(id, type).let {
        if (type != C.TRACK_TYPE_VIDEO) it else object : ForwardingTrackOutput(it) { override fun format(format: Format) = super.format(plain(format)) }
      }
    })
  }
}
