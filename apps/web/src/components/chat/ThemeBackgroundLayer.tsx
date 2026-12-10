import { useSyncExternalStore, type CSSProperties } from "react";

import { getThemeBackgroundUrl, subscribeThemeBackgroundUrl } from "../../themeBackground";
import {
  selectThemeBackgroundUrl,
  useCustomBackgroundImage,
} from "../../themeBackgroundCustomImage";
import { startDitherCanvas } from "../../themeBackgroundDither";
import { useThemeBackgroundSettings } from "../../themeBackgroundSettings";

// The URL itself, not `--theme-background-image`: that stays the theme's for theme CSS.
const plainImage = (url: string) => `url("${url}") center / cover no-repeat`;

/** Its own component so the renderer restarts only for a new image, not a filter change. */
function DitherCanvas({ url }: { url: string }) {
  return (
    <canvas
      ref={(canvas) => {
        if (canvas === null) return;
        // The plain image shows through until a dithered frame lands, and whenever dithering fails.
        canvas.style.background = plainImage(url);
        return startDitherCanvas(canvas, url, (dithered) => {
          canvas.style.background = dithered ? "" : plainImage(url);
        });
      }}
    />
  );
}

/**
 * Paints the device's own background image, else the active theme's, under the conversation when
 * the user turns the layer on. Its own opaque base hides anything theme CSS painted there.
 */
export function ThemeBackgroundLayer() {
  const themeUrl = useSyncExternalStore(
    subscribeThemeBackgroundUrl,
    getThemeBackgroundUrl,
    () => null,
  );
  const url = selectThemeBackgroundUrl(useCustomBackgroundImage()?.url ?? null, themeUrl);
  const settings = useThemeBackgroundSettings();
  if (settings.layer === "off" || url === null) return null;
  const filters = [
    settings.brightness === 100 ? null : `brightness(${settings.brightness}%)`,
    settings.blur === 0 ? null : `blur(${settings.blur}px)`,
  ].filter((filter) => filter !== null);
  const imageStyle: CSSProperties = {
    // Overscan by the blur radius so the edges do not fade to the base colour.
    inset: `${-2 * settings.blur}px`,
    ...(filters.length > 0 ? { filter: filters.join(" ") } : {}),
  };
  return (
    <div
      aria-hidden
      data-theme-background-layer={settings.layer}
      style={
        {
          "--theme-background-opacity": settings.opacity / 100,
          "--theme-background-overlay": settings.overlay / 100,
          "--theme-background-fade": settings.fade / 100,
        } as CSSProperties
      }
    >
      {settings.layer === "dither" ? (
        <div data-theme-background-image="dither" style={imageStyle}>
          <DitherCanvas key={url} url={url} />
        </div>
      ) : (
        <div
          data-theme-background-image="image"
          style={{ ...imageStyle, background: plainImage(url) }}
        />
      )}
      {settings.overlay > 0 ? <div data-theme-background-overlay /> : null}
      {settings.fade > 0 ? <div data-theme-background-fade /> : null}
    </div>
  );
}
