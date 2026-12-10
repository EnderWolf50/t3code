# Appearance and themes

Customize T3 Code's theme, light/dark appearance, math rendering, motion, and custom CSS. Appearance settings are saved per device or browser.

## Switch themes and appearance

- **Web and desktop**: Open **Settings → Appearance** to choose a theme and light, dark, or system mode. Select the light or dark preview on a theme card to pair different themes with each mode.
  - Open theme picker from anywhere: `Cmd+Option+A` (macOS) or `Ctrl+Alt+A` (Windows/Linux), or **Change theme** in the command palette.
  - Cycle System / Light / Dark: `Cmd+Option+Shift+A` (macOS) or `Ctrl+Alt+Shift+A` (Windows/Linux), or **Change appearance** in the command palette.
- **Mobile**: Open **Settings → Appearance**. Mobile uses its own themes and text/code/terminal preferences and does not follow environment themes.
  - On Android 12+, **Material You** pulls colors from your wallpaper (configurable separately for light and dark), and **Material You Layout** controls Material You shapes and spacing independently of the theme.

To replace the desktop interface with your own build or try live edits, see [Custom frontends on desktop](./custom-frontends.md).

## Composer context

Git-backed projects show branch and worktree controls below the composer before the first message. Turn on **Settings → Appearance → Composer context** (web and desktop) to keep those controls visible after the thread starts.

## Math

Turn on **Settings → Appearance → Render math** (per device) to render LaTeX in agent replies and Markdown previews on web, desktop, and mobile.

- Supports `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, and fenced `math` blocks outside of code.
- Currency like `$5 and $10` stays plain text; use `\$` to escape other literal dollar signs.
- Copying a formula or exporting a table preserves the raw TeX. The composer and sent prompts do not typeset math.

## Motion

Sidebars, the right panel, and the terminal drawer open immediately by default. Adjust **Settings → Appearance → Panel animations** (0–400 ms) to enable transitions, unless OS reduced motion is enabled.

## Custom themes

On web and desktop, choose **Create theme** in **Settings → Appearance** to edit a palette, import a T3 Code or VS Code theme, or export your theme as JSON. An imported VS Code theme also colors code with its syntax colors.

### Custom CSS

Open **Custom CSS** in the theme editor for styling beyond palette colors. Custom CSS is saved with the theme and included in exports.

- Use `.dark` or `:root:not(.dark)` to target one appearance.
- Target `data-slot` and other `data-` attributes (such as `[data-chat-header]` or `[data-slot="button"]`) rather than class names, which change between releases.
- External resource loading (`@import`, `image-set()`, and non-`data:`/`#id` `url()`) is blocked for security. Use a [background image](#background-image) for full-size images.
- **Recovery**: If custom CSS hides something you need, run `t3 theme set t3-chat` on the server or press `Cmd+Option+A` / `Ctrl+Alt+A` to switch themes.

### Ask an agent

An agent running on the same machine as the server in **Full access** mode can restyle T3 Code for you (for example, "give T3 Code a solarized theme"). It publishes an [environment theme](#environment-themes) and switches connected web and desktop clients to it. Ask the agent to switch back to a built-in theme to undo.

## Environment themes

Environment themes come from the server serving your web app or the desktop app's local environment (or local [background service](./background-service.md) when the built-in local environment is off). Hosted `app.t3.codes` and remote connections do not apply them.

Select a published theme in **Settings → Appearance** to track server updates, or **Duplicate** it for an independent editable copy.

Manage the server default from the CLI:

```bash
t3 theme set nightfall   # Set default and switch connected/reconnecting clients once
t3 theme clear           # Remove the default without changing current client themes
t3 theme show            # List the default and all published themes
```

### Publish a theme

Save an exported theme JSON into `~/.t3/userdata/themes/` on the server (or `themes/` under your custom state directory). The filename sets the theme ID (e.g. `nightfall.json` → `t3 theme set nightfall`). Avoid reserved IDs (`system`, `light`, `dark`, or built-in theme IDs).

You can also use a minimal palette format—T3 Code generates the remaining tokens:

```json
{
  "name": "Nightfall",
  "appearance": "dark",
  "canvas": "#1a1b26",
  "accent": "#7aa2f7",
  "colors": {
    "terminalSelection": "#292e42",
    "error": "#f7768e"
  }
}
```

Include an optional `css` string for [custom CSS](#custom-css). Write updates atomically (temp file + rename) so clients never read a partial file.

### Background image

Place a JPEG, PNG, or WebP file (up to 16 MB) next to a published theme file with the same base name (e.g. `nightfall.jpg` beside `nightfall.json`), or ask an agent to set one. Reference it in the theme's CSS:

```css
[data-workspace-area="conversation"] {
  background: var(--theme-background-image) center / cover no-repeat;
}
```

Delete the image file to remove it.

#### Background layer

The app draws the theme's background image (or your own) itself, set under **Settings → Appearance → Background image → Background layer**. It defaults to **Dithered**, with every setting at Capy's default, because this fork imitates Capy's background. As in Capy, which draws it only on its new-task page, it shows only on the new-thread screen, before the first message: it fades in over 600 ms when that screen opens (at once if you left it less than a second ago) and is gone as soon as the conversation starts. Existing conversations keep the app's normal surfaces. Where it is drawn, the layer covers whatever the theme's CSS paints under the conversation, so set it to **Off** to keep the theme's own look. With no image at all it draws nothing. Mobile does not show background images.

- **Dithered** redraws the image with Capy's own dither shader (paper-shaders' ImageDithering, cover-fit, 8×8 ordered dither in 2 px cells, 4 brightness levels, original colors). It samples the full-resolution image once per cell, draws one canvas pixel per CSS pixel, scales up without smoothing, and keeps the plain image underneath. It is redrawn whenever the window or zoom changes. **Dither cell size** (1–12 px, default 2) and **Color steps** (1–8, default 4) tune it.
- **Brightness**, **Blur**, and **Image opacity** adjust the image; **Overlay** covers it with the theme's background color, and **Bottom fade** fades it out toward the composer. As in Capy, the image is drawn at 70% of **Image opacity** in dark appearance and 60% in light.
- **Composer opacity** works like Capy's input opacity, on the new-thread screen only: below 100% the composer is a see-through card, without the glass blur, so the background shows through it. It replaces **Glass opacity** for the composer while the layer is on.

To use your own image instead, choose **Choose image** in the **Your background image** row and pick a JPEG, PNG, or WebP file (up to 16 MB). The layer then draws your image in **Image** and **Dithered** mode, whether or not the current theme has an image, and choosing one while the layer is **Off** switches it to **Image**. **Remove** goes back to the theme's image. The file stays in this frontend's browser storage (IndexedDB) on this device and is never uploaded; open windows of the same frontend switch to it right away. It changes only what the app's layer draws: theme CSS still sees the theme's own image in `--theme-background-image`.

Theme CSS can style the layer through `[data-theme-background-layer]` (its value is `image` or `dither`) and the image inside it through `[data-theme-background-image]`.

These settings are per device. They live in this frontend's browser storage, not in your synced client settings or on a server, so each device and each frontend origin keeps its own values and **Restore defaults** clears them. They survive restarts and frontend reloads, and open windows follow a change right away.

To use this on the official desktop app, load a build of this fork with **View → Use Custom Frontend…**. Run `vp build` in `apps/web`, choose **View → Use Custom Frontend…**, paste the absolute path of `apps/web/dist` (the folder that holds `index.html`) or choose **Browse…**, and choose **Trust and Use**. The official app keeps its own server and desktop shell, and the background settings stay in the frontend, so the official app never drops them. See [Custom frontends on desktop](./custom-frontends.md) for rebuilding after an update and for switching back.

#### Animated dither

**Settings → Appearance → Background image → Animated dither** (web and desktop, per device, on by default, as Capy's dither effect) draws a slow, drifting dithered pattern over the new-thread screen's background, under its content. It works with any **Background layer** setting, including **Off**, and sits above the theme's own background image, the app's image layer, and that layer's overlay and fade.

- The pattern is Capy's: drifting simplex noise as an 8×8 ordered dither in 3 px cells, so it looks the same at any display scaling. It is drawn on a WebGL2 canvas at no more than 30 frames per second; a device without WebGL2 shows nothing.
- It is drawn at 20% opacity in light appearance and 25% in dark appearance (multiply and screen blending), in the theme's ink color, else Capy's: `#778abd` in light appearance and the darker `#566a9e` in dark. As in Capy, a radial mask keeps it to the top and the sides, clear of the composer. Capy centers the pattern on the window; here it is centered on the conversation area, which moves the pattern but not how strong it looks. When there is no background image at all, Capy's bottom fade is drawn over it.
- While it is on, these rows tune it; each has a reset button, and the defaults are Capy's values:
  - **Dither speed** (0–400%, default 100%): how fast it drifts. 0% holds a still frame.
  - **Pattern size** (25–400%, default 100%): the size of the drifting shapes.
  - **Dither dot size** (1–12 px, default 3 px): the edge of each dot.
  - **Coverage** (0–100%, default 50%): how much of the area the pattern fills.
  - **Dither strength** (0–400%, default 100%): its opacity relative to Capy's 20% or 25%, up to fully opaque.
  - **Dither color**: your own color. Until you pick one it uses the theme's ink; reset goes back to it.
- It stops while the window is hidden or scrolled out of view, and shows one still frame when your system asks to reduce motion.
- Theme CSS can recolor it (unless you picked a **Dither color**) by setting `--theme-background-fabric-ink` to any CSS color, for example `:root { --theme-background-fabric-ink: #c0a060; }`. It can also restyle the canvas through `[data-theme-background-fabric]`.
