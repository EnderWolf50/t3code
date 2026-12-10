import { describe, expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { ComposerSurface } from "./ComposerSurface";
import { ThemeBackground } from "./ThemeBackground";

// As Capy's /new page: the background (image layer and fabric) is drawn only on the new-thread
// screen, and leaves at once when the conversation starts.
function Conversation({ newThread }: { newThread: boolean }) {
  return (
    <div className="relative h-96">
      <div data-workspace-area="conversation" className="relative h-full bg-background">
        <ThemeBackground visible={newThread} />
      </div>
      <div data-chat-composer-overlay="true" className="absolute inset-x-0 bottom-0">
        <ComposerSurface.Shell data-testid="shell">
          <ComposerSurface.Host>
            <div className="h-20">Ask anything</div>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}

const drawn = () => document.querySelector("[data-theme-background]");
const composerBlur = () =>
  getComputedStyle(document.querySelector('[data-testid="shell"]')!, "::before").backdropFilter;

describe("theme background visibility", () => {
  it("draws the background and Capy's input surface on the new-thread screen", async () => {
    await using _screen = await render(<Conversation newThread />);
    expect(drawn()).not.toBeNull();
    expect(drawn()?.querySelector("[data-theme-background-fabric]")).not.toBeNull();
    expect(composerBlur()).toBe("none");
  });

  it("draws nothing in a conversation, where the composer keeps its glass", async () => {
    await using _screen = await render(<Conversation newThread={false} />);
    expect(drawn()).toBeNull();
    expect(composerBlur()).not.toBe("none");
  });

  it("leaves at once when the conversation starts", async () => {
    await using screen = await render(<Conversation newThread />);
    expect(drawn()).not.toBeNull();
    await screen.rerender(<Conversation newThread={false} />);
    expect(drawn()).toBeNull();
  });
});
