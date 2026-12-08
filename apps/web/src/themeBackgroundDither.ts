/** Edge of a dither cell in CSS pixels. */
const CELL_SIZE = 2;
/** Brightness levels per channel after dithering. */
const STEPS = 4;

const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

// Ordered (Bayer 8x8) dither of the cover-fit image, one sample per cell, keeping each cell's hue.
const FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform vec2 canvasSize;
uniform vec2 imageSize;
uniform float cellSize;
uniform float steps;
out vec4 color;
const int BAYER[64] = int[64](
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21
);
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, canvasSize.y - gl_FragCoord.y);
  vec2 origin = floor(canvasSize * 0.5);
  vec2 cell = floor((pixel - origin) / cellSize);
  vec2 center = origin + (cell + 0.5) * cellSize;
  float scale = max(canvasSize.x / imageSize.x, canvasSize.y / imageSize.y);
  vec2 uv = (center - canvasSize * 0.5) / (imageSize * scale) + 0.5;
  vec3 rgb = textureLod(image, uv, log2(max(cellSize / scale, 1.0))).rgb;
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  ivec2 index = ivec2(mod(cell, 8.0));
  float threshold = float(BAYER[index.y * 8 + index.x]) / 64.0;
  float level = floor(clamp(lum + (threshold - 0.5) / steps, 0.0, 1.0) * steps + 0.5) / steps;
  color = vec4(clamp(rgb / max(lum, 0.001) * level, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (vertex === null || fragment === null || program === null) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

async function decodeImage(url: string, maxSize: number): Promise<ImageBitmap> {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob);
  const scale = maxSize / Math.max(bitmap.width, bitmap.height);
  if (scale >= 1) return bitmap;
  const resized = await createImageBitmap(bitmap, {
    resizeWidth: Math.floor(bitmap.width * scale),
    resizeHeight: Math.floor(bitmap.height * scale),
    resizeQuality: "high",
  });
  bitmap.close();
  return resized;
}

/**
 * Draws `url` dithered into `canvas`, cover-fit. It draws only when the image, the canvas's
 * device-pixel size or the device pixel ratio changes, never on a loop. Returns null without
 * WebGL2, so the caller can show the plain image instead.
 */
export function startDitherCanvas(canvas: HTMLCanvasElement, url: string): (() => void) | null {
  // Not opaque: an undrawn opaque canvas shows black until the image decodes.
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (gl === null) return null;
  let image: ImageBitmap | null = null;
  let program: WebGLProgram | null = null;
  let texture: WebGLTexture | null = null;
  let disposed = false;
  let size: readonly [number, number] = [0, 0];

  const upload = () => {
    if (image === null || gl.isContextLost()) return false;
    program = createProgram(gl);
    if (program === null) return false;
    gl.useProgram(program);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform2f(gl.getUniformLocation(program, "imageSize"), image.width, image.height);
    gl.uniform1f(gl.getUniformLocation(program, "steps"), STEPS);
    return true;
  };

  const draw = () => {
    const [width, height] = size;
    if (program === null || width === 0 || height === 0 || gl.isContextLost()) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(gl.getUniformLocation(program, "canvasSize"), width, height);
    // The canvas's own device-pixel ratio, which can differ from window.devicePixelRatio.
    const cellSize = Math.max(1, Math.round((CELL_SIZE * width) / Math.max(canvas.clientWidth, 1)));
    gl.uniform1f(gl.getUniformLocation(program, "cellSize"), cellSize);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const measure = (entry?: ResizeObserverEntry) => {
    const box = entry?.devicePixelContentBoxSize?.[0];
    const rect = canvas.getBoundingClientRect();
    size = box
      ? [box.inlineSize, box.blockSize]
      : [
          Math.round(rect.width * window.devicePixelRatio),
          Math.round(rect.height * window.devicePixelRatio),
        ];
    draw();
  };
  // oxlint-disable-next-line t3code/no-raw-resize-observer -- Sets no React state, and needs device-pixel-content-box, which observeResize does not offer, to size the canvas to whole device pixels.
  const resizeObserver = new ResizeObserver((entries) => measure(entries.at(-1)));
  try {
    resizeObserver.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    resizeObserver.observe(canvas);
  }

  let resolution: MediaQueryList | null = null;
  const watchResolution = () => {
    resolution?.removeEventListener("change", onResolutionChange);
    resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    resolution.addEventListener("change", onResolutionChange);
  };
  // Safari has no device-pixel-content-box, so a zoom alone would not reach the observer.
  function onResolutionChange() {
    watchResolution();
    measure();
  }
  watchResolution();

  const onContextLost = (event: Event) => {
    event.preventDefault();
    program = null;
  };
  const onContextRestored = () => {
    if (upload()) draw();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  decodeImage(url, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number).then(
    (bitmap) => {
      if (disposed) {
        bitmap.close();
        return;
      }
      image = bitmap;
      if (upload()) draw();
    },
    () => {},
  );

  return () => {
    disposed = true;
    resizeObserver.disconnect();
    resolution?.removeEventListener("change", onResolutionChange);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    image?.close();
    // A remount reuses this canvas's context, so it is cleaned rather than lost.
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
  };
}
