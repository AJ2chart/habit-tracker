package expo.modules.aubeautoopen

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.util.Calendar

/**
 * Cœur de la fonction : décisions (même règles que src/logic/auto-open.ts), alarmes de début
 * et de fin de plage, démarrage / arrêt du service de surveillance, notification.
 *
 * Point d'entrée unique : `refresh()`. Il est appelé à chaque changement (appli, alarme, redémarrage)
 * et remet tout d'aplomb : alarmes reprogrammées, service lancé seulement s'il y a quelque chose
 * à surveiller maintenant. Hors des plages, rien ne tourne : seules les alarmes attendent.
 */
internal object AutoOpen {
  private const val TAG = "AubeAutoOpen"
  private const val CHANNEL_ID = "aube_auto_open"
  const val SERVICE_NOTIFICATION_ID = 4201
  private const val FALLBACK_NOTIFICATION_ID = 4202

  /** Schéma de lien de l'appli (`scheme` dans app.json). */
  private const val SCHEME = "habittracker"

  /** Marge des alarmes inexactes : Android peut les décaler dans cette fenêtre. */
  private const val INEXACT_WINDOW_MS = 10 * 60 * 1000L

  // ——— Décisions ———

  /** Plage à surveiller maintenant (service actif), ou null. Le « plus tard » ne l'arrête pas. */
  fun activePeriod(prefs: AutoOpenPrefs, now: Calendar = Calendar.getInstance()): Period? {
    if (!prefs.enabled) return null
    val minute = Clock.minuteOfDay(now)
    val p = Period.values().firstOrNull { prefs.window(it).contains(minute) } ?: return null
    val day = Clock.routineDay(prefs.window(p), now)
    if (prefs.doneDay(p) == day || prefs.skippedDay(p) == day) return null
    return p
  }

  /** Au déverrouillage : routine à ouvrir, ou null si une condition manque. */
  fun periodToOpen(context: Context, prefs: AutoOpenPrefs): Period? {
    val p = activePeriod(prefs) ?: return null
    if (System.currentTimeMillis() < prefs.snoozedUntil) return null
    if (isInCall(context)) return null
    if (isAppInForeground()) return null
    if (!canDrawOverlays(context)) {
      // Sans « Afficher par-dessus les autres applis », Android 10+ refuse de lancer une activité
      // depuis l'arrière-plan : on ne tente rien (et on le signale dans les réglages).
      prefs.lastProblem = "overlay_missing"
      return null
    }
    return p
  }

  /** Appel en cours (téléphone ou visio) ou sonnerie : ne jamais passer devant. */
  fun isInCall(context: Context): Boolean {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
    return when (am.mode) {
      AudioManager.MODE_IN_CALL, AudioManager.MODE_IN_COMMUNICATION, AudioManager.MODE_RINGTONE -> true
      else -> false
    }
  }

  /**
   * Aube déjà affichée ? On lit l'importance de notre propre processus : avec le service actif,
   * elle vaut « service au premier plan » (125) ; elle ne vaut « premier plan » (100) que si un écran
   * de l'appli est visible et actif.
   */
  fun isAppInForeground(): Boolean {
    val info = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(info)
    return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  fun canDrawOverlays(context: Context) = Settings.canDrawOverlays(context)

  fun canScheduleExact(context: Context): Boolean {
    // Avant Android 12, les alarmes exactes sont toujours permises.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val am = context.getSystemService(AlarmManager::class.java) ?: return false
    return am.canScheduleExactAlarms()
  }

  /** Lien vers la routine dans l'onglet Aujourd'hui ; `t` force la navigation même si le lien est identique. */
  fun openIntent(context: Context, p: Period): Intent =
    Intent(Intent.ACTION_VIEW, Uri.parse("$SCHEME:///?routine=${p.key}&t=${System.currentTimeMillis()}"))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

  // ——— Remise d'aplomb ———

  fun refresh(context: Context) {
    val app = context.applicationContext
    try {
      val prefs = AutoOpenPrefs(app)
      scheduleAlarms(app, prefs)
      val p = activePeriod(prefs)
      if (p != null) startWatching(app, prefs, p) else stopWatching(app)
    } catch (e: Exception) {
      // Jamais de plantage : au pire, pas d'ouverture automatique cette fois-ci.
      Log.w(TAG, "refresh", e)
    }
  }

  // ——— Alarmes ———

  /**
   * Quatre alarmes : début et fin de chaque plage, pour leur prochaine occurrence.
   * Reprogrammer la même alarme remplace l'ancienne (même requestCode) : refresh() peut être appelé souvent.
   */
  private fun scheduleAlarms(context: Context, prefs: AutoOpenPrefs) {
    val am = context.getSystemService(AlarmManager::class.java) ?: return
    val exact = canScheduleExact(context)
    Period.values().forEachIndexed { i, p ->
      val w = prefs.window(p)
      listOf(w.start to 2 * i + 1, w.end to 2 * i + 2).forEach { (minute, code) ->
        val pi = alarmIntent(context, code)
        if (!prefs.enabled) am.cancel(pi) else setAlarm(am, Clock.nextOccurrence(minute), pi, exact)
      }
    }
  }

  private fun setAlarm(am: AlarmManager, at: Long, pi: PendingIntent, exact: Boolean) {
    try {
      if (exact) {
        // Se déclenche même en veille profonde (Doze). Bonus : une alarme exacte autorise
        // le démarrage d'un service au premier plan depuis l'arrière-plan (Android 12+).
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        return
      }
    } catch (e: SecurityException) {
      // Permission retirée entre la vérification et l'appel : on retombe sur l'inexacte.
    }
    // Sans alarmes exactes : Android choisit le moment dans la fenêtre (et peut attendre la fin du Doze).
    am.setWindow(AlarmManager.RTC_WAKEUP, at, INEXACT_WINDOW_MS, pi)
  }

  private fun alarmIntent(context: Context, code: Int): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      code,
      Intent(context, AlarmReceiver::class.java).setAction("expo.modules.aubeautoopen.ALARM_$code"),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  // ——— Service ———

  private fun startWatching(context: Context, prefs: AutoOpenPrefs, p: Period) {
    try {
      ContextCompat.startForegroundService(context, Intent(context, WatchService::class.java))
      NotificationManagerCompat.from(context).cancel(FALLBACK_NOTIFICATION_ID)
      if (prefs.lastProblem == "service_blocked") prefs.lastProblem = null
    } catch (e: Exception) {
      // Android 12+ refuse de démarrer un service au premier plan depuis l'arrière-plan, sauf exceptions :
      // alarme exacte, démarrage du téléphone, appli sans optimisation de batterie… (et, avant Android 15,
      // permission de superposition). Si aucune ne s'applique, on se rabat sur une simple notification.
      Log.w(TAG, "service refusé", e)
      prefs.lastProblem = "service_blocked"
      notifyPending(context, p)
    }
  }

  private fun stopWatching(context: Context) {
    context.stopService(Intent(context, WatchService::class.java))
    NotificationManagerCompat.from(context).cancel(FALLBACK_NOTIFICATION_ID)
  }

  // ——— Notification ———

  private fun ensureChannel(context: Context) {
    // Canaux : Android 8+. Importance basse = pas de son, pas de bandeau, juste une icône discrète.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(NotificationManager::class.java) ?: return
    if (nm.getNotificationChannel(CHANNEL_ID) != null) return
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, "Ouverture automatique", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Routine en attente pendant les plages du matin et du soir"
        setShowBadge(false)
      },
    )
  }

  fun buildNotification(context: Context, p: Period): android.app.Notification {
    ensureChannel(context)
    // Icône générée par le plugin expo-notifications ; à défaut, l'icône de l'appli.
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: context.applicationInfo.icon
    val tap = PendingIntent.getActivity(
      context,
      p.ordinal,
      openIntent(context, p),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(icon)
      .setContentTitle(p.pendingTitle)
      .setContentText("Toucher pour l'ouvrir")
      .setContentIntent(tap)
      .setOngoing(true)
      .setSilent(true)
      .setShowWhen(false)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .build()
  }

  /** Repli quand le service est refusé : même texte, sans surveillance du déverrouillage. */
  private fun notifyPending(context: Context, p: Period) {
    try {
      NotificationManagerCompat.from(context).notify(FALLBACK_NOTIFICATION_ID, buildNotification(context, p))
    } catch (e: SecurityException) {
      // Android 13+ sans permission de notifications : rien à afficher.
    }
  }
}
