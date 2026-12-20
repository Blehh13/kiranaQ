package expo.modules.kiranaqnative

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * Keeps the lane alive while the screen is off, with a notification that says so. It also sends a beat four times a
 * second, because timers in the app itself pause in the background and other shops depend on the hub's heartbeat.
 */
class LaneService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private val beat = object : Runnable { override fun run() { onBeat?.invoke(); main.postDelayed(this, 250) } }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Nearby lane", NotificationManager.IMPORTANCE_LOW))
    }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0
    ServiceCompat.startForeground(this, 41, notice(), type)
    main.removeCallbacks(beat); main.post(beat)
    return START_NOT_STICKY
  }

  private fun notice(): Notification {
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
    return NotificationCompat.Builder(this, CHANNEL).setContentTitle("Nearby lane is on").setContentText("Shops in range can take and deliver orders without internet.")
      .setSmallIcon(applicationInfo.icon).setOngoing(true).setContentIntent(open).build()
  }

  override fun onDestroy() { main.removeCallbacks(beat); super.onDestroy() }

  companion object {
    private const val CHANNEL = "kiranaq-lane"
    var onBeat: (() -> Unit)? = null
    fun start(c: Context) { val i = Intent(c, LaneService::class.java); if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) c.startForegroundService(i) else c.startService(i) }
    fun stop(c: Context) { c.stopService(Intent(c, LaneService::class.java)) }
  }
}
