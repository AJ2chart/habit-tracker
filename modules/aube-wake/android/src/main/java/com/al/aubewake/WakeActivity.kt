package com.al.aubewake

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Écran du matin, par-dessus l'écran de verrouillage. Volontairement sobre : aucune donnée du journal
 * n'y figure. « Commencer le check-in » demande d'abord de déverrouiller le téléphone, puis ouvre l'appli
 * sur Aujourd'hui (le check-in s'y affiche tant qu'il n'est pas fait). « Plus tard » ferme l'écran ; le
 * rappel du matin habituel (toutes les 20 min) continue.
 */
class WakeActivity : Activity() {
  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 27) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    val yellow = Color.parseColor("#FFD23F")
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.parseColor("#0B0B0C"))
      setPadding(dp(32), dp(48), dp(32), dp(48))
    }
    val title = TextView(this).apply {
      text = "Bonjour."
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 44f)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      gravity = Gravity.CENTER
    }
    val subtitle = TextView(this).apply {
      text = "Ton check-in du matin t’attend."
      setTextColor(Color.parseColor("#B5B5B8"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      gravity = Gravity.CENTER
      setPadding(0, dp(12), 0, dp(40))
    }
    val start = Button(this).apply {
      text = "Commencer le check-in"
      isAllCaps = false
      setTextColor(Color.parseColor("#111111"))
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      background = GradientDrawable().apply {
        setColor(yellow)
        cornerRadius = dp(28).toFloat()
      }
      minHeight = dp(56)
      contentDescription = "Commencer le check-in : déverrouille le téléphone puis ouvre Carnet d’aube"
      setOnClickListener { unlockThenOpen() }
    }
    val later = Button(this).apply {
      text = "Plus tard"
      isAllCaps = false
      setTextColor(yellow)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      setBackgroundColor(Color.TRANSPARENT)
      minHeight = dp(48)
      setOnClickListener {
        WakeScheduler.dismiss(this@WakeActivity)
        finish()
      }
    }
    val full = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
    root.addView(title, full)
    root.addView(subtitle, full)
    root.addView(start, full)
    root.addView(later, LinearLayout.LayoutParams(full).apply { topMargin = dp(12) })
    setContentView(root)
  }

  /** Déverrouillage demandé d'abord : le journal ne s'ouvre jamais par-dessus l'écran verrouillé. */
  private fun unlockThenOpen() {
    val km = getSystemService(KeyguardManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && km != null && km.isKeyguardLocked) {
      km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
        override fun onDismissSucceeded() = openApp()
        // Annulé ou erreur : l'écran reste, on peut réessayer ou choisir « Plus tard ».
      })
    } else {
      openApp()
    }
  }

  private fun openApp() {
    WakeScheduler.dismiss(this)
    // Lien vers Aujourd'hui (schéma « habittracker » d'app.json) : le check-in s'y affiche s'il n'est pas fait.
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("habittracker:///")).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      startActivity(intent)
    } catch (e: Exception) {
      packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
    finish()
  }
}
