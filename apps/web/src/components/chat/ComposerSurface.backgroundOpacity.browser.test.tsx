import { describe, expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { ComposerSurface, composerMainSurfaceClassName } from "./ComposerSurface";

function Conversation({ contextRow }: { contextRow: boolean }) {
  return (
    <div className="relative h-96">
      <div data-workspace-area="conversation" className="relative h-full bg-background">
        <div data-theme-background>
          <div data-theme-background-layer="image" />
        </div>
      </div>
      <div data-chat-composer-overlay="true" className="absolute inset-x-0 bottom-0">
        <ComposerSurface.Shell contextRow={contextRow} data-testid="shell">
          <ComposerSurface.Host data-testid="host">
            <div data-testid="main" className={composerMainSurfaceClassName()}>
              <div className="h-20">Ask anything</div>
            </div>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}

/** The alpha of a computed colour: `oklab(l a b / a)`, `color(srgb r g b / a)` or `rgba(...)`. */
function alphaOf(color: string): number {
  const slash = /\/\s*([\d.]+%?)\s*\)$/.exec(color);
  if (slash?.[1] !== undefined) {
    const v = slash[1];
    return v.endsWith("%") ? Number(v.slice(0, -1)) / 100 : Number(v);
  }
  const rgba = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(color);
  if (rgba?.[1] !== undefined) return Number(rgba[1]);
  return 1;
}

function surface(testId: string): CSSStyleDeclaration {
  return getComputedStyle(document.querySelector(`[data-testid="${testId}"]`)!, "::before");
}

function surfaceAlpha(testId: string): number {
  const before = surface(testId);
  return before.display === "none" ? 0 : alphaOf(before.backgroundColor);
}

/** Sets the setting's root variable as appInit does, and removes it when the test ends. */
function composerOpacityVariable() {
  const root = document.documentElement;
  return {
    set: (value: string) => root.style.setProperty("--theme-background-composer-opacity", value),
    [Symbol.dispose]: () => root.style.removeProperty("--theme-background-composer-opacity"),
  };
}

// The composer's glass is the shell's ::before, or the host's with a context row below it; while
// the background layer is drawn, both take Settings -> Background image -> Composer opacity, as
// Capy's input opacity: a plain see-through surface, color-mix(in srgb, card N%, transparent).
describe("composer opacity over the background layer", () => {
  it.each([false, true])(
    "is not blurred, so the image shows through, with contextRow=%s",
    async (contextRow) => {
      await using _screen = await render(<Conversation contextRow={contextRow} />);
      const before = surface(contextRow ? "host" : "shell");
      expect(before.backdropFilter).toBe("none");
    },
  );

  it.each([false, true])("follows the setting with contextRow=%s", async (contextRow) => {
    await using _screen = await render(<Conversation contextRow={contextRow} />);
    using opacity = composerOpacityVariable();
    const painted = contextRow ? "host" : "shell";
    opacity.set("30%");
    const low = surfaceAlpha(painted);
    opacity.set("90%");
    const high = surfaceAlpha(painted);
    expect(low).toBeCloseTo(0.3, 2);
    expect(high).toBeCloseTo(0.9, 2);
  });
});
