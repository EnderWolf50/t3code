import { describe, expect, it } from "vite-plus/test";

import { themeBackgroundFadesIn } from "./themeBackgroundFade";

// Capy's fabric host fades in (opacity 0 to 1, 600 ms) when it attaches for the first time, or
// when the last detach was at least Gxt = 1000 ms ago; a quick return shows it at once.
describe("themeBackgroundFadesIn", () => {
  it("fades in the first time", () => {
    expect(themeBackgroundFadesIn(5_000, null)).toBe(true);
  });

  it("shows at once when it was hidden less than a second ago", () => {
    expect(themeBackgroundFadesIn(5_000, 4_200)).toBe(false);
    expect(themeBackgroundFadesIn(5_000, 4_001)).toBe(false);
  });

  it("fades in again once it has been hidden for a second", () => {
    expect(themeBackgroundFadesIn(5_000, 4_000)).toBe(true);
    expect(themeBackgroundFadesIn(5_000, 1_000)).toBe(true);
  });
});
