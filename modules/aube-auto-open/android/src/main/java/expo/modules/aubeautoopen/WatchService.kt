package expo.modules.aubeautoopen

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.Calendar

/**
 * Surveillance du déverrouillage, active seulement pendant une plage dont la routine n'est pas faite.
 *
 * Pourquoi un service au premier plan : ACTION_USER_PRESENT (déverrouillage) ne peut plus être reçu
 * par un receiver déclaré dans le manifest depuis Android 8 ; il faut l'enregistrer dans un composant
 * vivant. Le service au premier plan (avec sa notification discrète) garde l'appli en vie pendant la plage.
 * Type « specialUse » : exigé à partir d'Android 14 pour un usage qui n'entre dans aucune autre catégorie.
 */
class WatchService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var unlockReceiver: BroadcastReceiver? = null

  private val launchCheck = Runnable { onUnlockSettled() }
  private val endCheck = Runnable { AutoOpen.refresh(this) }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val prefs = AutoOpenPrefs(this)
    val period = AutoOpen.activePeriod(prefs)

    // Obligatoire : après startForegroundService(), startForeground() doit être appelé dans les 5 s,
    // même si on s'arrête aussitôt — sinon Android ferme l'appli.
    try {
      ServiceCompat.startForeground(
        this,
        AutoOpen.SERVICE_NOTIFICATION_ID,
        AutoOpen.buildNotification(this, period ?: Period.MORNING),
        // Le type n'existe qu'à partir d'Android 14 ; avant, 0 = « aucun type » (accepté).
        if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0,
      )
    } catch (e: Exception) {
      // Ex. : redémarrage automatique du service refusé depuis l'arrière-plan (Android 12+).
      Log.w(TAG, "startForeground refusé", e)
      prefs.lastProblem = "service_blocked"
      stopSelf()
      return START_NOT_STICKY
    }

    if (period == null) {
      stopSelf()
      return START_NOT_STICKY
    }

    running = true
    registerUnlockReceiver()
    scheduleEndCheck(prefs, period)
    // Si Android tue le service pendant la plage, il le relance : onStartCommand réévalue tout.
    return START_STICKY
  }

  private fun registerUnlockReceiver() {
    if (unlockReceiver != null) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_USER_PRESENT) return
        // Petit délai : laisser l'écran d'accueil (ou l'appli d'avant) reprendre la main,
        // puis tout revérifier (l'utilisateur a pu rouvrir Aube lui-même entre-temps).
        handler.removeCallbacks(launchCheck)
        handler.postDelayed(launchCheck, UNLOCK_DELAY_MS)
      }
    }
    // Broadcast système protégé : seul Android peut l'envoyer, « exporté » est sans risque
    // (et le drapeau est exigé à partir d'Android 14 pour les receivers dynamiques).
    ContextCompat.registerReceiver(this, r, IntentFilter(Intent.ACTION_USER_PRESENT), ContextCompat.RECEIVER_EXPORTED)
    unlockReceiver = r
  }

  private fun onUnlockSettled() {
    val prefs = AutoOpenPrefs(this)
    if (AutoOpen.activePeriod(prefs) == null) {
      // Plage finie ou routine faite entre-temps : on range tout.
      AutoOpen.refresh(this)
      return
    }
    val p = AutoOpen.periodToOpen(this, prefs) ?: return
    try {
      // Lancement depuis l'arrière-plan : permis parce que l'appli a la permission
      // « Afficher par-dessus les autres applis » (vérifiée juste avant, dans periodToOpen).
      startActivity(AutoOpen.openIntent(this, p))
      if (prefs.lastProblem == "overlay_missing") prefs.lastProblem = null
    } catch (e: Exception) {
      Log.w(TAG, "ouverture refusée", e)
    }
  }

  /**
   * Filet de sécurité pour la fin de plage, en plus de l'alarme de fin. Un Handler se fige quand
   * le téléphone dort : il peut être en retard, d'où l'alarme, qui reste la référence.
   */
  private fun scheduleEndCheck(prefs: AutoOpenPrefs, p: Period) {
    handler.removeCallbacks(endCheck)
    val delay = Clock.nextOccurrence(prefs.window(p).end) - Calendar.getInstance().timeInMillis + 1000
    handler.postDelayed(endCheck, delay)
  }

  override fun onDestroy() {
    running = false
    handler.removeCallbacksAndMessages(null)
    unlockReceiver?.let {
      try {
        unregisterReceiver(it)
      } catch (_: IllegalArgumentException) {
      }
    }
    unlockReceiver = null
    super.onDestroy()
  }

  companion object {
    private const val TAG = "AubeAutoOpen"
    private const val UNLOCK_DELAY_MS = 700L

    /** Service en cours (lu par getStatus). */
    @Volatile
    var running = false
      private set
  }
}
