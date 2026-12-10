import { ImageIcon, XIcon } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { msg, useGT, useMessages, type Msg } from "gt-react";

import { getThemeBackgroundUrl, subscribeThemeBackgroundUrl } from "../../themeBackground";
import { readThemeFabricInk } from "../../themeBackgroundFabric";
import {
  CUSTOM_BACKGROUND_IMAGE_TYPES,
  clearCustomBackgroundImage,
  setCustomBackgroundImage,
  useCustomBackgroundImage,
  type SetCustomBackgroundImageResult,
} from "../../themeBackgroundCustomImage";
import {
  DEFAULT_THEME_BACKGROUND_SETTINGS,
  DITHER_CELL_SIZE_RANGE,
  DITHER_COLOR_STEPS_RANGE,
  FABRIC_CELL_SIZE_RANGE,
  FABRIC_COVERAGE_RANGE,
  FABRIC_SCALE_RANGE,
  FABRIC_SPEED_RANGE,
  FABRIC_STRENGTH_RANGE,
  getThemeBackgroundSettings,
  MAX_THEME_BACKGROUND_BLUR,
  MAX_THEME_BACKGROUND_BRIGHTNESS,
  updateThemeBackgroundSettings,
  useThemeBackgroundSettings,
  type ThemeBackgroundLayer,
  type ThemeBackgroundSettings,
} from "../../themeBackgroundSettings";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const LAYER_LABELS: Record<ThemeBackgroundLayer, string | Msg> = {
  off: msg({ context: "background layer" })`Off`,
  image: msg({ context: "background layer" })`Image`,
  dither: msg({ context: "background layer" })`Dithered`,
};

type SliderKey = {
  [K in keyof ThemeBackgroundSettings]: ThemeBackgroundSettings[K] extends number ? K : never;
}[keyof ThemeBackgroundSettings];

function SliderRow({
  id,
  title,
  description,
  resetLabel,
  min = 0,
  max,
  unit,
  value,
  onChange,
}: {
  id: SliderKey;
  title: string;
  description: string;
  resetLabel: string;
  min?: number;
  max: number;
  unit: string;
  value: number;
  onChange: (key: SliderKey, value: number) => void;
}) {
  const fallback = DEFAULT_THEME_BACKGROUND_SETTINGS[id];
  const ratio = (value - min) / (max - min);
  const inputId = `theme-background-${id}`;
  return (
    <SettingsRow
      title={title}
      description={description}
      resetAction={
        value !== fallback ? (
          <SettingResetButton ariaLabel={resetLabel} onClick={() => onChange(id, fallback)} />
        ) : null
      }
      control={
        <div className="flex w-full items-center gap-3 sm:w-52">
          <output
            className="min-w-14 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
            htmlFor={inputId}
          >
            {value}
            {unit}
          </output>
          <input
            aria-label={title}
            className="settings-slider min-w-0 flex-1"
            id={inputId}
            max={max}
            min={min}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              if (Number.isInteger(next) && next >= min && next <= max) onChange(id, next);
            }}
            step={1}
            style={
              {
                "--settings-slider-progress": `${ratio * 100}%`,
                "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
              } as CSSProperties
            }
            type="range"
            value={value}
          />
        </div>
      }
    />
  );
}

/** The fabric's colour: the user's own, else the theme's ink, which the picker starts from. */
function FabricInkRow({
  ink,
  onChange,
}: {
  ink: string | null;
  onChange: (ink: string | null) => void;
}) {
  const gt = useGT();
  const shown = ink ?? readThemeFabricInk(document.documentElement);
  return (
    <SettingsRow
      title={gt`Dither color`}
      description={
        ink === null
          ? gt`The theme's ink color. Pick a color to use your own.`
          : gt`Your own color, used instead of the theme's.`
      }
      resetAction={
        ink !== null ? (
          <SettingResetButton
            ariaLabel={gt`Reset animated dither color to the theme's`}
            onClick={() => onChange(null)}
          />
        ) : null
      }
      control={
        <div className="flex items-center gap-3">
          <output className="min-w-20 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium text-foreground">
            {shown}
          </output>
          <input
            aria-label={gt`Dither color`}
            className="h-7 w-10 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
            onChange={(event) => onChange(event.currentTarget.value)}
            type="color"
            value={shown}
          />
        </div>
      }
    />
  );
}

type ImageProblem = Exclude<SetCustomBackgroundImageResult, { ok: true }>["reason"];

/** Chooses or removes this device's own background image, which replaces the theme's. */
function CustomImageRow({ hasThemeImage }: { hasThemeImage: boolean }) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const custom = useCustomBackgroundImage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<ImageProblem | null>(null);
  const [saving, setSaving] = useState(false);

  const problemText = (reason: ImageProblem) => {
    switch (reason) {
      case "type":
        return gt`Choose a JPEG, PNG, or WebP image.`;
      case "size":
        return gt`The image is larger than 16 MB.`;
      case "empty":
        return gt`The file is empty.`;
      case "storage":
        return gt`Could not save the image on this device.`;
    }
  };

  const choose = async (file: File) => {
    setSaving(true);
    const result = await setCustomBackgroundImage(file);
    setSaving(false);
    if (!result.ok) {
      setProblem(result.reason);
      return;
    }
    setProblem(null);
    // Make the choice visible right away.
    if (getThemeBackgroundSettings().layer === "off")
      updateThemeBackgroundSettings({ layer: "image" });
  };

  return (
    <SettingsRow
      {...searchableSetting("theme-background-custom-image")}
      description={
        custom !== null
          ? gt`Replaces the theme's image on this device. It stays in this browser and is never uploaded.`
          : hasThemeImage
            ? gt`Use your own JPEG, PNG, or WebP image (up to 16 MB) instead of the theme's, on this device only.`
            : gt`The current theme has no image. Choose a JPEG, PNG, or WebP image (up to 16 MB) to use on this device only.`
      }
      status={
        problem !== null ? (
          <span className="block text-destructive" role="alert">
            {problemText(problem)}
          </span>
        ) : custom !== null ? (
          <span className="block break-all">{custom.name}</span>
        ) : null
      }
      control={
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            accept={CUSTOM_BACKGROUND_IMAGE_TYPES.join(",")}
            aria-label={gt`Background image file`}
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              // Lets the same file be chosen again after it is removed.
              event.currentTarget.value = "";
              if (file !== undefined) void choose(file);
            }}
            tabIndex={-1}
            type="file"
          />
          <Button
            disabled={saving}
            size="sm"
            variant="outline"
            onClick={() => inputRef.current?.click()}
          >
            <ImageIcon />
            {custom !== null ? gt`Change image` : gt`Choose image`}
          </Button>
          {custom !== null ? (
            <Button
              aria-label={gt`Remove your background image`}
              disabled={saving}
              size="sm"
              variant="outline"
              onClick={() => {
                setProblem(null);
                void clearCustomBackgroundImage();
              }}
            >
              <XIcon />
              {gt`Remove`}
            </Button>
          ) : null}
        </div>
      }
    />
  );
}

/** The app's own background image layer; see ThemeBackgroundLayer. */
export function BackgroundSection() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const hasThemeImage =
    useSyncExternalStore(subscribeThemeBackgroundUrl, getThemeBackgroundUrl, () => null) !== null;
  const hasCustomImage = useCustomBackgroundImage() !== null;
  const hasImage = hasThemeImage || hasCustomImage;
  const background = useThemeBackgroundSettings();
  const update = updateThemeBackgroundSettings;
  const onSliderChange = (key: SliderKey, value: number) => update({ [key]: value });

  return (
    <SettingsSection id="appearance-background" title={gt`Background image`}>
      <SettingsRow
        {...searchableSetting("theme-background")}
        description={
          hasImage
            ? gt`Draw the background image on the new-thread screen, as Capy does, optionally dithered. Off leaves it to the theme's CSS.`
            : gt`Draw a background image on the new-thread screen, as Capy does. Choose your own image below; the current theme has none.`
        }
        resetAction={
          background.layer !== DEFAULT_THEME_BACKGROUND_SETTINGS.layer ? (
            <SettingResetButton
              ariaLabel={gt`Reset background layer to default`}
              onClick={() => update({ layer: DEFAULT_THEME_BACKGROUND_SETTINGS.layer })}
            />
          ) : null
        }
        control={
          <div className="w-full sm:w-40">
            <Select
              value={background.layer}
              onValueChange={(value) => {
                if (value === "off" || value === "image" || value === "dither")
                  update({ layer: value });
              }}
            >
              <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Background layer`}>
                <SelectValue>{m(LAYER_LABELS[background.layer])}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="off">{m(LAYER_LABELS.off)}</SelectItem>
                <SelectItem value="image">{m(LAYER_LABELS.image)}</SelectItem>
                <SelectItem value="dither">{gt`Dithered (default)`}</SelectItem>
              </SelectPopup>
            </Select>
          </div>
        }
      />
      <CustomImageRow hasThemeImage={hasThemeImage} />
      {background.layer === "off" ? null : (
        <>
          <SliderRow
            id="brightness"
            title={gt`Brightness`}
            description={gt`Darken or brighten the image.`}
            resetLabel={gt`Reset background brightness to default`}
            max={MAX_THEME_BACKGROUND_BRIGHTNESS}
            unit="%"
            value={background.brightness}
            onChange={onSliderChange}
          />
          <SliderRow
            id="blur"
            title={gt`Blur`}
            description={gt`Soften the image.`}
            resetLabel={gt`Reset background blur to default`}
            max={MAX_THEME_BACKGROUND_BLUR}
            unit="px"
            value={background.blur}
            onChange={onSliderChange}
          />
          <SliderRow
            id="opacity"
            title={gt`Image opacity`}
            description={gt`How strongly the image shows through the theme's background color.`}
            resetLabel={gt`Reset background image opacity to default`}
            max={100}
            unit="%"
            value={background.opacity}
            onChange={onSliderChange}
          />
          <SliderRow
            id="overlay"
            title={gt`Overlay`}
            description={gt`Cover the image with the theme's background color to keep text readable.`}
            resetLabel={gt`Reset background overlay to default`}
            max={100}
            unit="%"
            value={background.overlay}
            onChange={onSliderChange}
          />
          <SliderRow
            id="fade"
            title={gt`Bottom fade`}
            description={gt`Fade the image into the background color toward the composer.`}
            resetLabel={gt`Reset background fade to default`}
            max={100}
            unit="%"
            value={background.fade}
            onChange={onSliderChange}
          />
          {background.layer === "dither" ? (
            <>
              <SliderRow
                id="ditherCellSize"
                title={gt`Dither cell size`}
                description={gt`Edge of each dithered cell. Capy uses 2 px.`}
                resetLabel={gt`Reset dither cell size to default`}
                min={DITHER_CELL_SIZE_RANGE.min}
                max={DITHER_CELL_SIZE_RANGE.max}
                unit="px"
                value={background.ditherCellSize}
                onChange={onSliderChange}
              />
              <SliderRow
                id="ditherColorSteps"
                title={gt`Color steps`}
                description={gt`Brightness levels per color in the dithered image. Capy uses 4.`}
                resetLabel={gt`Reset dither color steps to default`}
                min={DITHER_COLOR_STEPS_RANGE.min}
                max={DITHER_COLOR_STEPS_RANGE.max}
                unit=""
                value={background.ditherColorSteps}
                onChange={onSliderChange}
              />
            </>
          ) : null}
          <SliderRow
            id="composerOpacity"
            title={gt`Composer opacity`}
            description={gt`How solid the composer is over the image, as Capy's input opacity: below 100% the image shows through it, unblurred. Replaces glass opacity for the composer while the layer is on.`}
            resetLabel={gt`Reset composer opacity to default`}
            max={100}
            unit="%"
            value={background.composerOpacity}
            onChange={onSliderChange}
          />
        </>
      )}
      <SettingsRow
        {...searchableSetting("theme-background-fabric")}
        description={gt`Animate a slow, dithered pattern over the new-thread screen's background, in a color a theme can set. It pauses while the window is hidden, and holds a still frame when your system asks to reduce motion.`}
        resetAction={
          background.fabric !== DEFAULT_THEME_BACKGROUND_SETTINGS.fabric ? (
            <SettingResetButton
              ariaLabel={gt`Reset animated dither to default`}
              onClick={() => update({ fabric: DEFAULT_THEME_BACKGROUND_SETTINGS.fabric })}
            />
          ) : null
        }
        control={
          <Switch
            checked={background.fabric}
            onCheckedChange={(checked) => update({ fabric: Boolean(checked) })}
            aria-label={gt`Animated dither`}
          />
        }
      />
      {background.fabric ? (
        <>
          <SliderRow
            id="fabricSpeed"
            title={gt`Dither speed`}
            description={gt`How fast the pattern drifts; 100% is Capy's, 0% holds it still.`}
            resetLabel={gt`Reset animated dither speed to default`}
            min={FABRIC_SPEED_RANGE.min}
            max={FABRIC_SPEED_RANGE.max}
            unit="%"
            value={background.fabricSpeed}
            onChange={onSliderChange}
          />
          <SliderRow
            id="fabricScale"
            title={gt`Pattern size`}
            description={gt`Size of the drifting shapes; lower is busier, higher is broader.`}
            resetLabel={gt`Reset animated dither pattern size to default`}
            min={FABRIC_SCALE_RANGE.min}
            max={FABRIC_SCALE_RANGE.max}
            unit="%"
            value={background.fabricScale}
            onChange={onSliderChange}
          />
          <SliderRow
            id="fabricCellSize"
            title={gt`Dither dot size`}
            description={gt`Edge of each dot of the pattern. Capy uses 3 px.`}
            resetLabel={gt`Reset animated dither dot size to default`}
            min={FABRIC_CELL_SIZE_RANGE.min}
            max={FABRIC_CELL_SIZE_RANGE.max}
            unit="px"
            value={background.fabricCellSize}
            onChange={onSliderChange}
          />
          <SliderRow
            id="fabricCoverage"
            title={gt`Coverage`}
            description={gt`How much of the area the pattern fills; 50% is Capy's.`}
            resetLabel={gt`Reset animated dither coverage to default`}
            min={FABRIC_COVERAGE_RANGE.min}
            max={FABRIC_COVERAGE_RANGE.max}
            unit="%"
            value={background.fabricCoverage}
            onChange={onSliderChange}
          />
          <SliderRow
            id="fabricStrength"
            title={gt`Dither strength`}
            description={gt`How strongly the pattern shows; 100% is Capy's.`}
            resetLabel={gt`Reset animated dither strength to default`}
            min={FABRIC_STRENGTH_RANGE.min}
            max={FABRIC_STRENGTH_RANGE.max}
            unit="%"
            value={background.fabricStrength}
            onChange={onSliderChange}
          />
          <FabricInkRow ink={background.fabricInk} onChange={(ink) => update({ fabricInk: ink })} />
        </>
      ) : null}
    </SettingsSection>
  );
}
