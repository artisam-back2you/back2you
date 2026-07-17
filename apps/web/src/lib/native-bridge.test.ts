import { afterEach, describe, expect, it, vi } from "vitest";

import {
  capabilities,
  deviceStore,
  getCurrentPosition,
  getPlatform,
  isNativePlatform,
  scanBarcode,
} from "./native-bridge";

afterEach(() => vi.unstubAllGlobals());

function stubNative(platform: "ios" | "android", plugins: Record<string, unknown> = {}) {
  vi.stubGlobal("window", {
    Capacitor: { isNativePlatform: () => true, getPlatform: () => platform, Plugins: plugins },
  });
}

describe("platform detection", () => {
  it("is web when no Capacitor global is injected", () => {
    vi.stubGlobal("window", {});
    expect(isNativePlatform()).toBe(false);
    expect(getPlatform()).toBe("web");
  });
  it("is native when the Capacitor runtime is present", () => {
    stubNative("ios");
    expect(isNativePlatform()).toBe(true);
    expect(getPlatform()).toBe("ios");
  });
});

describe("capabilities", () => {
  it("reports everything available on native", () => {
    stubNative("android");
    expect(capabilities()).toEqual({ camera: true, qrScan: true, geolocation: true, push: true });
  });
  it("web: camera via file input, push unavailable, others per browser API", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {});
    vi.stubGlobal("navigator", { mediaDevices: {}, geolocation: {} });
    expect(capabilities()).toEqual({ camera: true, qrScan: true, geolocation: true, push: false });
  });
});

describe("getCurrentPosition", () => {
  it("uses the browser geolocation on web", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude: 1.5, longitude: -2.5 } }),
      },
    });
    expect(await getCurrentPosition()).toEqual({ latitude: 1.5, longitude: -2.5 });
  });
  it("returns null when the browser denies/fails", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition: (_ok: unknown, err: () => void) => err() },
    });
    expect(await getCurrentPosition()).toBeNull();
  });
  it("uses the native Geolocation plugin when present", async () => {
    stubNative("ios", {
      Geolocation: { getCurrentPosition: async () => ({ coords: { latitude: 9, longitude: 8 } }) },
    });
    expect(await getCurrentPosition()).toEqual({ latitude: 9, longitude: 8 });
  });
});

describe("scanBarcode", () => {
  it("returns null on web (caller offers manual entry)", async () => {
    vi.stubGlobal("window", {});
    expect(await scanBarcode()).toBeNull();
  });
  it("returns the scanned value via the native MLKit plugin", async () => {
    stubNative("android", {
      BarcodeScanner: { scan: async () => ({ barcodes: [{ rawValue: "B2Y-ABCD-12" }] }) },
    });
    expect(await scanBarcode()).toBe("B2Y-ABCD-12");
  });
});

describe("deviceStore", () => {
  it("web: backed by sessionStorage", async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("window", {});
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    await deviceStore.set("k", "v");
    expect(await deviceStore.get("k")).toBe("v");
    await deviceStore.remove("k");
    expect(await deviceStore.get("k")).toBeNull();
  });
  it("native: backed by the Preferences plugin", async () => {
    const set = vi.fn(async () => ({}));
    stubNative("ios", { Preferences: { set, get: async () => ({ value: "stored" }) } });
    await deviceStore.set("k", "v");
    expect(set).toHaveBeenCalledWith({ key: "k", value: "v" });
    expect(await deviceStore.get("k")).toBe("stored");
  });
});
