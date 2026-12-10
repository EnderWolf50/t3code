import { describe, expect, it } from "vite-plus/test";

import { ditherCanvasSize, ditherTextureSize } from "./themeBackgroundDither";

describe("ditherTextureSize", () => {
  it("keeps the image's own size, as Capy uploads the decoded image as is", () => {
    // Not shrunk to the canvas: Capy samples the full image once per cell without mipmaps.
    expect(ditherTextureSize({ width: 6000, height: 4000 }, 16384)).toEqual({
      width: 6000,
      height: 4000,
    });
    expect(ditherTextureSize({ width: 300, height: 200 }, 16384)).toEqual({
      width: 300,
      height: 200,
    });
  });

  it("shrinks only an image the GPU cannot hold, keeping its aspect ratio", () => {
    expect(ditherTextureSize({ width: 20000, height: 10000 }, 16384)).toEqual({
      width: 16384,
      height: 8192,
    });
    expect(ditherTextureSize({ width: 3000, height: 9000 }, 4096)).toEqual({
      width: 1365,
      height: 4096,
    });
  });
});

describe("ditherCanvasSize", () => {
  it("is one canvas pixel per CSS pixel, as Capy's maxPixelCount of the CSS area", () => {
    // 1920x1200 at 125% scaling is a 1536x960 CSS window: 1536x960 canvas pixels, not 1920x1200.
    expect(ditherCanvasSize({ width: 1536, height: 960 })).toEqual({ width: 1536, height: 960 });
  });

  it("rounds a fractional CSS box", () => {
    expect(ditherCanvasSize({ width: 1200.6, height: 800.4 })).toEqual({
      width: 1201,
      height: 800,
    });
  });
});
