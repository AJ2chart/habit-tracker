package com.al.aubewidgets

import android.content.Context
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Copie déposée par l'appli pour les widgets (`syncWidgets`, src/widgets/sync.ts) : blocs des 7 prochains jours
 * (heure, titre, couleur de catégorie, fait ou non) et charge de Volt. C'est tout ce que les widgets lisent :
 * jamais la base chiffrée, jamais le journal, l'humeur, le sommeil ni les notes.
 */
object WidgetStore {
  private const val PREFS = "aube_widgets"
  private const val KEY = "snapshot"
  /** Version du format (WIDGET_FORMAT dans src/logic/widgets.ts). */
  private const val FORMAT = 1

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun save(ctx: Context, json: String) {
    prefs(ctx).edit().putString(KEY, json).apply()
  }

  /** Jours de la copie, ou null s'il n'y en a pas encore (appli jamais ouverte) ou si elle est illisible. */
  fun load(ctx: Context): List<WDay>? = parse(prefs(ctx).getString(KEY, null))

  fun parse(json: String?): List<WDay>? {
    if (json.isNullOrEmpty()) return null
    return try {
      val root = JSONObject(json)
      if (root.optInt("format") != FORMAT) return null
      val days = root.getJSONArray("days")
      (0 until days.length()).map { i ->
        val d = days.getJSONObject(i)
        val blocks = d.getJSONArray("blocks")
        WDay(
          day = d.getString("day"),
          label = d.optString("label"),
          charge = d.optInt("charge"),
          morningEnd = d.optString("morningEnd").ifEmpty { "08:00" },
          eveningStart = d.optString("eveningStart").ifEmpty { "18:00" },
          habits = d.optJSONArray("habits")?.let { hs ->
            (0 until hs.length()).map { k ->
              val h = hs.getJSONObject(k)
              WHabit(h.optString("name"), h.optString("icon"), h.optString("initial"), h.optBoolean("done"))
            }
          } ?: emptyList(),
          blocks = (0 until blocks.length()).map { j ->
            val b = blocks.getJSONObject(j)
            WBlock(
              key = b.getString("key"),
              start = b.optString("start"),
              end = b.optString("end"),
              untimed = b.optBoolean("untimed"),
              title = b.optString("title"),
              color = b.optString("color"),
              done = b.optBoolean("done"),
              moment = b.optString("moment"),
              icon = b.optString("icon"),
            )
          },
        )
      }
    } catch (e: Exception) {
      null
    }
  }

  /** "AAAA-MM-JJ" et "HH:MM" à l'heure du téléphone, comme dans l'appli. */
  fun todayKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
  fun nowHM(): String = SimpleDateFormat("HH:mm", Locale.US).format(Date())
}
