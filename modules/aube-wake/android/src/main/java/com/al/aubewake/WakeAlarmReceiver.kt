package com.al.aubewake

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Réveil Android du matin : affiche la notification plein écran. */
class WakeAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    WakeScheduler.fire(context)
  }
}
