#!/usr/bin/env bash
# Test des calculs Kotlin des widgets Android (modules/aube-widgets/.../WidgetPlan.kt) : quels blocs restent,
# ligne « maintenant », « +N autres », prochain rafraîchissement, jours de la Semaine, liens vers l'appli.
# Sans Android ni téléchargement : utilise le compilateur Kotlin livré avec Gradle (présent sur les
# machines de GitHub). Compile dans un dossier temporaire, ne modifie rien.
set -euo pipefail
cd "$(dirname "$0")/.."
GRADLE_BIN="$(command -v gradle || true)"
if [ -z "$GRADLE_BIN" ]; then echo "Gradle introuvable : test des widgets impossible" >&2; exit 1; fi
LIB="$(cd "$(dirname "$(readlink -f "$GRADLE_BIN")")/../lib" && pwd)"
STDLIB="$(ls "$LIB"/kotlin-stdlib-[0-9]*.jar | head -1)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
java -cp "$LIB/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath "$STDLIB" -Werror -d "$OUT" \
  modules/aube-widgets/android/src/main/java/com/al/aubewidgets/WidgetPlan.kt tests/widgets/WidgetPlanTest.kt 2>&1 | grep -v "^Picked up" || true
test -f "$OUT/WidgetPlanTestKt.class" || { echo "Compilation du test des widgets impossible" >&2; exit 1; }
java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$OUT:$STDLIB" WidgetPlanTestKt 2>&1 | grep -v "^Picked up"
