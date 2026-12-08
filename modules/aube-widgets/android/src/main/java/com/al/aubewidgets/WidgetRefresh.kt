package com.al.aubewidgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.Calendar

/**
 * Rafraîchissement des widgets sans ouvrir l'appli : au prochain début ou fin d'un bloc (la ligne « maintenant »
 * et les blocs restants changent), sinon à minuit (nouveau jour). Réveil Android souple qui ne réveille pas le
 * téléphone : il arrive au plus tard quand l'écran se rallume. Android redessine aussi les widgets toutes les 30 min.
 */
object WidgetRefresh {
  private fun intent(ctx: Context): PendingIntent =
    PendingIntent.getBroadcast(
      ctx,
      0,
      Intent(ctx, WidgetRefreshReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  fun schedule(ctx: Context) {
    val am = ctx.getSystemService(AlarmManager::class.java) ?: return
    am.cancel(intent(ctx))
    if (!WidgetRender.hasWidgets(ctx)) return
    val today = WidgetStore.todayKey()
    val next = WidgetPlan.nextRefresh(WidgetPlan.dayOf(WidgetStore.load(ctx), today), WidgetStore.nowHM())
    val at = Calendar.getInstance()
    if (next != null) {
      at.set(Calendar.HOUR_OF_DAY, next.substring(0, 2).toInt())
      at.set(Calendar.MINUTE, next.substring(3, 5).toInt())
      at.set(Calendar.SECOND, 1)
    } else {
      at.add(Calendar.DAY_OF_YEAR, 1)
      at.set(Calendar.HOUR_OF_DAY, 0)
      at.set(Calendar.MINUTE, 0)
      at.set(Calendar.SECOND, 5)
    }
    at.set(Calendar.MILLISECOND, 0)
    am.set(AlarmManager.RTC, at.timeInMillis, intent(ctx))
  }
}

/** Réveil du rafraîchissement, changement d'heure ou de fuseau : redessine tout. */
class WidgetRefreshReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    WidgetRender.updateAll(ctx)
  }
}
