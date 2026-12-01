package expo.modules.aubeautoopen

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Calendar

/** Pont entre l'appli (modules/aube-auto-open/index.ts) et le natif. Chaque changement d'état finit par refresh(). */
class AubeAutoOpenModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private fun prefs() = AutoOpenPrefs(context)

  override fun definition() = ModuleDefinition {
    Name("AubeAutoOpen")

    /** Horaires venus de src/logic/auto-open.ts ("HH:MM"). */
    Function("setWindow") { period: String, start: String, end: String ->
      val p = Period.from(period) ?: return@Function
      val s = Clock.parseHM(start) ?: return@Function
      val e = Clock.parseHM(end) ?: return@Function
      val prefs = prefs()
      val w = prefs.window(p)
      if (w.start == s && w.end == e) return@Function
      prefs.setWindow(p, s, e)
      AutoOpen.refresh(context)
    }

    /** Routine faite (ou de nouveau à faire, done = false) pour ce jour "YYYY-MM-DD". */
    Function("setRoutineDone") { period: String, date: String, done: Boolean ->
      val p = Period.from(period) ?: return@Function
      val prefs = prefs()
      val before = prefs.doneDay(p)
      prefs.setDone(p, date, done)
      if (prefs.doneDay(p) != before) AutoOpen.refresh(context)
    }

    /** Pas d'ouverture automatique pendant `minutes` ; la surveillance continue. Renvoie la fin (ms). */
    Function("snooze") { minutes: Int ->
      val until = System.currentTimeMillis() + minutes.coerceIn(1, 24 * 60) * 60_000L
      prefs().snoozedUntil = until
      until.toDouble()
    }

    /** « Passer aujourd'hui » : plus d'ouverture pour cette routine aujourd'hui. */
    Function("skipToday") { period: String ->
      val p = Period.from(period) ?: return@Function
      val prefs = prefs()
      prefs.setSkipped(p, Clock.routineDay(prefs.window(p), Calendar.getInstance()))
      AutoOpen.refresh(context)
    }

    Function("setEnabled") { enabled: Boolean ->
      prefs().enabled = enabled
      AutoOpen.refresh(context)
    }

    Function("getStatus") {
      val ctx = context
      val prefs = prefs()
      val windows = Period.values().associate { p ->
        val w = prefs.window(p)
        p.key to mapOf("start" to hm(w.start), "end" to hm(w.end))
      }
      mapOf(
        "available" to true,
        "enabled" to prefs.enabled,
        "watching" to WatchService.running,
        "activePeriod" to AutoOpen.activePeriod(prefs)?.key,
        "snoozedUntil" to prefs.snoozedUntil.toDouble(),
        "done" to Period.values().associate { it.key to prefs.doneDay(it) },
        "skipped" to Period.values().associate { it.key to prefs.skippedDay(it) },
        "windows" to windows,
        "problem" to prefs.lastProblem,
        "sdk" to Build.VERSION.SDK_INT,
        "permissions" to mapOf(
          "overlay" to AutoOpen.canDrawOverlays(ctx),
          "exactAlarm" to AutoOpen.canScheduleExact(ctx),
          "notifications" to NotificationManagerCompat.from(ctx).areNotificationsEnabled(),
          "battery" to ((ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager)?.isIgnoringBatteryOptimizations(ctx.packageName) ?: false),
        ),
      )
    }

    /** Ouvre le bon écran des paramètres Android. Renvoie false si rien n'a pu s'ouvrir. */
    Function("openSettings") { kind: String ->
      val pkg = context.packageName
      val pkgUri = Uri.parse("package:$pkg")
      val candidates = buildList {
        when (kind) {
          "overlay" -> add(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkgUri))
          // Écran « Alarmes et rappels » : Android 12+ seulement (avant, toujours accordé).
          "exactAlarm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkgUri))
          "notifications" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) add(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg))
          "battery" -> {
            // Boîte de dialogue directe « Autoriser à ignorer l'optimisation ? », sinon la liste générale.
            add(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri))
            add(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
          }
        }
        add(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri))
      }
      val activity = appContext.currentActivity
      candidates.any { intent ->
        try {
          if (activity != null) activity.startActivity(intent) else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          true
        } catch (_: Exception) {
          false
        }
      }
    }
  }

  private fun hm(minute: Int) = String.format(java.util.Locale.US, "%02d:%02d", minute / 60, minute % 60)
}
