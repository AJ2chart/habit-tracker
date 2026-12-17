package com.al.aubewidgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews

/** Dessin des quatre widgets d'après la copie (`WidgetStore`). */
object WidgetRender {
  private val ACCENT = Color.parseColor("#FFD23F")
  private val TEXT = Color.parseColor("#F2F3F5")
  private val TEXT2 = Color.parseColor("#A6A9B0")
  /** Bloc non fait (même rouge léger que « non fait » sur Aujourd'hui, moments.tsx) */
  private val MISS = Color.parseColor("#FF8A75")
  /** Trait d'un bloc sans catégorie */
  private val FAINT = Color.parseColor("#3D4045")

  val PROVIDERS = listOf(DayWidgetProvider::class.java, WeekWidgetProvider::class.java, NoteWidgetProvider::class.java, QuickWidgetProvider::class.java)

  /** Identifiants de tous les widgets posés sur l'écran d'accueil, par fournisseur. */
  private fun ids(ctx: Context, mgr: AppWidgetManager, cls: Class<*>): IntArray = mgr.getAppWidgetIds(ComponentName(ctx, cls))

  fun hasWidgets(ctx: Context): Boolean {
    val mgr = AppWidgetManager.getInstance(ctx)
    return PROVIDERS.any { ids(ctx, mgr, it).isNotEmpty() }
  }

  /** Redessine tous les widgets (nouvelle copie, minuit, fin d'un bloc…) et programme le prochain rafraîchissement. */
  fun updateAll(ctx: Context) {
    val mgr = AppWidgetManager.getInstance(ctx)
    for (cls in PROVIDERS) {
      for (id in ids(ctx, mgr, cls)) mgr.updateAppWidget(id, render(ctx, cls, mgr.getAppWidgetOptions(id)))
    }
    WidgetRefresh.schedule(ctx)
  }

  /** Un widget ne doit jamais faire planter l'appli : en cas d'erreur, un message qui invite à l'ouvrir. */
  fun render(ctx: Context, cls: Class<*>, options: Bundle?): RemoteViews =
    try {
      when (cls) {
        DayWidgetProvider::class.java -> day(ctx, options)
        WeekWidgetProvider::class.java -> week(ctx, options)
        QuickWidgetProvider::class.java -> quick(ctx)
        else -> note(ctx)
      }
    } catch (e: Exception) {
      val v = RemoteViews(ctx.packageName, R.layout.aube_widget_row_msg)
      v.setTextViewText(R.id.aube_widget_msg, "Ouvre Aube.")
      v.setOnClickPendingIntent(R.id.aube_widget_msg, open(ctx, WidgetPlan.dayQuery(WidgetStore.todayKey())))
      v
    }

  /** Lien qui ouvre l'appli : habittracker:///?… (lu par l'écran Aujourd'hui). */
  private fun open(ctx: Context, query: String): PendingIntent {
    val uri = Uri.parse("habittracker:///?$query")
    val intent = (ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: Intent().setPackage(ctx.packageName))
      .setAction(Intent.ACTION_VIEW)
      .setData(uri)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(ctx, uri.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun blockLink(ctx: Context, day: String, b: WBlock) = open(ctx, WidgetPlan.blockQuery(day, Uri.encode(b.key)))

  /** Largeur du widget en dp, téléphone en portrait (0 : inconnue). */
  private fun widthDp(options: Bundle?): Int = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) ?: 0

  /** Hauteur du widget en dp, téléphone en portrait (inconnue : `fallback`). */
  private fun heightDp(options: Bundle?, fallback: Int): Int {
    val h = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) ?: 0
    return if (h > 0) h else fallback
  }

  private fun colorOf(hex: String): Int =
    try {
      if (hex.isEmpty()) FAINT else Color.parseColor(hex)
    } catch (e: IllegalArgumentException) {
      FAINT
    }

  private fun message(ctx: Context, text: String, link: PendingIntent): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.aube_widget_row_msg)
    v.setTextViewText(R.id.aube_widget_msg, text)
    v.setOnClickPendingIntent(R.id.aube_widget_msg, link)
    return v
  }

  /**
   * « Aube · Journée » : blocs restants, ligne « maintenant », mini Volt, « + Note » (4 cases de large et plus).
   * En 2 ou 3 cases de large, format étroit en trois temps (`dayNarrow`).
   */
  fun day(ctx: Context, options: Bundle?): RemoteViews {
    if (WidgetPlan.isNarrow(widthDp(options))) return dayNarrow(ctx, options)
    val v = RemoteViews(ctx.packageName, R.layout.aube_widget_day)
    val today = WidgetStore.todayKey()
    val now = WidgetStore.nowHM()
    val openToday = open(ctx, WidgetPlan.dayQuery(today))
    v.setOnClickPendingIntent(R.id.aube_widget_root, openToday)
    v.setOnClickPendingIntent(R.id.aube_widget_title, openToday)
    v.setOnClickPendingIntent(R.id.aube_widget_note_btn, open(ctx, WidgetPlan.noteQuery()))
    v.removeAllViews(R.id.aube_widget_list)
    val days = WidgetStore.load(ctx)
    val d = WidgetPlan.dayOf(days, today)
    if (d == null) {
      v.setTextViewText(R.id.aube_widget_title, "Aujourd’hui")
      v.setViewVisibility(R.id.aube_widget_volt, View.GONE)
      val text = if (days == null) "Ouvre Aube pour remplir le widget." else "Ouvre Aube pour mettre à jour le widget."
      v.addView(R.id.aube_widget_list, message(ctx, text, openToday))
      return v
    }
    v.setTextViewText(R.id.aube_widget_title, WidgetPlan.dayTitle(d.label))
    v.setViewVisibility(R.id.aube_widget_volt, View.VISIBLE)
    v.setProgressBar(R.id.aube_widget_volt_bar, 100, d.charge.coerceIn(0, 100), false)
    v.setTextViewText(R.id.aube_widget_volt_pct, WidgetPlan.percentLabel(d.charge))
    v.setContentDescription(R.id.aube_widget_volt, "Volt chargé à ${d.charge.coerceIn(0, 100)} pour cent")
    for (row in WidgetPlan.dayRows(d, now, heightDp(options, 110))) {
      val child = when (row) {
        is DayRow.Block -> {
          val r = RemoteViews(ctx.packageName, R.layout.aube_widget_row_block)
          val b = row.block
          r.setTextViewText(R.id.aube_widget_row_time, WidgetPlan.timeLabel(b))
          r.setTextColor(R.id.aube_widget_row_time, if (row.current) ACCENT else TEXT2)
          r.setTextViewText(R.id.aube_widget_row_title, b.title)
          r.setInt(R.id.aube_widget_row_bar, "setColorFilter", colorOf(b.color))
          val time = if (row.current && !b.untimed) "${b.start} à ${WidgetPlan.endOf(b)}" else b.start
          r.setContentDescription(R.id.aube_widget_row, if (b.untimed) "${b.title}, dans la journée" else "$time, ${b.title}")
          r.setOnClickPendingIntent(R.id.aube_widget_row, blockLink(ctx, d.day, b))
          r
        }
        is DayRow.Now -> RemoteViews(ctx.packageName, R.layout.aube_widget_row_now)
        is DayRow.More -> message(ctx, WidgetPlan.moreLabel(row.hidden), openToday)
        is DayRow.Empty -> message(ctx, "Plus rien de prévu aujourd’hui.", openToday)
      }
      v.addView(R.id.aube_widget_list, child)
    }
    return v
  }

  /** Icône au trait d'un bloc ou d'une habitude (table de src/logic/moments.ts) ; inconnue : la coche d'une tâche. */
  private fun iconRes(icon: String): Int = when (icon) {
    "seance" -> R.drawable.aube_widget_ic_seance
    "meditation" -> R.drawable.aube_widget_ic_meditation
    "stretching" -> R.drawable.aube_widget_ic_stretching
    "fractionne" -> R.drawable.aube_widget_ic_fractionne
    "travail" -> R.drawable.aube_widget_ic_travail
    "ordinateur" -> R.drawable.aube_widget_ic_ordinateur
    "livre" -> R.drawable.aube_widget_ic_livre
    "rdv" -> R.drawable.aube_widget_ic_rdv
    else -> R.drawable.aube_widget_ic_tache
  }

  private fun nMessage(ctx: Context, text: String, link: PendingIntent): RemoteViews {
    val r = RemoteViews(ctx.packageName, R.layout.aube_widget_n_msg)
    r.setTextViewText(R.id.aube_widget_n_text, text)
    r.setOnClickPendingIntent(R.id.aube_widget_n_text, link)
    return r
  }

  /** Ligne d'un bloc (passé non fait, à faire, fait) : icône, titre, heure ou coche. */
  private fun nLine(ctx: Context, day: String, b: WBlock, color: Int, small: Boolean, time: String?, check: Boolean, state: String): RemoteViews {
    val r = RemoteViews(ctx.packageName, R.layout.aube_widget_n_line)
    r.setImageViewResource(R.id.aube_widget_n_icon, iconRes(b.icon))
    r.setInt(R.id.aube_widget_n_icon, "setColorFilter", if (color == TEXT) TEXT2 else color)
    r.setTextViewText(R.id.aube_widget_n_title, b.title)
    r.setTextColor(R.id.aube_widget_n_title, color)
    if (small) r.setTextViewTextSize(R.id.aube_widget_n_title, TypedValue.COMPLEX_UNIT_SP, 12f)
    if (time != null) r.setTextViewText(R.id.aube_widget_n_time, time) else r.setViewVisibility(R.id.aube_widget_n_time, View.GONE)
    r.setViewVisibility(R.id.aube_widget_n_check, if (check) View.VISIBLE else View.GONE)
    r.setContentDescription(R.id.aube_widget_n_row, listOfNotNull(b.title, time, state.ifEmpty { null }).joinToString(", "))
    r.setOnClickPendingIntent(R.id.aube_widget_n_row, blockLink(ctx, day, b))
    return r
  }

  /**
   * « Aube · Journée » en 2 ou 3 cases de large (lot 19d, maquette du 16 déc. 2026) : date et « + », la journée en
   * trois temps comme l'écran Aujourd'hui (passé replié, en cours déplié, à venir), rangée d'habitudes en bas.
   * Fond gris doux et teinte jaune légère, sans Volt ni aplat jaune vif. Rien ne se coche depuis le widget.
   */
  fun dayNarrow(ctx: Context, options: Bundle?): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.aube_widget_day_narrow)
    val today = WidgetStore.todayKey()
    val now = WidgetStore.nowHM()
    val openToday = open(ctx, WidgetPlan.dayQuery(today))
    v.setOnClickPendingIntent(R.id.aube_widget_root, openToday)
    v.setOnClickPendingIntent(R.id.aube_widget_title, openToday)
    v.setOnClickPendingIntent(R.id.aube_widget_add_btn, open(ctx, WidgetPlan.addQuery()))
    v.removeAllViews(R.id.aube_widget_list)
    v.removeAllViews(R.id.aube_widget_habits)
    val days = WidgetStore.load(ctx)
    val d = WidgetPlan.dayOf(days, today)
    if (d == null) {
      v.setTextViewText(R.id.aube_widget_title, "Aujourd’hui")
      v.setViewVisibility(R.id.aube_widget_habits_box, View.GONE)
      val text = if (days == null) "Ouvre Aube pour remplir le widget." else "Ouvre Aube pour le mettre à jour."
      v.addView(R.id.aube_widget_list, nMessage(ctx, text, openToday))
      return v
    }
    v.setTextViewText(R.id.aube_widget_title, d.label)
    v.setContentDescription(R.id.aube_widget_title, "Aujourd’hui, ${d.label}. Ouvrir")
    val withHabits = d.habits.isNotEmpty()
    for (row in WidgetPlan.narrowRows(d, now, heightDp(options, 300), withHabits)) {
      val child = when (row) {
        is NarrowRow.Fold -> {
          val r = RemoteViews(ctx.packageName, R.layout.aube_widget_n_fold)
          r.setTextViewText(R.id.aube_widget_n_text, row.label)
          r.setTextViewText(R.id.aube_widget_n_count, "${row.done}/${row.total}")
          r.setContentDescription(R.id.aube_widget_n_row, WidgetPlan.foldDescription(row))
          r.setOnClickPendingIntent(R.id.aube_widget_n_row, openToday)
          r
        }
        is NarrowRow.Miss -> nLine(ctx, d.day, row.block, MISS, small = true, time = null, check = false, state = "non fait")
        is NarrowRow.Section -> {
          val r = RemoteViews(ctx.packageName, R.layout.aube_widget_n_section)
          r.setTextViewText(R.id.aube_widget_n_text, row.label)
          r
        }
        is NarrowRow.Current -> {
          val r = RemoteViews(ctx.packageName, R.layout.aube_widget_n_current)
          r.setImageViewResource(R.id.aube_widget_n_icon, iconRes(row.block.icon))
          r.setTextViewText(R.id.aube_widget_n_title, row.block.title)
          r.setTextViewText(R.id.aube_widget_n_sub, row.sub)
          r.setContentDescription(R.id.aube_widget_n_row, "${row.block.title}, ${row.sub}")
          r.setOnClickPendingIntent(R.id.aube_widget_n_row, blockLink(ctx, d.day, row.block))
          r
        }
        is NarrowRow.Block -> when {
          row.done -> nLine(ctx, d.day, row.block, TEXT2, small = false, time = null, check = true, state = "fait")
          row.missed -> nLine(ctx, d.day, row.block, MISS, small = false, time = row.block.start, check = false, state = "non fait")
          else -> nLine(ctx, d.day, row.block, TEXT, small = false, time = row.block.start, check = false, state = "")
        }
        is NarrowRow.More -> nMessage(ctx, WidgetPlan.moreLabel(row.hidden), openToday)
        is NarrowRow.Empty -> nMessage(ctx, "Rien de prévu", openToday)
      }
      v.addView(R.id.aube_widget_list, child)
    }
    v.setViewVisibility(R.id.aube_widget_habits_box, if (withHabits) View.VISIBLE else View.GONE)
    val openHabits = open(ctx, WidgetPlan.habitsQuery())
    for (cell in WidgetPlan.habitCells(d.habits, WidgetPlan.habitSlots(widthDp(options)))) {
      val r = when (cell) {
        is HabitCell.One -> {
          val h = cell.habit
          val c = RemoteViews(ctx.packageName, if (h.done) R.layout.aube_widget_n_habit_on else R.layout.aube_widget_n_habit_off)
          if (h.icon.isEmpty()) {
            c.setViewVisibility(R.id.aube_widget_n_icon, View.GONE)
            c.setTextViewText(R.id.aube_widget_n_text, h.initial)
          } else {
            c.setViewVisibility(R.id.aube_widget_n_text, View.GONE)
            c.setImageViewResource(R.id.aube_widget_n_icon, iconRes(h.icon))
          }
          c.setContentDescription(R.id.aube_widget_n_row, "${h.name}, ${if (h.done) "cochée" else "pas cochée"}")
          c
        }
        is HabitCell.More -> {
          val c = RemoteViews(ctx.packageName, R.layout.aube_widget_n_habit_more)
          c.setTextViewText(R.id.aube_widget_n_text, "+${cell.hidden}")
          c.setContentDescription(R.id.aube_widget_n_row, "${cell.hidden} autres habitudes")
          c
        }
      }
      r.setOnClickPendingIntent(R.id.aube_widget_n_row, openHabits)
      v.addView(R.id.aube_widget_habits, r)
    }
    return v
  }

  /** « Aube · Semaine » : les 7 prochains jours, nombre de blocs et premier bloc. */
  fun week(ctx: Context, options: Bundle?): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.aube_widget_week)
    val today = WidgetStore.todayKey()
    val openToday = open(ctx, WidgetPlan.dayQuery(today))
    v.setOnClickPendingIntent(R.id.aube_widget_root, openToday)
    v.setOnClickPendingIntent(R.id.aube_widget_title, openToday)
    v.removeAllViews(R.id.aube_widget_list)
    val days = WidgetStore.load(ctx)
    val list = WidgetPlan.weekDays(days, today, WidgetPlan.weekRows(heightDp(options, 180)))
    if (list.isEmpty()) {
      val text = if (days == null) "Ouvre Aube pour remplir le widget." else "Ouvre Aube pour mettre à jour le widget."
      v.addView(R.id.aube_widget_list, message(ctx, text, openToday))
      return v
    }
    for (d in list) {
      val r = RemoteViews(ctx.packageName, R.layout.aube_widget_row_day)
      val isToday = d.day == today
      r.setTextViewText(R.id.aube_widget_day_label, d.label)
      r.setTextColor(R.id.aube_widget_day_label, if (isToday) ACCENT else TEXT)
      r.setTextViewText(R.id.aube_widget_day_count, WidgetPlan.countLabel(d.blocks.size))
      r.setOnClickPendingIntent(R.id.aube_widget_day_row, open(ctx, WidgetPlan.dayQuery(d.day)))
      val first = WidgetPlan.firstBlock(d)
      if (first == null) {
        r.setViewVisibility(R.id.aube_widget_day_bar, View.INVISIBLE)
        r.setTextViewText(R.id.aube_widget_day_text, "")
        r.setContentDescription(R.id.aube_widget_day_row, "${d.label}, rien de prévu")
      } else {
        r.setViewVisibility(R.id.aube_widget_day_bar, View.VISIBLE)
        r.setInt(R.id.aube_widget_day_bar, "setColorFilter", colorOf(first.color))
        r.setTextViewText(R.id.aube_widget_day_text, if (first.untimed) first.title else "${first.start} ${first.title}")
        r.setTextColor(R.id.aube_widget_day_text, if (first.done) TEXT2 else TEXT)
        r.setOnClickPendingIntent(R.id.aube_widget_day_first, blockLink(ctx, d.day, first))
        r.setContentDescription(R.id.aube_widget_day_row, "${d.label}, ${WidgetPlan.countLabel(d.blocks.size)}")
      }
      v.addView(R.id.aube_widget_list, r)
    }
    return v
  }

  /** « Aube · Ajout rapide » : « + Note » (même lien que le widget 1×1) et « + Tâche ». */
  fun quick(ctx: Context): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.aube_widget_quick)
    v.setOnClickPendingIntent(R.id.aube_widget_quick_note, open(ctx, WidgetPlan.noteQuery()))
    v.setOnClickPendingIntent(R.id.aube_widget_quick_task, open(ctx, WidgetPlan.taskQuery()))
    return v
  }

  /** « Aube · + Note » : ouvre la saisie d'une note, clavier sorti. */
  fun note(ctx: Context): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.aube_widget_note)
    v.setOnClickPendingIntent(R.id.aube_widget_root, open(ctx, WidgetPlan.noteQuery()))
    return v
  }
}
