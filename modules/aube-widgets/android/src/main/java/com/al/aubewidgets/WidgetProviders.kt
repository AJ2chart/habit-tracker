package com.al.aubewidgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

/** Base commune : dessine chaque widget posé, et le redessine quand on change sa taille. */
abstract class AubeWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) mgr.updateAppWidget(id, WidgetRender.render(ctx, javaClass, mgr.getAppWidgetOptions(id)))
    WidgetRefresh.schedule(ctx)
  }

  override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, options: Bundle) {
    mgr.updateAppWidget(id, WidgetRender.render(ctx, javaClass, options))
  }

  override fun onDisabled(ctx: Context) {
    WidgetRefresh.schedule(ctx) // dernier widget de ce type retiré : plus de rafraîchissement s'il n'en reste aucun
  }
}

/** « Aube · Journée » (4×2, ou 2 cases de large en format étroit). */
class DayWidgetProvider : AubeWidgetProvider()

/** « Aube · Semaine » (4×3, jamais moins de 4 cases de large). */
class WeekWidgetProvider : AubeWidgetProvider()

/** « Aube · + Note » (1×1). */
class NoteWidgetProvider : AubeWidgetProvider()

/** « Aube · Ajout rapide » (3×1) : « + Note » et « + Tâche ». */
class QuickWidgetProvider : AubeWidgetProvider()
