/**
 * As paper-shaders (which Capy's background uses) compiles its shaders: a GPU whose `mediump` is
 * less precise than a 32-bit float (under 23 mantissa bits, as on many phones) gets `highp`
 * instead, so the noise and the dither do not band. Desktop GPUs keep the source as written.
 */
function withCapyPrecision(gl: WebGL2RenderingContext, source: string): string {
  const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT)?.precision;
  if (precision === undefined || precision >= 23) return source;
  return source.replace(/precision\s+(lowp|mediump)\s+float;/g, "precision highp float;");
}

/** Compiles `source`, logging and returning null when it fails. */
function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, withCapyPrecision(gl, source));
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  console.error("[THEME_BACKGROUND] Shader failed.", gl.getShaderInfoLog(shader));
  gl.deleteShader(shader);
  return null;
}

/** Links the two shaders into a program and makes it current; null when either step fails. */
export function linkProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram | null {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (vertex === null || fragment === null || program === null) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    gl.deleteProgram(program);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("[THEME_BACKGROUND] Program failed.", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  return program;
}

/** A full-screen triangle from `gl_VertexID`, so no vertex buffer is needed. */
export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;
