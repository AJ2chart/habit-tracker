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
  /** Temps du bloc calculé par l'appli : "matin", "journee", "soir" ("" sans heure ou copie ancienne) */
  val moment: String = "",
  /** Icône au trait (table de src/logic/moments.ts) : "seance", "livre"… */
  val icon: String = "",
)

/** Une habitude du jour (rangée du bas du format étroit) : icône déduite du nom, sinon son initiale. */
data class WHabit(val name: String, val icon: String, val initial: String, val done: Boolean)

/**
 * Un jour de la copie : « Lun 8 », ses blocs (sans heure d'abord, puis par heure), la charge de Volt, les bornes
 * de la Journée (avant `morningEnd` → Matin, à partir de `eveningStart` → Soir) et les habitudes du jour.
 */
data class WDay(
  val day: String,
  val label: String,
  val blocks: List<WBlock>,
  val charge: Int,
  val morningEnd: String = "08:00",
  val eveningStart: String = "18:00",
  val habits: List<WHabit> = emptyList(),
)

/** Une ligne de la Journée. */
sealed class DayRow {
  data class Block(val block: WBlock, val current: Boolean) : DayRow()
  object Now : DayRow()
  data class More(val hidden: Int) : DayRow()
  object Empty : DayRow()
}

/** Une ligne du format étroit (lot 19d, maquette du 16 déc. 2026) : la journée en trois temps. */
sealed class NarrowRow {
  /** Temps passé, replié : « ✓ Matin 2/3 » */
  data class Fold(val label: String, val done: Int, val total: Int) : NarrowRow()
  /** Bloc non fait d'un temps passé : icône et nom en rouge léger */
  data class Miss(val block: WBlock) : NarrowRow()
  /** Titre d'un temps en cours ou à venir */
  data class Section(val label: String) : NarrowRow()
  /** Activité en cours (« jusqu'à 15:30 ») ou, s'il n'y en a pas, prochain bloc (« prochain · 21:30 ») : fond jaune léger */
  data class Current(val block: WBlock, val sub: String) : NarrowRow()
  /** Autre bloc : icône, titre, heure ; `done` : grisé avec une coche ; `missed` : en rouge léger */
  data class Block(val block: WBlock, val done: Boolean, val missed: Boolean) : NarrowRow()
  data class More(val hidden: Int) : NarrowRow()
  /** Aucun bloc à heure fixe ce jour-là */
  object Empty : NarrowRow()
}

/** Une case de la rangée d'habitudes : une habitude, ou « +N » à la dernière place. */
sealed class HabitCell {
  data class One(val habit: WHabit) : HabitCell()
  data class More(val hidden: Int) : HabitCell()
}

/**
 * Calculs des widgets, sans Android (testés par tests/widgets/WidgetPlanTest.kt). Les heures sont des
 * textes "HH:MM", comparés comme dans l'appli.
 */
object WidgetPlan {
  /** Hauteurs des lignes de la Journée, en dp (voir les mises en page aube_widget_row_*). */
  const val ROW_DP = 20
  const val NOW_DP = 12
  /**
   * Largeur en dessous de laquelle la Journée passe en format étroit, en dp : 2 cases (≈ 110 dp) et
   * 3 cases sur un petit écran ; à partir de 4 cases, format large (heure à gauche du titre).
   */
  const val NARROW_BELOW_DP = 200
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
    val avail = heightDp - DAY_CHROME_DP
    val out = fit(items, avail)
    // Très peu de place : mieux vaut le prochain bloc que la ligne « maintenant ».
    if (out.none { it is DayRow.Block } && items.contains(DayRow.Now)) return fit(items.filter { it != DayRow.Now }, avail)
    return out
  }

  /** Hauteur d'une ligne : `blockDp` pour un bloc, NOW_DP pour « maintenant », ROW_DP pour un message. */
  private fun height(r: DayRow, blockDp: Int) = when (r) {
    is DayRow.Block -> blockDp
    is DayRow.Now -> NOW_DP
    else -> ROW_DP
  }

  /**
   * Garde ce qui tient dans `avail` dp (un bloc mesure `blockDp`) ; s'il en manque, la dernière ligne
   * devient « +N autres » (une ligne de message, ROW_DP).
   */
  fun fit(items: List<DayRow>, avail: Int, blockDp: Int = ROW_DP): List<DayRow> {
    val total = items.sumOf { height(it, blockDp) }
    if (total <= avail) return items
    val out = mutableListOf<DayRow>()
    var used = 0
    for (r in items) {
      if (used + height(r, blockDp) + ROW_DP > avail) break
      out.add(r)
      used += height(r, blockDp)
    }
    while (out.isNotEmpty() && out.last() is DayRow.Now) out.removeAt(out.size - 1)
    val shown = out.count { it is DayRow.Block }
    val hidden = items.count { it is DayRow.Block } - shown
    if (hidden > 0) out.add(DayRow.More(hidden))
    return out
  }

  /** Format étroit pour une largeur de `widthDp` (0 : inconnue, format large comme avant la 1.7.1). */
  fun isNarrow(widthDp: Int): Boolean = widthDp in 1 until NARROW_BELOW_DP

  /** Titre de l'en-tête large : « Aujourd’hui · Mar 8 » (en étroit, la date seule : `WDay.label`). */
  fun dayTitle(label: String): String = "Aujourd’hui · $label"

  /** Heure d'un bloc dans le format large : « 09:00 », « — » sans heure. */
  fun timeLabel(b: WBlock): String = if (b.untimed) "—" else b.start

  // ——— Format étroit (lot 19d) : trois temps, comme l'écran Aujourd'hui ———

  /** Les trois temps, dans l'ordre : clé de la copie et nom affiché. */
  val MOMENTS = listOf("matin" to "Matin", "journee" to "Journée", "soir" to "Soir")

  /** Hauteurs des lignes du format étroit, en dp (voir les mises en page aube_widget_n_*). */
  const val N_FOLD_DP = 18
  const val N_MISS_DP = 22
  const val N_SECTION_DP = 22
  const val N_BLOCK_DP = 22
  const val N_CURRENT_DP = 46
  const val N_MSG_DP = 18
  /** Cadre (12 dp de marge en haut et en bas) et en-tête (date et « + »), en dp. */
  const val N_CHROME_DP = 54
  /** Rangée d'habitudes : filet, 8 dp, ronds de 30 dp. */
  const val N_HABITS_DP = 39
  /** Largeur minimale d'une case d'habitude (rond de 30 dp et 2 dp d'écart), et marges du cadre, en dp. */
  const val N_HABIT_CELL_DP = 32
  const val N_SIDES_DP = 24

  /** Temps d'une heure, avec les bornes du jour : avant `morningEnd` → Matin, à partir de `eveningStart` → Soir. */
  fun momentOf(time: String, day: WDay): String =
    if (time < day.morningEnd) "matin" else if (time >= day.eveningStart) "soir" else "journee"

  /** Temps d'un bloc : celui calculé par l'appli, sinon d'après son heure (copie d'avant la 1.8.1). */
  fun momentOfBlock(b: WBlock, day: WDay): String = b.moment.ifEmpty { momentOf(b.start, day) }

  /** Bloc mis en avant : l'activité en cours (pas faite), sinon le prochain bloc pas fait ; null s'il n'y en a plus. */
  fun highlight(day: WDay, now: String): WBlock? {
    val timed = day.blocks.filter { !it.untimed && !it.done }.sortedBy { it.start }
    return timed.firstOrNull { it.start <= now && now < endOf(it) } ?: timed.firstOrNull { it.start > now }
  }

  /** « jusqu'à 15:30 » (« jusqu'à minuit » pour un bloc qui passe minuit) ou « prochain · 21:30 ». */
  fun currentSub(b: WBlock, now: String): String =
    if (b.start <= now) "jusqu’à ${endOf(b).let { if (it == "24:00") "minuit" else it }}" else "prochain · ${b.start}"

  /**
   * Toutes les lignes du format étroit, avant ajustement à la hauteur : temps passés repliés (« ✓ Matin 2/3 » puis
   * leurs blocs non faits), temps en cours déplié, temps à venir avec leur titre. Un temps sans bloc n'a pas de
   * ligne. Seuls les blocs à heure fixe comptent (décision du 16 déc. 2026). Aucun bloc : une ligne Empty.
   */
  fun narrowItems(day: WDay, now: String): List<NarrowRow> {
    val timed = day.blocks.filter { !it.untimed }.sortedBy { it.start }
    if (timed.isEmpty()) return listOf(NarrowRow.Empty)
    val nowMoment = MOMENTS.indexOfFirst { it.first == momentOf(now, day) }
    val hi = highlight(day, now)
    val out = mutableListOf<NarrowRow>()
    MOMENTS.forEachIndexed { i, (key, label) ->
      val items = timed.filter { momentOfBlock(it, day) == key }
      if (items.isEmpty()) return@forEachIndexed
      if (i < nowMoment) {
        out.add(NarrowRow.Fold(label, items.count { it.done }, items.size))
        items.filter { !it.done }.forEach { out.add(NarrowRow.Miss(it)) }
        return@forEachIndexed
      }
      out.add(NarrowRow.Section(label))
      for (b in items) {
        out.add(
          when {
            b == hi -> NarrowRow.Current(b, currentSub(b, now))
            else -> NarrowRow.Block(b, b.done, !b.done && endOf(b) <= now)
          },
        )
      }
    }
    return out
  }

  private fun nHeight(r: NarrowRow) = when (r) {
    is NarrowRow.Fold -> N_FOLD_DP
    is NarrowRow.Miss -> N_MISS_DP
    is NarrowRow.Section -> N_SECTION_DP
    is NarrowRow.Current -> N_CURRENT_DP
    is NarrowRow.Block -> N_BLOCK_DP
    else -> N_MSG_DP
  }

  private fun isBlockRow(r: NarrowRow) = r is NarrowRow.Miss || r is NarrowRow.Current || r is NarrowRow.Block

  /**
   * Lignes du format étroit pour une hauteur de `heightDp` (rangée d'habitudes comprise si `withHabits`). Si tout
   * ne tient pas, on retire d'abord les blocs non faits des temps passés (le « 2/3 » du temps replié reste), puis
   * les blocs déjà faits (l'en-cours et l'à-venir passent avant) ; ce qui dépasse encore devient « +N autres »
   * (N : blocs pas faits cachés). Un titre de temps n'est jamais laissé seul en dernière ligne.
   */
  fun narrowRows(day: WDay, now: String, heightDp: Int, withHabits: Boolean): List<NarrowRow> {
    val avail = heightDp - N_CHROME_DP - (if (withHabits) N_HABITS_DP else 0)
    val all = narrowItems(day, now)
    if (all.sumOf { nHeight(it) } <= avail) return all
    val noMiss = all.filter { it !is NarrowRow.Miss }
    if (noMiss.sumOf { nHeight(it) } <= avail) return noMiss
    val items = noMiss.filter { !(it is NarrowRow.Block && it.done) }
    if (items.sumOf { nHeight(it) } <= avail) return items
    val out = mutableListOf<NarrowRow>()
    var used = 0
    for (r in items) {
      if (used + nHeight(r) + N_MSG_DP > avail) break
      out.add(r)
      used += nHeight(r)
    }
    while (out.isNotEmpty() && out.last() is NarrowRow.Section) out.removeAt(out.size - 1)
    val hidden = items.count { isBlockRow(it) } - out.count { isBlockRow(it) }
    if (hidden > 0) out.add(NarrowRow.More(hidden))
    return out
  }

  /** Nombre de cases de la rangée d'habitudes pour une largeur de `widthDp` (environ 4 en 2 cases de large ; 4 si inconnue). */
  fun habitSlots(widthDp: Int): Int =
    if (widthDp <= 0) 4 else ((widthDp - N_SIDES_DP) / N_HABIT_CELL_DP).coerceIn(2, 8)

  /** Rangée d'habitudes : toutes si elles tiennent, sinon les premières et « +N » à la dernière place. */
  fun habitCells(habits: List<WHabit>, slots: Int): List<HabitCell> =
    if (habits.size <= slots) habits.map { HabitCell.One(it) }
    else habits.take(slots - 1).map { HabitCell.One(it) } + HabitCell.More(habits.size - (slots - 1))

  /** « ✓ Matin 2/3 » lu par le lecteur d'écran : « Matin, 2 faits sur 3 ». */
  fun foldDescription(f: NarrowRow.Fold): String = "${f.label}, ${f.done} ${if (f.done > 1) "faits" else "fait"} sur ${f.total}"

  /** « +1 autre », « +3 autres ». */
  fun moreLabel(hidden: Int): String = if (hidden == 1) "+1 autre" else "+$hidden autres"

  /**
   * Prochain moment où la Journée change (début ou fin d'un bloc à heure fixe pas fait, passage d'un temps à
   * l'autre), après `now` ; null s'il n'y en a plus aujourd'hui (le prochain changement est minuit).
   */
  fun nextRefresh(day: WDay?, now: String): String? =
    day?.let { d ->
      (d.blocks.filter { !it.untimed && !it.done }.flatMap { listOf(it.start, endOf(it)) } + listOf(d.morningEnd, d.eveningStart))
        .filter { it > now && it < "24:00" }
        .minOrNull()
    }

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
  /** « + Tâche » : Aujourd'hui (le jour même), champ « Ajouter une tâche » ouvert. */
  fun taskQuery(): String = "w=1&task=1"
  /** « + » du format étroit : fiche « Nouveau bloc » sur le jour même. */
  fun addQuery(): String = "w=1&add=1"
  /** Habitude du format étroit : Aujourd'hui (le jour même) sur la section Habitudes. */
  fun habitsQuery(): String = "w=1&habits=1"
  fun dayQuery(day: String): String = "w=1&day=$day"
  fun blockQuery(day: String, encodedKey: String): String = "w=1&day=$day&block=$encodedKey"
}
