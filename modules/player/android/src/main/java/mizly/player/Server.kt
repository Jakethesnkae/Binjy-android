package mizly.player

import android.content.Context
import android.util.Log
import java.io.File
import kotlin.concurrent.thread

/** Runs Mizly itself on this device, for the app that needs no server. It comes as a library, because Android only runs programs that were installed with the app. */
object Server {
  private var program: Process? = null
  private var door = ""

  /** The address that lets the page in, or "" in the app that opens a Mizly elsewhere. Android may have stopped it in the background; then it starts again, with a new address. */
  @Synchronized fun door(context: Context): String {
    val file = File(context.applicationInfo.nativeLibraryDir, "libmizly.so")
    if (!file.exists() || program?.isAlive == true) return door
    // It ends when nobody holds its input any more, so it never outlives the app.
    val one = ProcessBuilder(file.path).apply { environment() += mapOf("MIZLY_LOCAL" to "1", "DATA_DIR" to File(context.filesDir, "mizly").path, "HOME" to context.filesDir.path, "TMPDIR" to context.cacheDir.path) }.start()
    thread { runCatching { one.errorStream.bufferedReader().forEachLine { Log.i("mizly", it) } } }
    val says = one.inputStream.bufferedReader()
    door = says.readLine()?.takeIf { it.startsWith("mizly http://127.0.0.1:") }?.substring(6) ?: throw IllegalStateException("Mizly didn't start")
    val app = context.applicationContext
    thread {
      runCatching { says.forEachLine { line -> when {
        line.startsWith("downloads ") -> line.substring(10).toIntOrNull()?.let { Downloads.busy(app, left = it) }
        line.startsWith("casting ") -> Downloads.busy(app, tvs = line.substring(8))
      } } }
      Downloads.busy(app, 0, "")
    }
    program = one
    return door
  }
}
