import { describe, expect, it } from "vite-plus/test";

import {
  FABRIC_STATIC_TIME,
  createFrameGate,
  fabricCanvasSize,
  fabricClockStep,
  fabricNoiseScale,
  fabricShapeBias,
  fabricTime,
  parseHexColor,
  resolveFabricInk,
  rgbToHex,
} from "./themeBackgroundFabric";

describe("fabricCanvasSize", () => {
  it.each([
    [
      { width: 1920, height: 1080 },
      { width: 640, height: 360 },
    ],
    [
      { width: 1921, height: 1081 },
      { width: 641, height: 361 },
    ],
    [
      { width: 1000, height: 700 },
      { width: 334, height: 234 },
    ],
    [
      { width: 2, height: 1 },
      { width: 1, height: 1 },
    ],
    [
      { width: 0, height: 0 },
      { width: 0, height: 0 },
    ],
  ])("%j css px is %j cells of Capy's 3 px", (css, cells) => {
    expect(fabricCanvasSize(css, 3)).toEqual(cells);
  });

  it("does not depend on the device pixel ratio", () => {
    // Only CSS pixels go in, so a retina display gets the same canvas as a 1x one.
    expect(fabricCanvasSize({ width: 1280, height: 720 }, 3)).toEqual({ width: 427, height: 240 });
  });

  it("follows the cell size", () => {
    expect(fabricCanvasSize({ width: 1920, height: 1080 }, 1)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(fabricCanvasSize({ width: 1920, height: 1080 }, 4)).toEqual({ width: 480, height: 270 });
    expect(fabricCanvasSize({ width: 1920, height: 1080 }, 7)).toEqual({ width: 275, height: 155 });
  });
});

describe("fabricTime", () => {
  it("starts at Capy's frame 40000 and runs at half speed, in seconds", () => {
    expect(fabricTime(0)).toBe(40);
    expect(fabricTime(2000)).toBeCloseTo(41);
    expect(fabricTime(60_000)).toBeCloseTo(70);
  });

  it("holds the reduced-motion still at the start time", () => {
    expect(FABRIC_STATIC_TIME).toBe(fabricTime(0));
  });
});

describe("fabricClockStep", () => {
  it("advances by the frame time at Capy's speed", () => {
    expect(fabricClockStep(16, 100)).toBe(16);
  });

  it("scales with the speed setting", () => {
    expect(fabricClockStep(16, 250)).toBe(40);
    expect(fabricClockStep(16, 0)).toBe(0);
  });

  it("advances a stalled tab by two 30 fps frames at most, as Capy does", () => {
    expect(fabricClockStep(5000, 100)).toBeCloseTo(66.667, 2);
    expect(fabricClockStep(5000, 200)).toBeCloseTo(133.333, 2);
  });
});

describe("fabric shader parameters", () => {
  it("is Capy's scale 2 at 100%", () => {
    expect(fabricNoiseScale(100)).toBe(2);
    expect(fabricNoiseScale(50)).toBe(1);
    expect(fabricNoiseScale(400)).toBe(8);
  });

  it("leaves Capy's threshold at coverage 50", () => {
    expect(fabricShapeBias(50)).toBe(0);
    expect(fabricShapeBias(100)).toBe(0.5);
    expect(fabricShapeBias(0)).toBe(-0.5);
  });
});

describe("createFrameGate", () => {
  const count = (hz: number, fps: number, seconds = 1) => {
    const gate = createFrameGate(fps);
    let frames = 0;
    for (let tick = 0; tick < hz * seconds; tick++) {
      if (gate.shouldRender((tick * 1000) / hz)) frames++;
    }
    return frames;
  };

  it("renders 30 frames in a second of 60 Hz ticks", () => {
    expect(count(60, 30)).toBe(30);
  });

  it.each([75, 90, 120, 144, 165, 240])("never exceeds 30 fps at %i Hz", (hz) => {
    expect(count(hz, 30, 10)).toBeLessThanOrEqual(30 * 10);
    expect(count(hz, 30, 10)).toBeGreaterThanOrEqual(30 * 10 - 12);
  });

  it("renders every tick when the display is slower than 30 fps", () => {
    expect(count(20, 30)).toBe(20);
  });

  it("survives a timestamp that jitters just short of the interval", () => {
    const gate = createFrameGate(30);
    expect(gate.shouldRender(0)).toBe(true);
    expect(gate.shouldRender(16.6)).toBe(false);
    expect(gate.shouldRender(33.0)).toBe(true);
    expect(gate.shouldRender(49.7)).toBe(false);
    expect(gate.shouldRender(66.6)).toBe(true);
  });

  it("restarts the grid after a long gap and on reset", () => {
    const gate = createFrameGate(30);
    expect(gate.shouldRender(0)).toBe(true);
    expect(gate.shouldRender(5000)).toBe(true);
    expect(gate.shouldRender(5016)).toBe(false);
    expect(gate.shouldRender(5034)).toBe(true);
    gate.reset();
    expect(gate.shouldRender(5040)).toBe(true);
  });
});

describe("rgbToHex", () => {
  it("writes channels as a colour input's #rrggbb", () => {
    expect(rgbToHex([0x77 / 255, 0x8a / 255, 0xbd / 255])).toBe("#778abd");
    expect(rgbToHex([0, 1, 0.5])).toBe("#00ff80");
  });
});

describe("parseHexColor", () => {
  it("reads Capy's default ink", () => {
    const ink = parseHexColor("#778abd");
    expect(ink).not.toBeNull();
    expect(ink?.map((channel) => Math.round(channel * 255))).toEqual([0x77, 0x8a, 0xbd]);
  });

  it("expands a short hex and ignores surrounding space", () => {
    expect(parseHexColor(" #fff ")).toEqual([1, 1, 1]);
    expect(parseHexColor("#f00")).toEqual([1, 0, 0]);
  });

  it.each(["", "778abd", "#12", "#12345", "rgb(1, 2, 3)", "#gggggg"])("rejects %j", (text) => {
    expect(parseHexColor(text)).toBeNull();
  });
});

describe("resolveFabricInk", () => {
  it("falls back to Capy's --shader-ink for the appearance", () => {
    // Capy's stylesheet: :root { --shader-ink: #778abd } and .dark { --shader-ink: #566a9e }.
    expect(resolveFabricInk("", false)).toBe("#778abd");
    expect(resolveFabricInk("", true)).toBe("#566a9e");
    expect(resolveFabricInk("  ", true)).toBe("#566a9e");
  });

  it("takes the theme's or the user's colour in either appearance", () => {
    expect(resolveFabricInk("#c0a060", true)).toBe("#c0a060");
    expect(resolveFabricInk(" #ABC ", false)).toBe("#aabbcc");
  });
});
