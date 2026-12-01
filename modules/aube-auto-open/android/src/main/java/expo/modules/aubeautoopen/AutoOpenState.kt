package expo.modules.aubeautoopen

import android.content.Context
import java.util.Calendar
import java.util.Locale

/**
 * État partagé entre l'appli (JS) et le natif, gardé dans des SharedPreferences.
 * La base de l'appli est chiffrée : le natif ne peut pas la lire, d'où cette petite copie
 * (activé, horaires, routine faite / passée, « plus tard »).
 */

/** Les deux plages. Les valeurs par défaut doivent rester celles de `AUTO_OPEN_WINDOWS` (src/logic/auto-open.ts) :
 *  elles servent après un redémarrage, avant que l'appli ait renvoyé ses horaires. */
enum class Period(val key: String, val defaultStart: Int, val defaultEnd: Int, val pendingTitle: String) {
  MORNING("morning", 5 * 60, 7 * 60, "Routine du matin en attente"),
  EVENING("evening", 21 * 60, 23 * 60, "Entrée du soir en attente");

  companion object {
    fun from(key: String): Period? = values().firstOrNull { it.key == key }
  }
}

/** Plage en minutes depuis minuit, début inclus, fin exclue. Peut passer minuit (début > fin). */
data class Window(val start: Int, val end: Int) {
  fun contains(minute: Int): Boolean = when {
    start == end -> false
    start < end -> minute >= start && minute < end
    else -> minute >= start || minute < end
  }

  val crossesMidnight: Boolean get() = start > end
}

internal class AutoOpenPrefs(context: Context) {
  private val p = context.applicationContext.getSharedPreferences("aube_auto_open", Context.MODE_PRIVATE)

  var enabled: Boolean
    get() = p.getBoolean("enabled", false)
    set(v) = p.edit().putBoolean("enabled", v).apply()

  fun window(period: Period) = Window(p.getInt("${period.key}_start", period.defaultStart), p.getInt("${period.key}_end", period.defaultEnd))

  fun setWindow(period: Period, start: Int, end: Int) {
    p.edit().putInt("${period.key}_start", start).putInt("${period.key}_end", end).apply()
  }

  fun doneDay(period: Period): String? = p.getString("${period.key}_done", null)

  /** done = false n'efface que si c'était ce jour-là (une case décochée après coup). */
  fun setDone(period: Period, day: String, done: Boolean) {
    val k = "${period.key}_done"
    if (done) p.edit().putString(k, day).apply()
    else if (p.getString(k, null) == day) p.edit().remove(k).apply()
  }

  fun skippedDay(period: Period): String? = p.getString("${period.key}_skipped", null)

  fun setSkipped(period: Period, day: String) {
    p.edit().putString("${period.key}_skipped", day).apply()
  }

  /** Fin du « Plus tard », en millisecondes depuis 1970 (0 = aucun). */
  var snoozedUntil: Long
    get() = p.getLong("snoozed_until", 0L)
    set(v) = p.edit().putLong("snoozed_until", v).apply()

  /** Dernier obstacle rencontré, affiché dans les réglages ("service_blocked", "overlay_missing") ; null = aucun. */
  var lastProblem: String?
    get() = p.getString("last_problem", null)
    set(v) = p.edit().putString("last_problem", v).apply()
}

internal object Clock {
  fun minuteOfDay(c: Calendar) = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)

  /** "YYYY-MM-DD", même format que les jours de l'appli. (LocalDate demanderait l'API 26.) */
  fun dayKey(c: Calendar): String =
    String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))

  /** Jour de la routine : la partie après minuit d'une plage qui passe minuit compte pour la veille. */
  fun routineDay(w: Window, now: Calendar): String {
    val c = now.clone() as Calendar
    if (w.crossesMidnight && minuteOfDay(now) < w.end) c.add(Calendar.DAY_OF_YEAR, -1)
    return dayKey(c)
  }

  /** Prochaine fois (strictement après maintenant) où l'horloge affiche `minute`. */
  fun nextOccurrence(minute: Int, now: Calendar = Calendar.getInstance()): Long {
    val c = now.clone() as Calendar
    c.set(Calendar.HOUR_OF_DAY, minute / 60)
    c.set(Calendar.MINUTE, minute % 60)
    c.set(Calendar.SECOND, 0)
    c.set(Calendar.MILLISECOND, 0)
    // add(DAY_OF_YEAR) plutôt que +24 h : reste juste lors des changements d'heure.
    if (!c.after(now)) c.add(Calendar.DAY_OF_YEAR, 1)
    return c.timeInMillis
  }

  fun parseHM(hm: String): Int? {
    val m = Regex("^(\\d{2}):(\\d{2})$").find(hm) ?: return null
    val h = m.groupValues[1].toInt()
    val min = m.groupValues[2].toInt()
    return if (h in 0..23 && min in 0..59) h * 60 + min else null
  }
}
