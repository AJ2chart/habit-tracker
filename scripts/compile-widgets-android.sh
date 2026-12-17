#!/usr/bin/env bash
# Compilation du code Android des widgets (modules/aube-widgets/.../*.kt), sans alerte tolérée (-Werror).
# Sans cette étape, une erreur dans le dessin des widgets ne se voyait qu'à la fabrication de la version
# Android (règle ajoutée le 17 déc. 2026). Classes Android : copie publiée par Robolectric sur Maven Central
# (≈ 140 Mo, gardée dans ~/.cache/aube). Les noms R.id…, R.layout… viennent des fichiers de res/.
# Seul AubeWidgetsModule.kt (pont avec Expo) n'est pas compilé ici : il est vérifié à la fabrication.
# Compile dans un dossier temporaire, ne modifie rien.
set -euo pipefail
cd "$(dirname "$0")/.."
GRADLE_BIN="$(command -v gradle || true)"
if [ -z "$GRADLE_BIN" ]; then echo "Gradle introuvable : compilation des widgets impossible" >&2; exit 1; fi
LIB="$(cd "$(dirname "$(readlink -f "$GRADLE_BIN")")/../lib" && pwd)"
STDLIB="$(ls "$LIB"/kotlin-stdlib-[0-9]*.jar | head -1)"
ANDROID_VER="14-robolectric-10818077"
CACHE="$HOME/.cache/aube"
JAR="$CACHE/android-all-$ANDROID_VER.jar"
if [ ! -s "$JAR" ]; then
  mkdir -p "$CACHE"
  curl -sSfL --retry 4 --retry-delay 20 -o "$JAR.part" "https://repo1.maven.org/maven2/org/robolectric/android-all/$ANDROID_VER/android-all-$ANDROID_VER.jar"
  mv "$JAR.part" "$JAR"
fi
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
MOD=modules/aube-widgets/android/src/main
python3 - "$MOD/res" > "$OUT/R.kt" <<'PY'
import os, re, sys
res = sys.argv[1]
kinds = {k: set() for k in ("id", "layout", "drawable", "color", "string", "xml")}
for d in sorted(os.listdir(res)):
    for f in sorted(os.listdir(os.path.join(res, d))):
        text = open(os.path.join(res, d, f), errors="ignore").read()
        kinds["id"] |= set(re.findall(r"@\+id/(\w+)", text))
        base = d.split("-")[0]
        if base in ("layout", "drawable", "xml"):
            kinds[base].add(f.split(".")[0])
        elif base == "values":
            kinds["color"] |= set(re.findall(r'<color name="(\w+)"', text))
            kinds["string"] |= set(re.findall(r'<string name="(\w+)"', text))
print("package com.al.aubewidgets\nobject R {")
n = 0x7f000000
for k, names in kinds.items():
    print(f"  object {k} {{")
    for name in sorted(names):
        n += 1
        print(f"    const val {name} = {n}")
    print("  }")
print("}")
PY
SRC=$(ls "$MOD"/java/com/al/aubewidgets/*.kt | grep -v AubeWidgetsModule.kt)
LOG="$OUT/kotlinc.log"
java -cp "$LIB/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -Werror \
  -classpath "$STDLIB:$JAR" -d "$OUT/classes" "$OUT/R.kt" $SRC > "$LOG" 2>&1 && STATUS=0 || STATUS=$?
grep -v "^Picked up" "$LOG" || true
# Une alerte compte comme une erreur : code de sortie, et toute ligne « warning: » ou « error: » du compilateur.
if [ "$STATUS" -ne 0 ] || grep -qE "(warning|error):" "$LOG" || [ ! -f "$OUT/classes/com/al/aubewidgets/WidgetRender.class" ]; then
  echo "Code Android des widgets : la compilation échoue ou donne une alerte" >&2
  exit 1
fi
echo "Code Android des widgets compilé sans alerte ($(echo "$SRC" | wc -l) fichiers)"
