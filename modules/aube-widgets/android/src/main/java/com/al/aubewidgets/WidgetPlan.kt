package com.al.aubewidgets

/** Un bloc de la copie déposée par l'appli (`widgetSnapshot`, src/logic/widgets.ts). */
data class WBlock(
  val key: String,
  val start: String,
  val end: String,
  val untimed: Boolean,
  val title: String,
  val color: String,
  val done: Boolean,
)

/** Un jour de la copie : « Lun 8 », ses blocs (sans heure d'abord, puis par heure) et la charge de Volt. */
data class WDay(val day: String, val label: String, val blocks: List<WBlock>, val charge: Int)

/** Une ligne de la Journée. */
sealed class DayRow {
  data class Block(val block: WBlock, val current: Boolean) : DayRow()
  object Now : DayRow()
  data class More(val hidden: Int) : DayRow()
  object Empty : DayRow()
}

/**
 * Calculs des widgets, sans Android (testés par tests/widgets/WidgetPlanTest.kt). Les heures sont des
 * textes "HH:MM", comparés comme dans l'appli.
 */
object WidgetPlan {
  /** Hauteurs des lignes de la Journée, en dp (voir les mises en page aube_widget_row_*). */
  const val ROW_DP = 20
  const val NOW_DP = 12
  /** Place prise par le cadre et l'en-tête de la Journée, en dp. */
  const val DAY_CHROME_DP = 46
  /** Place prise par le cadre et le titre de la Semaine, et hauteur minimale d'un jour, en dp. */
  const val WEEK_CHROME_DP = 48
  const val WEEK_ROW_DP = 18

  /** Fin d'un bloc ; un bloc qui passe minuit (fin ≤ début) dure jusqu'à la fin de la journée. */
  fun endOf(b: WBlock): String = if (b.end <= b.start) "24:00" else b.end

  /** Le jour `today` dans la copie, ou null (copie trop ancienne : il faut ouvrir l'appli). */
  fun dayOf(days: List<WDay>?, today: String): WDay? = days?.firstOrNull { it.day == today }

  /** Blocs qui restent : à heure fixe pas faits et pas finis (par heure), puis sans heure pas faits. */
  fun remaining(day: WDay, now: String): List<WBlock> {
    val timed = day.blocks.filter { !it.untimed && !it.done && endOf(it) > now }.sortedBy { it.start }
    val untimed = day.blocks.filter { it.untimed && !it.done }
    return timed + untimed
  }

  /**
   * Lignes de la Journée pour une hauteur de `heightDp` : les blocs restants, la ligne « maintenant » avant le
   * premier bloc à venir (après les blocs en cours ; aucune sans bloc à heure fixe), et « +N autres » à la
   * place de ce qui ne tient pas. Rien à faire : une seule ligne Empty.
   */
  fun dayRows(day: WDay, now: String, heightDp: Int): List<DayRow> {
    val rest = remaining(day, now)
    if (rest.isEmpty()) return listOf(DayRow.Empty)
    val items = mutableListOf<DayRow>()
    var nowPlaced = false
    for (b in rest) {
      if (!nowPlaced && (b.untimed || b.start > now)) {
        if (items.isNotEmpty() || !b.untimed) items.add(DayRow.Now)
        nowPlaced = true
      }
      items.add(DayRow.Block(b, !b.untimed && b.start <= now))
    }
    if (!nowPlaced) items.add(DayRow.Now)
    // Pas de ligne « maintenant » s'il n'y a que des blocs sans heure.
    if (rest.all { it.untimed }) items.remove(DayRow.Now)
    return fit(items, heightDp - DAY_CHROME_DP)
  }

  private fun height(r: DayRow) = if (r is DayRow.Now) NOW_DP else ROW_DP

  /** Garde ce qui tient dans `avail` dp ; s'il en manque, la dernière ligne devient « +N autres ». */
  fun fit(items: List<DayRow>, avail: Int): List<DayRow> {
    val total = items.sumOf { height(it) }
    if (total <= avail) return items
    val out = mutableListOf<DayRow>()
    var used = 0
    for (r in items) {
      if (used + height(r) + ROW_DP > avail) break
      out.add(r)
      used += height(r)
    }
    while (out.isNotEmpty() && out.last() is DayRow.Now) out.removeAt(out.size - 1)
    val shown = out.count { it is DayRow.Block }
    val hidden = items.count { it is DayRow.Block } - shown
    if (hidden > 0) out.add(DayRow.More(hidden))
    return out
  }

  /**
   * Prochain moment où la Journée change (début ou fin d'un bloc à heure fixe pas fait), après `now` ;
   * null s'il n'y en a plus aujourd'hui (le prochain changement est minuit).
   */
  fun nextRefresh(day: WDay?, now: String): String? =
    day?.blocks
      ?.filter { !it.untimed && !it.done }
      ?.flatMap { listOf(it.start, endOf(it)) }
      ?.filter { it > now && it < "24:00" }
      ?.minOrNull()

  /** Jours de la Semaine : à partir d'aujourd'hui, au plus `max`. */
  fun weekDays(days: List<WDay>?, today: String, max: Int): List<WDay> =
    days.orEmpty().filter { it.day >= today }.sortedBy { it.day }.take(max)

  /** Nombre de jours qui tiennent dans la Semaine pour une hauteur de `heightDp` (1 à 7). */
  fun weekRows(heightDp: Int): Int = ((heightDp - WEEK_CHROME_DP) / WEEK_ROW_DP).coerceIn(1, 7)

  /** Premier bloc d'un jour : le premier à heure fixe, sinon le premier sans heure. */
  fun firstBlock(day: WDay): WBlock? = day.blocks.filter { !it.untimed }.minByOrNull { it.start } ?: day.blocks.firstOrNull()

  /** « Rien », « 1 bloc », « 3 blocs ». */
  fun countLabel(n: Int): String = when (n) {
    0 -> "Rien"
    1 -> "1 bloc"
    else -> "$n blocs"
  }

  /** « 60 % » (espace insécable, comme dans l'appli). */
  fun percentLabel(charge: Int): String = "${charge.coerceIn(0, 100)} %"

  /** Paramètres du lien qui ouvre l'appli (lus par l'écran Aujourd'hui). `w=1` : le lien vient d'un widget. */
  fun noteQuery(): String = "w=1&note=1"
  fun dayQuery(day: String): String = "w=1&day=$day"
  fun blockQuery(day: String, encodedKey: String): String = "w=1&day=$day&block=$encodedKey"
}
