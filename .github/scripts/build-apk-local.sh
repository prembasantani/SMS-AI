#!/usr/bin/env bash
# Local signed release build + checks. Usage: npm run apk   (or: bash .github/scripts/build-apk-local.sh x86_64)
# Reads signing from ~/.khata-signing/khata.env (never commit it). Limits Gradle for a 7 GB machine.
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE="${KHATA_ENV_FILE:-$HOME/.khata-signing/khata.env}"
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE (see README, Release signing)"; exit 1; }
# shellcheck disable=SC1090
. "$ENV_FILE"

ARCHS="${1:-arm64-v8a,armeabi-v7a}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
SDK="$ANDROID_HOME"
BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -n 1)

npx expo prebuild --platform android --no-install
(
  cd android
  ./gradlew assembleRelease \
    -PreactNativeArchitectures="$ARCHS" \
    --max-workers=2 \
    -Dorg.gradle.jvmargs="-Xmx2g -XX:MaxMetaspaceSize=512m" \
    -Pkotlin.compiler.execution.strategy=in-process
)

APK=android/app/build/outputs/apk/release/app-release.apk
mkdir -p build-output
cp "$APK" build-output/Khata.apk
APK=build-output/Khata.apk

"$BT/zipalign" -c -P 16 -v 4 "$APK" > /dev/null && echo "zipalign: OK"
"$BT/apksigner" verify --verbose --print-certs "$APK" | grep -E "Verified using|Signer #1 certificate (DN|SHA-256)"
"$BT/aapt2" dump badging "$APK" | grep -E "^package:|native-code|sdkVersion|uses-permission: name='android.permission.INTERNET'" || true
ls -lh "$APK"
