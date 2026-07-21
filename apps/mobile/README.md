# Back2You — Mobile shell (Capacitor)

The Capacitor MVP (issue #18). It **wraps the Next.js web app** (the mobile-first
`/m` entry) inside a native iOS/Android shell and adds native bridges for the two
mobile-first journeys — **log a found item** (multi-photo camera) and **register a
tracker** (QR scan) — plus push, geolocation, and secure on-device storage.

> ⚠️ **Not built/verified in this repo's web CI.** The native platforms need
> Xcode (iOS) / the Android SDK; an Android CI workflow is issue #56. This
> package is intentionally **outside** the web pnpm workspace (see
> `pnpm-workspace.yaml`) so its native deps never touch the web lockfile or web
> CI. The **`android/` project IS committed** (issue #53) so Android builds are
> reproducible and reviewable; `ios/` is still generated on demand.

## How it fits together

- The **web app is the UI** — running inside the Capacitor WebView. There is no
  duplicated UI here.
- `apps/web/src/lib/native-bridge.ts` is the ONE abstraction the web UI calls for
  device capabilities. It uses the native plugin when running in this shell (via
  the injected `window.Capacitor` runtime) and a **web fallback** otherwise — so
  every screen works in a plain browser too. It is dependency-free by design.
- Native plugins are registered by THIS package's dependencies; the bridge reads
  them off `window.Capacitor.Plugins.*` at runtime.

## Setup

```bash
cd apps/mobile
npm install                       # Capacitor core/cli + plugins (npm, NOT pnpm)
npx cap sync android              # copy config + plugins into android/
npx cap add ios                   # generates ios/ (needs macOS + Xcode; not committed)
```

`android/` is **committed** (reproducible builds — issue #53); run `npx cap sync
android` after changing `capacitor.config.ts` or plugin deps. `ios/` is still
generated on demand.

## Android: reproducible debug build (issue #53)

**Toolchain** (verified versions — newer usually fine):

| Tool | Version | Notes |
|---|---|---|
| Node.js | ≥ 22 | same engine as the repo |
| JDK | **21** (Temurin 21.0.11 verified) | a JRE is not enough — Gradle needs `javac` |
| Android SDK | platform `android-36`, build-tools `36.0.0`, platform-tools | `compileSdk`/`targetSdk` 36, `minSdk` 24 (from `android/variables.gradle`) |
| Gradle | 8.14.3 via the committed wrapper (AGP 8.13) | do NOT install globally — use `./gradlew` |

SDK install without Android Studio (Linux):

```bash
# cmdline-tools → ~/Android/Sdk/cmdline-tools/latest, then:
export ANDROID_HOME=$HOME/Android/Sdk
yes | $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --licenses
$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager \
  "platform-tools" "platforms;android-36" "build-tools;36.0.0"
```

**Build the debug APK:**

```bash
cd apps/mobile
npm install
npx cap sync android
cd android && ./gradlew assembleDebug     # needs JAVA_HOME=<jdk-21>, ANDROID_HOME set
# → android/app/build/outputs/apk/debug/app-debug.apk
```

**Run against a local dev server** (device/emulator on the same LAN):

```bash
docker compose up -d && pnpm dev          # repo root — the web app on :3000
cd apps/mobile
CAP_SERVER_URL="http://<LAN-ip>:3000/m" CAP_DEV_CLEARTEXT=true npx cap sync android
npx cap run android                       # or install the APK with adb install
```

`CAP_DEV_CLEARTEXT=true` is the ONLY sanctioned cleartext exception — local LAN
dev against `pnpm dev`. Production/tenant builds keep `cleartext:false`
(https-only); never set it for a release build.

**Signing:** debug builds use the auto-generated debug keystore. Release
signing lives in CI secrets (issue #56); `*.jks`/`*.keystore` are git-ignored —
never commit a keystore.

## CI (issue #56)

`.github/workflows/android.yml` (separate from the web `ci.yml`; not part of the
web required checks):

- **debug** — every PR / `develop` push touching `apps/mobile/**`: regenerates
  icon/splash from `resources/`, `cap sync`, `assembleDebug`, uploads the
  **debug APK artifact** (14-day retention).
- **release** — manual only (`workflow_dispatch` with `release=true`): decodes
  the keystore from `ANDROID_KEYSTORE_BASE64`, builds a **signed APK + AAB**
  (`ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASSWORD`),
  uploads both, and prints the signing-cert **SHA-256 fingerprint** in the run
  summary — set that as `ANDROID_CERT_FINGERPRINTS` (web env) so App Links
  verify (#52). Fails fast when the secrets are absent.

## White-label branding (issue #56)

A per-tenant dedicated build ships that tenant's id, name, icon, and splash:

- **Id + name + target:** `CAP_APP_ID` / `CAP_APP_NAME` / `CAP_SERVER_URL` are
  read at build time by `capacitor.config.ts` **and** `android/app/build.gradle`
  (`applicationId` + generated `app_name` / `custom_url_scheme` string
  resources — nothing to edit in `strings.xml`). The CI workflow exposes them
  as `workflow_dispatch` inputs.
- **Icon + splash:** source art lives in `resources/` (`icon.png` 1024²,
  `icon-foreground.png` / `icon-background.png` adaptive pair, `splash.png` /
  `splash-dark.png` 2732²). `npx @capacitor/assets generate --android` renders
  all 136 density variants into `android/app/src/main/res/`. For a tenant
  build, point it at the tenant's art:
  `npx @capacitor/assets generate --android --assetPath <tenant-resources-dir>`
  (project-relative path). The committed `res/` holds the default Back2You
  mark (brand primary `#003d9b`, white magnifier).

Verified locally end-to-end: `CAP_APP_ID=app.acme.lostfound
CAP_APP_NAME="Acme Lost+Found"` + a purple tenant `resources/` dir produced an
APK whose `aapt` badging shows the tenant package + label and whose splash is
the tenant color; rebuilding with defaults restored the committed state.

## Configuration (`capacitor.config.ts`)

- `server.url` points at the deployed web app (`/m`). Override per environment
  with `CAP_SERVER_URL`. For an **offline-first** build, drop `url` and put a
  static export in `www/`.
- **White-label:** `CAP_APP_NAME` / `CAP_APP_ID` / `CAP_SERVER_URL` template the
  app name, bundle id, and target per **tenant** at build time — a per-tenant
  dedicated build ships that tenant's name + icon + manifest. The default is the
  Back2You platform shell. The web PWA manifest is likewise host-templated
  (`apps/web/app/manifest.webmanifest`).

## Native bridges (plugins)

| Journey / need | Plugin | Web fallback (bridge) |
|---|---|---|
| Multi-photo found-item logging | `@capacitor/camera` | `<input type=file capture>` |
| Register tracker / staff link-on-find | `@capacitor-mlkit/barcode-scanning` | manual code entry |
| "Found" push alerts | `@capacitor/push-notifications` | none (MVP) |
| Suggest location | `@capacitor/geolocation` | `navigator.geolocation` |
| Secure session cache + offline photo staging | `@capacitor/preferences` / `@capacitor/filesystem` | `sessionStorage` |

**Security:** the session token may be cached in `Preferences`; a **password is
never stored on device** (SPEC §9). Offline-staged photos upload + embed when
connectivity returns (reusing the web presign→PUT→attach flow).
