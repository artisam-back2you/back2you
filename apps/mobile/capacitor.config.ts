import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor shell config (issue #18). The app WRAPS the deployed web app (the
 * mobile-first `/m` entry) rather than bundling a copy — so the native shell is
 * thin and always in sync with the server.
 *
 * White-label: `appName` / `appId` / the server URL are templated per tenant at
 * build time via env, so a per-tenant dedicated build ships that tenant's name +
 * manifest (see the per-tenant deploy mode in the root README). The default is
 * the Back2You platform shell.
 */
const config: CapacitorConfig = {
  appId: process.env.CAP_APP_ID ?? "app.back2you.mobile",
  appName: process.env.CAP_APP_NAME ?? "Back2You",
  webDir: "www",
  server: {
    // Load the deployed web app. For an OFFLINE-first build, drop `url` and put a
    // static export into `www` instead; the native bridges still work either way.
    url: process.env.CAP_SERVER_URL ?? "https://app.back2you.example/m",
    androidScheme: "https",
    // SECURE BY DEFAULT: cleartext stays off for any real build. The ONLY
    // sanctioned exception is local LAN development against `pnpm dev`
    // (CAP_SERVER_URL=http://<LAN-ip>:3000/m), which needs
    // CAP_DEV_CLEARTEXT=true at `cap sync` time. Never set it for a
    // release/tenant build.
    cleartext: process.env.CAP_DEV_CLEARTEXT === "true",
  },
  plugins: {
    PushNotifications: { presentationOptions: ["badge", "sound", "alert"] },
  },
};

export default config;
