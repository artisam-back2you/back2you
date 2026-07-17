/**
 * Native bridge (issue #18). The web app IS the Capacitor webview content, so
 * this is the ONE abstraction the UI calls for device capabilities — it uses the
 * native plugin when running inside the Capacitor shell and a graceful WEB
 * fallback otherwise, so every screen works in a plain browser AND in the app.
 *
 * Deliberately DEPENDENCY-FREE: it reads the `Capacitor` runtime global that the
 * native shell injects (`window.Capacitor.Plugins.*`) rather than importing the
 * `@capacitor/*` packages — so the web bundle carries no native code and the web
 * build stays verifiable on its own. `apps/mobile` registers the real plugins.
 * Isomorphic-safe: every entry point guards `window`/`navigator` so it no-ops
 * (to the web fallback) during SSR.
 */

export type Platform = "web" | "ios" | "android";

interface CapacitorGlobal {
  isNativePlatform(): boolean;
  getPlatform(): Platform;
  Plugins: Record<string, unknown>;
}

function capacitor(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  const c = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return c && typeof c.isNativePlatform === "function" ? c : null;
}

export function isNativePlatform(): boolean {
  return capacitor()?.isNativePlatform() ?? false;
}

export function getPlatform(): Platform {
  return capacitor()?.getPlatform() ?? "web";
}

/** Fetch a native plugin off the injected runtime, typed to the shape we call. */
function plugin<T>(name: string): T | null {
  const cap = capacitor();
  if (!cap?.isNativePlatform()) return null;
  return (cap.Plugins[name] as T | undefined) ?? null;
}

export interface Capabilities {
  /** Multi-photo capture: native Camera, or a web `<input type=file capture>`. */
  camera: boolean;
  /** QR scan: native MLKit, or a web fallback (getUserMedia / manual entry). */
  qrScan: boolean;
  geolocation: boolean;
  /** Push: native only (no web push wired for the MVP). */
  push: boolean;
}

/** What the current runtime can do — drives which UI affordances a screen shows. */
export function capabilities(): Capabilities {
  const native = isNativePlatform();
  const hasNav = typeof navigator !== "undefined";
  return {
    camera: native || typeof document !== "undefined",
    qrScan: native || (hasNav && !!navigator.mediaDevices),
    geolocation: native || (hasNav && !!navigator.geolocation),
    push: native,
  };
}

export interface Coords {
  latitude: number;
  longitude: number;
}

/** Current position via native Geolocation, else the browser API. `null` on failure/denial. */
export async function getCurrentPosition(): Promise<Coords | null> {
  const geo = plugin<{ getCurrentPosition(): Promise<{ coords?: Coords }> }>("Geolocation");
  if (geo) {
    try {
      const pos = await geo.getCurrentPosition();
      return pos.coords ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude } : null;
    } catch {
      return null;
    }
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => resolve(null),
      { timeout: 8000 },
    );
  });
}

/** Scan a QR/barcode. Native MLKit only; the web fallback returns null (UI offers manual entry). */
export async function scanBarcode(): Promise<string | null> {
  const scanner = plugin<{ scan(): Promise<{ barcodes?: Array<{ rawValue?: string }> }> }>("BarcodeScanner");
  if (!scanner) return null; // web: caller falls back to a manual code field
  try {
    const res = await scanner.scan();
    return res.barcodes?.[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

/**
 * Secure-ish per-device key/value: native `Preferences`, else `sessionStorage`
 * (cleared on tab close). NEVER store a password here (SPEC §9) — session tokens
 * / staged-photo pointers only.
 */
interface PreferencesPlugin {
  get(o: { key: string }): Promise<{ value?: string | null }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
}

export const deviceStore = {
  async get(key: string): Promise<string | null> {
    const prefs = plugin<PreferencesPlugin>("Preferences");
    if (prefs) return (await prefs.get({ key })).value ?? null;
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage.getItem(key);
  },
  async set(key: string, value: string): Promise<void> {
    const prefs = plugin<PreferencesPlugin>("Preferences");
    if (prefs) return void (await prefs.set({ key, value }));
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, value);
  },
  async remove(key: string): Promise<void> {
    const prefs = plugin<PreferencesPlugin>("Preferences");
    if (prefs) return void (await prefs.remove({ key }));
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(key);
  },
};

/**
 * Register for push. Native only — a no-op (`false`) on web. The actual device
 * token is delivered by the shell's `registration` listener (out of scope for
 * this bridge); this just requests permission + registers.
 */
export async function registerForPush(): Promise<boolean> {
  const push = plugin<{
    requestPermissions(): Promise<{ receive?: string }>;
    register(): Promise<void>;
  }>("PushNotifications");
  if (!push) return false;
  try {
    const perm = await push.requestPermissions();
    if (perm.receive !== "granted") return false;
    await push.register();
    return true;
  } catch {
    return false;
  }
}
