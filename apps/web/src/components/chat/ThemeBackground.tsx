import { THEME_BACKGROUND_FADE_IN, themeBackgroundFadesIn } from "../../themeBackgroundFade";
import { ThemeBackgroundFabric } from "./ThemeBackgroundFabric";
import { ThemeBackgroundLayer } from "./ThemeBackgroundLayer";

// When the background was last taken down, across mounts, as Capy's fabric host remembers it.
let lastHiddenAt: number | null = null;

const attach = (element: HTMLDivElement | null) => {
  if (element === null) return;
  if (themeBackgroundFadesIn(performance.now(), lastHiddenAt)) {
    element.animate([{ opacity: 0 }, { opacity: 1 }], THEME_BACKGROUND_FADE_IN);
  }
  return () => {
    lastHiddenAt = performance.now();
  };
};

/**
 * The image layer and the fabric, drawn as Capy draws them on its new-task page: only while
 * `visible` (the new-thread screen), fading in when shown and gone at once when hidden.
 */
export function ThemeBackground({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div aria-hidden data-theme-background ref={attach}>
      <ThemeBackgroundLayer />
      <ThemeBackgroundFabric />
    </div>
  );
}
