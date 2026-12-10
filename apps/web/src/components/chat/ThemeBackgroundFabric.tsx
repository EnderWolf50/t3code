import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";

import { getThemeBackgroundUrl, subscribeThemeBackgroundUrl } from "../../themeBackground";
import {
  selectThemeBackgroundUrl,
  useCustomBackgroundImage,
} from "../../themeBackgroundCustomImage";
import {
  startFabricCanvas,
  type FabricController,
  type FabricParams,
} from "../../themeBackgroundFabric";
import { useThemeBackgroundSettings } from "../../themeBackgroundSettings";

function FabricCanvas({ params, strength }: { params: FabricParams; strength: number }) {
  const controller = useRef<FabricController | null>(null);
  const latest = useRef(params);
  // Started once per canvas; later parameters reach it as uniforms through `update`.
  const attach = (canvas: HTMLCanvasElement | null) => {
    if (canvas === null) return;
    const started = startFabricCanvas(canvas, latest.current);
    controller.current = started;
    return () => {
      started.dispose();
      if (controller.current === started) controller.current = null;
    };
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pushes new parameters into the WebGL renderer as uniforms; it lives outside React.
  useEffect(() => {
    latest.current = params;
    controller.current?.update(params);
  }, [params]);
  return (
    <canvas
      aria-hidden
      data-theme-background-fabric
      ref={attach}
      style={{ "--theme-background-fabric-strength": strength / 100 } as CSSProperties}
    />
  );
}

/**
 * Capy's animated "fabric", after ThemeBackgroundLayer in the conversation area so it paints over
 * the image, overlay and fade. Without any image it draws Capy's bottom fade over itself.
 */
export function ThemeBackgroundFabric() {
  const settings = useThemeBackgroundSettings();
  const themeUrl = useSyncExternalStore(
    subscribeThemeBackgroundUrl,
    getThemeBackgroundUrl,
    () => null,
  );
  const hasImage =
    selectThemeBackgroundUrl(useCustomBackgroundImage()?.url ?? null, themeUrl) !== null;
  const { fabricSpeed, fabricScale, fabricCellSize, fabricCoverage, fabricInk } = settings;
  const params: FabricParams = {
    speed: fabricSpeed,
    scale: fabricScale,
    cellSize: fabricCellSize,
    coverage: fabricCoverage,
    ink: fabricInk,
  };
  if (!settings.fabric) return null;
  return (
    <>
      <FabricCanvas params={params} strength={settings.fabricStrength} />
      {hasImage ? null : <div aria-hidden data-theme-background-fabric-fade />}
    </>
  );
}
