import { useSyncExternalStore } from "react";

/**
 * A background image the user chose on this device, drawn by the app's background layer in place
 * of the theme's image. The file stays in this frontend's IndexedDB (localStorage is too small for
 * it); it is never sent to a server. Theme CSS keeps `--theme-background-image` as the theme's.
 */
export const CUSTOM_BACKGROUND_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_CUSTOM_BACKGROUND_IMAGE_BYTES = 16 * 1024 * 1024;

export type CustomBackgroundImageProblem = "type" | "size" | "empty";

export function validateCustomBackgroundImage(file: {
  readonly type: string;
  readonly size: number;
}): { readonly ok: true } | { readonly ok: false; readonly reason: CustomBackgroundImageProblem } {
  if (!(CUSTOM_BACKGROUND_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, reason: "type" };
  }
  if (file.size === 0) return { ok: false, reason: "empty" };
  if (file.size > MAX_CUSTOM_BACKGROUND_IMAGE_BYTES) return { ok: false, reason: "size" };
  return { ok: true };
}

/** The image the background layer draws: the user's own when set, else the theme's. */
export function selectThemeBackgroundUrl(
  customUrl: string | null,
  themeUrl: string | null,
): string | null {
  return customUrl ?? themeUrl;
}

export type CustomBackgroundImage = { readonly url: string; readonly name: string };

type StoredImage = { readonly blob: Blob; readonly name: string };

const DATABASE_NAME = "t3code:theme-background-image";
const STORE_NAME = "images";
const RECORD_KEY = "custom";
const CHANNEL_NAME = "t3code:theme-background-image";

let database: Promise<IDBDatabase> | undefined;
let current: CustomBackgroundImage | null = null;
// Bumped by every load and write, so a slower earlier read never overwrites a newer image.
let version = 0;
let channel: BroadcastChannel | null = null;
const listeners = new Set<() => void>();

function openDatabase(): Promise<IDBDatabase> {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.addEventListener("upgradeneeded", () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    });
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => {
      database = undefined;
      reject(request.error);
    });
  }));
}

async function withStore<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A> | void,
): Promise<A | undefined> {
  const transaction = (await openDatabase()).transaction(STORE_NAME, mode);
  const request = use(transaction.objectStore(STORE_NAME));
  await new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => reject(transaction.error));
    transaction.addEventListener("error", () => reject(transaction.error));
  });
  return request?.result;
}

function isStoredImage(value: unknown): value is StoredImage {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return record.blob instanceof Blob && typeof record.name === "string";
}

function show(blob: Blob | null, name: string): void {
  const previous = current;
  current = blob === null ? null : { url: URL.createObjectURL(blob), name };
  for (const listener of listeners) listener();
  if (previous !== null) URL.revokeObjectURL(previous.url);
}

async function load(): Promise<void> {
  const loadVersion = ++version;
  let stored: unknown;
  try {
    stored = await withStore("readonly", (store) => store.get(RECORD_KEY));
  } catch (error) {
    console.error("[THEME_BACKGROUND] Could not read the custom background image.", error);
    return;
  }
  if (loadVersion !== version) return;
  if (isStoredImage(stored)) show(stored.blob, stored.name);
  else show(null, "");
}

function announce(): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is scoped to the origin
  channel?.postMessage("changed");
}

function getCustomBackgroundImage(): CustomBackgroundImage | null {
  return current;
}

function subscribeCustomBackgroundImage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCustomBackgroundImage(): CustomBackgroundImage | null {
  return useSyncExternalStore(subscribeCustomBackgroundImage, getCustomBackgroundImage, () => null);
}

/** Loads the saved image and follows changes other windows of this origin make. */
export function startCustomBackgroundImage(): () => void {
  if (typeof indexedDB === "undefined") return () => undefined;
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.addEventListener("message", () => void load());
  }
  void load();
  return () => {
    channel?.close();
    channel = null;
    version++;
    show(null, "");
  };
}

export type SetCustomBackgroundImageResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: CustomBackgroundImageProblem | "storage" };

/** Saves `file` as this device's background image and shows it in every window. */
export async function setCustomBackgroundImage(
  file: File,
): Promise<SetCustomBackgroundImageResult> {
  const valid = validateCustomBackgroundImage(file);
  if (!valid.ok) return valid;
  const writeVersion = ++version;
  const stored: StoredImage = { blob: new Blob([file], { type: file.type }), name: file.name };
  try {
    await withStore("readwrite", (store) => store.put(stored, RECORD_KEY));
  } catch (error) {
    console.error("[THEME_BACKGROUND] Could not save the custom background image.", error);
    return { ok: false, reason: "storage" };
  }
  if (writeVersion === version) show(stored.blob, stored.name);
  announce();
  return { ok: true };
}

/** Removes this device's background image, so the layer shows the theme's image again. */
export async function clearCustomBackgroundImage(): Promise<void> {
  const writeVersion = ++version;
  try {
    await withStore("readwrite", (store) => store.delete(RECORD_KEY));
  } catch (error) {
    console.error("[THEME_BACKGROUND] Could not remove the custom background image.", error);
    return;
  }
  if (writeVersion === version) show(null, "");
  announce();
}
