#!/usr/bin/env bash
# Local signed release build + checks.
#   npm run apk                 phones: arm64-v8a + armeabi-v7a -> build-output/Pawket.apk
#   npm run apk -- x86_64       emulator only
# Reads signing from ~/.pawket-signing/pawket.env (never commit it).
#
# Low-RAM machines (7 GB): Gradle runs with 1 worker inside a systemd scope capped at
# PAWKET_BUILD_MEM (default 2700M), so it is killed instead of freezing the desktop. R8
# minification is OFF by default here (the most memory-hungry step); CI minifies.
# PAWKET_MINIFY=true matches CI exactly.
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE="${PAWKET_ENV_FILE:-$HOME/.pawket-signing/pawket.env}"
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE (see README, Release signing)"; exit 1; }
# shellcheck disable=SC1090
. "$ENV_FILE"

if pgrep -f "gradle-wrapper.jar" > /dev/null; then
  echo "Another Gradle build is running; not starting a second one on this machine."
  exit 1
fi

ARCHS="${1:-arm64-v8a,armeabi-v7a}"
MINIFY="${PAWKET_MINIFY:-false}"
MEM="${PAWKET_BUILD_MEM:-2700M}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
BT=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)

npx expo prebuild --platform android --no-install

GRADLE=(./gradlew assembleRelease --no-daemon --max-workers=1
  -PreactNativeArchitectures="$ARCHS"
  -Pandroid.enableMinifyInReleaseBuilds="$MINIFY"
  -Dorg.gradle.jvmargs="-Xmx1400m -XX:MaxMetaspaceSize=448m"
  -Pkotlin.compiler.execution.strategy=in-process)

cd android
if command -v systemd-run > /dev/null && systemd-run --user --scope -q true 2> /dev/null; then
  systemd-run --user --scope -q -p MemoryHigh="$MEM" -p MemoryMax="$MEM" -p MemorySwapMax=0 "${GRADLE[@]}"
else
  "${GRADLE[@]}"
fi
cd ..

APK=android/app/build/outputs/apk/release/app-release.apk
mkdir -p build-output
cp "$APK" build-output/Pawket.apk
APK=build-output/Pawket.apk

"$BT/zipalign" -c -P 16 -v 4 "$APK" > /dev/null && echo "zipalign: OK"
"$BT/apksigner" verify --verbose --print-certs --min-sdk-version 18 "$APK" | grep -E "Verified using|Signer #1 certificate (DN|SHA-256)"
"$BT/aapt2" dump badging "$APK" | grep -E "^package:|native-code|sdkVersion|uses-permission: name='android.permission.INTERNET'" || true
ls -lh "$APK"
