import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

/**
 * Settings of the theme background layer. They live in this frontend's `localStorage`, not in
 * client settings, so a frontend loaded into the official desktop app (View > Use Custom
 * Frontend) keeps them: the desktop saves only the client settings fields it knows.
 * Per device, never synced to a server.
 */
export const THEME_BACKGROUND_STORAGE_KEY = "t3code:theme-background:v1";

const between = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }));
const percent = (maximum: number) => between(0, maximum);

export const MAX_THEME_BACKGROUND_BRIGHTNESS = 200;
export const MAX_THEME_BACKGROUND_BLUR = 24;
/** Ranges of the dither parameters, inclusive; see ThemeBackgroundSettings. */
export const FABRIC_SPEED_RANGE = { min: 0, max: 400 } as const;
export const FABRIC_SCALE_RANGE = { min: 25, max: 400 } as const;
export const FABRIC_CELL_SIZE_RANGE = { min: 1, max: 12 } as const;
export const FABRIC_STRENGTH_RANGE = { min: 0, max: 400 } as const;
export const FABRIC_COVERAGE_RANGE = { min: 0, max: 100 } as const;
export const DITHER_CELL_SIZE_RANGE = { min: 1, max: 12 } as const;
export const DITHER_COLOR_STEPS_RANGE = { min: 1, max: 8 } as const;
const inRange = (range: { readonly min: number; readonly max: number }) =>
  between(range.min, range.max);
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
  fabricSpeed: inRange(FABRIC_SPEED_RANGE),
  fabricScale: inRange(FABRIC_SCALE_RANGE),
  fabricCellSize: inRange(FABRIC_CELL_SIZE_RANGE),
  fabricInk: Schema.NullOr(Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i))),
  fabricStrength: inRange(FABRIC_STRENGTH_RANGE),
  fabricCoverage: inRange(FABRIC_COVERAGE_RANGE),
  ditherCellSize: inRange(DITHER_CELL_SIZE_RANGE),
  ditherColorSteps: inRange(DITHER_COLOR_STEPS_RANGE),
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
  /** Fabric animation speed, in percent of Capy's. */
  readonly fabricSpeed: number;
  /** Fabric pattern size, in percent of Capy's: larger is coarser, smaller is busier. */
  readonly fabricScale: number;
  /** Edge of a fabric cell, in CSS pixels. */
  readonly fabricCellSize: number;
  /** The fabric's `#rrggbb` colour, or null for the theme's `--theme-background-fabric-ink`. */
  readonly fabricInk: string | null;
  /** Fabric opacity, in percent of Capy's (25% in dark mode, 20% in light). */
  readonly fabricStrength: number;
  /** How much of the area the fabric fills: 50 is Capy's, 0 none, 100 nearly all. */
  readonly fabricCoverage: number;
  /** Edge of an image dither cell, in CSS pixels. */
  readonly ditherCellSize: number;
  /** Brightness levels per channel in the dithered image. */
  readonly ditherColorSteps: number;
};

/**
 * Capy's defaults: its appearance defaults to the "dither" effect, which dithers the background
 * image and draws the fabric, with every slider at Capy's value. With `layer` "off", only theme
 * CSS paints `--theme-background-image`.
 */
export const DEFAULT_THEME_BACKGROUND_SETTINGS: ThemeBackgroundSettings = {
  layer: "dither",
  brightness: 100,
  blur: 0,
  opacity: 100,
  overlay: 0,
  fade: 100,
  composerOpacity: 100,
  fabric: true,
  // Capy's values (its fabric and ImageDithering props), so the defaults look like Capy.
  fabricSpeed: 100,
  fabricScale: 100,
  fabricCellSize: 3,
  fabricInk: null,
  fabricStrength: 100,
  fabricCoverage: 50,
  ditherCellSize: 2,
  ditherColorSteps: 4,
};

const FIELD_KEYS = Object.keys(FIELD_SCHEMAS) as (keyof ThemeBackgroundSettings)[];

const decodeFabricInk = Schema.decodeUnknownSync(FIELD_SCHEMAS.fabricInk);

const FIELD_DECODERS = {
  layer: Schema.decodeUnknownSync(FIELD_SCHEMAS.layer),
  brightness: Schema.decodeUnknownSync(FIELD_SCHEMAS.brightness),
  blur: Schema.decodeUnknownSync(FIELD_SCHEMAS.blur),
  opacity: Schema.decodeUnknownSync(FIELD_SCHEMAS.opacity),
  overlay: Schema.decodeUnknownSync(FIELD_SCHEMAS.overlay),
  fade: Schema.decodeUnknownSync(FIELD_SCHEMAS.fade),
  composerOpacity: Schema.decodeUnknownSync(FIELD_SCHEMAS.composerOpacity),
  fabric: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabric),
  fabricSpeed: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabricSpeed),
  fabricScale: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabricScale),
  fabricCellSize: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabricCellSize),
  // Lower case, so a colour picker's value and a stored one compare equal.
  fabricInk: (input: unknown) => decodeFabricInk(input)?.toLowerCase() ?? null,
  fabricStrength: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabricStrength),
  fabricCoverage: Schema.decodeUnknownSync(FIELD_SCHEMAS.fabricCoverage),
  ditherCellSize: Schema.decodeUnknownSync(FIELD_SCHEMAS.ditherCellSize),
  ditherColorSteps: Schema.decodeUnknownSync(FIELD_SCHEMAS.ditherColorSteps),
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
