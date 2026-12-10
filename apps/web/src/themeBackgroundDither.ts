import { FULLSCREEN_VERTEX_SHADER, linkProgram } from "./themeBackgroundShader";

/** What the settings tune; see ThemeBackgroundSettings. */
export type DitherParams = {
  /** Edge of a cell in CSS pixels (Capy's `size`, 2). */
  readonly cellSize: number;
  /** Brightness levels per channel (Capy's `colorSteps`, 4). */
  readonly colorSteps: number;
};

// Capy's ImageDithering shader (paper-shaders) line for line, its props fixed (cover, 8x8,
// originalColors; scale 1, no rotation or offset) but u_pxSize and u_colorSteps. u_pixelRatio is
// 1 (one canvas pixel per CSS pixel); the texture is unpremultiplied, as Capy's <img> upload.
const FRAGMENT_SHADER = `#version 300 es
precision mediump float;

uniform vec2 u_resolution;
uniform float u_pixelRatio;
uniform sampler2D u_image;
uniform float u_imageAspectRatio;
uniform float u_pxSize;
uniform float u_colorSteps;

out vec4 fragColor;

float getUvFrame(vec2 uv, vec2 pad) {
  float aa = 0.0001;

  float left   = smoothstep(-pad.x, -pad.x + aa, uv.x);
  float right  = smoothstep(1.0 + pad.x, 1.0 + pad.x - aa, uv.x);
  float bottom = smoothstep(-pad.y, -pad.y + aa, uv.y);
  float top    = smoothstep(1.0 + pad.y, 1.0 + pad.y - aa, uv.y);

  return left * right * bottom * top;
}

vec2 getImageUV(vec2 uv) {
  // fit = cover
  vec2 imageBoxSize;
  imageBoxSize.x = max(u_resolution.x / u_imageAspectRatio, u_resolution.y) * u_imageAspectRatio;
  imageBoxSize.y = imageBoxSize.x / u_imageAspectRatio;
  vec2 imageBoxScale = u_resolution.xy / imageBoxSize;

  vec2 imageUV = uv;
  imageUV *= imageBoxScale;

  imageUV += .5;
  imageUV.y = 1. - imageUV.y;

  return imageUV;
}

const int bayer8x8[64] = int[64](
0, 32, 8, 40, 2, 34, 10, 42,
48, 16, 56, 24, 50, 18, 58, 26,
12, 44, 4, 36, 14, 46, 6, 38,
60, 28, 52, 20, 62, 30, 54, 22,
3, 35, 11, 43, 1, 33, 9, 41,
51, 19, 59, 27, 49, 17, 57, 25,
15, 47, 7, 39, 13, 45, 5, 37,
63, 31, 55, 23, 61, 29, 53, 21
);

float getBayerValue(vec2 uv) {
  ivec2 pos = ivec2(fract(uv / 8.) * 8.);
  int index = pos.y * 8 + pos.x;
  return float(bayer8x8[index]) / 64.0;
}

void main() {
  float pxSize = u_pxSize * u_pixelRatio;
  vec2 pxSizeUV = gl_FragCoord.xy - .5 * u_resolution;
  pxSizeUV /= pxSize;
  vec2 canvasPixelizedUV = (floor(pxSizeUV) + .5) * pxSize;
  vec2 normalizedUV = canvasPixelizedUV / u_resolution;

  vec2 imageUV = getImageUV(normalizedUV);
  vec4 image = texture(u_image, imageUV);
  float frame = getUvFrame(imageUV, pxSize / u_resolution);

  float lum = dot(vec3(.2126, .7152, .0722), image.rgb);

  float dithering = getBayerValue(pxSizeUV);

  float colorSteps = max(floor(u_colorSteps), 1.);

  dithering -= .5;
  float brightness = clamp(lum + dithering / colorSteps, 0.0, 1.0);
  brightness = mix(0.0, brightness, frame);
  brightness = mix(0.0, brightness, image.a);
  float quantLum = floor(brightness * colorSteps + 0.5) / colorSteps;
  quantLum = mix(0.0, quantLum, frame);

  // originalColors
  vec3 normColor = image.rgb / max(lum, 0.001);
  vec3 color = normColor * quantLum;
  float quantAlpha = floor(image.a * colorSteps + 0.5) / colorSteps;
  float opacity = mix(quantLum, 1., quantAlpha);

  fragColor = vec4(color, opacity);
}`;

type Size = { readonly width: number; readonly height: number };

function sameSize(a: Size | null, b: Size): boolean {
  return a !== null && a.width === b.width && a.height === b.height;
}

/**
 * The canvas's pixel size for a `css` box: one pixel per CSS pixel whatever the device pixel ratio,
 * as Capy caps ImageDithering at the CSS area; CSS scales it up with `image-rendering: pixelated`.
 */
export function ditherCanvasSize(css: Size): Size {
  return { width: Math.round(css.width), height: Math.round(css.height) };
}

/**
 * The texture for an `image`: its own size, as Capy uploads the decoded image as is, shrunk only
 * to fit `maxEdge`, the GPU's largest texture.
 */
export function ditherTextureSize(image: Size, maxEdge: number): Size {
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  return {
    width: Math.max(1, Math.round(image.width * scale)),
    height: Math.max(1, Math.round(image.height * scale)),
  };
}

type DitherProgram = {
  readonly program: WebGLProgram;
  readonly resolution: WebGLUniformLocation | null;
  readonly pixelRatio: WebGLUniformLocation | null;
  readonly image: WebGLUniformLocation | null;
  readonly aspect: WebGLUniformLocation | null;
  readonly pxSize: WebGLUniformLocation | null;
  readonly colorSteps: WebGLUniformLocation | null;
};

function createProgram(gl: WebGL2RenderingContext): DitherProgram | null {
  const program = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, FRAGMENT_SHADER);
  if (program === null) return null;
  return {
    program,
    resolution: gl.getUniformLocation(program, "u_resolution"),
    pixelRatio: gl.getUniformLocation(program, "u_pixelRatio"),
    image: gl.getUniformLocation(program, "u_image"),
    aspect: gl.getUniformLocation(program, "u_imageAspectRatio"),
    pxSize: gl.getUniformLocation(program, "u_pxSize"),
    colorSteps: gl.getUniformLocation(program, "u_colorSteps"),
  };
}

export type DitherController = {
  /** Redraws with new parameters; the program and the decoded image stay. */
  readonly update: (params: DitherParams) => void;
  readonly dispose: () => void;
};

/**
 * Draws `url` dithered into `canvas`, cover-fit, only when the image, the canvas's CSS size or the
 * parameters change, never on a loop; the image is decoded once. Until the first frame, or when
 * WebGL2 or decoding fails, the canvas stays transparent over the caller's plain image.
 */
export function startDitherCanvas(
  canvas: HTMLCanvasElement,
  url: string,
  initial: DitherParams,
): DitherController {
  // Capy's context attributes (paper-shaders' defaults for its background).
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });
  let disposed = false;
  if (gl === null) return { update: () => {}, dispose: () => {} };
  const maxEdge = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  let params = initial;
  let bitmap: ImageBitmap | null = null;
  let dither: DitherProgram | null = createProgram(gl);
  let texture: WebGLTexture | null = null;
  let size: Size | null = null;

  const upload = () => {
    if (dither === null || bitmap === null || texture !== null) return;
    texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.uniform1i(dither.image, 0);
    gl.uniform1f(dither.aspect, bitmap.width / bitmap.height);
  };

  const draw = () => {
    if (disposed || dither === null || bitmap === null || size === null) return;
    if (gl.isContextLost() || size.width === 0 || size.height === 0) return;
    upload();
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    gl.viewport(0, 0, size.width, size.height);
    gl.uniform2f(dither.resolution, size.width, size.height);
    gl.uniform1f(dither.pixelRatio, 1);
    gl.uniform1f(dither.pxSize, params.cellSize);
    gl.uniform1f(dither.colorSteps, params.colorSteps);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // oxlint-disable-next-line t3code/no-raw-resize-observer -- Sets no React state, and sizes a WebGL canvas in the observer's own frame.
  const resizeObserver = new ResizeObserver((entries) => {
    const box = entries.at(-1)?.contentBoxSize[0];
    const rect = box === undefined ? canvas.getBoundingClientRect() : null;
    const next = ditherCanvasSize(
      box === undefined
        ? { width: rect?.width ?? 0, height: rect?.height ?? 0 }
        : { width: box.inlineSize, height: box.blockSize },
    );
    if (sameSize(size, next)) return;
    size = next;
    draw();
  });
  resizeObserver.observe(canvas);

  const onContextLost = (event: Event) => {
    event.preventDefault();
    dither = null;
    texture = null;
  };
  const onContextRestored = () => {
    dither = createProgram(gl);
    draw();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  // Unpremultiplied, as WebGL uploads Capy's <img>; shrunk only past the GPU's texture limit.
  const decode = async (blob: Blob) => {
    const full = await createImageBitmap(blob, { premultiplyAlpha: "none" });
    const target = ditherTextureSize({ width: full.width, height: full.height }, maxEdge);
    if (target.width === full.width && target.height === full.height) return full;
    try {
      return await createImageBitmap(full, {
        premultiplyAlpha: "none",
        resizeWidth: target.width,
        resizeHeight: target.height,
        resizeQuality: "high",
      });
    } finally {
      full.close();
    }
  };

  if (dither !== null) {
    fetch(url)
      .then((response) => response.blob())
      .then(decode)
      .then(
        (decoded) => {
          if (disposed) {
            decoded.close();
            return;
          }
          bitmap = decoded;
          draw();
        },
        (error: unknown) => console.error("[THEME_BACKGROUND] Could not dither the image.", error),
      );
  }

  return {
    update(next) {
      if (disposed) return;
      if (next.cellSize === params.cellSize && next.colorSteps === params.colorSteps) return;
      params = next;
      draw();
    },
    dispose() {
      disposed = true;
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      bitmap?.close();
      bitmap = null;
      // A remount reuses this canvas's context, so it is cleaned rather than lost.
      gl.deleteTexture(texture);
      if (dither !== null) gl.deleteProgram(dither.program);
    },
  };
}
