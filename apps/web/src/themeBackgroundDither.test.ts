import { describe, expect, it } from "vite-plus/test";

import { coverTextureSize } from "./themeBackgroundDither";

describe("coverTextureSize", () => {
  it.each([
    {
      case: "shrinks a huge image to what cover fit shows on the canvas",
      image: { width: 8192, height: 8192 },
      canvas: { width: 1920, height: 1080 },
      expected: { width: 1920, height: 1920 },
    },
    {
      case: "never upscales a small image",
      image: { width: 800, height: 600 },
      canvas: { width: 2560, height: 1440 },
      expected: { width: 800, height: 600 },
    },
    {
      case: "holds the hard cap when cover fit would need more",
      image: { width: 4000, height: 16000 },
      canvas: { width: 3840, height: 2160 },
      expected: { width: 1024, height: 4096 },
    },
  ])("$case", ({ image, canvas, expected }) => {
    expect(coverTextureSize(image, canvas, 4096)).toEqual(expected);
  });
});
