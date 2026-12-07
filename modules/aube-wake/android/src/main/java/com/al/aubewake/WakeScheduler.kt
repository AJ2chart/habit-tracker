package com.al.aubewake

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build

/**
 * Programmation de l'écran plein au réveil. Un seul réveil Android à la fois : le prochain matin dont le
 * check-in n'est pas fait (calculé côté appli, `src/logic/wake.ts`). L'heure et le jour sont gardés dans
 * des préférences pour reprogrammer après un redémarrage. Aucune donnée personnelle n'est gardée ni affichée.
 */
object WakeScheduler {
  private const val PREFS = "aube_wake"
  private const val KEY_AT = "at"
  private const val KEY_DAY = "day"
  private const val KEY_SHOWN = "shown_day"
  const val CHANNEL = "aube-reveil"
  const val NOTIFICATION_ID = 7207

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Android 14+ : l'autorisation « notifications plein écran » peut être refusée ; toujours vraie avant. */
  fun canUseFullScreen(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < 34) return true
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return false
    return nm.canUseFullScreenIntent()
  }

  private fun alarmIntent(ctx: Context): PendingIntent =
    PendingIntent.getBroadcast(
      ctx,
      0,
      Intent(ctx, WakeAlarmReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  fun screenIntent(ctx: Context): PendingIntent =
    PendingIntent.getActivity(
      ctx,
      1,
      Intent(ctx, WakeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  /**
   * Remplace le réveil prévu par celui-ci (`at` en millisecondes, `day` = "AAAA-MM-JJ"), ou l'annule (`at` nul).
   * Un écran déjà affiché pour un autre jour (check-in fait entre-temps) est retiré.
   */
  fun sync(ctx: Context, at: Long?, day: String?) {
    val am = ctx.getSystemService(AlarmManager::class.java) ?: return
    am.cancel(alarmIntent(ctx))
    val p = prefs(ctx)
    if (p.getString(KEY_SHOWN, null) != null && p.getString(KEY_SHOWN, null) != day) dismiss(ctx)
    if (at == null || day == null || at <= System.currentTimeMillis()) {
      p.edit().remove(KEY_AT).remove(KEY_DAY).apply()
      return
    }
    p.edit().putLong(KEY_AT, at).putString(KEY_DAY, day).apply()
    setAlarm(ctx, am, at)
  }

  /** Après un redémarrage : remet le réveil gardé s'il est encore à venir. */
  fun restore(ctx: Context) {
    val p = prefs(ctx)
    val at = p.getLong(KEY_AT, 0L)
    val am = ctx.getSystemService(AlarmManager::class.java) ?: return
    if (at > System.currentTimeMillis() && p.getString(KEY_DAY, null) != null) setAlarm(ctx, am, at)
  }

  private fun setAlarm(ctx: Context, am: AlarmManager, at: Long) {
    val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(ctx))
    else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(ctx))
  }

  /** Réveil arrivé : notification plein écran (par-dessus l'écran de verrouillage si l'écran est éteint). */
  fun fire(ctx: Context) {
    val p = prefs(ctx)
    val day = p.getString(KEY_DAY, null) ?: return
    p.edit().remove(KEY_AT).remove(KEY_DAY).apply()
    if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    if (!canUseFullScreen(ctx)) return // refusée : le rappel du matin habituel suffit
    val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL, "Écran plein au réveil", NotificationManager.IMPORTANCE_HIGH)
      channel.description = "Affiche le check-in du matin en plein écran à l’heure du rappel."
      nm.createNotificationChannel(channel)
    }
    val icon = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName).takeIf { it != 0 } ?: ctx.applicationInfo.icon
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else Notification.Builder(ctx).setPriority(Notification.PRIORITY_MAX)
    val n = builder
      .setSmallIcon(icon)
      .setColor(Color.parseColor("#FFD23F"))
      .setContentTitle("Bonjour.")
      .setContentText("Ton check-in du matin t’attend.")
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
      .setContentIntent(screenIntent(ctx))
      .setFullScreenIntent(screenIntent(ctx), true)
      .build()
    nm.notify(NOTIFICATION_ID, n)
    p.edit().putString(KEY_SHOWN, day).apply()
  }

  /** Retire l'écran du matin de la barre de notifications. */
  fun dismiss(ctx: Context) {
    ctx.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
    prefs(ctx).edit().remove(KEY_SHOWN).apply()
  }
}
