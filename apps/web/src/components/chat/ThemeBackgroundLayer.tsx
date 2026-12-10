import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";

import { getThemeBackgroundUrl, subscribeThemeBackgroundUrl } from "../../themeBackground";
import {
  selectThemeBackgroundUrl,
  useCustomBackgroundImage,
} from "../../themeBackgroundCustomImage";
import {
  startDitherCanvas,
  type DitherController,
  type DitherParams,
} from "../../themeBackgroundDither";
import { useThemeBackgroundSettings } from "../../themeBackgroundSettings";

// The URL itself, not `--theme-background-image`: that stays the theme's for theme CSS.
const plainImage = (url: string) => `url("${url}") center / cover no-repeat`;

/**
 * Its own component, keyed by the image, so the renderer restarts only for a new image; a filter
 * change does not reach it and a dither parameter only redraws.
 */
function DitherCanvas({ url, params }: { url: string; params: DitherParams }) {
  const controller = useRef<DitherController | null>(null);
  const latest = useRef(params);
  const attach = (canvas: HTMLCanvasElement | null) => {
    if (canvas === null) return;
    const started = startDitherCanvas(canvas, url, latest.current);
    controller.current = started;
    return () => {
      started.dispose();
      if (controller.current === started) controller.current = null;
    };
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pushes new parameters into the WebGL renderer, which lives outside React.
  useEffect(() => {
    latest.current = params;
    controller.current?.update(params);
  }, [params]);
  return <canvas ref={attach} />;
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
  const { ditherCellSize, ditherColorSteps } = settings;
  const ditherParams: DitherParams = { cellSize: ditherCellSize, colorSteps: ditherColorSteps };
  if (settings.layer === "off" || url === null) return null;
  const filters = [
    settings.brightness === 100 ? null : `brightness(${settings.brightness}%)`,
    settings.blur === 0 ? null : `blur(${settings.blur}px)`,
  ].filter((filter) => filter !== null);
  // As Capy: the filter on the image box itself, so a blur also softens its edges.
  const imageStyle: CSSProperties = {
    background: plainImage(url),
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
        // Capy draws the plain image under the dithered canvas: it shows until the first dithered
        // frame, wherever the image is transparent, and if dithering fails.
        <div data-theme-background-image="dither" style={imageStyle}>
          <DitherCanvas key={url} url={url} params={ditherParams} />
        </div>
      ) : (
        <div data-theme-background-image="image" style={imageStyle} />
      )}
      {settings.overlay > 0 ? <div data-theme-background-overlay /> : null}
      {settings.fade > 0 ? <div data-theme-background-fade /> : null}
    </div>
  );
}
