import React, { useEffect, useMemo, useRef, useState, useImperativeHandle, forwardRef, useCallback } from 'react';
import {
  Upload,
  X,
  ExternalLink,
  Crosshair,
  Landmark,
  Building2,
  Globe2,
  Maximize2,
  Minimize2,
  Boxes,
} from 'lucide-react';
import {
  computeCameraMatrices,
  extractFrustumPlanes,
  isSphereInFrustum,
  projectPoint,
  pickPointOnCloud,
} from '../hooks/useCameraState';
import { buildRampTextureData } from '../utils/colourRamps';
import { buildClassificationPaletteTexture } from '../utils/classifications';
import { findHeritageOverlayAtLocalXY } from '../utils/historicEngland';

const VERTEX_SHADER = `
  precision highp float;

  attribute vec3 aPosition;
  attribute vec3 aNormal;
  attribute vec3 aColor;
  attribute float aIntensity;
  attribute float aClassification;
  attribute float aMonument;

  uniform mat4 uMVP;
  uniform float uPointSize;
  uniform float uDpr;
  uniform float uWorldSplatSize;
  uniform float uFocalPx;
  uniform float uZScale;
  uniform float uColourMode;
  uniform vec2 uElevParams;
  uniform vec2 uIntParams;
  uniform float uIntensityGamma;
  uniform vec3 uSunDir;
  uniform float uClipEnabled;
  uniform vec3 uClipMin;
  uniform vec3 uClipMax;
  uniform float uHasHiddenClasses;
  uniform sampler2D uRampTex;
  uniform sampler2D uClassTex;
  uniform float uHasRGB;
  uniform float uDarkTheme;
  uniform float uTintMonuments;
  uniform float uPassMode;
  uniform float uCanopyOpacity;
  uniform float uCanopyGreenTint;
  uniform float uMinCanopyNorm;
  uniform float uSmoothSplats;
  uniform float uRtcZ;

  varying vec3 vColor;
  varying float vVisible;
  varying float vAlpha;
  varying float vWorldZ;
  varying float vSmooth;
  varying float vPointSize;

  void main() {
    int clsIdx = int(clamp(floor(aClassification + 0.5), 0.0, 31.0));
    bool isVeg = (clsIdx == 3 || clsIdx == 4 || clsIdx == 5);

    if (uPassMode > 0.5) {
      if ((uPassMode < 1.5 && isVeg) || (uPassMode > 1.5 && !isVeg)) {
        vVisible = 0.0;
        vAlpha = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        return;
      }
    }
    if (isVeg && uMinCanopyNorm > 0.001 && aIntensity < uMinCanopyNorm) {
      vVisible = 0.0;
      vAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    if (uClipEnabled > 0.5) {
      if (
        aPosition.x < uClipMin.x || aPosition.x > uClipMax.x ||
        aPosition.y < uClipMin.y || aPosition.y > uClipMax.y ||
        aPosition.z < uClipMin.z || aPosition.z > uClipMax.z
      ) {
        vVisible = 0.0;
        vAlpha = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        return;
      }
    }

    // Only fetch uClassTex when classes are filtered or Classification mode is active
    // (saves millions of vertex texture fetches per frame in Elevation/Intensity/Hillshade modes)
    vec4 clsTexel = vec4(1.0);
    bool needClassTex = (uHasHiddenClasses > 0.5) || (uColourMode > 1.5 && uColourMode < 2.5);
    if (needClassTex) {
      clsTexel = texture2D(uClassTex, vec2((float(clsIdx) + 0.5) / 32.0, 0.5));
      if (clsTexel.a < 0.5) {
        vVisible = 0.0;
        vAlpha = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        return;
      }
    }

    vec3 scaledPos = vec3(aPosition.xy, aPosition.z * uZScale);
    vec4 clipPos = uMVP * vec4(scaledPos, 1.0);
    gl_Position = clipPos;
    vVisible = 1.0;
    vAlpha = (uPassMode > 1.5) ? uCanopyOpacity : 1.0;
    vWorldZ = aPosition.z + uRtcZ;
    vSmooth = uSmoothSplats;

    // Crisp 1:1 world-space point sizing (matches true ground spacing without smearing)
    float dist = max(1.0, clipPos.w);
    float worldPx = (uWorldSplatSize * uFocalPx) / dist;
    float sizeScale = uPointSize * 0.5;
    float rawPx = uSmoothSplats > 0.5
      ? max(uPointSize * 0.55 * uDpr, worldPx * sizeScale)
      : (uPointSize * uDpr);
    gl_PointSize = clamp(rawPx, max(1.0, uDpr * 0.75), 6.5 * uDpr);
    vPointSize = gl_PointSize;

    float elevT = clamp((aPosition.z - uElevParams.x) * uElevParams.y, 0.0, 1.0);
    vec3 nrm = normalize(vec3(aNormal.xy * uZScale, max(0.05, aNormal.z)));
    float ndotl = clamp(dot(nrm, uSunDir), 0.0, 1.0);

    if (uColourMode < 0.5) {
      // 0: Crisp Hypsometric Elevation blended with subtle directional relief
      vec3 rampCol = texture2D(uRampTex, vec2(elevT, 0.5)).rgb;
      vColor = rampCol * (0.76 + 0.34 * ndotl);
    } else if (uColourMode < 1.5) {
      // 1: Return Intensity — non-zero [p2, p96] stretch + median-anchored auto-gamma
      float iv = clamp((aIntensity - uIntParams.x) * uIntParams.y, 0.0, 1.0);
      vColor = vec3(pow(iv, uIntensityGamma));
    } else if (uColourMode < 2.5) {
      // 2: ASPRS Classification
      vColor = clsTexel.rgb * (0.78 + 0.30 * ndotl);
    } else if (uColourMode < 3.5) {
      // 3: True Colour (RGB) with graceful fallback to elevation
      if (uHasRGB > 0.5) {
        vColor = aColor * (0.88 + 0.16 * ndotl);
      } else {
        vColor = texture2D(uRampTex, vec2(elevT, 0.5)).rgb * (0.52 + 0.56 * ndotl);
      }
    } else {
      // 4: Directional Hillshade / Analytical Relief
      float hill = clamp(0.12 + 0.96 * ndotl, 0.0, 1.0);
      float elevTint = 0.88 + 0.22 * elevT;
      vec3 baseTone = uDarkTheme > 0.5
        ? vec3(0.90, 0.92, 0.96)
        : vec3(0.84, 0.82, 0.78);
      vColor = baseTone * hill * elevTint;
    }

    // Translucent botanical-green canopy styling over bare-earth relief (DTM+VOM or classified LAZ)
    if (isVeg && uCanopyGreenTint > 0.5) {
      vec3 lowGreen = vec3(0.54, 0.79, 0.24);
      vec3 midGreen = vec3(0.20, 0.69, 0.32);
      vec3 highGreen = vec3(0.08, 0.50, 0.26);
      vec3 canopyCol = (clsIdx == 3) ? lowGreen : (clsIdx == 4) ? midGreen : highGreen;
      vColor = canopyCol * (0.68 + 0.42 * ndotl);
    }

    // Impose Historic England Scheduled Monument crimson highlight tint directly on LAZ points
    if (uTintMonuments > 0.5 && aMonument > 0.5) {
      vColor = mix(vColor, vec3(0.95, 0.24, 0.28), 0.42);
    }
  }
`;

const OVERLAY_VERTEX_SHADER = `
  precision highp float;
  attribute vec3 aPosition;
  uniform mat4 uMVP;
  uniform float uZScale;
  void main() {
    gl_Position = uMVP * vec4(aPosition.xy, aPosition.z * uZScale, 1.0);
  }
`;

const OVERLAY_FRAGMENT_SHADER = `
  precision mediump float;
  uniform vec4 uColor;
  void main() {
    gl_FragColor = uColor;
  }
`;

const FRAGMENT_SHADER = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  uniform float uShowContours;
  uniform float uContourInterval;

  varying vec3 vColor;
  varying float vVisible;
  varying float vAlpha;
  varying float vWorldZ;
  varying float vSmooth;
  varying float vPointSize;

  void main() {
    if (vVisible < 0.5) discard;

    // Render crisp solid square pixels at overview/normal zoom to eliminate black pinhole gaps
    // and stipple noise; only gently round corners when zoomed close (>5.5px) in Smooth mode.
    if (vPointSize > 5.5 && vSmooth > 0.5) {
      vec2 pc = gl_PointCoord - vec2(0.5);
      if (dot(pc, pc) > 0.25) discard;
    }

    vec3 col = vColor;

    // Optional smooth elevation contour lines
    if (uShowContours > 0.5 && uContourInterval > 0.05) {
      float f = fract(vWorldZ / uContourInterval);
      float distToLine = min(f, 1.0 - f);
      float lineMask = 1.0 - smoothstep(0.015, 0.055, distToLine);
      col = mix(col, col * 0.42, lineMask * 0.65);
    }

    gl_FragColor = vec4(col, vAlpha);
  }
`;

const MODE_INDEX = {
  elevation: 0,
  intensity: 1,
  classification: 2,
  rgb: 3,
  hillshade: 4,
};

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

function createProgram(gl, vsSrc = VERTEX_SHADER, fsSrc = FRAGMENT_SHADER) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function create1DTexture(gl, rgbaData, width) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaData);
  return tex;
}

export const PointCloudCanvas = forwardRef(function PointCloudCanvas(
  {
    dataset,
    camera,
    colourMode = 'elevation',
    elevationRamp = 'hypsometric',
    pointBudget = 2000000,
    pointSize = 2.6,
    intensityGamma = 1.0,
    zScale = 1.0,
    smoothSurface = true,
    showContours = false,
    contourInterval = 2.0,
    sunAzimuth = 315,
    sunElevation = 42,
    hiddenClasses = new Set(),
    clipBounds = null,
    activeTool = 'orbit',
    measurement = null,
    transect = null,
    profileHoverPoint = null,
    monumentOverlays = [],
    whsOverlays = [],
    listedBuildingPins = [],
    monumentPointMask = null,
    tintMonumentPoints = true,
    showMonumentLabels = true,
    selectedMonument = null,
    selectedMonumentId = null,
    canopyOverlay = false,
    canopyOpacity = 0.45,
    minCanopyHeight = 1.5,
    showNationalGrid = false,
    showGridLabels = true,
    nationalGrid3D = null,
    showChunkInspector = false,
    isDark = true,
    isLidarFullscreen = false,
    onToggleLidarFullscreen,
    onOrbit,
    onPan,
    onZoom,
    onMeasurePoint,
    onTransectPoint,
    onSelectHeritageFeature,
    onFocusHeritagePoint,
    onFocusLocalPoint,
    onDropFiles,
  },
  ref
) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const glStateRef = useRef(null);
  const dragRef = useRef(null);
  const lastMvpRef = useRef(null);
  const renderedCountRef = useRef(0);
  const wheelTimerRef = useRef(null);
  const dragRafRef = useRef(null);
  const hoverProbeTimeRef = useRef(0);
  const pendingDragRef = useRef({ mode: null, dx: 0, dy: 0 });

  const [viewportSize, setViewportSize] = useState({ width: 800, height: 500 });
  const [hoverInfo, setHoverInfo] = useState(null);
  const [renderedCount, setRenderedCount] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [webglError, setWebglError] = useState(null);
  const [isInteracting, setIsInteracting] = useState(false);

  // Initialize WebGL context & shader program once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Disable MSAA (no effect on gl.POINTS, avoids 4x framebuffer bandwidth) and
    // preserveDrawingBuffer (unlocks zero-copy swap; captureSnapshot draws synchronously before toDataURL)
    const ctxOpts = {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    };
    const gl = canvas.getContext('webgl2', ctxOpts) || canvas.getContext('webgl', ctxOpts);
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

    if (!gl) {
      setWebglError('WebGL is unavailable in this browser context.');
      return;
    }

    try {
      const program = createProgram(gl);
      const overlayProgram = createProgram(gl, OVERLAY_VERTEX_SHADER, OVERLAY_FRAGMENT_SHADER);
      const attribs = {
        aPosition: gl.getAttribLocation(program, 'aPosition'),
        aNormal: gl.getAttribLocation(program, 'aNormal'),
        aColor: gl.getAttribLocation(program, 'aColor'),
        aIntensity: gl.getAttribLocation(program, 'aIntensity'),
        aClassification: gl.getAttribLocation(program, 'aClassification'),
        aMonument: gl.getAttribLocation(program, 'aMonument'),
      };
      const uniforms = {
        uMVP: gl.getUniformLocation(program, 'uMVP'),
        uPointSize: gl.getUniformLocation(program, 'uPointSize'),
        uDpr: gl.getUniformLocation(program, 'uDpr'),
        uWorldSplatSize: gl.getUniformLocation(program, 'uWorldSplatSize'),
        uFocalPx: gl.getUniformLocation(program, 'uFocalPx'),
        uZScale: gl.getUniformLocation(program, 'uZScale'),
        uColourMode: gl.getUniformLocation(program, 'uColourMode'),
        uElevParams: gl.getUniformLocation(program, 'uElevParams'),
        uIntParams: gl.getUniformLocation(program, 'uIntParams'),
        uIntensityGamma: gl.getUniformLocation(program, 'uIntensityGamma'),
        uSunDir: gl.getUniformLocation(program, 'uSunDir'),
        uClipEnabled: gl.getUniformLocation(program, 'uClipEnabled'),
        uClipMin: gl.getUniformLocation(program, 'uClipMin'),
        uClipMax: gl.getUniformLocation(program, 'uClipMax'),
        uHasHiddenClasses: gl.getUniformLocation(program, 'uHasHiddenClasses'),
        uRampTex: gl.getUniformLocation(program, 'uRampTex'),
        uClassTex: gl.getUniformLocation(program, 'uClassTex'),
        uHasRGB: gl.getUniformLocation(program, 'uHasRGB'),
        uDarkTheme: gl.getUniformLocation(program, 'uDarkTheme'),
        uTintMonuments: gl.getUniformLocation(program, 'uTintMonuments'),
        uPassMode: gl.getUniformLocation(program, 'uPassMode'),
        uCanopyOpacity: gl.getUniformLocation(program, 'uCanopyOpacity'),
        uCanopyGreenTint: gl.getUniformLocation(program, 'uCanopyGreenTint'),
        uMinCanopyNorm: gl.getUniformLocation(program, 'uMinCanopyNorm'),
        uSmoothSplats: gl.getUniformLocation(program, 'uSmoothSplats'),
        uShowContours: gl.getUniformLocation(program, 'uShowContours'),
        uContourInterval: gl.getUniformLocation(program, 'uContourInterval'),
        uRtcZ: gl.getUniformLocation(program, 'uRtcZ'),
      };
      const overlayAttribs = {
        aPosition: gl.getAttribLocation(overlayProgram, 'aPosition'),
      };
      const overlayUniforms = {
        uMVP: gl.getUniformLocation(overlayProgram, 'uMVP'),
        uZScale: gl.getUniformLocation(overlayProgram, 'uZScale'),
        uColor: gl.getUniformLocation(overlayProgram, 'uColor'),
      };

      const rampTex = create1DTexture(gl, buildRampTextureData('hypsometric'), 256);
      const classTex = create1DTexture(gl, buildClassificationPaletteTexture(), 32);
      gl.bindTexture(gl.TEXTURE_2D, classTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

      glStateRef.current = {
        gl,
        isWebGL2,
        program,
        overlayProgram,
        attribs,
        uniforms,
        overlayAttribs,
        overlayUniforms,
        rampTex,
        classTex,
        buffers: null,
        pointVao: null,
        batchedOverlays: null,
        overlayBuffers: [],
        pinBuffer: null,
        pinVertexCount: 0,
        gridBuffer: null,
        gridVertexCount: 0,
        chunkBuffers: [],
      };
      setWebglError(null);
    } catch (err) {
      setWebglError(err.message);
    }

    return () => {
      const state = glStateRef.current;
      if (state) {
        const { gl: ctx, isWebGL2: gl2, buffers, pointVao, overlayBuffers, program, overlayProgram, rampTex, classTex } = state;
        if (gl2 && pointVao) ctx.deleteVertexArray(pointVao);
        if (buffers) {
          if (buffers.interleaved) ctx.deleteBuffer(buffers.interleaved);
          if (buffers.mon) ctx.deleteBuffer(buffers.mon);
        }
        if (state.batchedOverlays) {
          for (const k of ['smCurtain', 'smOutline', 'whsCurtain', 'whsOutline']) {
            if (state.batchedOverlays[k]) ctx.deleteBuffer(state.batchedOverlays[k]);
          }
        }
        for (const ob of overlayBuffers || []) {
          if (ob.curtain) ctx.deleteBuffer(ob.curtain);
          if (ob.outline) ctx.deleteBuffer(ob.outline);
        }
        if (state.pinBuffer) ctx.deleteBuffer(state.pinBuffer);
        if (state.gridBuffer) ctx.deleteBuffer(state.gridBuffer);
        for (const cb of state.chunkBuffers || []) {
          if (cb.buf) ctx.deleteBuffer(cb.buf);
        }
        ctx.deleteTexture(rampTex);
        ctx.deleteTexture(classTex);
        ctx.deleteProgram(program);
        ctx.deleteProgram(overlayProgram);
        glStateRef.current = null;
      }
    };
  }, []);

  // Upload elevation ramp LUT whenever ramp selection changes
  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    const { gl, rampTex } = state;
    const data = buildRampTextureData(elevationRamp, 256);
    gl.bindTexture(gl.TEXTURE_2D, rampTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }, [elevationRamp]);

  // Upload ASPRS class palette + visibility mask into 32x1 RGBA LUT whenever hiddenClasses changes
  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    const { gl, classTex } = state;
    const data = buildClassificationPaletteTexture(hiddenClasses);
    gl.bindTexture(gl.TEXTURE_2D, classTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 32, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }, [hiddenClasses]);

  // Upload tightly packed 24-byte interleaved point VBO (cuts VRAM & bandwidth ~35%, single sequential stream)
  // Layout per point (stride = 24 bytes, 4-byte aligned):
  //   0..11: aPosition (3x Float32)
  //  12..14: aNormal   (3x Int8 snorm, [-127..127])
  //     15 : aClassification (1x Uint8)
  //  16..17: aIntensity (1x Uint16 unorm, [0..65535])
  //  18..20: aColor    (3x Uint8 unorm)
  //  21..23: padding
  useEffect(() => {
    const state = glStateRef.current;
    if (!state || !dataset) return;
    const { gl } = state;

    if (state.buffers) {
      if (state.buffers.interleaved) gl.deleteBuffer(state.buffers.interleaved);
      if (state.buffers.mon) gl.deleteBuffer(state.buffers.mon);
    }

    if (state.isWebGL2 && state.pointVao) {
      gl.deleteVertexArray(state.pointVao);
      state.pointVao = null;
    }

    const n = dataset.pointCount;
    const strideBytes = 24;
    const rawBuf = new ArrayBuffer(n * strideBytes);
    const f32 = new Float32Array(rawBuf);
    const i8 = new Int8Array(rawBuf);
    const u8 = new Uint8Array(rawBuf);
    const u16 = new Uint16Array(rawBuf);

    const pos = dataset.positions;
    const norm = dataset.normals;
    const col = dataset.colors;
    const inten = dataset.intensities;
    const cls = dataset.classifications;

    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const fOff = i * 6;
      f32[fOff] = pos[i3];
      f32[fOff + 1] = pos[i3 + 1];
      f32[fOff + 2] = pos[i3 + 2];

      const bOff = i * 24;
      i8[bOff + 12] = Math.max(-127, Math.min(127, Math.round(norm[i3] * 127)));
      i8[bOff + 13] = Math.max(-127, Math.min(127, Math.round(norm[i3 + 1] * 127)));
      i8[bOff + 14] = Math.max(-127, Math.min(127, Math.round(norm[i3 + 2] * 127)));
      u8[bOff + 15] = cls[i];

      const iv = inten[i];
      u16[i * 12 + 8] = iv <= 0 ? 0 : iv >= 1 ? 65535 : Math.round(iv * 65535);

      u8[bOff + 18] = col[i3];
      u8[bOff + 19] = col[i3 + 1];
      u8[bOff + 20] = col[i3 + 2];
    }

    const interleaved = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, interleaved);
    gl.bufferData(gl.ARRAY_BUFFER, rawBuf, gl.STATIC_DRAW);

    const mon = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mon);
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(n), gl.STATIC_DRAW);

    state.buffers = { interleaved, mon };

    // Pre-bind all 6 attributes into a WebGL2 VAO for zero-overhead single-call binding per frame
    if (state.isWebGL2) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const { attribs } = state;
      gl.bindBuffer(gl.ARRAY_BUFFER, interleaved);
      if (attribs.aPosition >= 0) {
        gl.enableVertexAttribArray(attribs.aPosition);
        gl.vertexAttribPointer(attribs.aPosition, 3, gl.FLOAT, false, strideBytes, 0);
      }
      if (attribs.aNormal >= 0) {
        gl.enableVertexAttribArray(attribs.aNormal);
        gl.vertexAttribPointer(attribs.aNormal, 3, gl.BYTE, true, strideBytes, 12);
      }
      if (attribs.aClassification >= 0) {
        gl.enableVertexAttribArray(attribs.aClassification);
        gl.vertexAttribPointer(attribs.aClassification, 1, gl.UNSIGNED_BYTE, false, strideBytes, 15);
      }
      if (attribs.aIntensity >= 0) {
        gl.enableVertexAttribArray(attribs.aIntensity);
        gl.vertexAttribPointer(attribs.aIntensity, 1, gl.UNSIGNED_SHORT, true, strideBytes, 16);
      }
      if (attribs.aColor >= 0) {
        gl.enableVertexAttribArray(attribs.aColor);
        gl.vertexAttribPointer(attribs.aColor, 3, gl.UNSIGNED_BYTE, true, strideBytes, 18);
      }
      if (attribs.aMonument >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mon);
        gl.enableVertexAttribArray(attribs.aMonument);
        gl.vertexAttribPointer(attribs.aMonument, 1, gl.UNSIGNED_BYTE, true, 0, 0);
      }
      gl.bindVertexArray(null);
      state.pointVao = vao;
    }
  }, [dataset]);

  // Upload per-point Scheduled Monument mask VBO when monumentPointMask updates
  useEffect(() => {
    const state = glStateRef.current;
    if (!state || !state.buffers || !dataset) return;
    const { gl } = state;
    const data =
      monumentPointMask && monumentPointMask.length === dataset.pointCount
        ? monumentPointMask
        : new Uint8Array(dataset.pointCount);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.buffers.mon);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }, [monumentPointMask, dataset]);

  // Upload batched 3D WebGL monument & World Heritage boundary curtains & outlines
  // (merges dozens of individual monuments into 2-4 VBOs to eliminate per-monument draw calls)
  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    const { gl } = state;
    if (state.batchedOverlays) {
      for (const k of ['smCurtain', 'smOutline', 'whsCurtain', 'whsOutline']) {
        if (state.batchedOverlays[k]) gl.deleteBuffer(state.batchedOverlays[k]);
      }
      state.batchedOverlays = null;
    }
    for (const ob of state.overlayBuffers || []) {
      if (ob.curtain) gl.deleteBuffer(ob.curtain);
      if (ob.outline) gl.deleteBuffer(ob.outline);
    }

    const mergeFloat32 = (list, key) => {
      let total = 0;
      for (let i = 0; i < list.length; i++) total += list[i][key]?.length || 0;
      if (total === 0) return { buf: null, count: 0 };
      const out = new Float32Array(total);
      let off = 0;
      for (let i = 0; i < list.length; i++) {
        const arr = list[i][key];
        if (arr?.length) {
          out.set(arr, off);
          off += arr.length;
        }
      }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW);
      return { buf, count: total / 3 };
    };

    const smList = monumentOverlays || [];
    const whsList = whsOverlays || [];
    const smC = mergeFloat32(smList, 'curtainVertices');
    const smO = mergeFloat32(smList, 'outlineVertices');
    const whsC = mergeFloat32(whsList, 'curtainVertices');
    const whsO = mergeFloat32(whsList, 'outlineVertices');

    state.batchedOverlays = {
      smCurtain: smC.buf,
      smCurtainCount: smC.count,
      smOutline: smO.buf,
      smOutlineCount: smO.count,
      whsCurtain: whsC.buf,
      whsCurtainCount: whsC.count,
      whsOutline: whsO.buf,
      whsOutlineCount: whsO.count,
    };

    // Keep lightweight index map for optional selected-monument highlight only
    state.overlayBuffers = [...smList, ...whsList].map((mon) => ({
      listEntry: mon.listEntry,
      designation: mon.designation || 'scheduled-monument',
      curtainVertices: mon.curtainVertices,
      outlineVertices: mon.outlineVertices,
      curtain: null,
      outline: null,
    }));
  }, [monumentOverlays, whsOverlays]);

  // Upload 3D WebGL vertical beacon stems for Listed Buildings
  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    const { gl } = state;
    if (state.pinBuffer) {
      gl.deleteBuffer(state.pinBuffer);
      state.pinBuffer = null;
      state.pinVertexCount = 0;
    }
    if (listedBuildingPins && listedBuildingPins.length > 0) {
      const merged = new Float32Array(listedBuildingPins.length * 6);
      for (let i = 0; i < listedBuildingPins.length; i++) {
        merged.set(listedBuildingPins[i].pinVertices, i * 6);
      }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, merged, gl.STATIC_DRAW);
      state.pinBuffer = buf;
      state.pinVertexCount = listedBuildingPins.length * 2;
    }
  }, [listedBuildingPins]);

  // Build inspectable 3D chunk descriptors (source .laz tiles when multi-tile/split, or 4x4 spatial chunks for a single tile)
  const chunkItems = useMemo(() => {
    if (!dataset) return [];
    const hasMultiTiles = Array.isArray(dataset.tiles) && dataset.tiles.length > 1;
    if (hasMultiTiles) {
      return dataset.tiles
        .filter((t) => t.localBounds)
        .map((t, idx) => ({
          id: `tile-file-${idx}`,
          kind: 'file',
          tileIndex: idx,
          label: t.fileName || `Chunk ${idx + 1}`,
          pointCount: t.pointCount || 0,
          color: t.color || '#38bdf8',
          bounds: t.localBounds,
        }));
    }
    const baseName = dataset.metadata?.fileName || 'Point Cloud';
    const spatialPalette = ['#38bdf8', '#f59e0b', '#34d399', '#a78bfa'];
    return (dataset.chunks || [])
      .filter((ch) => ch.bounds)
      .map((ch, idx) => ({
        id: ch.id,
        kind: 'spatial',
        tileIndex: 0,
        chunkId: ch.id,
        label: `${baseName} · ${ch.id}`,
        shortLabel: ch.id,
        pointCount: ch.count || 0,
        color: spatialPalette[idx % spatialPalette.length],
        bounds: ch.bounds,
      }));
  }, [dataset]);

  // Upload 3D wireframe bounding boxes for Chunk Inspector mode
  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    const { gl } = state;
    for (const cb of state.chunkBuffers || []) {
      if (cb.buf) gl.deleteBuffer(cb.buf);
    }
    state.chunkBuffers = [];

    if (!showChunkInspector || chunkItems.length === 0) return;

    const hexToRgb01 = (hex) => {
      const c = (hex || '#38bdf8').replace('#', '');
      const n = parseInt(c, 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    };

    state.chunkBuffers = chunkItems.map((item) => {
      const [x0, y0, z0] = item.bounds.min;
      const [x1, y1, z1] = item.bounds.max;
      const zLift = z1 + Math.max(0.6, (z1 - z0) * 0.04);
      // 12 edges of 3D bounding box (ground footprint + top rim + 4 corner pillars)
      const verts = new Float32Array([
        // bottom rectangle
        x0, y0, z0, x1, y0, z0,
        x1, y0, z0, x1, y1, z0,
        x1, y1, z0, x0, y1, z0,
        x0, y1, z0, x0, y0, z0,
        // top rectangle
        x0, y0, zLift, x1, y0, zLift,
        x1, y0, zLift, x1, y1, zLift,
        x1, y1, zLift, x0, y1, zLift,
        x0, y1, zLift, x0, y0, zLift,
        // vertical corners
        x0, y0, z0, x0, y0, zLift,
        x1, y0, z0, x1, y0, zLift,
        x1, y1, z0, x1, y1, zLift,
        x0, y1, z0, x0, y1, zLift,
      ]);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      return {
        id: item.id,
        tileIndex: item.tileIndex,
        chunkId: item.chunkId || null,
        kind: item.kind,
        rgb: hexToRgb01(item.color),
        buf,
        count: verts.length / 3,
      };
    });
  }, [showChunkInspector, chunkItems]);

  // Upload terrain-draped 3D OS National Grid line vertices
  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    const { gl } = state;
    if (state.gridBuffer) {
      gl.deleteBuffer(state.gridBuffer);
      state.gridBuffer = null;
      state.gridVertexCount = 0;
    }
    if (showNationalGrid && nationalGrid3D?.lineVertices?.length > 0) {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, nationalGrid3D.lineVertices, gl.STATIC_DRAW);
      state.gridBuffer = buf;
      state.gridVertexCount = nationalGrid3D.lineVertices.length / 3;
    }
  }, [showNationalGrid, nationalGrid3D]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Track only the hovered chunk key for WebGL redraws so moving the cursor within
  // the same chunk never triggers redundant multi-million-point GPU frames
  const hoveredChunkKey = useMemo(() => {
    if (!showChunkInspector || !hoverInfo) return null;
    const hasMultiTiles = Array.isArray(dataset?.tiles) && dataset.tiles.length > 1;
    return hasMultiTiles ? `file:${hoverInfo.tileIndex}` : `spatial:${hoverInfo.chunkId}`;
  }, [showChunkInspector, hoverInfo, dataset?.tiles]);

  // Core synchronous WebGL render routine
  const drawScene = useCallback(() => {
    const state = glStateRef.current;
    const canvas = canvasRef.current;
    if (!state || !canvas || !dataset || !state.buffers) return;

    const { gl, program, attribs, uniforms, buffers, rampTex, classTex } = state;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(viewportSize.width * dpr));
    const targetH = Math.max(1, Math.round(viewportSize.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    gl.viewport(0, 0, targetW, targetH);
    if (isDark) {
      gl.clearColor(0.039, 0.059, 0.114, 1.0); // slate-950
    } else {
      // Cool architectural slate-300 backdrop so bright chalk summits, intensity whites,
      // and dark canopy/shadows all maintain crisp contrast in light mode
      gl.clearColor(0.796, 0.835, 0.882, 1.0); // #cbd5e1
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = viewportSize.width / Math.max(1, viewportSize.height);
    const { mvp } = computeCameraMatrices(camera, aspect, dataset.localBounds.radius);
    lastMvpRef.current = mvp;

    gl.useProgram(program);

    if (state.isWebGL2 && state.pointVao) {
      gl.bindVertexArray(state.pointVao);
    } else {
      const strideBytes = 24;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.interleaved);
      if (attribs.aPosition >= 0) {
        gl.enableVertexAttribArray(attribs.aPosition);
        gl.vertexAttribPointer(attribs.aPosition, 3, gl.FLOAT, false, strideBytes, 0);
      }
      if (attribs.aNormal >= 0) {
        gl.enableVertexAttribArray(attribs.aNormal);
        gl.vertexAttribPointer(attribs.aNormal, 3, gl.BYTE, true, strideBytes, 12);
      }
      if (attribs.aClassification >= 0) {
        gl.enableVertexAttribArray(attribs.aClassification);
        gl.vertexAttribPointer(attribs.aClassification, 1, gl.UNSIGNED_BYTE, false, strideBytes, 15);
      }
      if (attribs.aIntensity >= 0) {
        gl.enableVertexAttribArray(attribs.aIntensity);
        gl.vertexAttribPointer(attribs.aIntensity, 1, gl.UNSIGNED_SHORT, true, strideBytes, 16);
      }
      if (attribs.aColor >= 0) {
        gl.enableVertexAttribArray(attribs.aColor);
        gl.vertexAttribPointer(attribs.aColor, 3, gl.UNSIGNED_BYTE, true, strideBytes, 18);
      }
      if (attribs.aMonument >= 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers.mon);
        gl.enableVertexAttribArray(attribs.aMonument);
        gl.vertexAttribPointer(attribs.aMonument, 1, gl.UNSIGNED_BYTE, true, 0, 0);
      }
    }

    const avgSpacing =
      dataset.elevStats?.avgSpacing ||
      Math.sqrt(
        (dataset.localBounds.size[0] * dataset.localBounds.size[1]) / Math.max(1, dataset.pointCount)
      );
    const focalPx = (targetH * 0.5) / Math.tan(((camera.fov || 45) * Math.PI) / 360);

    // Precompute inverse elevation & intensity spans once on CPU instead of dividing per vertex
    const elevMin =
      dataset.elevStats?.groundMin !== undefined
        ? dataset.elevStats.groundMin
        : dataset.localBounds.min[2];
    const elevMax =
      dataset.elevStats?.groundMax !== undefined
        ? dataset.elevStats.groundMax
        : dataset.localBounds.max[2];
    const invElevSpan = 1.0 / Math.max(0.05, elevMax - elevMin);

    const intMin = dataset.intensityStats?.p2 ?? 0.0;
    const intMax = dataset.intensityStats?.p98 ?? 1.0;
    const invIntSpan = 1.0 / Math.max(1e-6, intMax - intMin);
    const autoGamma = dataset.intensityStats?.autoGamma ?? 0.9;
    const effectiveGamma = Math.max(0.2, Math.min(2.4, autoGamma * intensityGamma));

    gl.uniformMatrix4fv(uniforms.uMVP, false, mvp);
    gl.uniform1f(uniforms.uPointSize, pointSize);
    gl.uniform1f(uniforms.uDpr, dpr);
    gl.uniform1f(uniforms.uWorldSplatSize, avgSpacing * (isInteracting ? 1.28 : 1.04));
    gl.uniform1f(uniforms.uFocalPx, focalPx);
    gl.uniform1f(uniforms.uZScale, zScale);
    gl.uniform1f(uniforms.uColourMode, MODE_INDEX[colourMode] ?? 0);
    gl.uniform2f(uniforms.uElevParams, elevMin, invElevSpan);
    gl.uniform2f(uniforms.uIntParams, intMin, invIntSpan);
    gl.uniform1f(uniforms.uIntensityGamma, effectiveGamma);
    gl.uniform1f(uniforms.uSmoothSplats, smoothSurface ? 1.0 : 0.0);
    gl.uniform1f(uniforms.uShowContours, showContours ? 1.0 : 0.0);
    gl.uniform1f(uniforms.uContourInterval, contourInterval);
    gl.uniform1f(uniforms.uRtcZ, dataset.rtcOffset?.[2] || 0);

    const az = (sunAzimuth * Math.PI) / 180;
    const el = (sunElevation * Math.PI) / 180;
    const sx = Math.cos(el) * Math.sin(az);
    const sy = Math.cos(el) * Math.cos(az);
    const sz = Math.sin(el);
    const sInv = 1.0 / (Math.hypot(sx, sy, sz) || 1);
    gl.uniform3f(uniforms.uSunDir, sx * sInv, sy * sInv, sz * sInv);

    gl.uniform1f(uniforms.uClipEnabled, clipBounds ? 1.0 : 0.0);
    const cMin = clipBounds?.min || dataset.localBounds.min;
    const cMax = clipBounds?.max || dataset.localBounds.max;
    gl.uniform3f(uniforms.uClipMin, cMin[0] - 0.01, cMin[1] - 0.01, cMin[2] - 0.01);
    gl.uniform3f(uniforms.uClipMax, cMax[0] + 0.01, cMax[1] + 0.01, cMax[2] + 0.01);
    gl.uniform1f(uniforms.uHasHiddenClasses, hiddenClasses && hiddenClasses.size > 0 ? 1.0 : 0.0);

    gl.uniform1f(uniforms.uHasRGB, dataset.hasRGB ? 1.0 : 0.0);
    gl.uniform1f(uniforms.uDarkTheme, isDark ? 1.0 : 0.0);
    gl.uniform1f(uniforms.uTintMonuments, tintMonumentPoints && monumentOverlays.length > 0 ? 1.0 : 0.0);
    // Only use 2-pass translucent canopy rendering when Translucent Canopy mode is explicitly active
    const useTwoPassCanopy = Boolean(canopyOverlay);
    gl.uniform1f(uniforms.uCanopyOpacity, Math.max(0.05, Math.min(1.0, canopyOpacity)));
    gl.uniform1f(uniforms.uCanopyGreenTint, canopyOverlay ? 1.0 : 0.0);
    gl.uniform1f(
      uniforms.uMinCanopyNorm,
      dataset.hasPairedCanopy ? Math.max(0, minCanopyHeight) / 25.0 : 0.0
    );

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rampTex);
    gl.uniform1i(uniforms.uRampTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, classTex);
    gl.uniform1i(uniforms.uClassTex, 1);

    // Responsive interactive LOD: subsample smoothly during active orbit/zoom (higher fill splat),
    // then snap immediately back to full pointBudget on pointer/wheel settle.
    const interactiveCap = useTwoPassCanopy ? 240000 : 300000;
    const effectiveBudget =
      isInteracting && dataset.pointCount > interactiveCap
        ? Math.min(pointBudget, interactiveCap)
        : Math.max(1000, pointBudget);
    const ratio = Math.min(1, effectiveBudget / Math.max(1, dataset.pointCount));

    // Extract 6 frustum planes once per frame to skip off-screen spatial chunks when zoomed in
    const frustumPlanes = extractFrustumPlanes(mvp);

    let drawn = 0;
    const chunks = dataset.chunks && dataset.chunks.length > 0
      ? dataset.chunks
      : [{ offset: 0, count: dataset.pointCount }];

    const drawAllChunks = () => {
      let c = 0;
      for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i];
        if (ch.bounds) {
          const [cx, cy, cz] = ch.bounds.center;
          const r = ch.bounds.radius * Math.max(1.0, zScale) + 2.0;
          if (!isSphereInFrustum(frustumPlanes, cx, cy, cz * zScale, r)) {
            continue;
          }
        }
        const countToDraw = Math.max(1, Math.min(ch.count, Math.floor(ch.count * ratio)));
        gl.drawArrays(gl.POINTS, ch.offset, countToDraw);
        c += countToDraw;
      }
      return c;
    };

    if (useTwoPassCanopy) {
      // Pass 1: Opaque bare-earth ground, structures, and water
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform1f(uniforms.uPassMode, 1.0);
      drawn = drawAllChunks();

      // Pass 2: Translucent green canopy floating over bare-earth relief
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1f(uniforms.uPassMode, 2.0);
      drawAllChunks();

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    } else {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform1f(uniforms.uPassMode, 0.0);
      drawn = drawAllChunks();
    }

    if (state.isWebGL2 && state.pointVao) {
      gl.bindVertexArray(null);
    }

    if (renderedCountRef.current !== drawn) {
      renderedCountRef.current = drawn;
      setRenderedCount(drawn);
    }

    // Draw terrain-draped 3D OS National Grid lines when enabled
    // Two-pass rendering: subtle x-ray pass under canopy/hills + bright depth-tested pass on open ground
    if (showNationalGrid && state.gridBuffer && state.gridVertexCount > 0) {
      gl.useProgram(state.overlayProgram);
      gl.uniformMatrix4fv(state.overlayUniforms.uMVP, false, mvp);
      gl.uniform1f(state.overlayUniforms.uZScale, zScale);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      const posLoc = state.overlayAttribs.aPosition;
      gl.enableVertexAttribArray(posLoc);
      gl.bindBuffer(gl.ARRAY_BUFFER, state.gridBuffer);
      gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);

      // Pass 1: Soft x-ray grid visible beneath dense canopy and solid point tiles
      gl.disable(gl.DEPTH_TEST);
      if (isDark) {
        gl.uniform4f(state.overlayUniforms.uColor, 0.65, 0.71, 0.99, 0.28);
      } else {
        gl.uniform4f(state.overlayUniforms.uColor, 0.26, 0.22, 0.79, 0.26);
      }
      gl.drawArrays(gl.LINES, 0, state.gridVertexCount);

      // Pass 2: Crisp depth-tested surface grid on open terrain
      gl.enable(gl.DEPTH_TEST);
      if (isDark) {
        gl.uniform4f(state.overlayUniforms.uColor, 0.72, 0.78, 1.0, 0.92);
      } else {
        gl.uniform4f(state.overlayUniforms.uColor, 0.26, 0.22, 0.79, 0.88);
      }
      gl.drawArrays(gl.LINES, 0, state.gridVertexCount);

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // Draw batched 3D depth-tested Historic England Scheduled Monument & World Heritage ribbons/outlines
    const bo = state.batchedOverlays;
    const hasBatched =
      bo && (bo.smCurtainCount > 0 || bo.smOutlineCount > 0 || bo.whsCurtainCount > 0 || bo.whsOutlineCount > 0);
    if (hasBatched || (state.pinBuffer && state.pinVertexCount > 0)) {
      gl.useProgram(state.overlayProgram);
      gl.uniformMatrix4fv(state.overlayUniforms.uMVP, false, mvp);
      gl.uniform1f(state.overlayUniforms.uZScale, zScale);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);

      const posLoc = state.overlayAttribs.aPosition;
      gl.enableVertexAttribArray(posLoc);

      if (bo) {
        if (bo.smCurtainCount > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, bo.smCurtain);
          gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
          gl.uniform4f(state.overlayUniforms.uColor, 0.9, 0.16, 0.2, 0.22);
          gl.drawArrays(gl.TRIANGLES, 0, bo.smCurtainCount);
        }
        if (bo.smOutlineCount > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, bo.smOutline);
          gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
          gl.uniform4f(state.overlayUniforms.uColor, 1.0, 0.28, 0.32, 0.95);
          gl.drawArrays(gl.LINES, 0, bo.smOutlineCount);
        }
        if (bo.whsCurtainCount > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, bo.whsCurtain);
          gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
          gl.uniform4f(state.overlayUniforms.uColor, 0.58, 0.25, 0.92, 0.16);
          gl.drawArrays(gl.TRIANGLES, 0, bo.whsCurtainCount);
        }
        if (bo.whsOutlineCount > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, bo.whsOutline);
          gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
          gl.uniform4f(state.overlayUniforms.uColor, 0.72, 0.45, 1.0, 0.92);
          gl.drawArrays(gl.LINES, 0, bo.whsOutlineCount);
        }
      }

      // Draw 3D Listed Building amber beacon stems
      if (state.pinBuffer && state.pinVertexCount > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, state.pinBuffer);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        gl.uniform4f(state.overlayUniforms.uColor, 0.96, 0.68, 0.12, 0.92);
        gl.drawArrays(gl.LINES, 0, state.pinVertexCount);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // Draw 3D LAZ chunk / tile bounding boxes when Chunk Inspector is enabled
    if (showChunkInspector && state.chunkBuffers && state.chunkBuffers.length > 0) {
      gl.useProgram(state.overlayProgram);
      gl.uniformMatrix4fv(state.overlayUniforms.uMVP, false, mvp);
      gl.uniform1f(state.overlayUniforms.uZScale, zScale);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);

      const posLoc = state.overlayAttribs.aPosition;
      gl.enableVertexAttribArray(posLoc);

      for (const cb of state.chunkBuffers) {
        const cbKey = cb.kind === 'file' ? `file:${cb.tileIndex}` : `spatial:${cb.chunkId}`;
        const isHovered = hoveredChunkKey === cbKey;
        gl.bindBuffer(gl.ARRAY_BUFFER, cb.buf);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
        if (isHovered) {
          gl.uniform4f(state.overlayUniforms.uColor, 1.0, 0.92, 0.25, 0.98);
        } else {
          gl.uniform4f(state.overlayUniforms.uColor, cb.rgb[0], cb.rgb[1], cb.rgb[2], 0.72);
        }
        gl.drawArrays(gl.LINES, 0, cb.count);
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }, [
    dataset,
    camera,
    viewportSize,
    colourMode,
    elevationRamp,
    pointBudget,
    pointSize,
    intensityGamma,
    zScale,
    smoothSurface,
    showContours,
    contourInterval,
    sunAzimuth,
    sunElevation,
    hiddenClasses,
    clipBounds,
    isDark,
    isInteracting,
    monumentOverlays,
    whsOverlays,
    listedBuildingPins,
    monumentPointMask,
    tintMonumentPoints,
    canopyOverlay,
    canopyOpacity,
    minCanopyHeight,
    showNationalGrid,
    nationalGrid3D,
    showChunkInspector,
    hoveredChunkKey,
  ]);

  // Schedule draw via rAF when dependencies update
  useEffect(() => {
    const id = requestAnimationFrame(drawScene);
    return () => cancelAnimationFrame(id);
  }, [drawScene]);

  useImperativeHandle(
    ref,
    () => ({
      captureSnapshot: () => {
        drawScene();
        return canvasRef.current?.toDataURL('image/png') || null;
      },
    }),
    [drawScene]
  );

  // Pointer & wheel interaction handlers
  const handlePointerDown = (e) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Measurement or Transect picking on left-click without modifiers
    if ((activeTool === 'measure' || activeTool === 'profile') && e.button === 0 && !e.shiftKey) {
      if (dataset && lastMvpRef.current) {
        const picked = pickPointOnCloud(
          dataset,
          lastMvpRef.current,
          viewportSize.width,
          viewportSize.height,
          x,
          y,
          {
            hiddenClasses,
            clipMin: clipBounds?.min,
            clipMax: clipBounds?.max,
          }
        );
        if (picked) {
          if (activeTool === 'measure') onMeasurePoint?.(picked);
          if (activeTool === 'profile') onTransectPoint?.(picked);
          return;
        }
      }
    }

    e.currentTarget.setPointerCapture?.(e.pointerId);
    const mode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
    dragRef.current = {
      mode,
      button: e.button,
      downX: e.clientX,
      downY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      movedPx: 0,
    };
    setIsInteracting(true);
  };

  const handlePointerMove = (e) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (dragRef.current) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      dragRef.current.movedPx += Math.hypot(dx, dy);

      // Coalesce high-frequency pointermove events (120–240Hz trackpads/mice) to 1 camera update per rAF
      pendingDragRef.current.mode = dragRef.current.mode;
      pendingDragRef.current.dx += dx;
      pendingDragRef.current.dy += dy;
      if (!dragRafRef.current) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          const { mode, dx: pdx, dy: pdy } = pendingDragRef.current;
          pendingDragRef.current.dx = 0;
          pendingDragRef.current.dy = 0;
          if (pdx === 0 && pdy === 0) return;
          if (mode === 'orbit') {
            onOrbit?.(-pdx * 0.0065, pdy * 0.0065);
          } else {
            onPan?.(-pdx, pdy);
          }
        });
      }
      return;
    }

    // Throttled hover coordinate & LAZ chunk probe when measure, profile, or chunk inspector is active
    if (
      (activeTool === 'measure' || activeTool === 'profile' || showChunkInspector) &&
      dataset &&
      lastMvpRef.current
    ) {
      const now = performance.now();
      if (now - hoverProbeTimeRef.current < 55) return;
      hoverProbeTimeRef.current = now;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const picked = pickPointOnCloud(
        dataset,
        lastMvpRef.current,
        viewportSize.width,
        viewportSize.height,
        x,
        y,
        {
          hiddenClasses,
          clipMin: clipBounds?.min,
          clipMax: clipBounds?.max,
          maxRadiusPx: showChunkInspector ? 24 : 14,
        }
      );
      setHoverInfo(picked ? { ...picked, screenX: x, screenY: y } : null);
    } else if (hoverInfo) {
      setHoverInfo(null);
    }
  };

  const handlePointerUp = (e) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setIsInteracting(false);

    // Click-to-inspect superimposed 3D Scheduled Monuments, Listed Buildings, or World Heritage Sites
    // (works even when floating labels are turned OFF!)
    if (
      drag &&
      drag.button === 0 &&
      drag.movedPx < 5 &&
      activeTool === 'orbit' &&
      dataset &&
      lastMvpRef.current &&
      (monumentOverlays.length > 0 || whsOverlays.length > 0 || listedBuildingPins.length > 0)
    ) {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect) {
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;

        // 1. Check nearby 3D Listed Building pins first
        let bestPin = null;
        let bestPinDist = 15;
        for (const pin of listedBuildingPins) {
          const p = projectPoint(
            [pin.topPosition[0], pin.topPosition[1], pin.topPosition[2] * zScale],
            lastMvpRef.current,
            viewportSize.width,
            viewportSize.height
          );
          if (!p || !p.visible) continue;
          const d = Math.hypot(p.x - cx, p.y - cy);
          if (d < bestPinDist) {
            bestPinDist = d;
            bestPin = pin;
          }
        }
        if (bestPin) {
          onSelectHeritageFeature?.(bestPin.feature);
          return;
        }

        // 2. Pick 3D point on cloud and test point-in-polygon against Scheduled Monuments then WHS
        const picked = pickPointOnCloud(
          dataset,
          lastMvpRef.current,
          viewportSize.width,
          viewportSize.height,
          cx,
          cy,
          {
            hiddenClasses,
            clipMin: clipBounds?.min,
            clipMax: clipBounds?.max,
            maxRadiusPx: 22,
          }
        );
        if (picked) {
          const hitSm = findHeritageOverlayAtLocalXY(picked.local[0], picked.local[1], monumentOverlays);
          if (hitSm) {
            onSelectHeritageFeature?.(hitSm.feature);
            return;
          }
          const hitWhs = findHeritageOverlayAtLocalXY(picked.local[0], picked.local[1], whsOverlays);
          if (hitWhs) {
            onSelectHeritageFeature?.(hitWhs.feature);
            return;
          }
        }
      }
    }
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.1 : 0.91;
    if (!isInteracting) setIsInteracting(true);
    if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = setTimeout(() => {
      if (!dragRef.current) setIsInteracting(false);
    }, 140);
    onZoom?.(factor);
  };

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    };
  }, []);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer?.files?.length) {
      onDropFiles?.(e.dataTransfer.files);
    }
  };

  // Memoize projected MVP for SVG overlays so we don't recompute camera matrices twice per render
  const currentMvp = useMemo(() => {
    if (!dataset) return null;
    const aspect = viewportSize.width / Math.max(1, viewportSize.height);
    return computeCameraMatrices(camera, aspect, dataset.localBounds.radius).mvp;
  }, [dataset, camera, viewportSize.width, viewportSize.height]);

  // Compute which .laz tiles / spatial chunks are currently inside the viewport frustum
  const activeViewportChunks = useMemo(() => {
    if (!showChunkInspector || !currentMvp || chunkItems.length === 0) return [];
    const planes = extractFrustumPlanes(currentMvp);
    return chunkItems.filter((item) => {
      const [cx, cy, cz] = item.bounds.center;
      const r = item.bounds.radius * Math.max(1.0, zScale) + 2.0;
      return isSphereInFrustum(planes, cx, cy, cz * zScale, r);
    });
  }, [showChunkInspector, currentMvp, chunkItems, zScale]);

  const projZ = (pt) => [pt[0], pt[1], pt[2] * zScale];

  const projA =
    measurement?.a && currentMvp
      ? projectPoint(projZ(measurement.a.local), currentMvp, viewportSize.width, viewportSize.height)
      : null;
  const projB =
    measurement?.b && currentMvp
      ? projectPoint(projZ(measurement.b.local), currentMvp, viewportSize.width, viewportSize.height)
      : null;

  const tProjA =
    transect?.a && currentMvp
      ? projectPoint(projZ(transect.a.local), currentMvp, viewportSize.width, viewportSize.height)
      : null;
  const tProjB =
    transect?.b && currentMvp
      ? projectPoint(projZ(transect.b.local), currentMvp, viewportSize.width, viewportSize.height)
      : null;

  const hoverMarkerProj =
    profileHoverPoint && currentMvp
      ? projectPoint(projZ(profileHoverPoint), currentMvp, viewportSize.width, viewportSize.height)
      : null;

  const cursorClass =
    activeTool === 'measure' || activeTool === 'profile'
      ? 'cursor-crosshair'
      : isInteracting
        ? 'cursor-grabbing'
        : 'cursor-grab';

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onContextMenu={(e) => e.preventDefault()}
      className="relative h-full w-full select-none overflow-hidden bg-slate-300 dark:bg-slate-950"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        aria-label="Interactive 3D LiDAR point cloud viewport"
        className={`block h-full w-full touch-none ${cursorClass}`}
      />

      {/* SVG 3D Overlay Layer (Measurements, Elevation Transect Line, Hover Cursor) */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        width={viewportSize.width}
        height={viewportSize.height}
        aria-hidden="true"
      >
        {/* Clickable 3D LAZ Chunk / Tile Footprint Labels (clamped inside viewport, middle-ellipsized to preserve _partXXXX.laz) */}
        {showChunkInspector &&
          currentMvp &&
          activeViewportChunks.map((item) => {
            const isHovered =
              hoverInfo &&
              ((item.kind === 'file' && hoverInfo.tileIndex === item.tileIndex) ||
                (item.kind === 'spatial' && hoverInfo.chunkId === item.chunkId));
            const p = projectPoint(
              projZ([item.bounds.center[0], item.bounds.center[1], item.bounds.max[2] + 1.0]),
              currentMvp,
              viewportSize.width,
              viewportSize.height
            );
            if (!p || !p.visible) return null;
            const rawText = item.shortLabel || item.label;
            const text =
              rawText.length > 38
                ? `${rawText.slice(0, 17)}…${rawText.slice(-19)}`
                : rawText;
            const boxW = Math.max(74, Math.min(viewportSize.width - 16, text.length * 5.9 + 18));
            const clampedX = Math.max(
              boxW * 0.5 + 8,
              Math.min(viewportSize.width - boxW * 0.5 - 8, p.x)
            );
            const clampedY = Math.max(16, Math.min(viewportSize.height - 34, p.y));
            return (
              <g
                key={item.id}
                transform={`translate(${clampedX.toFixed(1)}, ${clampedY.toFixed(1)})`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onFocusLocalPoint?.(item.bounds.center);
                }}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
              >
                <title>{`${item.label} (${item.pointCount.toLocaleString()} pts) — Click to focus`}</title>
                <rect
                  x={(-boxW * 0.5).toFixed(1)}
                  y="-9"
                  width={boxW.toFixed(1)}
                  height="17"
                  rx="3"
                  fill={isHovered ? 'rgba(250, 204, 21, 0.95)' : 'rgba(15, 23, 42, 0.88)'}
                  stroke={isHovered ? '#0f172a' : item.color}
                  strokeWidth={isHovered ? '1.4' : '1.1'}
                />
                <text
                  x="0"
                  y="2.5"
                  textAnchor="middle"
                  fill={isHovered ? '#0f172a' : '#f8fafc'}
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  {text}
                </text>
              </g>
            );
          })}

        {/* OS National Grid Labels (independently toggleable from grid lines) */}
        {showNationalGrid &&
          showGridLabels &&
          currentMvp &&
          nationalGrid3D?.labels?.map((lbl) => {
            const p = projectPoint(projZ(lbl.position), currentMvp, viewportSize.width, viewportSize.height);
            if (!p || !p.visible) return null;
            const isGridRef = lbl.kind === 'grid';
            const boxW = Math.max(54, lbl.text.length * 6.4 + 12);
            return (
              <g key={lbl.id} transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}>
                <rect
                  x={(-boxW * 0.5).toFixed(1)}
                  y="-9"
                  width={boxW.toFixed(1)}
                  height="16"
                  rx="2.5"
                  fill={isGridRef ? 'rgba(49, 46, 129, 0.86)' : 'rgba(15, 23, 42, 0.78)'}
                  stroke={isGridRef ? '#a5b4fc' : '#64748b'}
                  strokeWidth="0.75"
                />
                <text
                  x="0"
                  y="2"
                  textAnchor="middle"
                  fill={isGridRef ? '#e0e7ff' : '#cbd5e1'}
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={isGridRef ? '700' : '500'}
                >
                  {lbl.text}
                </text>
              </g>
            );
          })}

        {/* Clickable 3D Listed Building Diamond Pins */}
        {currentMvp &&
          listedBuildingPins.map((pin) => {
            const isSel = selectedMonumentId && pin.listEntry === selectedMonumentId;
            const p = projectPoint(
              projZ(pin.topPosition),
              currentMvp,
              viewportSize.width,
              viewportSize.height
            );
            if (!p || !p.visible) return null;
            const shortTag = pin.grade ? `Gr ${pin.grade}` : 'LB';
            return (
              <g
                key={pin.id}
                transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectHeritageFeature?.(pin.feature);
                }}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
              >
                <title>{`${pin.name}${pin.grade ? ` (Grade ${pin.grade})` : ''} — Click for details`}</title>
                <polygon
                  points="0,-6.5 6.5,0 0,6.5 -6.5,0"
                  fill={isSel ? '#fde047' : '#f59e0b'}
                  stroke="#0f172a"
                  strokeWidth={isSel ? '1.8' : '1.2'}
                />
                {showMonumentLabels && (
                  <g transform="translate(0, -14)">
                    <rect
                      x="-24"
                      y="-8"
                      width="48"
                      height="14"
                      rx="2.5"
                      fill="rgba(120, 53, 15, 0.88)"
                      stroke={isSel ? '#fde047' : '#f59e0b'}
                      strokeWidth="0.85"
                    />
                    <text
                      x="0"
                      y="2"
                      textAnchor="middle"
                      fill="#fef3c7"
                      fontSize="8.5"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {shortTag}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

        {/* Clickable Pinned 3D World Heritage Site Labels */}
        {showMonumentLabels &&
          currentMvp &&
          whsOverlays.map((whs) => {
            const isSel = selectedMonumentId && whs.listEntry === selectedMonumentId;
            const centroidProj = projectPoint(
              projZ(whs.centroid),
              currentMvp,
              viewportSize.width,
              viewportSize.height
            );
            if (!centroidProj || !centroidProj.visible) return null;
            const labelText = `WHS: ${whs.name.slice(0, 22)}`;
            const boxW = Math.max(92, labelText.length * 6.2 + 16);
            return (
              <g
                key={whs.id}
                transform={`translate(${centroidProj.x.toFixed(1)}, ${centroidProj.y.toFixed(1)})`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectHeritageFeature?.(whs.feature);
                }}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
              >
                <title>{`${whs.name} (World Heritage Site) — Click for details`}</title>
                <rect
                  x={(-boxW * 0.5).toFixed(1)}
                  y="-10"
                  width={boxW.toFixed(1)}
                  height="18"
                  rx="3"
                  fill={isSel ? 'rgba(107, 33, 168, 0.95)' : 'rgba(88, 28, 135, 0.88)'}
                  stroke={isSel ? '#fde047' : '#c084fc'}
                  strokeWidth={isSel ? '1.3' : '0.9'}
                />
                <text
                  x="0"
                  y="2"
                  textAnchor="middle"
                  fill="#f3e8ff"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {labelText}
                </text>
              </g>
            );
          })}

        {/* Clickable Pinned 3D NHLE Scheduled Monument Centroid Labels */}
        {showMonumentLabels &&
          currentMvp &&
          monumentOverlays.map((mon) => {
            const isSel = selectedMonumentId && mon.listEntry === selectedMonumentId;
            const centroidProj = projectPoint(
              projZ(mon.centroid),
              currentMvp,
              viewportSize.width,
              viewportSize.height
            );
            if (!centroidProj || !centroidProj.visible) return null;
            const labelText = mon.listEntry ? `SM ${mon.listEntry}` : mon.name.slice(0, 18);
            const boxW = Math.max(78, labelText.length * 6.5 + 16);
            return (
              <g
                key={mon.id}
                transform={`translate(${centroidProj.x.toFixed(1)}, ${centroidProj.y.toFixed(1)})`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectHeritageFeature?.(mon.feature);
                }}
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
              >
                <title>{`${mon.name} (${labelText}) — Click for details`}</title>
                <rect
                  x={(-boxW * 0.5).toFixed(1)}
                  y="-10"
                  width={boxW.toFixed(1)}
                  height="18"
                  rx="3"
                  fill={isSel ? 'rgba(153, 27, 27, 0.94)' : 'rgba(127, 29, 29, 0.86)'}
                  stroke={isSel ? '#fde047' : '#ef4444'}
                  strokeWidth={isSel ? '1.2' : '0.9'}
                />
                <text
                  x="0"
                  y="2"
                  textAnchor="middle"
                  fill="#fee2e2"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {labelText}
                </text>
              </g>
            );
          })}

        {/* Measurement Line & Endpoints */}
        {projA && projA.visible && (
          <circle cx={projA.x} cy={projA.y} r="5" fill="#f59e0b" stroke="#0f172a" strokeWidth="1.5" />
        )}
        {projB && projB.visible && (
          <circle cx={projB.x} cy={projB.y} r="5" fill="#f59e0b" stroke="#0f172a" strokeWidth="1.5" />
        )}
        {projA && projB && projA.visible && projB.visible && (
          <>
            <line
              x1={projA.x}
              y1={projA.y}
              x2={projB.x}
              y2={projB.y}
              stroke="#fbbf24"
              strokeWidth="2"
              strokeDasharray="5 3"
            />
            <g transform={`translate(${(projA.x + projB.x) * 0.5}, ${(projA.y + projB.y) * 0.5 - 12})`}>
              <rect
                x="-52"
                y="-13"
                width="104"
                height="22"
                rx="4"
                fill="rgba(15, 23, 42, 0.88)"
                stroke="#f59e0b"
                strokeWidth="1"
              />
              <text
                x="0"
                y="2"
                textAnchor="middle"
                fill="#fef3c7"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                {measurement.distance3D.toFixed(2)} m
              </text>
            </g>
          </>
        )}

        {/* Elevation Profile Transect Line */}
        {tProjA && tProjA.visible && (
          <>
            <circle cx={tProjA.x} cy={tProjA.y} r="5.5" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.5" />
            <text
              x={tProjA.x + 8}
              y={tProjA.y - 6}
              fill="#38bdf8"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
            >
              A
            </text>
          </>
        )}
        {tProjB && tProjB.visible && (
          <>
            <circle cx={tProjB.x} cy={tProjB.y} r="5.5" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.5" />
            <text
              x={tProjB.x + 8}
              y={tProjB.y - 6}
              fill="#38bdf8"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
            >
              B
            </text>
          </>
        )}
        {tProjA && tProjB && tProjA.visible && tProjB.visible && (
          <line
            x1={tProjA.x}
            y1={tProjA.y}
            x2={tProjB.x}
            y2={tProjB.y}
            stroke="#38bdf8"
            strokeWidth="2.5"
          />
        )}

        {/* Linked Hover Point from Profile Drawer */}
        {hoverMarkerProj && hoverMarkerProj.visible && (
          <circle
            cx={hoverMarkerProj.x}
            cy={hoverMarkerProj.y}
            r="6"
            fill="#f43f5e"
            stroke="#ffffff"
            strokeWidth="2"
          />
        )}
      </svg>

      {/* Top-Right HUD: North Compass Badge + LiDAR Pane Fullscreen Button */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
        <div
          className="pointer-events-none flex items-center gap-2 rounded-lg border border-slate-300 bg-white/95 px-2.5 py-1.5 text-[11px] font-mono text-slate-800 shadow-sm backdrop-blur dark:border-slate-700/80 dark:bg-slate-900/85 dark:text-slate-200"
          title="Orientation compass (North)"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            style={{ transform: `rotate(${(-camera.yaw * 180) / Math.PI}deg)` }}
            aria-hidden="true"
          >
            <polygon points="12,2 16,13 12,11 8,13" fill="#dc2626" />
            <polygon points="12,22 16,13 12,15 8,13" fill="#64748b" />
          </svg>
          <span className="font-semibold">N</span>
          <span className="text-slate-400">·</span>
          <span>Pitch {Math.round((camera.pitch * 180) / Math.PI)}°</span>
        </div>

        {onToggleLidarFullscreen && (
          <button
            type="button"
            onClick={onToggleLidarFullscreen}
            title={isLidarFullscreen ? 'Exit LiDAR full screen' : 'View LiDAR data pane full screen'}
            aria-label={isLidarFullscreen ? 'Exit LiDAR pane full screen' : 'Enter LiDAR pane full screen'}
            className="inline-flex h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white/95 px-2.5 text-[11px] font-semibold text-slate-800 shadow-sm backdrop-blur transition-colors hover:border-[#4338ca]/60 hover:bg-[#eef2ff] hover:text-[#4338ca] dark:border-slate-700/80 dark:bg-slate-900/85 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-[#f0c77e] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32]"
          >
            {isLidarFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{isLidarFullscreen ? 'Exit Full' : 'Full Screen'}</span>
          </button>
        )}
      </div>

      {/* Active Viewport LAZ Chunk / Tile Inspector Card */}
      {showChunkInspector && dataset && (
        <div className="absolute left-3 top-3 z-20 w-80 max-w-[calc(100%-240px)] rounded-lg border border-slate-300 bg-white/95 p-2.5 text-xs text-slate-900 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5 dark:border-slate-800">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#4338ca] dark:text-[#a5b4fc]">
              <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Viewport Chunks ({activeViewportChunks.length}/{chunkItems.length})</span>
            </span>
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {dataset.tiles?.length > 1 ? 'LAZ Tiles' : 'Spatial Grid'}
            </span>
          </div>

          <div className="mt-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[10px] dark:border-slate-800 dark:bg-slate-950/70">
            {hoverInfo ? (
              <div className="space-y-0.5">
                <div className="flex items-start gap-1.5 font-semibold text-slate-900 dark:text-amber-300">
                  <span
                    className="mt-1 inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: hoverInfo.tileColor || '#38bdf8' }}
                  />
                  <span className="break-all leading-snug" title={hoverInfo.tileName || ''}>
                    {hoverInfo.tileName || 'Active Cloud'}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  {hoverInfo.chunkId ? `Chunk ${hoverInfo.chunkId} · ` : ''}
                  E {hoverInfo.world[0].toFixed(1)} · N {hoverInfo.world[1].toFixed(1)} · Z{' '}
                  {hoverInfo.world[2].toFixed(1)}m
                </div>
              </div>
            ) : (
              <span className="text-slate-600 dark:text-slate-400">
                Hover over any part of the cloud to identify its active .laz chunk
              </span>
            )}
          </div>

          {activeViewportChunks.length > 0 && (
            <div className="lidar-scroll mt-1.5 max-h-40 space-y-0.5 overflow-y-auto pr-0.5">
              {activeViewportChunks.map((item) => {
                const isHovered =
                  hoverInfo &&
                  ((item.kind === 'file' && hoverInfo.tileIndex === item.tileIndex) ||
                    (item.kind === 'spatial' && hoverInfo.chunkId === item.chunkId));
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onFocusLocalPoint?.(item.bounds.center)}
                    className={`flex w-full items-start justify-between gap-2 rounded px-1.5 py-1 text-left font-mono text-[10px] transition-colors ${
                      isHovered
                        ? 'bg-amber-100 font-semibold text-amber-950 dark:bg-amber-500/20 dark:text-amber-200'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                    title={`Focus 3D camera on ${item.label}`}
                  >
                    <span className="flex min-w-0 items-start gap-1.5">
                      <span
                        className="mt-1 h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="break-all leading-tight">{item.label}</span>
                    </span>
                    <span className="shrink-0 text-slate-500 dark:text-slate-400">
                      {(item.pointCount / 1000).toFixed(0)}k
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Active Tool Guidance Pill */}
      {(activeTool === 'measure' || activeTool === 'profile') && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-amber-500/60 bg-white/95 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-md backdrop-blur dark:border-amber-500/40 dark:bg-slate-900/90 dark:text-amber-200">
          {activeTool === 'measure'
            ? measurement?.a && !measurement?.b
              ? 'Click a second point to complete 3D distance measurement'
              : 'Measure Mode: Click two points on the cloud (Shift+drag to pan)'
            : transect?.a && !transect?.b
              ? 'Click endpoint B to extract elevation cross-section profile'
              : 'Transect Mode: Click points A and B to slice an elevation profile'}
        </div>
      )}

      {/* Floating Interactive Heritage Info Popup Card (Scheduled Monuments / Listed Buildings / World Heritage Sites) */}
      {selectedMonument && (() => {
        const props = selectedMonument.properties || {};
        const desig = props.designation || (props.grade ? 'listed-building' : 'scheduled-monument');
        const isListed = desig === 'listed-building';
        const isWhs = desig === 'world-heritage';
        const badgeStyle = isWhs
          ? 'border-purple-300 bg-purple-50 text-purple-900 dark:border-purple-500/50 dark:bg-purple-600/20 dark:text-purple-200'
          : isListed
            ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/50 dark:bg-amber-600/20 dark:text-amber-200'
            : 'border-red-300 bg-red-50 text-red-900 dark:border-red-500/50 dark:bg-red-600/20 dark:text-red-200';
        const borderStyle = isWhs
          ? 'border-purple-400/70 dark:border-purple-500/50'
          : isListed
            ? 'border-amber-400/70 dark:border-amber-500/50'
            : 'border-red-400/70 dark:border-red-500/50';
        const desigLabel = isWhs
          ? 'World Heritage Site'
          : isListed
            ? `Listed Building${props.grade ? ` · Grade ${props.grade}` : ''}`
            : 'Scheduled Monument';

        return (
          <div
            role="dialog"
            aria-label={`${desigLabel} details`}
            className={`absolute right-3 top-14 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-lg border ${borderStyle} bg-white/95 p-3 text-xs text-slate-900 shadow-2xl backdrop-blur-md dark:bg-slate-900/95 dark:text-slate-100`}
          >
            <div className="flex items-start justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${badgeStyle}`}
              >
                {isWhs ? (
                  <Globe2 className="h-3 w-3" aria-hidden="true" />
                ) : isListed ? (
                  <Building2 className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Landmark className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{desigLabel}</span>
              </span>
              <button
                type="button"
                onClick={() => onSelectHeritageFeature?.(null)}
                aria-label="Close heritage details popup"
                className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-950 dark:text-white">
              {props.name || desigLabel}
            </h3>

            <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 border-t border-slate-200 pt-2 font-mono text-[10px] dark:border-slate-800">
              {props.listEntry && (
                <>
                  <dt className="text-slate-600 dark:text-slate-400">List Entry</dt>
                  <dd className="text-right font-semibold text-slate-950 dark:text-slate-100">{props.listEntry}</dd>
                </>
              )}
              {props.ngr && (
                <>
                  <dt className="text-slate-600 dark:text-slate-400">OS NGR</dt>
                  <dd className="text-right text-slate-800 dark:text-slate-200">{props.ngr}</dd>
                </>
              )}
              {props.listDate && (
                <>
                  <dt className="text-slate-600 dark:text-slate-400">{isWhs ? 'Inscribed' : 'Listed'}</dt>
                  <dd className="text-right text-slate-800 dark:text-slate-200">{props.listDate}</dd>
                </>
              )}
              {props.captureScale && (
                <>
                  <dt className="text-slate-600 dark:text-slate-400">Capture Scale</dt>
                  <dd className="text-right text-slate-800 dark:text-slate-200">1:{props.captureScale}</dd>
                </>
              )}
              {props.source && (
                <>
                  <dt className="text-slate-600 dark:text-slate-400">Source</dt>
                  <dd className="truncate text-right text-slate-700 dark:text-slate-300" title={props.source}>
                    {props.source}
                  </dd>
                </>
              )}
            </dl>

            {props.notes && (
              <p className="mt-2 line-clamp-3 border-t border-slate-200 pt-1.5 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:text-slate-300">
                {props.notes}
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[11px] dark:border-slate-800">
              {props.hyperlink ? (
                <a
                  href={props.hyperlink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#4338ca] hover:underline dark:text-sky-400 dark:hover:text-sky-300"
                >
                  <span>Historic England Entry</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => onFocusHeritagePoint?.(selectedMonument)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 px-2 py-1 font-medium text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <Crosshair className="h-3 w-3" aria-hidden="true" />
                <span>Focus 3D</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Measurement Readout Card */}
      {measurement?.a && measurement?.b && (
        <div className="pointer-events-none absolute bottom-10 left-3 rounded-lg border border-amber-500/60 bg-white/95 px-3 py-2 font-mono text-[11px] text-slate-900 shadow-lg backdrop-blur dark:border-amber-500/40 dark:bg-slate-900/90 dark:text-slate-100">
          <div className="font-semibold text-amber-800 dark:text-amber-400">
            3D Distance: {measurement.distance3D.toFixed(2)} m
          </div>
          <div className="mt-0.5 text-slate-700 dark:text-slate-300">
            Horiz ΔXY: {measurement.distance2D.toFixed(2)} m · Vert ΔZ: {measurement.deltaZ >= 0 ? '+' : ''}
            {measurement.deltaZ.toFixed(2)} m · Slope: {measurement.slopeDeg.toFixed(1)}°
          </div>
        </div>
      )}

      {/* Bottom HUD Status Bar (Rendered Points + World CRS Coordinates) */}
      <div className="pointer-events-none absolute bottom-2 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="rounded border border-slate-300 bg-white/95 px-2 py-0.5 text-slate-800 shadow-sm backdrop-blur dark:border-slate-700/80 dark:bg-slate-900/85 dark:text-slate-300">
          {hoverInfo ? (
            <span>
              {hoverInfo.tileName ? `${hoverInfo.tileName} · ` : ''}
              E {hoverInfo.world[0].toFixed(2)} · N {hoverInfo.world[1].toFixed(2)} · Z{' '}
              {hoverInfo.world[2].toFixed(2)} m
            </span>
          ) : dataset ? (
            <span>
              {dataset.metadata?.epsg || dataset.metadata?.crs || 'Local CRS'} · RTC (
              {dataset.rtcOffset[0].toFixed(0)}, {dataset.rtcOffset[1].toFixed(0)},{' '}
              {dataset.rtcOffset[2].toFixed(1)})
            </span>
          ) : (
            <span>No dataset loaded</span>
          )}
        </div>

        <div className="rounded border border-slate-300 bg-white/95 px-2 py-0.5 text-slate-800 shadow-sm backdrop-blur dark:border-slate-700/80 dark:bg-slate-900/85 dark:text-slate-300">
          {renderedCount.toLocaleString()} / {(dataset?.pointCount || 0).toLocaleString()} pts
        </div>
      </div>

      {/* Drag-and-Drop Overlay */}
      {isDragOver && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/80 text-white backdrop-blur-sm">
          <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-amber-400 bg-slate-900/90 px-8 py-6 text-center">
            <Upload className="mb-2 h-8 w-8 text-amber-400" />
            <p className="text-sm font-semibold">Drop one or multiple LiDAR / GeoTIFF / XML files</p>
            <p className="mt-1 text-xs text-slate-400">
              .laz, .las, .copc.laz, .tif/.tiff (DTM/DSM), .xml/.aux.xml, .ply, .xyz — 100% client-side
            </p>
          </div>
        </div>
      )}

      {/* WebGL Error Fallback */}
      {webglError && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/90 p-6 text-center text-sm text-rose-300">
          <div>
            <p className="font-semibold">WebGL Rendering Unavailable</p>
            <p className="mt-1 text-xs text-slate-400">{webglError}</p>
          </div>
        </div>
      )}
    </div>
  );
});
