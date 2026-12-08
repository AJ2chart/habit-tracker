package com.al.aubewidgets

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Pont avec l'appli (`src/widgets/sync.ts`). */
class AubeWidgetsModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AubeWidgets")

    /** Nouvelle copie des blocs des 7 prochains jours (`widgetSnapshot`) : gardée, puis widgets redessinés. */
    Function("sync") { json: String ->
      val ctx = context
      WidgetStore.save(ctx, json)
      WidgetRender.updateAll(ctx)
    }
  }
}
