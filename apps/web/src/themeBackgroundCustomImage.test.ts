import { describe, expect, it } from "vite-plus/test";

import {
  MAX_CUSTOM_BACKGROUND_IMAGE_BYTES,
  selectThemeBackgroundUrl,
  validateCustomBackgroundImage,
} from "./themeBackgroundCustomImage";

const MEGABYTE = 1024 * 1024;

describe("validateCustomBackgroundImage", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])("accepts %s", (type) => {
    expect(validateCustomBackgroundImage({ type, size: 2 * MEGABYTE })).toEqual({ ok: true });
  });

  it.each(["image/gif", "image/svg+xml", "image/avif", "application/pdf", "text/plain", ""])(
    "rejects the type %j",
    (type) => {
      expect(validateCustomBackgroundImage({ type, size: 1_000 })).toEqual({
        ok: false,
        reason: "type",
      });
    },
  );

  it("caps the size at 16 MB", () => {
    expect(MAX_CUSTOM_BACKGROUND_IMAGE_BYTES).toBe(16 * MEGABYTE);
    expect(validateCustomBackgroundImage({ type: "image/png", size: 16 * MEGABYTE })).toEqual({
      ok: true,
    });
    expect(validateCustomBackgroundImage({ type: "image/png", size: 16 * MEGABYTE + 1 })).toEqual({
      ok: false,
      reason: "size",
    });
  });

  it("rejects an empty file", () => {
    expect(validateCustomBackgroundImage({ type: "image/png", size: 0 })).toEqual({
      ok: false,
      reason: "empty",
    });
  });
});

describe("selectThemeBackgroundUrl", () => {
  it("prefers the custom image over the theme's", () => {
    expect(selectThemeBackgroundUrl("blob:custom", "blob:theme")).toBe("blob:custom");
    expect(selectThemeBackgroundUrl("blob:custom", null)).toBe("blob:custom");
  });

  it("falls back to the theme's image, or none", () => {
    expect(selectThemeBackgroundUrl(null, "blob:theme")).toBe("blob:theme");
    expect(selectThemeBackgroundUrl(null, null)).toBeNull();
  });
});
