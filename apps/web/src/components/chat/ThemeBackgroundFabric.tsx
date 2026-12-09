import { startFabricCanvas } from "../../themeBackgroundFabric";
import { useThemeBackgroundSettings } from "../../themeBackgroundSettings";

// Stable, so a re-render does not restart the animation.
const attachFabric = (canvas: HTMLCanvasElement | null) =>
  canvas === null ? undefined : startFabricCanvas(canvas);

/**
 * Capy's animated dither "fabric" over the conversation's background and under its content. It
 * is a direct child of the conversation area, after ThemeBackgroundLayer, so it paints over that
 * layer's image, overlay and fade as well as over the area's own CSS background.
 */
export function ThemeBackgroundFabric() {
  const { fabric } = useThemeBackgroundSettings();
  if (!fabric) return null;
  return <canvas aria-hidden data-theme-background-fabric ref={attachFabric} />;
}
