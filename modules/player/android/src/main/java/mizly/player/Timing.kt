package mizly.player

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ForwardingRenderer
import androidx.media3.exoplayer.Renderer
import kotlin.math.abs
import kotlin.math.roundToInt

/** How much later the sound and the subtitles come than in the file, in millionths of a second. The film's clock is the sound's, so for later sound the picture runs ahead. */
class Timing { @Volatile var sound = 0L; @Volatile var words = 0L }

/** A part of the film that lives in a moment a little before or after the clock's.
    shortcut: a line that is on the screen when someone moves subtitles later stays until the next line. Clear it here if that ever bothers anyone. */
@OptIn(UnstableApi::class)
class Shifted(part: Renderer, private val ahead: () -> Long) : ForwardingRenderer(part) {
  override fun render(positionUs: Long, elapsedRealtimeUs: Long) = super.render(positionUs + ahead(), elapsedRealtimeUs)
}

/** Which of these screen speeds shows every picture of the film equally long. -1 if the one it has now does, or none. */
fun rateFor(rates: List<Float>, now: Int, fps: Float): Int {
  if (fps < 10) return -1
  // In ten-thousandths, because 23.976 and 24 are not the same, but 59.94 comes as 59.939999.
  val off = rates.map { rate -> (rate / fps).roundToInt().let { times -> if (times == 0) 9999 else (abs(rate / fps - times) / times * 10000).roundToInt() } }
  val best = off.minOrNull() ?: return -1
  return if (best > 15 || off[now] == best) -1 else off.lastIndexOf(best)
}
