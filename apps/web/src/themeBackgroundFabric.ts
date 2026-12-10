import { FULLSCREEN_VERTEX_SHADER, linkProgram } from "./themeBackgroundShader";

/** The animation never redraws more often than this. */
const FABRIC_FRAMES_PER_SECOND = 30;
/** The shader's clock when the animation starts, as Capy's frame 40000 at its speed. */
const FABRIC_START_FRAME = 40_000;
const FABRIC_SPEED = 0.5;
/** The one frame drawn, and held, while the user prefers reduced motion. */
export const FABRIC_STATIC_TIME = 40;
/** Custom property a theme sets to recolor the pattern. */
const FABRIC_INK_VARIABLE = "--theme-background-fabric-ink";
/** Capy's `--shader-ink`: `#778abd` in light appearance and the darker `#566a9e` in dark. */
const FABRIC_DEFAULT_INK = { light: "#778abd", dark: "#566a9e" } as const;

/** A longer gap between two frames (a stalled tab) advances the clock by two frames only, as Capy. */
const MAX_CLOCK_STEP_MS = 2000 / FABRIC_FRAMES_PER_SECOND;

type Size = { readonly width: number; readonly height: number };
type Rgb = readonly [number, number, number];

/** What the settings tune; see ThemeBackgroundSettings for each field's meaning. */
export type FabricParams = {
  readonly speed: number;
  readonly scale: number;
  readonly cellSize: number;
  readonly coverage: number;
  readonly ink: string | null;
};

/** One canvas pixel per cell: the canvas covers `css` with cells of `cellSize` CSS px. */
export function fabricCanvasSize(css: Size, cellSize: number): Size {
  return {
    width: Math.ceil(css.width / cellSize),
    height: Math.ceil(css.height / cellSize),
  };
}

/**
 * The shader's `u_time` in its own units for `elapsedMs` of animation at Capy's speed since it
 * started.
 */
export function fabricTime(elapsedMs: number): number {
  return (FABRIC_START_FRAME + elapsedMs * FABRIC_SPEED) * 0.001;
}

/** How far `fabricTime`'s clock moves for `deltaMs` between two frames at `speed` percent. */
export function fabricClockStep(deltaMs: number, speed: number): number {
  return (Math.min(deltaMs, MAX_CLOCK_STEP_MS) * speed) / 100;
}

/** Capy's `u_scale` (2) at 100%: the noise is sampled at CSS px / this. */
export function fabricNoiseScale(scale: number): number {
  return (2 * scale) / 100;
}

/** Added to the noise before Capy's threshold; 0 at coverage 50. */
export function fabricShapeBias(coverage: number): number {
  return (coverage - 50) / 100;
}

/** `#rrggbb` for 0..1 channels, as a colour input takes it. */
export function rgbToHex(rgb: Rgb): string {
  return `#${rgb
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * Admits at most `framesPerSecond` frames per second out of a faster `requestAnimationFrame`
 * clock. Frames are due on a fixed grid, so 60 Hz timestamps give an even 30 fps rather than the
 * 20 fps a strict "elapsed >= interval" check lands on when a timestamp jitters just short.
 */
export function createFrameGate(framesPerSecond: number, slackMs = 1) {
  const intervalMs = 1000 / framesPerSecond;
  let due = Number.NEGATIVE_INFINITY;
  return {
    shouldRender(now: number): boolean {
      if (now < due - slackMs) return false;
      // Resynchronize after a long gap instead of rendering a burst to catch up.
      due = now - due > intervalMs ? now + intervalMs : due + intervalMs;
      return true;
    },
    reset(): void {
      due = Number.NEGATIVE_INFINITY;
    },
  };
}

/** A `#rgb` or `#rrggbb` colour as 0..1 channels, or null for any other text. */
export function parseHexColor(value: string): Rgb | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1];
  if (hex === undefined) return null;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

const DEFAULT_INK = {
  light: parseHexColor(FABRIC_DEFAULT_INK.light) as Rgb,
  dark: parseHexColor(FABRIC_DEFAULT_INK.dark) as Rgb,
};

let colorProbe: CanvasRenderingContext2D | null | undefined;

/** Any other CSS colour (rgb(), hsl(), oklch(), a name) resolved through a 2D canvas. */
function parseCssColor(value: string): Rgb | null {
  if (colorProbe === undefined) {
    colorProbe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  }
  const probe = colorProbe;
  if (probe === null) return null;
  // An invalid colour leaves fillStyle as it was, so two different starting points tell it apart.
  probe.fillStyle = "#000000";
  probe.fillStyle = value;
  const fromBlack = probe.fillStyle;
  probe.fillStyle = "#ffffff";
  probe.fillStyle = value;
  if (fromBlack !== probe.fillStyle) return null;
  probe.clearRect(0, 0, 1, 1);
  probe.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = probe.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function parseInk(value: string, dark: boolean): Rgb {
  const fallback = dark ? DEFAULT_INK.dark : DEFAULT_INK.light;
  const text = value.trim();
  if (text === "") return fallback;
  return parseHexColor(text) ?? parseCssColor(text) ?? fallback;
}

/** `value` (a CSS colour, or empty for none) as `#rrggbb`; Capy's ink for the appearance if unset. */
export function resolveFabricInk(value: string, dark: boolean): string {
  return rgbToHex(parseInk(value, dark));
}

const isDarkAppearance = () => document.documentElement.classList.contains("dark");

/** The theme's fabric ink as `element` sees it, as `#rrggbb`; Capy's default when unset. */
export function readThemeFabricInk(element: Element): string {
  return resolveFabricInk(
    getComputedStyle(element).getPropertyValue(FABRIC_INK_VARIABLE),
    isDarkAppearance(),
  );
}

// Capy's fabric (paper-shaders Dithering, simplex, 8x8): two octaves of drifting simplex noise
// against an 8x8 Bayer matrix per cell, as premultiplied ink. At the defaults u_scale is Capy's 2
// and u_bias 0, which makes it Capy's shader exactly.
const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_ink;
uniform float u_cell;
uniform float u_scale;
uniform float u_bias;
out vec4 fragColor;
const float BAYER[64] = float[64](
  0., 32., 8., 40., 2., 34., 10., 42.,
  48., 16., 56., 24., 50., 18., 58., 26.,
  12., 44., 4., 36., 14., 46., 6., 38.,
  60., 28., 52., 20., 62., 30., 54., 22.,
  3., 35., 11., 43., 1., 33., 9., 41.,
  51., 19., 59., 27., 49., 17., 57., 25.,
  15., 47., 7., 39., 13., 45., 5., 37.,
  63., 31., 55., 23., 61., 29., 53., 21.
);
float bayer8(ivec2 p) { return BAYER[p.y * 8 + p.x]; }
vec3 permute(vec3 x){return mod(((x*34.0)+1.0)*x,289.0);}
float snoise(vec2 v){const vec4 C=vec4(0.211324865405187,0.366025403784439,-0.577350269189626,0.024390243902439);
vec2 i=floor(v+dot(v,C.yy));vec2 x0=v-i+dot(i,C.xx);vec2 i1;i1=(x0.x>x0.y)?vec2(1.0,0.0):vec2(0.0,1.0);
vec4 x12=x0.xyxy+C.xxzz;x12.xy-=i1;i=mod(i,289.0);
vec3 p=permute(permute(i.y+vec3(0.0,i1.y,1.0))+i.x+vec3(0.0,i1.x,1.0));
vec3 m=max(0.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.0);m=m*m;m=m*m;
vec3 x=2.0*fract(p*C.www)-1.0;vec3 h=abs(x)-0.5;vec3 ox=floor(x+0.5);vec3 a0=x-ox;
m*=1.79284291400159-0.85373472095314*(a0*a0+h*h);vec3 g;g.x=a0.x*x0.x+h.x*x0.y;g.yz=a0.yz*x12.xz+h.yz*x12.yw;
return 130.0*dot(m,g);}
void main() {
  vec2 c = gl_FragCoord.xy - .5 * u_res;
  vec2 css = (floor(c) + .5) * u_cell;
  vec2 uv = (css / u_scale + .5) * .001;
  float t = 0.5 * u_time;
  float n = .5 * snoise(uv - vec2(0., .3 * t)) + .5 * snoise(2. * uv + vec2(0., .32 * t));
  float shape = smoothstep(.3, .9, .5 + .5 * n + u_bias);
  float res = step(.5, shape + bayer8(ivec2(fract(c / 8.) * 8.)) / 64. - .5);
  fragColor = vec4(u_ink * res, res);
}`;

type FabricProgram = {
  readonly program: WebGLProgram;
  readonly resolution: WebGLUniformLocation | null;
  readonly time: WebGLUniformLocation | null;
  readonly ink: WebGLUniformLocation | null;
  readonly cell: WebGLUniformLocation | null;
  readonly scale: WebGLUniformLocation | null;
  readonly bias: WebGLUniformLocation | null;
};

function createProgram(gl: WebGL2RenderingContext): FabricProgram | null {
  const program = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, FRAGMENT_SHADER);
  if (program === null) return null;
  return {
    program,
    resolution: gl.getUniformLocation(program, "u_res"),
    time: gl.getUniformLocation(program, "u_time"),
    ink: gl.getUniformLocation(program, "u_ink"),
    cell: gl.getUniformLocation(program, "u_cell"),
    scale: gl.getUniformLocation(program, "u_scale"),
    bias: gl.getUniformLocation(program, "u_bias"),
  };
}

export type FabricController = {
  /** Applies new parameters as uniforms; a new cell size resizes the canvas. */
  readonly update: (params: FabricParams) => void;
  readonly dispose: () => void;
};

/**
 * Animates the fabric into `canvas`, one pixel per cell, so the caller stretches it with
 * `image-rendering: pixelated`. At most 30 fps; stopped while hidden, off screen, at speed 0 or
 * under reduced motion (one still frame). Without WebGL2 it draws nothing.
 */
export function startFabricCanvas(
  canvas: HTMLCanvasElement,
  initial: FabricParams,
): FabricController {
  // Capy's context attributes (paper-shaders' defaults for its background).
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  if (gl === null) return { update: () => {}, dispose: () => {} };

  let disposed = false;
  let params = initial;
  let fabric: FabricProgram | null = createProgram(gl);
  let ink: Rgb = DEFAULT_INK.light;
  let inkKey: string | null = null;
  let inkReadAt = Number.NEGATIVE_INFINITY;
  let css: Size = { width: 0, height: 0 };
  let cells: Size = { width: 0, height: 0 };
  let sized = false;
  let elapsedMs = 0;
  let lastNow: number | null = null;
  let frame = 0;
  let intersecting = true;
  const gate = createFrameGate(FABRIC_FRAMES_PER_SECOND);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // The user's colour wins; otherwise the theme's custom property, else Capy's ink for the
  // appearance; read again when either may change.
  const readInk = () => {
    const text = params.ink ?? getComputedStyle(canvas).getPropertyValue(FABRIC_INK_VARIABLE);
    const dark = isDarkAppearance();
    const key = `${dark}|${text}`;
    if (key === inkKey) return false;
    inkKey = key;
    ink = parseInk(text, dark);
    return true;
  };

  const ready = () => fabric !== null && sized && !gl.isContextLost();

  const draw = (time: number) => {
    if (fabric === null || !sized || gl.isContextLost()) return;
    gl.uniform2f(fabric.resolution, cells.width, cells.height);
    gl.uniform1f(fabric.time, time);
    gl.uniform3f(fabric.ink, ink[0], ink[1], ink[2]);
    gl.uniform1f(fabric.cell, params.cellSize);
    gl.uniform1f(fabric.scale, fabricNoiseScale(params.scale));
    gl.uniform1f(fabric.bias, fabricShapeBias(params.coverage));
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const animating = () =>
    ready() && params.speed > 0 && !motion.matches && !document.hidden && intersecting && !disposed;

  const drawStill = () => {
    readInk();
    draw(motion.matches ? FABRIC_STATIC_TIME : fabricTime(elapsedMs));
  };

  const tick = (now: number) => {
    frame = 0;
    if (!animating()) return;
    frame = requestAnimationFrame(tick);
    elapsedMs += lastNow === null ? 0 : fabricClockStep(now - lastNow, params.speed);
    lastNow = now;
    if (!gate.shouldRender(now)) return;
    // A theme or appearance switch changes the property without telling us; twice a second is
    // soon enough, and the mutation observer below catches the usual switches at once.
    if (now - inkReadAt > 500) {
      inkReadAt = now;
      readInk();
    }
    draw(fabricTime(elapsedMs));
  };

  // Starts or stops the loop to match the conditions that allow it.
  const sync = () => {
    if (animating()) {
      if (frame === 0) {
        lastNow = null;
        gate.reset();
        frame = requestAnimationFrame(tick);
      }
      return;
    }
    cancelAnimationFrame(frame);
    frame = 0;
    // A still frame under reduced motion or at speed 0; a hidden or off-screen canvas keeps its last.
    if (ready() && (motion.matches || params.speed === 0)) drawStill();
  };

  const resize = () => {
    const next = fabricCanvasSize(css, params.cellSize);
    sized = next.width > 0 && next.height > 0;
    if (!sized) return;
    if (canvas.width !== next.width) canvas.width = next.width;
    if (canvas.height !== next.height) canvas.height = next.height;
    cells = next;
    if (fabric !== null) gl.viewport(0, 0, next.width, next.height);
    // Resizing clears the canvas, so it is redrawn now rather than on the next frame.
    if (ready()) drawStill();
    sync();
  };

  // oxlint-disable-next-line t3code/no-raw-resize-observer -- Sets no React state, and must redraw in the observer's own frame, which observeResize's flushSync batching does not offer.
  const resizeObserver = new ResizeObserver((entries) => {
    const box = entries.at(-1)?.contentBoxSize[0];
    if (box !== undefined) css = { width: box.inlineSize, height: box.blockSize };
    else {
      const rect = canvas.getBoundingClientRect();
      css = { width: rect.width, height: rect.height };
    }
    resize();
  });
  resizeObserver.observe(canvas);

  const intersectionObserver =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          intersecting = entries.at(-1)?.isIntersecting ?? true;
          sync();
        });
  intersectionObserver?.observe(canvas);

  // Theme and appearance switches set the class, the theme id or inline variables on the root.
  const themeObserver = new MutationObserver(() => {
    if (readInk() && !animating() && ready()) drawStill();
  });
  themeObserver.observe(document.documentElement, { attributes: true });

  const onVisibility = () => sync();
  document.addEventListener("visibilitychange", onVisibility);
  motion.addEventListener("change", onVisibility);

  const onContextLost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    fabric = null;
  };
  const onContextRestored = () => {
    fabric = createProgram(gl);
    if (fabric === null) return;
    gl.viewport(0, 0, cells.width, cells.height);
    inkKey = null;
    if (ready()) drawStill();
    sync();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  return {
    update(next) {
      if (disposed) return;
      const previous = params;
      params = next;
      if (next.ink !== previous.ink) readInk();
      // Only the uniforms change; the program and the loop stay.
      if (next.cellSize !== previous.cellSize) resize();
      else {
        if (ready() && !animating()) drawStill();
        sync();
      }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      frame = 0;
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      motion.removeEventListener("change", onVisibility);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      // A remount reuses this canvas's context, so it is cleaned rather than lost.
      if (fabric !== null) gl.deleteProgram(fabric.program);
    },
  };
}
