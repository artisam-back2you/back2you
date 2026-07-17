# Back2You — Mobile shell (Capacitor)

The Capacitor MVP (issue #18). It **wraps the Next.js web app** (the mobile-first
`/m` entry) inside a native iOS/Android shell and adds native bridges for the two
mobile-first journeys — **log a found item** (multi-photo camera) and **register a
tracker** (QR scan) — plus push, geolocation, and secure on-device storage.

> ⚠️ **Not built/verified in this repo's CI.** The native platforms need Xcode
> (iOS) / the Android SDK and a device or simulator, so the steps below are
> documented, not run here. This package is intentionally **outside** the web
> pnpm workspace (see `pnpm-workspace.yaml`) so its native deps never touch the
> web lockfile or web CI.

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
npm install                       # Capacitor core/cli + plugins
npx cap add ios                   # generates ios/  (needs macOS + Xcode)
npx cap add android               # generates android/ (needs Android SDK)
npx cap sync                      # copy config + plugins into the native projects
npx cap run ios                   # or: npx cap run android
```

`ios/` and `android/` are **generated** by `cap add` and are not committed here.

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
