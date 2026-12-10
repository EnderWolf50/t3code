/** Capy's fabric host keeps a detach this recent from fading in again (its `Gxt`). */
const QUICK_RETURN_MS = 1000;
/** Capy's fade-in: opacity 0 to 1 over 600 ms on its `VI` curve. */
export const THEME_BACKGROUND_FADE_IN: KeyframeAnimationOptions = {
  duration: 600,
  easing: "cubic-bezier(0.32, 0.72, 0, 1)",
};

/** Whether the background fades in when shown at `now`, given when it was last hidden. */
export function themeBackgroundFadesIn(now: number, lastHiddenAt: number | null): boolean {
  return lastHiddenAt === null || now - lastHiddenAt >= QUICK_RETURN_MS;
}
