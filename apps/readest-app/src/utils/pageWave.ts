import type { CurlGrab } from '@/utils/pageCurl';

const WAVE_AMPLITUDE_RATIO = 0.014;
const EDGE_BAND_PX = 52;
const WAVE_STRIP_COUNT = 48;
const TAU = Math.PI * 2;

const WAVE_VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2((a_pos.x + 1.0) * 0.5, (1.0 - a_pos.y) * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// 1:1 port of huangder/Lumi_Books WavePageRevealShader.kt inverted for ReadFlow's
// outgoing-page overlay: sweeps a feathered sine-wave front across the outgoing
// page to reveal the live incoming page underneath.
const WAVE_FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_page;
uniform vec2 u_size;
uniform float u_progress;
uniform float u_band;
uniform float u_overscan;
uniform float u_amplitude;
uniform float u_fromRight;
varying vec2 v_uv;

void main() {
  vec2 p = v_uv * u_size;
  float start = mix(-u_overscan, u_size.x + u_overscan, u_fromRight);
  float end = mix(u_size.x + u_overscan, -u_overscan, u_fromRight);
  float wave = sin((p.y / max(u_size.y, 1.0)) * 6.28318530718) * u_amplitude;
  float edge = mix(start, end, u_progress) + wave;
  float reveal = clamp((p.x - edge + u_band) / max(2.0 * u_band, 1.0), 0.0, 1.0);
  reveal = mix(1.0 - reveal, reveal, u_fromRight);
  float outgoingAlpha = 1.0 - reveal;
  vec4 tex = texture2D(u_page, v_uv);
  gl_FragColor = vec4(tex.rgb * outgoingAlpha, tex.a * outgoingAlpha);
}
`;

export interface WaveEdgeParams {
  edge: number;
  band: number;
  overscan: number;
  amplitude: number;
}

/**
 * Pure Lumi_Books WavePageRevealShader edge computation at vertical coordinate `y`,
 * exported for deterministic verification.
 */
export const computeWaveEdge = (
  y: number,
  height: number,
  width: number,
  progress: number,
  fromRight: boolean,
  bandPx = EDGE_BAND_PX,
): WaveEdgeParams => {
  const safeHeight = Math.max(1, height);
  const safeWidth = Math.max(1, width);
  const band = Math.min(safeWidth / 2, Math.max(12, bandPx));
  const amplitude = safeHeight * WAVE_AMPLITUDE_RATIO;
  const overscan = band + amplitude;
  const p = Math.min(1, Math.max(0, progress));
  const start = fromRight ? safeWidth + overscan : -overscan;
  const end = fromRight ? -overscan : safeWidth + overscan;
  const wave = Math.sin((y / safeHeight) * TAU) * amplitude;
  const edge = start + (end - start) * p + wave;
  return { edge, band, overscan, amplitude };
};

/**
 * Hardware-accelerated Wave ("扫过") turn renderer for the captured page-turn
 * pipeline, porting `huangder/Lumi_Books`'s `WavePageAnim` + `WavePageRevealShader`.
 * Uses WebGL1 when available and cleanly falls back to a 48-strip 2D Canvas mask.
 */
export class PageWaveRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private sourceCanvas: HTMLCanvasElement | null = null;
  private program: WebGLProgram | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private width = 0;
  private height = 0;
  private usable = true;

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.usable = false;
  };

  attach(container: HTMLElement, width: number, height: number, dpr = window.devicePixelRatio) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.usable = true;
    container.style.overflow = 'hidden';

    const canvas = document.createElement('canvas');
    canvas.dataset['pageWaveCanvas'] = '';
    canvas.width = Math.max(1, Math.round(this.width * dpr));
    canvas.height = Math.max(1, Math.round(this.height * dpr));
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      width: `${this.width}px`,
      height: `${this.height}px`,
      pointerEvents: 'none',
      zIndex: '50',
      willChange: 'transform',
    });
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('contextlost', this.handleContextLost);
    container.appendChild(canvas);
    this.canvas = canvas;

    const isAndroidUA = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
    if (!isAndroidUA && this.initWebGL(canvas)) {
      return;
    }

    // Once getContext('webgl') is requested on a canvas, getContext('2d') on that
    // same canvas always returns null per spec. Swap in a fresh canvas for 2D fallback.
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('contextlost', this.handleContextLost);
    canvas.remove();
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.dataset['pageWaveCanvas'] = '';
    fallbackCanvas.width = canvas.width;
    fallbackCanvas.height = canvas.height;
    Object.assign(fallbackCanvas.style, {
      position: 'absolute',
      inset: '0',
      width: `${this.width}px`,
      height: `${this.height}px`,
      pointerEvents: 'none',
      zIndex: '50',
      willChange: 'transform',
    });
    container.appendChild(fallbackCanvas);
    this.canvas = fallbackCanvas;

    const ctx2d = fallbackCanvas.getContext('2d');
    if (!ctx2d) {
      this.usable = false;
      return;
    }
    this.ctx2d = ctx2d;
  }

  private initWebGL(canvas: HTMLCanvasElement): boolean {
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        // Keep the last rendered page in the drawing buffer so Android WebView
        // never clears the layer to transparent between navigation/idle frames.
        preserveDrawingBuffer: true,
      });
    } catch {
      gl = null;
    }
    if (!gl) return false;

    const compile = (type: number, src: string) => {
      const shader = gl!.createShader(type);
      if (!shader) return null;
      gl!.shaderSource(shader, src);
      gl!.compileShader(shader);
      if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) {
        gl!.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, WAVE_VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, WAVE_FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (program) gl.deleteProgram(program);
      return false;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return false;
    }

    const buffer = gl.createBuffer();
    if (!buffer) {
      gl.deleteProgram(program);
      return false;
    }

    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL API, not a React hook
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    for (const name of [
      'u_page',
      'u_size',
      'u_progress',
      'u_band',
      'u_overscan',
      'u_amplitude',
      'u_fromRight',
    ]) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);

    this.gl = gl;
    this.program = program;
    this.vertexBuffer = buffer;
    return true;
  }

  setTexture(source: TexImageSource) {
    if (this.gl) {
      const gl = this.gl;
      const tex = this.texture ?? (this.texture = gl.createTexture());
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(this.uniforms['u_page'] ?? null, 0);
      this.render(0, { x: 1, y: 0.5 }, false);
      return;
    }

    const canvas = this.canvas;
    const ctx2d = this.ctx2d;
    if (!canvas || !ctx2d) {
      this.usable = false;
      return;
    }
    const backing = this.sourceCanvas ?? document.createElement('canvas');
    backing.width = canvas.width;
    backing.height = canvas.height;
    const backingCtx = backing.getContext('2d');
    if (!backingCtx) {
      this.usable = false;
      return;
    }
    backingCtx.clearRect(0, 0, backing.width, backing.height);
    backingCtx.drawImage(source as CanvasImageSource, 0, 0, backing.width, backing.height);
    this.sourceCanvas = backing;
    this.render(0, { x: 1, y: 0.5 }, false);
  }

  render(progress: number, _grab: CurlGrab = { x: 1, y: 0.5 }, rtl = false) {
    if (!this.usable) return;
    const p = Math.min(1, Math.max(0, progress));
    // Matches PageSlideRenderer direction: rtl === false exits right-to-left (fromRight = true)
    const fromRight = !rtl;

    if (this.gl && this.program) {
      const gl = this.gl;
      const amplitude = this.height * WAVE_AMPLITUDE_RATIO;
      const band = Math.min(this.width / 2, Math.max(12, EDGE_BAND_PX));
      const overscan = band + amplitude;

      // biome-ignore lint/correctness/useHookAtTopLevel: WebGL API, not a React hook
      gl.useProgram(this.program);
      gl.uniform2f(this.uniforms['u_size'] ?? null, this.width, this.height);
      gl.uniform1f(this.uniforms['u_progress'] ?? null, p);
      gl.uniform1f(this.uniforms['u_band'] ?? null, band);
      gl.uniform1f(this.uniforms['u_overscan'] ?? null, overscan);
      gl.uniform1f(this.uniforms['u_amplitude'] ?? null, amplitude);
      gl.uniform1f(this.uniforms['u_fromRight'] ?? null, fromRight ? 1 : 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (p === 0 || p === 1) {
        gl.flush();
      }
      return;
    }

    this.render2DFallback(p, fromRight);
  }

  private render2DFallback(progress: number, fromRight: boolean) {
    const canvas = this.canvas;
    const ctx = this.ctx2d;
    const source = this.sourceCanvas;
    if (!canvas || !ctx || !source) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, cw, ch);

    if (progress <= 0) {
      ctx.drawImage(source, 0, 0, cw, ch);
      ctx.restore();
      return;
    }
    if (progress >= 1) {
      ctx.restore();
      return;
    }

    ctx.drawImage(source, 0, 0, cw, ch);
    ctx.scale(cw / this.width, ch / this.height);
    ctx.globalCompositeOperation = 'destination-out';

    const stripHeight = Math.max(1, this.height / WAVE_STRIP_COUNT);
    for (let top = 0; top < this.height; top += stripHeight) {
      const bottom = Math.min(this.height, top + stripHeight);
      const centerY = (top + bottom) * 0.5;
      const { edge, band } = computeWaveEdge(centerY, this.height, this.width, progress, fromRight);
      const x0 = edge - band;
      const x1 = edge + band;

      const grad = ctx.createLinearGradient(x0, 0, x1, 0);
      if (fromRight) {
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,1)');
      } else {
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
      }

      ctx.fillStyle = grad;
      ctx.fillRect(0, top, this.width, bottom - top);
    }

    ctx.restore();
  }

  clear() {
    if (this.gl) {
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      this.gl.flush();
      return;
    }
    if (this.canvas && this.ctx2d) {
      this.ctx2d.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  isUsable() {
    return this.usable && !!this.canvas && (!!this.gl || !!this.ctx2d);
  }

  dispose() {
    const gl = this.gl;
    if (gl) {
      if (this.texture) gl.deleteTexture(this.texture);
      if (this.vertexBuffer) gl.deleteBuffer(this.vertexBuffer);
      if (this.program) gl.deleteProgram(this.program);
      this.texture = null;
      this.vertexBuffer = null;
      this.program = null;
      this.gl = null;
    }
    if (this.canvas) {
      this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
      this.canvas.removeEventListener('contextlost', this.handleContextLost);
      this.canvas.remove();
      this.canvas = null;
    }
    this.ctx2d = null;
    this.sourceCanvas = null;
    this.uniforms = {};
    this.usable = false;
  }
}
