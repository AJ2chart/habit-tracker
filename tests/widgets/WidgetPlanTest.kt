// Test des calculs Kotlin des widgets (modules/aube-widgets/.../WidgetPlan.kt), sans Android.
// Lancé par scripts/test-widgets.sh (compilateur Kotlin récupéré sur Maven Central).
import com.al.aubewidgets.DayRow
import com.al.aubewidgets.HabitCell
import com.al.aubewidgets.NarrowRow
import com.al.aubewidgets.WBlock
import com.al.aubewidgets.WDay
import com.al.aubewidgets.WHabit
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

  t("largeur : format étroit en 2 et 3 cases, large en 4", {
    eq(WidgetPlan.isNarrow(110), true)
    eq(WidgetPlan.isNarrow(WidgetPlan.NARROW_BELOW_DP - 1), true)
    eq(WidgetPlan.isNarrow(WidgetPlan.NARROW_BELOW_DP), false)
    eq(WidgetPlan.isNarrow(250), false)
    eq(WidgetPlan.isNarrow(0), false) // largeur inconnue : large comme en 1.7.0
  })

  t("textes de l'en-tête et des heures (format large)", {
    eq(WidgetPlan.dayTitle("Mar 8"), "Aujourd’hui · Mar 8")
    eq(WidgetPlan.timeLabel(b("Méditer", "09:00", "09:30")), "09:00")
    eq(WidgetPlan.timeLabel(b("Appeler")), "—")
    eq(WidgetPlan.moreLabel(1), "+1 autre")
    eq(WidgetPlan.moreLabel(3), "+3 autres")
  })

  // ——— Format étroit (lot 19d) ———
  fun nb(key: String, start: String, end: String, done: Boolean = false, moment: String = "", icon: String = "") =
    WBlock(key, start, end, false, key, "", done, moment, icon)
  fun nrows(r: List<NarrowRow>): List<String> = r.map {
    when (it) {
      is NarrowRow.Fold -> "✓${it.label} ${it.done}/${it.total}"
      is NarrowRow.Miss -> "!${it.block.key}"
      is NarrowRow.Section -> "#${it.label}"
      is NarrowRow.Current -> "*${it.block.key} (${it.sub})"
      is NarrowRow.Block -> (if (it.done) "✓" else if (it.missed) "!" else "") + it.block.key
      is NarrowRow.More -> "+${it.hidden}"
      is NarrowRow.Empty -> "vide"
    }
  }
  // Bornes de l'appli : Matin avant 09:00, Soir à partir de 17:30. Le temps du bloc vient de la copie (moment).
  val nday = WDay(
    "2026-12-08", "Mar 8",
    listOf(
      b("Appeler"), // sans heure : jamais en format étroit
      nb("Course", "07:00", "08:00", done = true, moment = "matin", icon = "fractionne"),
      nb("Lire", "08:00", "08:30", moment = "matin", icon = "livre"),
      nb("Méditer", "08:30", "08:45", done = true, moment = "matin", icon = "meditation"),
      nb("Réunion", "10:00", "11:00", done = true, moment = "journee", icon = "rdv"),
      nb("Code", "14:00", "15:30", moment = "journee", icon = "ordinateur"),
      nb("Courrier", "16:00", "16:30", moment = "journee"),
      nb("Séance", "18:00", "19:00", moment = "soir", icon = "seance"),
      nb("Étirements", "21:30", "21:45", moment = "soir", icon = "stretching"),
    ),
    0, morningEnd = "09:00", eveningStart = "17:30",
  )
  val big = 1000

  t("format étroit : répartition en trois temps", {
    // Le matin : tout déplié, l'activité en cours en avant, pas de temps replié.
    eq(nrows(WidgetPlan.narrowRows(nday, "08:10", big, true)), listOf(
      "#Matin", "✓Course", "*Lire (jusqu’à 08:30)", "✓Méditer",
      "#Journée", "✓Réunion", "Code", "Courrier", "#Soir", "Séance", "Étirements",
    ))
    // L'après-midi : le matin replié « ✓ Matin 2/3 » avec son bloc non fait ; Lire sauté → non fait.
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", big, true)), listOf(
      "✓Matin 2/3", "!Lire", "#Journée", "✓Réunion", "*Code (jusqu’à 15:30)", "Courrier", "#Soir", "Séance", "Étirements",
    ))
    // Entre deux blocs : le prochain prend le fond jaune, avec « prochain ».
    eq(nrows(WidgetPlan.narrowRows(nday, "15:40", big, true)), listOf(
      "✓Matin 2/3", "!Lire", "#Journée", "✓Réunion", "!Code", "*Courrier (prochain · 16:00)", "#Soir", "Séance", "Étirements",
    ))
    // Le soir : jamais vide, deux temps repliés et le soir déplié.
    eq(nrows(WidgetPlan.narrowRows(nday, "19:30", big, true)), listOf(
      "✓Matin 2/3", "!Lire", "✓Journée 1/3", "!Code", "!Courrier", "#Soir", "!Séance", "*Étirements (prochain · 21:30)",
    ))
    // Fin de journée, tout est passé : le soir reste déplié, sans fond jaune.
    eq(nrows(WidgetPlan.narrowRows(nday, "23:00", big, true)).takeLast(3), listOf("#Soir", "!Séance", "!Étirements"))
    // Temps du bloc absent (copie d'avant la 1.8.1) : déduit de l'heure et des bornes.
    val old = WDay("d", "x", listOf(nb("A", "07:00", "07:30"), nb("B", "12:00", "13:00"), nb("C", "20:00", "21:00")), 0)
    eq(nrows(WidgetPlan.narrowRows(old, "12:30", big, false)), listOf("✓Matin 0/1", "!A", "#Journée", "*B (jusqu’à 13:00)", "#Soir", "C"))
    // Un temps sans bloc n'a pas de ligne ; seulement des tâches sans heure, ou rien : « Rien de prévu ».
    eq(nrows(WidgetPlan.narrowRows(WDay("d", "x", listOf(nb("A", "12:00", "13:00")), 0), "06:00", big, false)), listOf("#Journée", "*A (prochain · 12:00)"))
    eq(nrows(WidgetPlan.narrowRows(WDay("d", "x", listOf(b("Tâche")), 0), "10:00", big, false)), listOf("vide"))
    eq(nrows(WidgetPlan.narrowRows(WDay("d", "x", emptyList(), 0), "10:00", big, false)), listOf("vide"))
    // Bloc qui passe minuit : en cours « jusqu'à minuit ».
    eq(nrows(WidgetPlan.narrowRows(WDay("d", "x", listOf(nb("Nuit", "23:30", "01:00")), 0), "23:45", big, false)), listOf("#Soir", "*Nuit (jusqu’à minuit)"))
    eq(WidgetPlan.momentOf("08:59", nday), "matin")
    eq(WidgetPlan.momentOf("09:00", nday), "journee")
    eq(WidgetPlan.momentOf("17:30", nday), "soir")
    eq(WidgetPlan.foldDescription(NarrowRow.Fold("Matin", 2, 3)), "Matin, 2 faits sur 3")
    eq(WidgetPlan.foldDescription(NarrowRow.Fold("Matin", 1, 3)), "Matin, 1 fait sur 3")
  })

  t("format étroit : non faits et « +N autres »", {
    val all = WidgetPlan.narrowItems(nday, "14:20")
    val full = WidgetPlan.N_CHROME_DP + WidgetPlan.N_HABITS_DP + all.sumOf {
      when (it) {
        is NarrowRow.Fold -> WidgetPlan.N_FOLD_DP
        is NarrowRow.Miss -> WidgetPlan.N_MISS_DP
        is NarrowRow.Section -> WidgetPlan.N_SECTION_DP
        is NarrowRow.Current -> WidgetPlan.N_CURRENT_DP
        else -> WidgetPlan.N_BLOCK_DP
      }
    }
    // Juste assez : tout ; un dp de moins : les non faits des temps passés partent d'abord (le « 2/3 » reste).
    eq(WidgetPlan.narrowRows(nday, "14:20", full, true), all)
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", full - 1, true)), listOf(
      "✓Matin 2/3", "#Journée", "✓Réunion", "*Code (jusqu’à 15:30)", "Courrier", "#Soir", "Séance", "Étirements",
    ))
    // Sans rangée d'habitudes, la même hauteur laisse tout voir.
    eq(WidgetPlan.narrowRows(nday, "14:20", full - WidgetPlan.N_HABITS_DP, false), all)
    // Encore moins : les blocs déjà faits partent ensuite (l'en-cours et l'à-venir d'abord).
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", full - WidgetPlan.N_MISS_DP - 1, true)), listOf(
      "✓Matin 2/3", "#Journée", "*Code (jusqu’à 15:30)", "Courrier", "#Soir", "Séance", "Étirements",
    ))
    // Puis ce qui dépasse devient « +N autres » (blocs pas faits cachés).
    val tight = WidgetPlan.N_CHROME_DP + WidgetPlan.N_HABITS_DP + WidgetPlan.N_FOLD_DP + WidgetPlan.N_SECTION_DP +
      WidgetPlan.N_CURRENT_DP + WidgetPlan.N_BLOCK_DP + WidgetPlan.N_MSG_DP
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", tight, true)), listOf("✓Matin 2/3", "#Journée", "*Code (jusqu’à 15:30)", "Courrier", "+2"))
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", tight - 1, true)), listOf("✓Matin 2/3", "#Journée", "*Code (jusqu’à 15:30)", "+3"))
    // Jamais un titre de temps seul juste avant « +N autres » : « #Soir » n'est pas gardé seul.
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", tight + WidgetPlan.N_SECTION_DP + 4, true)), listOf("✓Matin 2/3", "#Journée", "*Code (jusqu’à 15:30)", "Courrier", "+2"))
    // Très petit : seulement le compte.
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", 100, true)), listOf("+4"))
    // Sans habitudes, la rangée du bas ne prend pas de place.
    eq(nrows(WidgetPlan.narrowRows(nday, "14:20", tight - WidgetPlan.N_HABITS_DP, false)), listOf("✓Matin 2/3", "#Journée", "*Code (jusqu’à 15:30)", "Courrier", "+2"))
  })

  t("format étroit : rangée d'habitudes et débordement", {
    fun h(n: String, done: Boolean = false) = WHabit(n, "", n.take(1).uppercase(), done)
    val five = listOf(h("Eau", true), h("Lire"), h("Méditer", true), h("Marcher"), h("Écrire"))
    // Environ 4 en 2 cases de large ; 2 au minimum, 8 au plus ; largeur inconnue : 4.
    eq(WidgetPlan.habitSlots(110), 2)
    eq(WidgetPlan.habitSlots(172), 4)
    eq(WidgetPlan.habitSlots(250), 7)
    eq(WidgetPlan.habitSlots(800), 8)
    eq(WidgetPlan.habitSlots(0), 4)
    // Elles tiennent : toutes ; au-delà, la dernière place affiche « +N ».
    eq(WidgetPlan.habitCells(five.take(4), 4).map { (it as HabitCell.One).habit.name }, listOf("Eau", "Lire", "Méditer", "Marcher"))
    val cells = WidgetPlan.habitCells(five, 4)
    eq(cells.size, 4)
    eq(cells.take(3).map { (it as HabitCell.One).habit.name }, listOf("Eau", "Lire", "Méditer"))
    eq(cells.last(), HabitCell.More(2))
    eq(WidgetPlan.habitCells(five, 2), listOf(HabitCell.One(five[0]), HabitCell.More(4)))
    eq(WidgetPlan.habitCells(emptyList(), 4), emptyList<HabitCell>())
  })

  t("prochain rafraîchissement", {
    // Bornes par défaut (08:00, 18:00) : le passage d'un temps à l'autre rafraîchit aussi (lot 19d).
    eq(WidgetPlan.nextRefresh(day, "06:00"), "08:00")
    eq(WidgetPlan.nextRefresh(day, "08:00"), "09:00")
    eq(WidgetPlan.nextRefresh(day, "09:00"), "09:30")
    eq(WidgetPlan.nextRefresh(day, "15:00"), "18:00")
    eq(WidgetPlan.nextRefresh(day, "18:00"), "23:30")
    eq(WidgetPlan.nextRefresh(day, "23:30"), null) // fin à minuit : le rafraîchissement de minuit suffit
    eq(WidgetPlan.nextRefresh(nday, "08:50"), "09:00")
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
    eq(WidgetPlan.addQuery(), "w=1&add=1")
    eq(WidgetPlan.habitsQuery(), "w=1&habits=1")
    eq(WidgetPlan.dayQuery("2026-12-08"), "w=1&day=2026-12-08")
    eq(WidgetPlan.blockQuery("2026-12-08", "abc"), "w=1&day=2026-12-08&block=abc")
  })

  println("$passed groupes (widgets Kotlin)")
}
