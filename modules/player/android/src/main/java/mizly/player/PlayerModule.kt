package mizly.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.CaptioningManager
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import androidx.media3.ui.PlayerView
import androidx.media3.ui.R
import com.facebook.react.ReactApplication
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.concurrent.thread

/** The only part of the app that isn't TypeScript: it puts ExoPlayer on the screen, does what Mizly's page asks, and tells it what happens. */
class PlayerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MizlyPlayer")

    // What this device is called in Android's own settings, such as "Galaxy S26 Ultra".
    Function("device") { Settings.Global.getString(appContext.reactContext!!.contentResolver, "device_name")?.ifBlank { null } ?: Build.MODEL }

    // How many dots wide the screen really is. Android draws at 1080p on a 4K TV, so its usual size doesn't tell.
    Function("panel") { Util.getCurrentDisplayModeSize(appContext.reactContext!!).x }

    Constant("emulated") { Build.HARDWARE == "ranchu" }

    AsyncFunction("full") { on: Boolean ->
      appContext.currentActivity?.window?.let {
        val bars = WindowCompat.getInsetsController(it, it.decorView)
        bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (on) bars.hide(WindowInsetsCompat.Type.systemBars()) else bars.show(WindowInsetsCompat.Type.systemBars())
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("door") { promise: Promise ->
      thread { runCatching { Server.door(appContext.reactContext!!) }.fold({ promise.resolve(it) }, { promise.reject("DOOR", it.message, it) }) }
      Unit
    }

    AsyncFunction("near") { promise: Promise ->
      thread { runCatching { near(appContext.reactContext!!) }.fold({ promise.resolve(it) }, { promise.resolve(emptyList<Any>()) }) }
      Unit
    }

    OnUserLeavesActivity { FilmView.shown?.floating?.leave() }

    View(FilmView::class) {
      Events("onHeard")
      AsyncFunction("load") { view: FilmView, url: String, start: Double, audio: Int, sub: Int -> view.load(url, start, audio, sub) }
      AsyncFunction("stop") { view: FilmView -> view.stop() }
      AsyncFunction("set") { view: FilmView, name: String, value: Double -> view.set(name, value) }
      OnViewDestroys { view: FilmView -> view.stop() }
    }
  }
}

@OptIn(UnstableApi::class)
class FilmView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onHeard by EventDispatcher<Map<String, Any?>>()
  private val screen = PlayerView(context).apply {
    useController = false
    isFocusable = false   // the remote belongs to the page on top
    descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    visibility = View.GONE
    setBackgroundColor(Color.BLACK)
  }
  private var film: ExoPlayer? = null
  private var paused = true
  private var speed = 1f
  private var volume = 1f
  private var muted = false
  private var opened = false    // the page has heard that the film is there
  private var skipping = false  // from a skip until its picture is there
  private val clock = Handler(Looper.getMainLooper())
  private var ticks = 0

  /** The film in a window over other apps. */
  var floating: Floating? = null
    private set

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    shown = this
    floating = appContext.currentActivity?.let { Floating(it, screen, ::tapped, ::floats) }?.also { it.start() }
  }

  override fun onDetachedFromWindow() {
    floating?.end(); floating = null
    if (shown === this) shown = null
    super.onDetachedFromWindow()
  }

  private fun float() { floating?.show(film != null && opened && !paused, film?.videoSize?.width ?: 0, film?.videoSize?.height ?: 0) }

  /** The button in that window. The page hears it, so it doesn't think otherwise. */
  private fun tapped() { if (film != null) { set("pause", if (paused) 0.0 else 1.0); tell("pause", paused) } }

  private fun floats(on: Boolean) {
    tell("floating", on)
    val activity = appContext.currentActivity ?: return
    val app = (activity.application as? ReactApplication)?.reactHost
    // Android calls an app in a small window paused. React Native then leaves everything for later, but the page has to hide and hear how far the film is.
    if (on) screen.postDelayed({ if (activity.isInPictureInPictureMode) app?.onHostResume(activity) }, 300)
    // Closed instead of opened again: nobody watches any more.
    else if ((activity as? LifecycleOwner)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) == false) { if (!paused) tapped(); app?.onHostPause(activity) }
  }

  companion object { var shown: FilmView? = null }

  init { addView(screen, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)); dress() }

  // ---------- how subtitles look
  private var size = 100f
  private var color = 0xffffff

  /** White with a black edge, like everywhere else in Mizly. A look for captions from Android's own settings counts until someone chooses one in Mizly. */
  private fun dress() {
    val words = screen.subtitleView ?: return
    if (size == 100f && color == 0xffffff && context.getSystemService(CaptioningManager::class.java)?.isEnabled == true) { words.setUserDefaultStyle(); words.setUserDefaultTextSize(); return }
    words.setStyle(CaptionStyleCompat(Color.BLACK or color, Color.TRANSPARENT, Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_OUTLINE, Color.BLACK, null))
    words.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * size / 100)
  }

  // ---------- night mode: loud scenes quieter, quiet ones louder
  private val calm = Calm()
  private val timing = Timing()
  private var channels = 0   // of the sound that comes out here. 0 is sound that goes to a receiver untouched, which nothing here can change
  private fun night() = tell("night", calm.on && channels > 0)

  private fun tell(name: String, data: Any? = null) = onHeard(mapOf("name" to name, "data" to data))
  private fun fail(why: String) { stop(); tell("failed", why) }

  fun stop() {
    clock.removeCallbacksAndMessages(null)
    screen.player = null
    screen.visibility = View.GONE
    screen.keepScreenOn = false
    channels = 0
    film?.release()
    film = null
    clock.postDelayed({ if (film == null) pace(0f) }, 1500)   // not before the next episode, which mostly has the same speed
    float()
  }

  /** Tracks count from 1 within their kind, as they are in the file. 0 is none. */
  fun load(url: String, start: Double, audio: Int, sub: Int) {
    stop()
    opened = false; skipping = false
    // Sound that neither the device nor the receiver behind it can take is decoded by FFmpeg, if sound.sh has built it.
    val own = ExoPlayer.Builder(context, Renderers(context, calm, timing).setEnableDecoderFallback(true).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON))
      .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultHttpDataSource.Factory().setUserAgent("Mizly").setAllowCrossProtocolRedirects(true), Discs(context)))
      // ExoPlayer's own limit is more than all the memory that an app gets on a small TV stick.
      .setLoadControl(DefaultLoadControl.Builder().setTargetBufferBytes((Runtime.getRuntime().maxMemory() / 3).coerceAtMost(200_000_000).toInt()).build())
      .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
      .setHandleAudioBecomingNoisy(true)
      .build()
    film = own
    own.trackSelectionParameters = own.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
    own.addListener(Heard(own, audio, sub))
    own.addAnalyticsListener(object : AnalyticsListener {
      override fun onAudioTrackInitialized(at: AnalyticsListener.EventTime, sound: AudioSink.AudioTrackConfig) {
        channels = if (Util.isEncodingLinearPcm(sound.encoding)) Integer.bitCount(sound.channelConfig) else 0; night()
        tell("audio-out-params", mapOf("format" to if (Util.isEncodingLinearPcm(sound.encoding)) "pcm" else "spdif", "channel-count" to Integer.bitCount(sound.channelConfig)))
      }
      // The rest is only for the page's playback stats.
      override fun onVideoDecoderInitialized(at: AnalyticsListener.EventTime, name: String, since: Long, took: Long) = tell("hwdec-current", name)
      override fun onAudioDecoderInitialized(at: AnalyticsListener.EventTime, name: String, since: Long, took: Long) = tell("audio-decoder", name)
      override fun onBandwidthEstimate(at: AnalyticsListener.EventTime, took: Int, bytes: Long, bits: Long) = tell("cache-speed", bits / 8)
    })
    screen.visibility = View.VISIBLE
    screen.player = own
    own.setPlaybackSpeed(speed)
    own.volume = if (muted) 0f else volume
    own.playWhenReady = !paused
    own.setMediaItem(MediaItem.fromUri(url), (start * 1000).toLong())
    own.prepare()
    tick()
  }

  fun set(name: String, value: Double) {
    when (name) {
      "pause" -> { paused = value != 0.0; film?.playWhenReady = !paused; float() }
      "speed" -> { speed = value.toFloat().coerceIn(.1f, 8f); film?.setPlaybackSpeed(speed) }
      "volume" -> volume = value.toFloat().coerceIn(0f, 1f)
      "mute" -> muted = value != 0.0
      "time" -> film?.let { skipping = true; it.seekTo((value * 1000).toLong()) }
      "zoom" -> zoom(value.toFloat().coerceIn(1f, 4f))
      "glimpse" -> glimpse()
      "sub-size" -> { size = value.toFloat().coerceIn(50f, 300f); dress() }
      "sub-color" -> { color = value.toInt() and 0xffffff; dress() }
      "sub-delay" -> timing.words = (value.coerceIn(-60.0, 60.0) * 1e6).toLong()
      "audio-delay" -> timing.sound = (value.coerceIn(-5.0, 5.0) * 1e6).toLong()
      "rate" -> matches = value != 0.0
      "night" -> { calm.on = value != 0.0; night() }
    }
    film?.volume = if (muted) 0f else volume
  }

  // ---------- the TV's refresh rate
  private var matches = false   // whether someone wants it to follow the film

  /** Gives the screen the film's own speed, or with 0 the usual one. */
  private fun pace(fps: Float) {
    val window = appContext.currentActivity?.window ?: return
    var mode = 0
    if (fps > 0) {
      val tv = display ?: return
      val now = tv.mode
      val alike = tv.supportedModes.filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight }
      val at = rateFor(alike.map { it.refreshRate }, alike.indexOfFirst { it.modeId == now.modeId }.coerceAtLeast(0), fps)
      if (at < 0) return
      mode = alike[at].modeId
      // The TV is black for a moment. The film waits, so nobody misses its start.
      val own = film ?: return
      own.playWhenReady = false
      clock.postDelayed({ if (film === own) own.playWhenReady = !paused }, 2000)
    }
    if (window.attributes.preferredDisplayModeId != mode) window.attributes = window.attributes.apply { preferredDisplayModeId = mode }
  }

  /** The picture gets bigger than the screen, so no black border is left. The page knows how much. Subtitles stay as big and where they were. */
  private fun zoom(to: Float) {
    val frame = screen.findViewById<View>(R.id.exo_content_frame) ?: return
    frame.scaleX = to; frame.scaleY = to
    screen.subtitleView?.let { it.scaleX = 1 / to; it.scaleY = 1 / to }
  }

  /** A tiny gray copy of the picture, in which the page looks for black bars that are part of the film. */
  private fun glimpse() {
    val from = (screen.videoSurfaceView as? SurfaceView)?.takeIf { opened && it.holder.surface.isValid } ?: return
    val small = Bitmap.createBitmap(40, 180, Bitmap.Config.ARGB_8888)
    runCatching {
      PixelCopy.request(from, small, { said ->
        if (said == PixelCopy.SUCCESS && film != null) {
          val dots = IntArray(40 * 180).also { small.getPixels(it, 0, 40, 0, 0, 40, 180) }
          tell("glimpse", Base64.encodeToString(ByteArray(dots.size) { maxOf(Color.red(dots[it]), Color.green(dots[it]), Color.blue(dots[it])).toByte() }, Base64.NO_WRAP))
        }
      }, clock)
    }
  }

  /** The page runs its own clock in between, so rooms stay in step. */
  private fun tick() {
    val own = film ?: return
    if (own.playbackState == Player.STATE_READY && !skipping) tell("time-pos", own.currentPosition / 1000.0)
    tell("demuxer-cache-time", own.bufferedPosition / 1000.0)
    if (ticks++ % 8 == 0) {
      tell("frame-drop-count", own.videoDecoderCounters?.droppedBufferCount ?: 0)
      tell("screen-hz", display?.refreshRate?.let { Math.round(it) })
    }
    clock.postDelayed(::tick, 250)
  }

  private inner class Heard(private val own: ExoPlayer, private val audio: Int, private val sub: Int) : Player.Listener {
    private var settled = false

    override fun onTracksChanged(tracks: Tracks) {
      if (settled || tracks.isEmpty) return
      settled = true
      val kind = { type: Int -> tracks.groups.filter { it.type == type } }
      val picture = kind(C.TRACK_TYPE_VIDEO).firstOrNull()
      val sound = kind(C.TRACK_TYPE_AUDIO).getOrNull(audio - 1)
      val words = kind(C.TRACK_TYPE_TEXT).getOrNull(sub - 1)
      // ExoPlayer would go on without the part it can't play: a film without sound. The page has another player for that.
      for ((name, wanted, group) in listOf(Triple("picture", true, picture), Triple("sound", audio > 0, sound), Triple("subtitles", sub > 0, words)))
        if (wanted && group?.isSupported(true) != true) return fail("$name ${group?.getTrackFormat(0)?.sampleMimeType ?: "missing"}")
      val choice = own.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, words == null)
      for (group in listOfNotNull(sound, words)) choice.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
      own.trackSelectionParameters = choice.build()

      val format = picture!!.getTrackFormat(0)
      val gamma = when (format.colorInfo?.colorTransfer) { C.COLOR_TRANSFER_ST2084 -> "pq"; C.COLOR_TRANSFER_HLG -> "hlg"; else -> "bt.1886" }
      val dolby = format.sampleMimeType == MimeTypes.VIDEO_DOLBY_VISION
      tell("video-params", mapOf("w" to format.width, "h" to format.height, "gamma" to if (dolby) "pq" else gamma, "colormatrix" to if (dolby) "dolbyvision" else ""))
      tell("video-target-params", mapOf("gamma" to if (display?.isHdr == true && (dolby || gamma != "bt.1886")) "pq" else "bt.1886"))
      tell("container-fps", if (format.frameRate > 0) format.frameRate.toDouble() else null)
      if (matches) pace(format.frameRate)
      tell("video-codec", format.sampleMimeType?.substringAfter("/"))
      tell("video-bitrate", if (format.bitrate > 0) format.bitrate else null)
      val heard = sound?.getTrackFormat(0)
      tell("audio-codec-name", heard?.sampleMimeType?.substringAfter("/"))
      tell("audio-bitrate", if (heard != null && heard.bitrate > 0) heard.bitrate else null)
      tell("audio-params", if (heard != null && heard.sampleRate > 0) mapOf("samplerate" to heard.sampleRate, "channel-count" to heard.channelCount) else null)
      tell("audio-decoder", null)   // until one is needed: a receiver may take the sound as it is
    }

    override fun onPlaybackStateChanged(state: Int) {
      if (film !== own) return
      when (state) {
        Player.STATE_READY -> {
          val first = !opened
          if (first) { opened = true; float(); tell("duration", if (own.duration == C.TIME_UNSET) null else own.duration / 1000.0); tell("loaded") }
          if (first || skipping) { skipping = false; tell("ready") } else tell("paused-for-cache", false)
        }
        Player.STATE_BUFFERING -> if (opened && !skipping) tell("paused-for-cache", true)
        Player.STATE_ENDED -> tell("eof-reached", true)
      }
    }

    override fun onIsPlayingChanged(on: Boolean) { screen.keepScreenOn = on }

    // Another app took the sound, or the headphones came out.
    override fun onPlayWhenReadyChanged(on: Boolean, why: Int) {
      if (!on && (why == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS || why == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY)) { paused = true; float(); tell("pause", true) }
    }

    override fun onPlayerError(e: PlaybackException) = fail((if (e.errorCode in 2000..2999) "network " else "") + e.errorCodeName)
  }
}
