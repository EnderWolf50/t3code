import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

type Store = typeof import("./themeBackgroundSettings");

const KEY = "t3code:theme-background:v1";

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

async function loadStore(storage: ReturnType<typeof fakeStorage>): Promise<Store> {
  vi.resetModules();
  const window = Object.assign(new EventTarget(), { localStorage: storage });
  vi.stubGlobal("window", window);
  return import("./themeBackgroundSettings");
}

function storageEvent(key: string | null): Event {
  return Object.assign(new Event("storage"), { key });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("decodeThemeBackgroundSettings", () => {
  it("gives every missing field its default", async () => {
    const store = await loadStore(fakeStorage());
    expect(store.decodeThemeBackgroundSettings({})).toEqual(
      store.DEFAULT_THEME_BACKGROUND_SETTINGS,
    );
    expect(store.decodeThemeBackgroundSettings({ blur: 6 })).toEqual({
      ...store.DEFAULT_THEME_BACKGROUND_SETTINGS,
      blur: 6,
    });
  });

  it("replaces only the invalid fields with their defaults", async () => {
    const store = await loadStore(fakeStorage());
    expect(
      store.decodeThemeBackgroundSettings({
        layer: "sepia",
        brightness: 80,
        blur: 99,
        opacity: 12.5,
        overlay: "10",
        fade: -1,
        composerOpacity: 40,
        fabric: "yes",
      }),
    ).toEqual({ ...store.DEFAULT_THEME_BACKGROUND_SETTINGS, brightness: 80, composerOpacity: 40 });
  });

  it("defaults fabric to off and decodes only a boolean", async () => {
    const store = await loadStore(fakeStorage());
    expect(store.DEFAULT_THEME_BACKGROUND_SETTINGS.fabric).toBe(false);
    expect(store.decodeThemeBackgroundSettings({}).fabric).toBe(false);
    expect(store.decodeThemeBackgroundSettings({ fabric: true }).fabric).toBe(true);
    for (const invalid of [1, "true", null, {}]) {
      expect(store.decodeThemeBackgroundSettings({ fabric: invalid, blur: 6 })).toEqual({
        ...store.DEFAULT_THEME_BACKGROUND_SETTINGS,
        blur: 6,
      });
    }
  });

  it.each([null, undefined, 3, "text", []])("falls back to defaults for %j", async (input) => {
    const store = await loadStore(fakeStorage());
    expect(store.decodeThemeBackgroundSettings(input)).toEqual(
      store.DEFAULT_THEME_BACKGROUND_SETTINGS,
    );
  });
});

describe("stored settings", () => {
  it("reads defaults when nothing is stored", async () => {
    const store = await loadStore(fakeStorage());
    expect(store.getThemeBackgroundSettings()).toEqual(store.DEFAULT_THEME_BACKGROUND_SETTINGS);
  });

  it("reads a corrupt stored value as defaults without throwing", async () => {
    const store = await loadStore(fakeStorage({ [KEY]: "{not json" }));
    expect(store.getThemeBackgroundSettings()).toEqual(store.DEFAULT_THEME_BACKGROUND_SETTINGS);
  });

  it("reads defaults when storage throws", async () => {
    const storage = fakeStorage();
    storage.getItem = () => {
      throw new Error("blocked");
    };
    const store = await loadStore(storage);
    expect(store.getThemeBackgroundSettings()).toEqual(store.DEFAULT_THEME_BACKGROUND_SETTINGS);
  });

  it("returns the same object while the stored value is unchanged", async () => {
    const store = await loadStore(fakeStorage({ [KEY]: JSON.stringify({ layer: "dither" }) }));
    expect(store.getThemeBackgroundSettings()).toBe(store.getThemeBackgroundSettings());
    expect(store.getThemeBackgroundSettings().layer).toBe("dither");
  });

  it("keeps the saved fields a partial patch omits", async () => {
    const storage = fakeStorage({
      [KEY]: JSON.stringify({ layer: "dither", brightness: 80, overlay: 30 }),
    });
    const store = await loadStore(storage);

    store.updateThemeBackgroundSettings({ blur: 6 });

    const expected = {
      ...store.DEFAULT_THEME_BACKGROUND_SETTINGS,
      layer: "dither",
      brightness: 80,
      overlay: 30,
      blur: 6,
    };
    expect(store.getThemeBackgroundSettings()).toEqual(expected);
    expect(JSON.parse(storage.items.get(KEY) ?? "null")).toEqual(expected);
  });

  it("patches fabric alone, keeping the rest, and drops an invalid value", async () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify({ layer: "image", blur: 5 }) });
    const store = await loadStore(storage);

    store.updateThemeBackgroundSettings({ fabric: true });
    expect(store.getThemeBackgroundSettings()).toEqual({
      ...store.DEFAULT_THEME_BACKGROUND_SETTINGS,
      layer: "image",
      blur: 5,
      fabric: true,
    });
    expect(JSON.parse(storage.items.get(KEY) ?? "null")).toMatchObject({ fabric: true, blur: 5 });

    store.updateThemeBackgroundSettings({ fabric: "off" as unknown as boolean, blur: 7 });
    expect(store.getThemeBackgroundSettings()).toMatchObject({ fabric: true, blur: 7 });

    store.updateThemeBackgroundSettings({ fabric: false });
    expect(store.getThemeBackgroundSettings().fabric).toBe(false);
  });

  it("counts fabric as a change from the defaults and restores it", async () => {
    const storage = fakeStorage();
    const store = await loadStore(storage);
    expect(store.isDefaultThemeBackgroundSettings(store.getThemeBackgroundSettings())).toBe(true);
    store.updateThemeBackgroundSettings({ fabric: true });
    expect(store.isDefaultThemeBackgroundSettings(store.getThemeBackgroundSettings())).toBe(false);
    store.resetThemeBackgroundSettings();
    expect(store.getThemeBackgroundSettings().fabric).toBe(false);
    expect(storage.items.has(KEY)).toBe(false);
  });

  it("ignores an invalid patch field and keeps the saved value", async () => {
    const store = await loadStore(fakeStorage());
    store.updateThemeBackgroundSettings({ brightness: 80 });
    store.updateThemeBackgroundSettings({ brightness: 999, blur: 4 });
    expect(store.getThemeBackgroundSettings()).toMatchObject({ brightness: 80, blur: 4 });
  });

  it("stores nothing once every field is back at its default", async () => {
    const storage = fakeStorage();
    const store = await loadStore(storage);
    store.updateThemeBackgroundSettings({ layer: "image" });
    expect(storage.items.has(KEY)).toBe(true);
    store.resetThemeBackgroundSettings();
    expect(storage.items.has(KEY)).toBe(false);
    expect(store.getThemeBackgroundSettings()).toEqual(store.DEFAULT_THEME_BACKGROUND_SETTINGS);
  });

  it("still updates in memory when storage refuses the write", async () => {
    const storage = fakeStorage();
    storage.setItem = () => {
      throw new Error("quota");
    };
    const store = await loadStore(storage);
    expect(() => store.updateThemeBackgroundSettings({ layer: "dither" })).not.toThrow();
    expect(store.getThemeBackgroundSettings().layer).toBe("dither");
    store.updateThemeBackgroundSettings({ blur: 3 });
    expect(store.getThemeBackgroundSettings()).toMatchObject({ layer: "dither", blur: 3 });
  });
});

describe("subscribeThemeBackgroundSettings", () => {
  it("notifies on a local update until unsubscribed", async () => {
    const store = await loadStore(fakeStorage());
    const listener = vi.fn();
    const unsubscribe = store.subscribeThemeBackgroundSettings(listener);
    store.updateThemeBackgroundSettings({ layer: "image" });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.updateThemeBackgroundSettings({ layer: "dither" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("follows a write from another window through the storage event", async () => {
    const storage = fakeStorage();
    const store = await loadStore(storage);
    const listener = vi.fn();
    store.subscribeThemeBackgroundSettings(listener);

    storage.items.set(KEY, JSON.stringify({ layer: "dither", blur: 8 }));
    window.dispatchEvent(storageEvent(KEY));

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getThemeBackgroundSettings()).toMatchObject({ layer: "dither", blur: 8 });
  });

  it("follows a cleared storage and ignores another key", async () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify({ layer: "image" }) });
    const store = await loadStore(storage);
    const listener = vi.fn();
    store.subscribeThemeBackgroundSettings(listener);

    window.dispatchEvent(storageEvent("other"));
    expect(listener).not.toHaveBeenCalled();

    storage.items.clear();
    window.dispatchEvent(storageEvent(null));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getThemeBackgroundSettings()).toEqual(store.DEFAULT_THEME_BACKGROUND_SETTINGS);
  });

  it("watch runs once now and again on every change", async () => {
    const store = await loadStore(fakeStorage());
    const seen: string[] = [];
    const stop = store.watchThemeBackgroundSettings((settings) => seen.push(settings.layer));
    store.updateThemeBackgroundSettings({ layer: "image" });
    stop();
    store.updateThemeBackgroundSettings({ layer: "dither" });
    expect(seen).toEqual(["off", "image"]);
  });
});
