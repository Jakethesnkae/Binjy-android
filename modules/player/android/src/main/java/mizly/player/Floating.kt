package mizly.player

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import android.view.View
import androidx.core.app.OnPictureInPictureModeChangedProvider
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer

/**
 * The film in a small window over other apps, once someone leaves this one while it plays. Android makes the window from the whole app, so the page hides meanwhile.
 * Not on TVs, whose makers want it only for calls and the like. Someone who doesn't want it turns it off for this app in Android's own settings.
 */
class Floating(private val activity: Activity, private val screen: View, private val toggle: () -> Unit, private val changed: (Boolean) -> Unit) {
  private val can = activity.packageManager.run { hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) && !hasSystemFeature(PackageManager.FEATURE_LEANBACK) }
  private val tapped = object : BroadcastReceiver() { override fun onReceive(context: Context, intent: Intent) = toggle() }
  private val heard = Consumer<PictureInPictureModeChangedInfo> { changed(it.isInPictureInPictureMode) }
  private var playing = false
  private var shape = Rational(16, 9)

  fun start() {
    if (!can) return
    ContextCompat.registerReceiver(activity, tapped, IntentFilter(TAP), ContextCompat.RECEIVER_NOT_EXPORTED)
    (activity as? OnPictureInPictureModeChangedProvider)?.addOnPictureInPictureModeChangedListener(heard)
  }

  fun end() {
    if (!can) return
    show(false)
    runCatching { activity.unregisterReceiver(tapped) }
    (activity as? OnPictureInPictureModeChangedProvider)?.removeOnPictureInPictureModeChangedListener(heard)
  }

  /** Tells Android what the window would look like, and from Android 12 on also whether leaving opens it. */
  fun show(playing: Boolean, width: Int = 0, height: Int = 0) {
    this.playing = playing
    // Android refuses anything wider or taller than this.
    if (width > 0 && height > 0) shape = Rational((width * 1000L / height).toInt().coerceIn(420, 2390), 1000)
    if (can) runCatching { activity.setPictureInPictureParams(about()) }
  }

  /** Before Android 12, the app has to ask for the window itself. */
  fun leave() { if (can && playing && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) runCatching { activity.enterPictureInPictureMode(about()) } }

  private fun about(): PictureInPictureParams {
    val words = if (playing) "Pause" else "Play"
    val tap = PendingIntent.getBroadcast(activity, 0, Intent(TAP).setPackage(activity.packageName), PendingIntent.FLAG_IMMUTABLE)
    val button = RemoteAction(Icon.createWithResource(activity, if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play), words, words, tap)
    val from = Rect()
    return PictureInPictureParams.Builder().setAspectRatio(shape).setActions(listOf(button)).apply {
      if (screen.getGlobalVisibleRect(from)) setSourceRectHint(from)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAutoEnterEnabled(playing)
    }.build()
  }

  private companion object { const val TAP = "org.mizly.floating" }
}
