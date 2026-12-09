/** Edge of a fabric cell in CSS pixels, whatever the device pixel ratio. */
const FABRIC_CELL_SIZE = 3;
/** The animation never redraws more often than this. */
const FABRIC_FRAMES_PER_SECOND = 30;
/** The shader's clock when the animation starts, as Capy's frame 40000 at its speed. */
const FABRIC_START_FRAME = 40_000;
const FABRIC_SPEED = 0.5;
/** The one frame drawn, and held, while the user prefers reduced motion. */
export const FABRIC_STATIC_TIME = 40;
/** Custom property a theme sets to recolor the pattern. */
const FABRIC_INK_VARIABLE = "--theme-background-fabric-ink";
const FABRIC_DEFAULT_INK = "#778abd";

/** A longer gap between two frames (a stalled tab) advances the clock by this much only. */
const MAX_CLOCK_STEP_MS = 100;

type Size = { readonly width: number; readonly height: number };
type Rgb = readonly [number, number, number];

/** One canvas pixel per cell: the canvas covers `css` with cells of `FABRIC_CELL_SIZE`. */
export function fabricCanvasSize(css: Size): Size {
  return {
    width: Math.ceil(css.width / FABRIC_CELL_SIZE),
    height: Math.ceil(css.height / FABRIC_CELL_SIZE),
  };
}

/** The shader's `u_time` in its own units for `elapsedMs` since the animation started. */
export function fabricTime(elapsedMs: number): number {
  return (FABRIC_START_FRAME + elapsedMs * FABRIC_SPEED) * 0.001;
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

const DEFAULT_INK = parseHexColor(FABRIC_DEFAULT_INK) as Rgb;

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

function parseInk(value: string): Rgb {
  const text = value.trim();
  if (text === "") return DEFAULT_INK;
  return parseHexColor(text) ?? parseCssColor(text) ?? DEFAULT_INK;
}

const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

// Capy's "fabric": two octaves of drifting simplex noise, thresholded against an 8x8 Bayer matrix
// per 3 CSS px cell. The output is premultiplied ink where the dither is lit, transparent elsewhere.
// `mediump` as in Capy: desktop GPUs run it at full precision, and it is the cheaper choice on
// phones, where the permutation hash's 16-bit rounding would show as noise.
const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_ink;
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
  vec2 css = (floor(c) + .5) * ${FABRIC_CELL_SIZE.toFixed(1)};
  vec2 uv = (css / 2. + .5) * .001;
  float t = 0.5 * u_time;
  float n = .5 * snoise(uv - vec2(0., .3 * t)) + .5 * snoise(2. * uv + vec2(0., .32 * t));
  float shape = smoothstep(.3, .9, .5 + .5 * n);
  float res = step(.5, shape + bayer8(ivec2(fract(c / 8.) * 8.)) / 64. - .5);
  fragColor = vec4(u_ink * res, res);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.error("[THEME_BACKGROUND] Fabric shader failed.", gl.getShaderInfoLog(shader));
  gl.deleteShader(shader);
  return null;
}

type FabricProgram = {
  readonly program: WebGLProgram;
  readonly resolution: WebGLUniformLocation | null;
  readonly time: WebGLUniformLocation | null;
  readonly ink: WebGLUniformLocation | null;
};

function createProgram(gl: WebGL2RenderingContext): FabricProgram | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (vertex === null || fragment === null || program === null) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("[THEME_BACKGROUND] Fabric program failed.", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  return {
    program,
    resolution: gl.getUniformLocation(program, "u_res"),
    time: gl.getUniformLocation(program, "u_time"),
    ink: gl.getUniformLocation(program, "u_ink"),
  };
}

/**
 * Animates the fabric into `canvas`, one pixel per cell, so the caller stretches it with
 * `image-rendering: pixelated`. At most 30 fps; stopped while hidden, off screen or under reduced
 * motion (one still frame). Without WebGL2 it draws nothing.
 */
export function startFabricCanvas(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (gl === null) return () => {};

  let disposed = false;
  let fabric: FabricProgram | null = createProgram(gl);
  let ink: Rgb = DEFAULT_INK;
  let inkText: string | null = null;
  let inkReadAt = Number.NEGATIVE_INFINITY;
  let cells: Size = { width: 0, height: 0 };
  let sized = false;
  let elapsedMs = 0;
  let lastNow: number | null = null;
  let frame = 0;
  let intersecting = true;
  const gate = createFrameGate(FABRIC_FRAMES_PER_SECOND);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const readInk = () => {
    const text = getComputedStyle(canvas).getPropertyValue(FABRIC_INK_VARIABLE);
    if (text === inkText) return false;
    inkText = text;
    ink = parseInk(text);
    return true;
  };

  const ready = () => fabric !== null && sized && !gl.isContextLost();

  const draw = (time: number) => {
    if (fabric === null || !sized || gl.isContextLost()) return;
    gl.uniform2f(fabric.resolution, cells.width, cells.height);
    gl.uniform1f(fabric.time, time);
    gl.uniform3f(fabric.ink, ink[0], ink[1], ink[2]);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const animating = () =>
    ready() && !motion.matches && !document.hidden && intersecting && !disposed;

  const drawStill = () => {
    readInk();
    draw(motion.matches ? FABRIC_STATIC_TIME : fabricTime(elapsedMs));
  };

  const tick = (now: number) => {
    frame = 0;
    if (!animating()) return;
    frame = requestAnimationFrame(tick);
    elapsedMs += lastNow === null ? 0 : Math.min(now - lastNow, MAX_CLOCK_STEP_MS);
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
    // Reduced motion shows one still frame; a hidden or off-screen canvas keeps its last one.
    if (ready() && motion.matches) drawStill();
  };

  const resize = (cssWidth: number, cssHeight: number) => {
    const next = fabricCanvasSize({ width: cssWidth, height: cssHeight });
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
    if (box !== undefined) resize(box.inlineSize, box.blockSize);
    else {
      const rect = canvas.getBoundingClientRect();
      resize(rect.width, rect.height);
    }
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
    inkText = null;
    if (ready()) drawStill();
    sync();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  return () => {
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
  };
}
