package mizly.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import android.util.Log

/** Keeps Mizly running while it downloads or plays something on a TV, also when another app is open. Mizly itself does the work; this only shows that it's busy, which Android asks for. */
class Downloads : Service() {
  private var awake: PowerManager.WakeLock? = null
  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val channel = "downloads"
    getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(channel, "Downloads and TVs", NotificationManager.IMPORTANCE_LOW))
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
    val loading = if (left == 1) "Downloading 1 title" else "Downloading $left titles"
    val note = Notification.Builder(this, channel).setSmallIcon(if (tvs == "") android.R.drawable.stat_sys_download else android.R.drawable.ic_media_play).setContentTitle(if (tvs == "") loading else "Playing on $tvs")
      .setContentText(if (tvs != "" && left > 0) loading else null).setContentIntent(open).setOngoing(true).build()
    val kind = (if (left > 0 || tvs == "") ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0) or (if (tvs != "") ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0)
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, kind) else startForeground(1, note)
    // With the screen off a phone sleeps, and then nobody would start the next episode.
    if (tvs != "" && awake == null) awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mizly:tv").apply { acquire(12 * 3600_000L) }
    if (tvs == "") sleep()
    if (left == 0 && tvs == "") stopSelf()
    return START_NOT_STICKY
  }

  private fun sleep() { awake?.takeIf { it.isHeld }?.release(); awake = null }
  override fun onDestroy() = sleep()

  /** Android gives downloads six hours a day. After that they go on whenever the app is open. */
  override fun onTimeout(startId: Int, type: Int) { left = 0; if (tvs == "") stopSelf() else onStartCommand(null, 0, startId) }

  companion object {
    @Volatile private var left = 0
    @Volatile private var tvs = ""

    /** Hears from Mizly how many titles there are to get, and on which TVs it plays. */
    @Synchronized fun busy(context: Context, left: Int = this.left, tvs: String = this.tvs) {
      this.left = left; this.tvs = tvs
      val to = Intent(context, Downloads::class.java)
      // Android refuses to start it from the background. The work then goes on once the app is open.
      runCatching { if (left > 0 || tvs != "") context.startForegroundService(to) else context.stopService(to) }.onFailure { Log.i("mizly", "this only goes on while the app is open: $it") }
    }
  }
}
