import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

/**
 * Settings of the theme background layer. They live in this frontend's `localStorage`, not in
 * client settings, so a frontend loaded into the official desktop app (View > Use Custom
 * Frontend) keeps them: the desktop saves only the client settings fields it knows.
 * Per device, never synced to a server.
 */
export const THEME_BACKGROUND_STORAGE_KEY = "t3code:theme-background:v1";

const percent = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }));

export const MAX_THEME_BACKGROUND_BRIGHTNESS = 200;
export const MAX_THEME_BACKGROUND_BLUR = 24;
export const ThemeBackgroundLayer = Schema.Literals(["off", "image", "dither"]);
export type ThemeBackgroundLayer = typeof ThemeBackgroundLayer.Type;

const FIELD_SCHEMAS = {
  layer: ThemeBackgroundLayer,
  brightness: percent(MAX_THEME_BACKGROUND_BRIGHTNESS),
  blur: percent(MAX_THEME_BACKGROUND_BLUR),
  opacity: percent(100),
  overlay: percent(100),
  fade: percent(100),
  composerOpacity: percent(100),
  fabric: Schema.Boolean,
} as const;

export type ThemeBackgroundSettings = {
  readonly layer: ThemeBackgroundLayer;
  readonly brightness: number;
  readonly blur: number;
  readonly opacity: number;
  readonly overlay: number;
  readonly fade: number;
  readonly composerOpacity: number;
  /** Capy's animated dither, drawn over the background whatever `layer` is. */
  readonly fabric: boolean;
};

/**
 * While `layer` is "off", only theme CSS paints `--theme-background-image`, so existing themes
 * look the same.
 */
export const DEFAULT_THEME_BACKGROUND_SETTINGS: ThemeBackgroundSettings = {
  layer: "off",
  brightness: 100,
  blur: 0,
  opacity: 100,
  overlay: 0,
  fade: 100,
  composerOpacity: 100,
  fabric: false,
};

const FIELD_KEYS = Object.keys(FIELD_SCHEMAS) as (keyof ThemeBackgroundSettings)[];

const FIELD_DECODERS = {
  layer: Schema.decodeUnknownSync(FIELD_SCHEMAS.layer),
  brightness: Schema.decodeUnknownSync(FIELD_SCHEMAS.brightness),
  blur: Schema.decodeUnknownSync(FIELD_SCHEMAS.blur),
  opacity: Schema.decodeUnknownSync(FIELD_SCHEMAS.opacity),
  overlay: Schema.decodeUnknownSync(FIELD_SCHEMAS.overlay),
  fade: Schema.decodeUnknownSync(FIELD_SCHEMAS.fade),
  composerOpacity: Schema.decodeUnknownSync(FIELD_SCHEMAS.composerOpacity),
  fabric: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabric),
} satisfies { readonly [K in keyof ThemeBackgroundSettings]: (input: unknown) => unknown };

function decodeField<K extends keyof ThemeBackgroundSettings>(
  key: K,
  value: unknown,
): ThemeBackgroundSettings[K] | undefined {
  try {
    return FIELD_DECODERS[key](value) as ThemeBackgroundSettings[K];
  } catch {
    return undefined;
  }
}

/** A field missing or invalid in `input` gets its default; never throws. */
export function decodeThemeBackgroundSettings(input: unknown): ThemeBackgroundSettings {
  const record =
    typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const next: { -readonly [K in keyof ThemeBackgroundSettings]: ThemeBackgroundSettings[K] } = {
    ...DEFAULT_THEME_BACKGROUND_SETTINGS,
  };
  for (const key of FIELD_KEYS) {
    const value = decodeField(key, record[key]);
    if (value !== undefined) (next as Record<string, unknown>)[key] = value;
  }
  return next;
}

export function decodeStoredThemeBackgroundSettings(raw: string | null): ThemeBackgroundSettings {
  if (raw === null) return DEFAULT_THEME_BACKGROUND_SETTINGS;
  try {
    return decodeThemeBackgroundSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_THEME_BACKGROUND_SETTINGS;
  }
}

export function isDefaultThemeBackgroundSettings(settings: ThemeBackgroundSettings): boolean {
  return FIELD_KEYS.every((key) => settings[key] === DEFAULT_THEME_BACKGROUND_SETTINGS[key]);
}

// The serialized string the current snapshot was decoded from, so an unchanged value keeps its
// object identity (useSyncExternalStore requires a stable snapshot).
let snapshotRaw: string | null = null;
let snapshot: ThemeBackgroundSettings = DEFAULT_THEME_BACKGROUND_SETTINGS;
// Holds the latest write while storage refuses it (quota, private mode), so the UI still reacts.
let unsavedRaw: string | null | undefined;

const listeners = new Set<() => void>();

function readRaw(): string | null {
  if (unsavedRaw !== undefined) return unsavedRaw;
  try {
    return window.localStorage.getItem(THEME_BACKGROUND_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getThemeBackgroundSettings(): ThemeBackgroundSettings {
  const raw = readRaw();
  if (raw !== snapshotRaw) {
    snapshotRaw = raw;
    snapshot = decodeStoredThemeBackgroundSettings(raw);
  }
  return snapshot;
}

function notify(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  // A null key means the whole storage was cleared.
  if (event.key !== null && event.key !== THEME_BACKGROUND_STORAGE_KEY) return;
  // Another window wrote it, so storage works again.
  unsavedRaw = undefined;
  notify();
}

export function subscribeThemeBackgroundSettings(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function write(settings: ThemeBackgroundSettings): void {
  // Defaults are not stored, so removing the key and writing defaults are the same state.
  const raw = isDefaultThemeBackgroundSettings(settings) ? null : JSON.stringify(settings);
  try {
    if (raw === null) window.localStorage.removeItem(THEME_BACKGROUND_STORAGE_KEY);
    else window.localStorage.setItem(THEME_BACKGROUND_STORAGE_KEY, raw);
    unsavedRaw = undefined;
  } catch (error) {
    console.error("[THEME_BACKGROUND] Could not save settings.", error);
    unsavedRaw = raw;
  }
  notify();
}

/** Merges the valid fields of `patch` over the saved settings; the fields it omits stay. */
export function updateThemeBackgroundSettings(patch: Partial<ThemeBackgroundSettings>): void {
  const current = getThemeBackgroundSettings();
  const next: Record<string, unknown> = { ...current };
  for (const key of FIELD_KEYS) {
    if (!(key in patch)) continue;
    const value = decodeField(key, patch[key]);
    if (value !== undefined) next[key] = value;
  }
  write(next as ThemeBackgroundSettings);
}

export function resetThemeBackgroundSettings(): void {
  write(DEFAULT_THEME_BACKGROUND_SETTINGS);
}

export function useThemeBackgroundSettings(): ThemeBackgroundSettings {
  return useSyncExternalStore(
    subscribeThemeBackgroundSettings,
    getThemeBackgroundSettings,
    () => DEFAULT_THEME_BACKGROUND_SETTINGS,
  );
}

/** Runs `onChange` with the current settings now and after every change, in any window. */
export function watchThemeBackgroundSettings(
  onChange: (settings: ThemeBackgroundSettings) => void,
): () => void {
  onChange(getThemeBackgroundSettings());
  return subscribeThemeBackgroundSettings(() => onChange(getThemeBackgroundSettings()));
}
