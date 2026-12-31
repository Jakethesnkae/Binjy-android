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
import android.util.Log

/** Keeps Mizly running while it downloads, also when another app is open. Mizly itself does the work; this only shows that it's busy, which Android asks for. */
class Downloads : Service() {
  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val left = intent?.getIntExtra("left", 0) ?: 0
    val channel = "downloads"
    getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(channel, "Downloads", NotificationManager.IMPORTANCE_LOW))
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
    val note = Notification.Builder(this, channel).setSmallIcon(android.R.drawable.stat_sys_download).setContentTitle(if (left == 1) "Downloading 1 title" else "Downloading $left titles")
      .setContentIntent(open).setOngoing(true).build()
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(1, note)
    if (left == 0) stopSelf()
    return START_NOT_STICKY
  }

  /** Android gives this six hours a day. After that it goes on whenever the app is open. */
  override fun onTimeout(startId: Int, type: Int) = stopSelf()

  companion object {
    /** Hears from Mizly how many there are to get. */
    fun left(context: Context, count: Int) {
      val to = Intent(context, Downloads::class.java).putExtra("left", count)
      // Android refuses to start it from the background. The download then goes on once the app is open.
      runCatching { if (count > 0) context.startForegroundService(to) else context.stopService(to) }.onFailure { Log.i("mizly", "downloads only go on while the app is open: $it") }
    }
  }
}
