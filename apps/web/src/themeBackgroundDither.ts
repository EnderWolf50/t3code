/** Edge of a dither cell in CSS pixels. */
const CELL_SIZE = 2;
/** Brightness levels per channel after dithering. */
const STEPS = 4;
/** Longest texture edge whatever the canvas size: 4096² RGBA is 64 MiB before mipmaps. */
const MAX_TEXTURE_EDGE = 4096;

const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

// Ordered (Bayer 8x8) dither of the cover-fit image, one sample per cell, keeping each cell's hue.
// The texture and the output are premultiplied, so transparent areas stay transparent.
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
  vec4 texel = textureLod(image, uv, log2(max(cellSize / scale, 1.0)));
  vec3 rgb = texel.a > 0.0 ? texel.rgb / texel.a : vec3(0.0);
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  ivec2 index = ivec2(mod(cell, 8.0));
  float threshold = float(BAYER[index.y * 8 + index.x]) / 64.0;
  float level = floor(clamp(lum + (threshold - 0.5) / steps, 0.0, 1.0) * steps + 0.5) / steps;
  color = vec4(clamp(rgb / max(lum, 0.001) * level, 0.0, 1.0) * texel.a, texel.a);
}`;

type Size = { readonly width: number; readonly height: number };
/** A canvas's size in device pixels and its device pixels per CSS pixel. */
type CanvasMetrics = Size & { readonly ratio: number };

function sameCanvasMetrics(a: CanvasMetrics | null, b: CanvasMetrics): boolean {
  return a !== null && a.width === b.width && a.height === b.height && a.ratio === b.ratio;
}

/** Cell edge in device pixels; fractional, so a cell stays 2 CSS pixels at a 1.25 ratio. */
function ditherCellSize(ratio: number): number {
  return Math.max(1, CELL_SIZE * ratio);
}

/**
 * The texture size that still fills `canvas` at full resolution when `image` is cover-fit,
 * never larger than the image itself nor `maxEdge` on its longer side.
 */
export function coverTextureSize(image: Size, canvas: Size, maxEdge = MAX_TEXTURE_EDGE): Size {
  const scale = Math.min(
    1,
    Math.max(canvas.width / image.width, canvas.height / image.height),
    maxEdge / Math.max(image.width, image.height),
  );
  return {
    width: Math.max(1, Math.min(image.width, Math.ceil(image.width * scale))),
    height: Math.max(1, Math.min(image.height, Math.ceil(image.height * scale))),
  };
}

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
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.uniform1f(gl.getUniformLocation(program, "steps"), STEPS);
  return program;
}

/**
 * Draws `url` dithered into `canvas`, cover-fit. It draws only when the image, the canvas's
 * device-pixel size or the device pixel ratio changes, never on a loop. `onDithered` reports
 * whether the canvas shows a dithered frame: false until the first one, and again when the image
 * cannot be decoded, WebGL2 fails or the context is lost, so the caller can show the plain image.
 */
export function startDitherCanvas(
  canvas: HTMLCanvasElement,
  url: string,
  onDithered: (dithered: boolean) => void,
): () => void {
  // Not opaque: an undrawn opaque canvas shows black until the image decodes.
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  let disposed = false;
  let dithered = false;
  const report = (next: boolean) => {
    if (disposed || next === dithered) return;
    dithered = next;
    onDithered(next);
  };
  if (gl === null) return () => {};
  const maxEdge = Math.min(MAX_TEXTURE_EDGE, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
  let source: Blob | null = null;
  let imageSize: Size | null = null;
  let program: WebGLProgram | null = createProgram(gl);
  let texture: WebGLTexture | null = null;
  let textureSize: Size | null = null;
  let decoding = false;
  let failed = false;
  let metrics: CanvasMetrics | null = null;
  let drawn: CanvasMetrics | null = null;

  const fail = () => {
    failed = true;
    report(false);
  };

  const draw = () => {
    if (program === null || textureSize === null || metrics === null || gl.isContextLost()) return;
    if (sameCanvasMetrics(drawn, metrics)) return;
    const { width, height, ratio } = metrics;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(gl.getUniformLocation(program, "canvasSize"), width, height);
    gl.uniform2f(
      gl.getUniformLocation(program, "imageSize"),
      textureSize.width,
      textureSize.height,
    );
    gl.uniform1f(gl.getUniformLocation(program, "cellSize"), ditherCellSize(ratio));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawn = metrics;
    report(true);
  };

  const upload = (bitmap: ImageBitmap) => {
    gl.deleteTexture(texture);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    textureSize = { width: bitmap.width, height: bitmap.height };
    drawn = null;
  };

  // Decodes the image at the size the canvas needs, again only when the canvas outgrows it.
  const render = () => {
    if (disposed || failed || source === null || metrics === null) return;
    if (program === null || gl.isContextLost()) return;
    if (metrics.width === 0 || metrics.height === 0) return;
    // The current texture keeps drawing while a larger one decodes.
    draw();
    const blob = source;
    const needed = imageSize === null ? null : coverTextureSize(imageSize, metrics, maxEdge);
    if (
      decoding ||
      (needed !== null &&
        textureSize !== null &&
        textureSize.width >= needed.width &&
        textureSize.height >= needed.height)
    ) {
      return;
    }
    decoding = true;
    const canvasSize = metrics;
    // ImageBitmap ignores UNPACK_PREMULTIPLY_ALPHA_WEBGL, so it is premultiplied when created.
    const decode = async () => {
      if (needed !== null) {
        return createImageBitmap(blob, {
          premultiplyAlpha: "premultiply",
          resizeWidth: needed.width,
          resizeHeight: needed.height,
          resizeQuality: "high",
        });
      }
      const full = await createImageBitmap(blob, { premultiplyAlpha: "premultiply" });
      imageSize = { width: full.width, height: full.height };
      const target = coverTextureSize(imageSize, canvasSize, maxEdge);
      if (target.width === full.width && target.height === full.height) return full;
      try {
        return await createImageBitmap(full, {
          premultiplyAlpha: "premultiply",
          resizeWidth: target.width,
          resizeHeight: target.height,
          resizeQuality: "high",
        });
      } finally {
        full.close();
      }
    };
    decode().then(
      (bitmap) => {
        decoding = false;
        if (disposed || program === null || gl.isContextLost()) {
          bitmap.close();
          return;
        }
        upload(bitmap);
        bitmap.close();
        render();
      },
      () => {
        decoding = false;
        fail();
      },
    );
  };

  let frame = 0;
  let observedBox: ResizeObserverSize | undefined;
  const measure = () => {
    frame = 0;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio;
    const next: CanvasMetrics = observedBox
      ? {
          width: observedBox.inlineSize,
          height: observedBox.blockSize,
          ratio: rect.width > 0 ? observedBox.inlineSize / rect.width : ratio,
        }
      : { width: Math.round(rect.width * ratio), height: Math.round(rect.height * ratio), ratio };
    if (sameCanvasMetrics(metrics, next)) return;
    metrics = next;
    render();
  };
  // The observer and a pixel-ratio change can report the same resize; one frame measures both.
  const scheduleMeasure = () => {
    if (frame === 0) frame = requestAnimationFrame(measure);
  };
  // oxlint-disable-next-line t3code/no-raw-resize-observer -- Sets no React state, and needs device-pixel-content-box, which observeResize does not offer, to size the canvas to whole device pixels.
  const resizeObserver = new ResizeObserver((entries) => {
    observedBox = entries.at(-1)?.devicePixelContentBoxSize?.[0];
    scheduleMeasure();
  });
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
    scheduleMeasure();
  }
  watchResolution();

  const onContextLost = (event: Event) => {
    event.preventDefault();
    program = null;
    texture = null;
    textureSize = null;
    drawn = null;
    report(false);
  };
  const onContextRestored = () => {
    program = createProgram(gl);
    if (program === null) fail();
    else render();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  if (program === null) fail();
  else {
    fetch(url)
      .then((response) => response.blob())
      .then((blob) => {
        source = blob;
        render();
      }, fail);
  }

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    resolution?.removeEventListener("change", onResolutionChange);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    // A remount reuses this canvas's context, so it is cleaned rather than lost.
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
  };
}
