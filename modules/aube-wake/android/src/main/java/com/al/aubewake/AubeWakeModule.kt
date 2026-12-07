package com.al.aubewake

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Pont avec l'appli (`src/notifications/wake-screen.ts`). */
class AubeWakeModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AubeWake")

    /** Vrai si Android permet l'écran plein (toujours vrai avant Android 14). */
    Function("canUseFullScreen") { WakeScheduler.canUseFullScreen(context) }

    /** Ouvre la page Android de l'autorisation (Android 14+), sinon les infos de l'appli. */
    Function("openFullScreenSettings") {
      val ctx = context
      val uri = Uri.parse("package:${ctx.packageName}")
      val intent =
        if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, uri)
        else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        ctx.startActivity(intent)
      } catch (e: Exception) {
        ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }

    /** Programme le prochain écran du matin (`at` en millisecondes), ou l'annule (`at` nul). */
    Function("sync") { at: Double?, day: String? ->
      WakeScheduler.sync(context, at?.toLong(), day)
    }
  }
}
