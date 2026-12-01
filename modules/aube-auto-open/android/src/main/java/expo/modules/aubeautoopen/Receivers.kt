package expo.modules.aubeautoopen

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Alarme de début ou de fin de plage : refresh() lance ou arrête la surveillance selon l'heure. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    AutoOpen.refresh(context)
  }
}

/**
 * Redémarrage du téléphone, mise à jour de l'appli, changement d'heure ou de fuseau, permission
 * d'alarmes exactes accordée : les alarmes sont perdues ou décalées, on reprogramme tout.
 * Si on est déjà dans une plage, refresh() relance aussi le service (le démarrage du téléphone
 * fait partie des cas où Android l'autorise depuis l'arrière-plan).
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED,
      "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> AutoOpen.refresh(context)
    }
  }
}
