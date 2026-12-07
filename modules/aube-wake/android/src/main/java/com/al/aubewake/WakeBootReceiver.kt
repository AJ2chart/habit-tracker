package com.al.aubewake

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Redémarrage, mise à jour de l'appli ou autorisation « Alarmes » changée : reprogramme le prochain réveil. */
class WakeBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    WakeScheduler.restore(context)
  }
}
