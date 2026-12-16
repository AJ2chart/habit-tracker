// Test des calculs Kotlin des widgets (modules/aube-widgets/.../WidgetPlan.kt), sans Android.
// Lancé par scripts/test-widgets.sh (compilateur Kotlin récupéré sur Maven Central).
import com.al.aubewidgets.DayRow
import com.al.aubewidgets.WBlock
import com.al.aubewidgets.WDay
import com.al.aubewidgets.WidgetPlan

var passed = 0
fun t(name: String, fn: () -> Unit) {
  fn()
  passed++
  println("ok - $name")
}
fun eq(actual: Any?, expected: Any?) {
  if (actual != expected) throw AssertionError("attendu <$expected>, obtenu <$actual>")
}

fun b(key: String, start: String = "", end: String = "", done: Boolean = false, color: String = "") =
  WBlock(key, start, end, start.isEmpty(), key, color, done)

fun rows(r: List<DayRow>): List<String> = r.map {
  when (it) {
    is DayRow.Block -> if (it.current) "*${it.block.key}" else it.block.key
    is DayRow.Now -> "—"
    is DayRow.More -> "+${it.hidden}"
    is DayRow.Empty -> "vide"
  }
}

fun main() {
  val day = WDay(
    "2026-12-08", "Mar 8",
    listOf(b("Appeler"), b("Course", "07:00", "08:00", done = true), b("Méditer", "09:00", "09:30"), b("Réunion", "14:00", "15:00"), b("Nuit", "23:30", "01:00")),
    40,
  )
  val tall = 400

  t("blocs restants et ligne « maintenant »", {
    // Avant tout : la ligne en haut, blocs par heure, sans heure à la fin ; un bloc fait n'apparaît pas.
    eq(rows(WidgetPlan.dayRows(day, "06:00", tall)), listOf("—", "Méditer", "Réunion", "Nuit", "Appeler"))
    // Pendant un bloc : il est « en cours », la ligne après lui.
    eq(rows(WidgetPlan.dayRows(day, "09:10", tall)), listOf("*Méditer", "—", "Réunion", "Nuit", "Appeler"))
    // Bloc fini : il disparaît.
    eq(rows(WidgetPlan.dayRows(day, "09:30", tall)), listOf("—", "Réunion", "Nuit", "Appeler"))
    // Bloc qui passe minuit : en cours jusqu'à la fin de la journée.
    eq(rows(WidgetPlan.dayRows(day, "23:45", tall)), listOf("*Nuit", "—", "Appeler"))
    // Seulement des blocs sans heure : pas de ligne.
    eq(rows(WidgetPlan.dayRows(WDay("d", "x", listOf(b("A"), b("B")), 0), "10:00", tall)), listOf("A", "B"))
    // Bloc en cours seul : la ligne après lui.
    eq(rows(WidgetPlan.dayRows(WDay("d", "x", listOf(b("A", "10:00", "11:00")), 0), "10:30", tall)), listOf("*A", "—"))
    // Rien à faire.
    eq(rows(WidgetPlan.dayRows(WDay("d", "x", listOf(b("A", done = true)), 0), "10:00", tall)), listOf("vide"))
    eq(rows(WidgetPlan.dayRows(WDay("d", "x", emptyList(), 0), "10:00", tall)), listOf("vide"))
  })

  t("ce qui ne tient pas devient « +N autres »", {
    // 4×2 de 110 dp (taille minimale) : 64 dp de place, soit la ligne « maintenant », un bloc et « +3 autres ».
    eq(rows(WidgetPlan.dayRows(day, "06:00", 110)), listOf("—", "Méditer", "+3"))
    // Juste assez : tout tient, sans « autres ».
    val exact = WidgetPlan.DAY_CHROME_DP + WidgetPlan.NOW_DP + 4 * WidgetPlan.ROW_DP
    eq(rows(WidgetPlan.dayRows(day, "06:00", exact)), listOf("—", "Méditer", "Réunion", "Nuit", "Appeler"))
    eq(rows(WidgetPlan.dayRows(day, "06:00", exact - 1)), listOf("—", "Méditer", "Réunion", "+2"))
    // Jamais une ligne « maintenant » juste avant « +N autres » ; trop petit : seulement le compte.
    eq(rows(WidgetPlan.fit(listOf(DayRow.Block(b("A", "09:00", "10:00"), true), DayRow.Now, DayRow.Block(b("B", "11:00", "12:00"), false)), 44)), listOf("*A", "+1"))
    eq(rows(WidgetPlan.fit(listOf(DayRow.Block(b("A", "09:00", "10:00"), false), DayRow.Block(b("B", "11:00", "12:00"), false)), 10)), listOf("+2"))
  })

  t("format étroit (2 cases de large) : choix selon la largeur et blocs sur deux lignes", {
    // Largeur : 2 et 3 cases en étroit, 4 cases en large ; largeur inconnue (0) : large comme en 1.7.0.
    eq(WidgetPlan.isNarrow(110), true)
    eq(WidgetPlan.isNarrow(WidgetPlan.NARROW_BELOW_DP - 1), true)
    eq(WidgetPlan.isNarrow(WidgetPlan.NARROW_BELOW_DP), false)
    eq(WidgetPlan.isNarrow(250), false)
    eq(WidgetPlan.isNarrow(0), false)
    // 2 × 3 (180 dp) : la ligne « maintenant », trois blocs, « +1 autre ».
    eq(rows(WidgetPlan.dayRows(day, "06:00", 180, narrow = true)), listOf("—", "Méditer", "Réunion", "Nuit", "+1"))
    // 2 × 4 (250 dp) : tout tient.
    eq(rows(WidgetPlan.dayRows(day, "06:00", 250, narrow = true)), listOf("—", "Méditer", "Réunion", "Nuit", "Appeler"))
    // Plus haut : toujours tout, sans « autres ».
    eq(rows(WidgetPlan.dayRows(day, "06:00", 400, narrow = true)), listOf("—", "Méditer", "Réunion", "Nuit", "Appeler"))
    // Juste assez / un dp de moins (blocs de ROW_NARROW_DP).
    val exact = WidgetPlan.DAY_CHROME_DP + WidgetPlan.NOW_DP + 4 * WidgetPlan.ROW_NARROW_DP
    eq(rows(WidgetPlan.dayRows(day, "06:00", exact, narrow = true)).size, 5)
    eq(rows(WidgetPlan.dayRows(day, "06:00", exact - 1, narrow = true)), listOf("—", "Méditer", "Réunion", "Nuit", "+1"))
    // 2 × 2 (110 dp) : pas la place de la ligne « maintenant » et d'un bloc : le prochain bloc et « +3 autres ».
    eq(rows(WidgetPlan.dayRows(day, "06:00", 110, narrow = true)), listOf("Méditer", "+3"))
    // Le format large ne change pas à 110 dp (4 × 2).
    eq(rows(WidgetPlan.dayRows(day, "06:00", 110, narrow = false)), listOf("—", "Méditer", "+3"))
    // Bloc en cours : il reste affiché en premier, même en 2 × 3.
    eq(rows(WidgetPlan.dayRows(day, "09:10", 180, narrow = true)), listOf("*Méditer", "—", "Réunion", "Nuit", "+1"))
  })

  t("textes de l'en-tête et des heures (étroit et large)", {
    eq(WidgetPlan.dayTitle("Mar 8", narrow = false), "Aujourd’hui · Mar 8")
    eq(WidgetPlan.dayTitle("Mar 8", narrow = true), "Mar 8")
    val meditate = b("Méditer", "09:00", "09:30")
    val night = b("Nuit", "23:30", "01:00")
    // Large : seulement le début, « — » sans heure (comme en 1.7.0).
    eq(WidgetPlan.timeLabel(meditate, current = true, narrow = false), "09:00")
    eq(WidgetPlan.timeLabel(b("Appeler"), current = false, narrow = false), "—")
    // Étroit : le bloc en cours montre son heure de fin.
    eq(WidgetPlan.timeLabel(meditate, current = false, narrow = true), "09:00")
    eq(WidgetPlan.timeLabel(meditate, current = true, narrow = true), "09:00 – 09:30")
    eq(WidgetPlan.timeLabel(night, current = true, narrow = true), "23:30 – 24:00") // passe minuit : fin de journée
    eq(WidgetPlan.timeLabel(b("Appeler"), current = false, narrow = true), "Dans la journée")
    eq(WidgetPlan.moreLabel(1), "+1 autre")
    eq(WidgetPlan.moreLabel(3), "+3 autres")
  })

  t("prochain rafraîchissement", {
    eq(WidgetPlan.nextRefresh(day, "06:00"), "09:00")
    eq(WidgetPlan.nextRefresh(day, "09:00"), "09:30")
    eq(WidgetPlan.nextRefresh(day, "15:00"), "23:30")
    eq(WidgetPlan.nextRefresh(day, "23:30"), null) // fin à minuit : le rafraîchissement de minuit suffit
    eq(WidgetPlan.nextRefresh(null, "10:00"), null)
  })

  t("jour du widget et semaine", {
    val days = listOf(WDay("2026-12-07", "Lun 7", emptyList(), 0), day, WDay("2026-12-09", "Mer 9", listOf(b("Tâche"), b("Rdv", "16:00", "17:00")), 0))
    eq(WidgetPlan.dayOf(days, "2026-12-08")?.label, "Mar 8")
    eq(WidgetPlan.dayOf(days, "2026-12-20"), null) // copie trop ancienne
    eq(WidgetPlan.dayOf(null, "2026-12-08"), null) // appli jamais ouverte
    eq(WidgetPlan.weekDays(days, "2026-12-08", 7).map { it.label }, listOf("Mar 8", "Mer 9"))
    eq(WidgetPlan.weekDays(days, "2026-12-08", 1).map { it.label }, listOf("Mar 8"))
    eq(WidgetPlan.weekRows(180), 7)
    eq(WidgetPlan.weekRows(100), 2)
    eq(WidgetPlan.weekRows(10), 1)
    eq(WidgetPlan.firstBlock(days[2])?.key, "Rdv") // le premier à heure fixe passe avant une tâche sans heure
    eq(WidgetPlan.firstBlock(WDay("d", "x", listOf(b("Seule")), 0))?.key, "Seule")
    eq(WidgetPlan.firstBlock(days[0]), null)
    eq(WidgetPlan.countLabel(0), "Rien")
    eq(WidgetPlan.countLabel(1), "1 bloc")
    eq(WidgetPlan.countLabel(3), "3 blocs")
    eq(WidgetPlan.percentLabel(60), "60 %")
    eq(WidgetPlan.percentLabel(140), "100 %")
  })

  t("liens vers l'appli", {
    eq(WidgetPlan.noteQuery(), "w=1&note=1")
    eq(WidgetPlan.taskQuery(), "w=1&task=1")
    eq(WidgetPlan.dayQuery("2026-12-08"), "w=1&day=2026-12-08")
    eq(WidgetPlan.blockQuery("2026-12-08", "abc"), "w=1&day=2026-12-08&block=abc")
  })

  println("$passed groupes (widgets Kotlin)")
}
