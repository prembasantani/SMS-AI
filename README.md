# SMS AI

An offline SMS app for Android with a built-in expense tracker, made for family phones. It replaces
the phone's SMS app (it must be the **default SMS app**), sorts messages, shows OTPs with a Copy
button, and builds bank/card accounts from transaction SMS. All of it runs on the phone: the release
APK has no internet permission. Plan and rules: [docs/PLAN.md](docs/PLAN.md), v2 changes:
[docs/V2.md](docs/V2.md).

- Package: `com.prem.khata` (kept from v1, which was called "Khata", so v2 installs over it and keeps
  its data and its default-SMS setting)
- Android 7.0 (API 24) or newer, phones with arm64 or 32-bit ARM CPUs (practically every phone).
- Installed from GitHub releases, not the Play Store.

## Installing on a family phone

Do the steps in order. Steps 1 to 3 are done once per phone.

### 1. Turn off RCS chat (first!)

RCS ("chat features") messages live inside Google Messages or Samsung Messages, and no other app can
read or receive them. If RCS stays on, people who also use RCS keep sending chats that SMS AI never sees.

- **Google Messages**: profile picture > **Messages settings** > **RCS chats** (or *Chat features*) >
  turn **Turn on RCS chats** off. Wait until the status says it is off (can take a few minutes).
- **Samsung Messages**: **⋮ > Settings > Chat settings** > turn off **Rich Communication Services**
  if it is there.

### 2. Install

Two ways. Obtainium is recommended on Android 15 and newer (see "Restricted settings" below for why).

**A. With Obtainium (recommended)**

[Obtainium](https://github.com/ImranR98/Obtainium) is a free app that installs and updates apps straight
from their GitHub releases and tells you when there is an update.

1. On the phone, open <https://github.com/ImranR98/Obtainium/releases/latest>, download
   **app-release.apk** and open it. Allow the browser to **install unknown apps** when asked, then tap
   **Install**. (Obtainium itself does not need restricted settings.)
2. Open Obtainium > **Add app**. In **App source URL** enter `https://github.com/prembasantani/SMS-AI`
   and tap **Add**.
3. Tap **Install**. When asked, allow Obtainium to **install unknown apps**, then tap **Install** again.
4. Later updates: Obtainium shows a notification; open it and tap **Update**. Obtainium may show a note
   that it cannot match the installed version with the release name. That is harmless: it still
   offers every new release.

**B. From the browser**

1. On the phone, open <https://github.com/prembasantani/SMS-AI/releases/latest> and tap **SMS-AI.apk**.
2. When asked, allow your browser (or Files app) to **install unknown apps**, then tap **Install**.
3. If Play Protect warns about an unknown app, tap **More details > Install anyway**. This happens
   because the app is not from the Play Store.

On Samsung phones with **Auto Blocker** on (Settings > Security and privacy > Auto Blocker), Android
refuses to install apps from a browser or Obtainium. Turn it off for the install.

Updating: always install the new version over the old one. Do not uninstall first: that deletes the
app's own data (accounts, categories, budgets, settings). The SMS themselves stay in the phone.

### 3. Open SMS AI, allow access, set it as default

1. Open **SMS AI**. After the start animation Android asks for SMS, contacts, phone and notification
   access. Tap **Allow** for each.
2. If Android says **"Restricted setting"** instead, or SMS access stays off, do step 4 first, then
   come back here.
3. Make SMS AI the default SMS app from the app's **Settings** (Default SMS app). Android asks
   "Set SMS AI as your default SMS app?": choose **SMS AI** and tap **Set as default**.
4. If that prompt no longer appears (for example after "Don't ask again"), set it by hand:
   **Settings > Apps > Default apps > SMS app > SMS AI**.

To check: send the phone a test SMS. It should show an SMS AI notification.

### 4. Restricted settings (Android 15 and newer, APK installed from a browser or Files)

Android 15 blocks some settings for apps that were installed by opening an APK file: SMS access, being
the default SMS app (and default phone app, accessibility, notification access and a few others).
You then see a **"Restricted setting"** message, or the option is greyed out. SMS AI shows a screen with
a button that opens its App info page.

The unlock option only appears **after** Android has blocked something once, so first try step 3 and
tap **OK** on the "Restricted setting" message. Then:

- **Pixel and most other phones**: **Settings > Apps > See all apps > SMS AI**, tap **⋮** (top right) >
  **Allow restricted settings**, and confirm with your PIN, pattern or fingerprint.
- **Samsung (One UI)**: **Settings > Apps > SMS AI**, tap **⋮** (top right) > **Allow restricted
  settings**, and confirm.
- **Xiaomi, Redmi, POCO (HyperOS / MIUI)**: **Settings > Apps > Manage apps > SMS AI**, then look for
  **⋮** (top right) > **Allow restricted settings**. If there is no such menu, search Settings for
  "restricted".

Go back to SMS AI and do step 3 again. If SMS access is still off: App info > **Permissions > SMS >
Allow**.

**What is and is not known** (from the Android source code and the owner's phone; family phones are not
all tested):

| Situation | Status |
|---|---|
| Android 15 or 16, APK opened from a browser or Files app | Blocked until "Allow restricted settings". Seen on the owner's Android 15 phone (Play Protect off, so Play Protect is not the cause). Android 16 uses the same rules in its source code. |
| The ⋮ > "Allow restricted settings" menu | Appears only after Android has shown the "Restricted setting" message once for this app. |
| Fresh install with Obtainium on Android 15 or 16 | Should not be restricted: Obtainium installs through Android's app-store install method and marks the app as coming from a store, and Android only restricts apps marked as coming from a file. **Not yet tested on the family phones.** A phone maker can ship its own list of trusted stores; on such a phone Obtainium installs are restricted too, and the steps above still work. |
| App already installed from the browser, later updated with Obtainium | Not known whether the restriction goes away. Do the steps above once. |
| After "Allow restricted settings", installing an update | The choice is stored for the app and is expected to stay, but this is not tested. If the message comes back, repeat the steps. |
| Android 13 and 14 | Restricted settings exist there, but do not cover SMS or the default SMS app, so the prompts should appear directly. Not tested here. |
| Android 12 and older | No restricted settings. |

### Updating from v1 ("Khata")

Install SMS AI over Khata the same way (Obtainium or browser). It is the same app with a new name, so
the data, the permissions and the default-SMS setting stay. If Obtainium says the app is already
installed, tap **Update**.

### Limits you should know

- **Picture messages (MMS) are not shown.** When one arrives, SMS AI shows a notification saying so.
  To view it, set Google Messages as the default SMS app for a moment, open the message there, then
  switch back to SMS AI (step 3). Group MMS chats are not supported.
- **RCS chats are not available** to any app except Google Messages/Samsung Messages (see step 1).
- OTP detection is deliberately strict. If a code is not detected, the normal message notification
  is shown instead, with the full text.

### Going back to the old SMS app

Settings > Apps > Default apps > SMS app > choose Google Messages (or Samsung Messages). All SMS stay
in the phone's message store, which both apps share.

## Developing

```bash
npm ci
npm test              # vitest run
npm run typecheck     # tsc --noEmit
npm run web           # web preview (no SMS features: the native module reports isAvailable() = false)
npm run android       # debug build on a device/emulator (needs Android SDK, Java 17)
```

The native SMS code is a local Expo module in [modules/sms](modules/sms) (Kotlin). Its JS contract is
[modules/sms/src/types.ts](modules/sms/src/types.ts). `android/` is generated by `npx expo prebuild`
and is not committed; Android build settings live in [app.json](app.json) and
[plugins/withKhataAndroid.js](plugins/withKhataAndroid.js). The plugin also copies
`assets/notification-icon.png` (96x96, white on transparent) in as the status-bar icon; if that file is
missing or not a transparent square PNG, prebuild prints a warning and the module's built-in vector icon
is used.

Native unit tests (OTP finder, block list, MMS header):

```bash
npx expo prebuild --platform android --no-install
cd android && ./gradlew :khata-sms:testDebugUnitTest
```

### Local release APK

```bash
npm run apk                 # phones: arm64-v8a + armeabi-v7a  -> build-output/SMS-AI.apk
npm run apk -- x86_64       # emulator only; do not give this APK to anyone
```

This reads the signing key from `~/.khata-signing/khata.env`. For a 7 GB machine it runs Gradle with one
worker inside a memory-capped systemd scope (`KHATA_BUILD_MEM`, default 2700M) and skips R8 minification
(`KHATA_MINIFY=true` to match CI, which minifies). Do not run two Gradle builds at once.
A release build without signing variables fails on purpose: it never falls back to the debug key,
because an APK signed with a different key cannot update the installed app ("App not installed").

## Release signing

All APKs given to family phones must be signed with the same key, forever. If the key is lost,
phones cannot update SMS AI; they would have to uninstall it (losing the app's data) and install
again.

The key is in `~/.khata-signing/` on the build machine:

- `khata.jks` - the keystore (PKCS12, alias `khata`, RSA 4096, valid 100 years)
- `khata.env` - its passwords as `KHATA_*` variables (`chmod 600`)

Neither file is in git, and neither may ever be committed (`.gitignore` blocks `*.jks`, `*.keystore`,
`khata.env`).

### Back up the key (do this now)

Copy both files to two places you control, for example an encrypted USB stick and a password manager
(store `khata.jks` as an attachment and the two passwords as a note):

```bash
tar czf - -C ~ .khata-signing | gpg --symmetric --cipher-algo AES256 -o ~/khata-signing-backup.tar.gz.gpg
# restore:  gpg -d khata-signing-backup.tar.gz.gpg | tar xzf - -C ~
```

Check a backup by comparing fingerprints: `keytool -list -keystore khata.jks` (asks for the password).

### GitHub secrets for CI

The workflow [.github/workflows/build-apk.yml](.github/workflows/build-apk.yml) needs four repository
secrets. With the [GitHub CLI](https://cli.github.com/) logged in, from this folder:

```bash
. ~/.khata-signing/khata.env
base64 -w0 "$KHATA_KEYSTORE_FILE" | gh secret set KEYSTORE_BASE64 --repo prembasantani/SMS-AI
printf '%s' "$KHATA_KEYSTORE_PASSWORD" | gh secret set KEYSTORE_PASSWORD --repo prembasantani/SMS-AI
printf '%s' "$KHATA_KEY_ALIAS"         | gh secret set KEY_ALIAS         --repo prembasantani/SMS-AI
printf '%s' "$KHATA_KEY_PASSWORD"      | gh secret set KEY_PASSWORD      --repo prembasantani/SMS-AI
gh secret list --repo prembasantani/SMS-AI
```

Without the CLI: GitHub > repository > **Settings > Secrets and variables > Actions > New repository
secret**, and paste the value printed by `base64 -w0 ~/.khata-signing/khata.jks` (one long line) as
`KEYSTORE_BASE64`, and the values from `khata.env` for the other three.

### What CI does

On every push to `main`, pull request and manual run:

1. `npm ci`, `npm test`, `npx tsc --noEmit`, `npx expo export --platform web`.
2. If the four secrets exist: `expo prebuild`, native unit tests, `./gradlew assembleRelease` signed
   with the real key. On `main` the job **fails** if a secret is missing; on other branches and forks
   it stops after step 1 with a notice.
3. Checks the APK: `zipalign -c -P 16 4`, `apksigner verify` (v1 and v2 must be present, debug key
   rejected), `aapt2 dump badging` (package name, both ARM ABIs present, no `INTERNET` permission).
4. Uploads the APK as a build artifact, and on `main` publishes a GitHub Release named
   "SMS AI <version> (build N)" with `SMS-AI.apk` and `SMS-AI.apk.sha256`. Obtainium picks up
   these releases.

`versionCode` comes from the build time (10-second steps since 2025-01-01), so every CI build is
higher than the previous one even if the repository or workflow is recreated. Local builds use
`versionCode 1` from `app.json`, so a local build cannot be installed over a CI build; uninstall
first or install CI builds only.

## Why "App not installed" should not happen

| Cause | Prevention |
|---|---|
| Different signing key than the installed app | One key; release builds without it fail; CI rejects debug-signed APKs |
| Lower versionCode than installed | Time-based versionCode in CI |
| No native code for the phone's CPU | arm64-v8a and armeabi-v7a both included, checked in CI |
| Broken zip alignment/signature ("package appears to be invalid") | zipalign + apksigner checks in CI; compressed native libs (`extractNativeLibs=true`) |
| Partly downloaded APK | Compare the SHA-256 in the release notes if in doubt; re-download |
| testOnly/debug APK | Only `assembleRelease` output is published |
