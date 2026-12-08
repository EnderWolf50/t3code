import { useSyncExternalStore, type CSSProperties } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { getThemeBackgroundUrl, subscribeThemeBackgroundUrl } from "../../themeBackground";
import { startDitherCanvas } from "../../themeBackgroundDither";

const PLAIN_IMAGE = "var(--theme-background-image) center / cover no-repeat";

/** Its own component so the renderer restarts only for a new image, not a filter change. */
function DitherCanvas({ url }: { url: string }) {
  return (
    <canvas
      ref={(canvas) => {
        if (canvas === null) return;
        // The plain image shows through until a dithered frame lands, and whenever dithering fails.
        canvas.style.background = PLAIN_IMAGE;
        return startDitherCanvas(canvas, url, (dithered) => {
          canvas.style.background = dithered ? "" : PLAIN_IMAGE;
        });
      }}
    />
  );
}

/**
 * Paints the active theme's background image under the conversation when the user turns the
 * layer on. Its own opaque base hides anything theme CSS painted there.
 */
export function ThemeBackgroundLayer() {
  const url = useSyncExternalStore(subscribeThemeBackgroundUrl, getThemeBackgroundUrl, () => null);
  const settings = useClientSettings((current) => current.themeBackground);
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
          style={{ ...imageStyle, background: PLAIN_IMAGE }}
        />
      )}
      {settings.overlay > 0 ? <div data-theme-background-overlay /> : null}
      {settings.fade > 0 ? <div data-theme-background-fade /> : null}
    </div>
  );
}
