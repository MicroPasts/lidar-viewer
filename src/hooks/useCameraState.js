import { useState, useCallback, useRef } from 'react';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export const CAMERA_PRESETS = [
  {
    id: 'oblique',
    label: 'Oblique Relief',
    yaw: -36 * DEG2RAD,
    pitch: 38 * DEG2RAD,
    distanceFactor: 1.55,
  },
  {
    id: 'plan',
    label: 'Top-Down Plan',
    yaw: 0,
    pitch: 89 * DEG2RAD,
    distanceFactor: 1.62,
  },
  {
    id: 'raking',
    label: 'Low Raking',
    yaw: -52 * DEG2RAD,
    pitch: 18 * DEG2RAD,
    distanceFactor: 1.38,
  },
  {
    id: 'south',
    label: 'South Elevation',
    yaw: 0,
    pitch: 24 * DEG2RAD,
    distanceFactor: 1.5,
  },
];

export function createDefaultCamera(bounds) {
  const center = bounds?.center || [0, 0, 0];
  const radius = Math.max(5, bounds?.radius || 85);
  return {
    target: [...center],
    yaw: -36 * DEG2RAD,
    pitch: 38 * DEG2RAD,
    distance: radius * 1.55,
    fov: 45,
  };
}

/**
 * Compute eye position in Z-up geospatial coordinates from orbit camera state.
 */
export function getCameraEye(cam) {
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);
  const sinY = Math.sin(cam.yaw);
  const cosY = Math.cos(cam.yaw);
  return [
    cam.target[0] + cam.distance * cosP * sinY,
    cam.target[1] - cam.distance * cosP * cosY,
    cam.target[2] + cam.distance * sinP,
  ];
}

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function multiplyMat4(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

/**
 * Compute column-major WebGL View, Projection, and ViewProjection matrices (Z-up).
 */
export function computeCameraMatrices(cam, aspect = 1.5, sceneRadius = 100) {
  const eye = getCameraEye(cam);
  const forward = normalize3([
    cam.target[0] - eye[0],
    cam.target[1] - eye[1],
    cam.target[2] - eye[2],
  ]);

  // Handle zenithal top-down view cleanly without gimbal singularity
  let worldUp = [0, 0, 1];
  if (Math.abs(dot3(forward, worldUp)) > 0.998) {
    worldUp = [-Math.sin(cam.yaw), Math.cos(cam.yaw), 0];
  }

  const right = normalize3(cross3(forward, worldUp));
  const up = normalize3(cross3(right, forward));

  const view = new Float32Array([
    right[0], up[0], -forward[0], 0,
    right[1], up[1], -forward[1], 0,
    right[2], up[2], -forward[2], 0,
    -dot3(right, eye), -dot3(up, eye), dot3(forward, eye), 1,
  ]);

  const f = 1.0 / Math.tan((cam.fov * DEG2RAD) / 2);
  const near = Math.max(0.1, cam.distance * 0.005);
  const far = Math.max(2000, cam.distance + sceneRadius * 8);
  const nf = 1 / (near - far);

  const proj = new Float32Array([
    f / Math.max(0.1, aspect), 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);

  const mvp = multiplyMat4(proj, view);
  return { view, proj, mvp, eye, right, up, forward };
}

/**
 * Extract 6 normalized Gribb-Hartmann frustum planes from a column-major MVP matrix
 * for fast per-chunk bounding-sphere culling.
 */
export function extractFrustumPlanes(m) {
  const planes = [
    [m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]], // left
    [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]], // right
    [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]], // bottom
    [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]], // top
    [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]], // near
    [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]], // far
  ];
  for (let i = 0; i < 6; i++) {
    const p = planes[i];
    const len = Math.hypot(p[0], p[1], p[2]) || 1;
    p[0] /= len;
    p[1] /= len;
    p[2] /= len;
    p[3] /= len;
  }
  return planes;
}

export function isSphereInFrustum(planes, cx, cy, cz, radius) {
  for (let i = 0; i < 6; i++) {
    const p = planes[i];
    if (p[0] * cx + p[1] * cy + p[2] * cz + p[3] < -radius) {
      return false;
    }
  }
  return true;
}

/**
 * Project a 3D local coordinate [x, y, z] into canvas pixel coordinates [px, py, ndcZ].
 */
export function projectPoint(point, mvp, width, height) {
  const x = point[0];
  const y = point[1];
  const z = point[2];
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
  const cz = mvp[2] * x + mvp[6] * y + mvp[10] * z + mvp[14];
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
  if (cw <= 0.0001) return null;
  const ndcX = cx / cw;
  const ndcY = cy / cw;
  const ndcZ = cz / cw;
  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (1 - (ndcY * 0.5 + 0.5)) * height,
    ndcZ,
    visible: ndcX >= -1.2 && ndcX <= 1.2 && ndcY >= -1.2 && ndcY <= 1.2 && ndcZ >= -1 && ndcZ <= 1,
  };
}

/**
 * Pick the closest visible 3D point in screen-space around (clickX, clickY).
 */
export function pickPointOnCloud(
  dataset,
  mvp,
  width,
  height,
  clickX,
  clickY,
  { hiddenClasses = new Set(), clipMin = null, clipMax = null, maxRadiusPx = 18 } = {}
) {
  if (!dataset || !dataset.pointCount) return null;
  const { positions, classifications, pointCount, chunks } = dataset;
  const hasHidden = Boolean(hiddenClasses && hiddenClasses.size > 0);
  const maxR2 = maxRadiusPx * maxRadiusPx;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  // Frustum-cull off-screen spatial chunks first so zoomed-in picking runs in <2 ms
  const frustumPlanes = extractFrustumPlanes(mvp);
  const ranges = [];
  let visibleTotal = 0;
  if (Array.isArray(chunks) && chunks.length > 0) {
    for (let c = 0; c < chunks.length; c++) {
      const ch = chunks[c];
      if (ch.bounds) {
        const [cx, cy, cz] = ch.bounds.center;
        if (!isSphereInFrustum(frustumPlanes, cx, cy, cz, ch.bounds.radius * 4.0 + 4.0)) {
          continue;
        }
      }
      ranges.push(ch);
      visibleTotal += ch.count;
    }
  } else {
    ranges.push({ offset: 0, count: pointCount, id: null });
    visibleTotal = pointCount;
  }

  const stride = visibleTotal > 120000 ? Math.ceil(visibleTotal / 120000) : 1;
  const m0 = mvp[0], m1 = mvp[1], m2 = mvp[2], m3 = mvp[3];
  const m4 = mvp[4], m5 = mvp[5], m6 = mvp[6], m7 = mvp[7];
  const m8 = mvp[8], m9 = mvp[9], m10 = mvp[10], m11 = mvp[11];
  const m12 = mvp[12], m13 = mvp[13], m14 = mvp[14], m15 = mvp[15];

  let bestScore = Infinity;
  let bestIdx = -1;
  let bestChunkId = null;

  for (let r = 0; r < ranges.length; r++) {
    const ch = ranges[r];
    const end = ch.offset + ch.count;
    for (let i = ch.offset; i < end; i += stride) {
      if (hasHidden && hiddenClasses.has(classifications[i])) continue;
      const i3 = i * 3;
      const x = positions[i3];
      const y = positions[i3 + 1];
      const z = positions[i3 + 2];
      if (clipMin && clipMax) {
        if (
          x < clipMin[0] || x > clipMax[0] ||
          y < clipMin[1] || y > clipMax[1] ||
          z < clipMin[2] || z > clipMax[2]
        ) {
          continue;
        }
      }

      const cw = m3 * x + m7 * y + m11 * z + m15;
      if (cw <= 0.001) continue;
      const invW = 1.0 / cw;
      const ndcX = (m0 * x + m4 * y + m8 * z + m12) * invW;
      const ndcY = (m1 * x + m5 * y + m9 * z + m13) * invW;
      if (ndcX < -1 || ndcX > 1 || ndcY < -1 || ndcY > 1) continue;

      const sx = (ndcX + 1.0) * halfW;
      const sy = (1.0 - ndcY) * halfH;
      const dx = sx - clickX;
      const dy = sy - clickY;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxR2) continue;

      const ndcZ = (m2 * x + m6 * y + m10 * z + m14) * invW;
      const score = d2 + (ndcZ + 1) * 4.0;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
        bestChunkId = ch.id || null;
      }
    }
  }

  if (bestIdx < 0) return null;
  const x = positions[bestIdx * 3];
  const y = positions[bestIdx * 3 + 1];
  const z = positions[bestIdx * 3 + 2];
  const tileIndex = dataset.tileIndices ? dataset.tileIndices[bestIdx] : 0;
  const tileMeta = dataset.tiles?.[tileIndex] || null;
  return {
    index: bestIdx,
    local: [x, y, z],
    world: [
      dataset.rtcOffset[0] + x,
      dataset.rtcOffset[1] + y,
      dataset.rtcOffset[2] + z,
    ],
    classification: classifications[bestIdx],
    intensity: dataset.intensities[bestIdx],
    tileIndex,
    tileName: tileMeta?.fileName || dataset.metadata?.fileName || null,
    tileColor: tileMeta?.color || '#38bdf8',
    chunkId: bestChunkId,
  };
}

export function useCameraState({ bounds = null, onCameraChange } = {}) {
  const [camera, setCamera] = useState(() => createDefaultCamera(bounds));
  const [bookmarks, setBookmarks] = useState([]);
  const onChangeRef = useRef(onCameraChange);
  const lastEmitRef = useRef(0);
  const emitTimerRef = useRef(null);
  onChangeRef.current = onCameraChange;

  const fireEmit = useCallback((nextCam) => {
    lastEmitRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const eye = getCameraEye(nextCam);
    onChangeRef.current?.({
      target: [...nextCam.target],
      eye,
      yawDeg: Math.round(nextCam.yaw * RAD2DEG),
      pitchDeg: Math.round(nextCam.pitch * RAD2DEG),
      distance: Number(nextCam.distance.toFixed(2)),
      fov: nextCam.fov,
    });
  }, []);

  // Throttle host camera-change DOM CustomEvents (~150ms) so dragging never triggers
  // 120Hz full host-page React re-renders while still delivering the exact final state.
  const emitChange = useCallback(
    (nextCam, immediate = false) => {
      if (!onChangeRef.current) return;
      if (emitTimerRef.current) clearTimeout(emitTimerRef.current);
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (immediate || now - lastEmitRef.current >= 150) {
        fireEmit(nextCam);
      } else {
        emitTimerRef.current = setTimeout(() => fireEmit(nextCam), 150);
      }
    },
    [fireEmit]
  );

  const updateCamera = useCallback(
    (updater, immediate = false) => {
      setCamera((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        emitChange(next, immediate);
        return next;
      });
    },
    [emitChange]
  );

  const resetCamera = useCallback(
    (targetBounds) => {
      const next = createDefaultCamera(targetBounds || bounds);
      updateCamera(next, true);
    },
    [bounds, updateCamera]
  );

  const applyPreset = useCallback(
    (presetId, targetBounds) => {
      const b = targetBounds || bounds;
      const preset = CAMERA_PRESETS.find((p) => p.id === presetId) || CAMERA_PRESETS[0];
      const radius = Math.max(5, b?.radius || 85);
      const center = b?.center || [0, 0, 0];
      updateCamera(
        (prev) => ({
          ...prev,
          target: [...center],
          yaw: preset.yaw,
          pitch: preset.pitch,
          distance: radius * preset.distanceFactor,
        }),
        true
      );
    },
    [bounds, updateCamera]
  );

  const orbitBy = useCallback(
    (deltaYaw, deltaPitch) => {
      updateCamera((prev) => ({
        ...prev,
        yaw: prev.yaw + deltaYaw,
        pitch: Math.max(0.04, Math.min(Math.PI * 0.495, prev.pitch + deltaPitch)),
      }));
    },
    [updateCamera]
  );

  const panBy = useCallback(
    (deltaRight, deltaForward) => {
      updateCamera((prev) => {
        const scale = prev.distance * 0.0018;
        const cosY = Math.cos(prev.yaw);
        const sinY = Math.sin(prev.yaw);
        // Right vector in XY plane is (cosY, sinY); Forward in XY plane is (-sinY, cosY)
        const dx = (deltaRight * cosY - deltaForward * sinY) * scale;
        const dy = (deltaRight * sinY + deltaForward * cosY) * scale;
        return {
          ...prev,
          target: [prev.target[0] + dx, prev.target[1] + dy, prev.target[2]],
        };
      });
    },
    [updateCamera]
  );

  const zoomBy = useCallback(
    (factor) => {
      const minD = Math.max(1.5, (bounds?.radius || 85) * 0.06);
      const maxD = Math.max(500, (bounds?.radius || 85) * 8);
      updateCamera((prev) => ({
        ...prev,
        distance: Math.max(minD, Math.min(maxD, prev.distance * factor)),
      }));
    },
    [bounds, updateCamera]
  );

  const focusTarget = useCallback(
    (targetXYZ) => {
      if (!Array.isArray(targetXYZ) || targetXYZ.length < 3) return;
      updateCamera((prev) => ({
        ...prev,
        target: [Number(targetXYZ[0]), Number(targetXYZ[1]), Number(targetXYZ[2])],
      }));
    },
    [updateCamera]
  );

  const saveBookmark = useCallback(
    (name) => {
      const id = `bm-${Date.now()}`;
      setBookmarks((prev) => [
        ...prev.slice(-5),
        {
          id,
          name: name || `View ${prev.length + 1}`,
          state: { ...camera, target: [...camera.target] },
        },
      ]);
    },
    [camera]
  );

  const serializeViewState = useCallback(() => JSON.stringify(camera), [camera]);

  const restoreViewState = useCallback(
    (raw) => {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && Array.isArray(parsed.target)) {
        updateCamera({
          target: [...parsed.target],
          yaw: Number(parsed.yaw) || 0,
          pitch: Number(parsed.pitch) || 0.6,
          distance: Number(parsed.distance) || 120,
          fov: Number(parsed.fov) || 45,
        });
      }
    },
    [updateCamera]
  );

  return {
    camera,
    bookmarks,
    resetCamera,
    applyPreset,
    orbitBy,
    panBy,
    zoomBy,
    focusTarget,
    saveBookmark,
    serializeViewState,
    restoreViewState,
  };
}
