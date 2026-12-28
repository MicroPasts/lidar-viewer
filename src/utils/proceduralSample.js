/**
 * Built-in procedural archaeological LiDAR dataset generator.
 * Produces a realistic Wessex chalk-downland landscape (160m x 160m, EPSG:27700)
 * featuring a Bronze Age bell barrow, multivallate enclosure rampart & ditch,
 * medieval ridge-and-furrow cultivation strips, ruined stone foundations,
 * a dew pond, and overhanging woodland canopy (ASPRS classes 2–6, 9) so users
 * can test canopy stripping ("Ground Only"), hillshade, and elevation transects offline.
 */

import { buildSpatialChunks } from './parsers';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Evaluate the synthetic bare-earth archaeological terrain elevation z(x, y) in meters.
 * Local coordinates span roughly [-80, 80] in X (East) and [-80, 80] in Y (North).
 */
export function evaluateChalkDownlandHeight(x, y) {
  // 1. Natural gently sloping chalk downland + shallow dry coombe valley
  let z =
    0.045 * x +
    0.032 * y +
    2.4 * Math.sin(x * 0.022 + 0.4) * Math.cos(y * 0.019 - 0.3) +
    0.75 * Math.sin((x + y) * 0.038);

  // 2. Bronze Age Bell Barrow centered at (-18, -14): mound + berm + ring ditch
  {
    const bx = x + 18;
    const by = y + 14;
    const r = Math.hypot(bx, by);
    // Central earthen mound (radius ~13m, height ~3.8m)
    const mound = 3.85 * Math.exp(-(r * r) / (2 * 6.8 * 6.8));
    // Surrounding concentric ring-ditch at radius ~17.5m
    const ditch = -1.15 * Math.exp(-Math.pow(r - 17.5, 2) / (2 * 2.1 * 2.1));
    // Subtle outer counterscarp bank at radius ~22m
    const outerBank = 0.42 * Math.exp(-Math.pow(r - 22.0, 2) / (2 * 1.9 * 1.9));
    z += mound + ditch + outerBank;
  }

  // 3. Smaller Satellite Bowl Barrow at (-42, -32)
  {
    const r = Math.hypot(x + 42, y + 32);
    z += 2.1 * Math.exp(-(r * r) / (2 * 4.5 * 4.5));
    z -= 0.65 * Math.exp(-Math.pow(r - 10.5, 2) / (2 * 1.4 * 1.4));
  }

  // 4. Iron Age Multivallate Hillfort / Enclosure Earthworks centered at (30, 26)
  {
    const ex = (x - 30) * 1.0;
    const ey = (y - 26) * 1.18;
    const r = Math.hypot(ex, ey);
    const angle = Math.atan2(ey, ex);
    // Staggered south-west entrance causeway around angle -2.35 rad
    const angleDiff = Math.atan2(Math.sin(angle + 2.35), Math.cos(angle + 2.35));
    const entranceMask = 1.0 - 0.88 * Math.exp(-(angleDiff * angleDiff) / (2 * 0.14 * 0.14));

    // Inner rampart bank (r ~ 24m)
    const innerBank = 2.65 * Math.exp(-Math.pow(r - 24.0, 2) / (2 * 2.5 * 2.5));
    // Deep V-shaped inner ditch (r ~ 30m)
    const innerDitch = -1.95 * Math.exp(-Math.pow(r - 30.0, 2) / (2 * 2.2 * 2.2));
    // Outer rampart bank (r ~ 36m)
    const outerBank = 1.65 * Math.exp(-Math.pow(r - 36.0, 2) / (2 * 2.3 * 2.3));
    // Subtle interior hut-circle platform scoops
    const hut1 = -0.38 * Math.exp(-(Math.pow(x - 24, 2) + Math.pow(y - 28, 2)) / (2 * 4.2 * 4.2));
    const hut2 = -0.32 * Math.exp(-(Math.pow(x - 36, 2) + Math.pow(y - 22, 2)) / (2 * 3.8 * 3.8));
    z += (innerBank + innerDitch + outerBank) * entranceMask + hut1 + hut2;
  }

  // 5. Medieval Ridge-and-Furrow earthworks across the northwest quadrant (x in [-72, -16], y in [10, 68])
  {
    const u = (x + 44) / 28;
    const v = (y - 39) / 28;
    const fieldEnvelope =
      Math.exp(-Math.pow(u, 6)) * Math.exp(-Math.pow(v, 6));
    if (fieldEnvelope > 0.005) {
      // Gentle reversed-S curve characteristic of medieval ox-plough teams
      const phase = (x + 2.6 * Math.sin((y - 39) * 0.075)) * ((Math.PI * 2) / 7.2);
      const ridge = 0.42 * Math.sin(phase) * fieldEnvelope;
      // Headland bank along southern edge of strips
      const headland = 0.45 * Math.exp(-Math.pow(y - 11.5, 2) / 5.5) * Math.exp(-Math.pow(u, 4));
      z += ridge + headland;
    }
  }

  // 6. Dew Pond depression in southeast quadrant (x ~ 42, y ~ -42)
  {
    const r = Math.hypot(x - 42, y + 42);
    if (r < 14) {
      const basin = -1.65 * Math.exp(-(r * r) / (2 * 5.2 * 5.2));
      const rim = 0.35 * Math.exp(-Math.pow(r - 9.5, 2) / (2 * 1.6 * 1.6));
      z += basin + rim;
    }
  }

  return z;
}

/**
 * Generate the complete offline synthetic LiDAR dataset.
 * @param {string} [variant='chalk-downland']
 */
export function generateProceduralLidarSample(variant = 'chalk-downland') {
  const rand = mulberry32(variant === 'hillfort' ? 198407 : 20260417);
  const gridN = 380; // 380 x 380 = 144,400 crisp bare-earth points
  const span = 160.0;
  const half = span * 0.5;
  const step = span / (gridN - 1);

  // British National Grid (EPSG:27700) realistic double-precision origin
  const rtcOffset = [412340.0, 142180.0, 124.5];

  // Estimate capacity: terrain + stone walls + trees + undergrowth
  const maxPoints = gridN * gridN + 50000;
  const pos = new Float32Array(maxPoints * 3);
  const norm = new Float32Array(maxPoints * 3);
  const col = new Uint8Array(maxPoints * 3);
  const inten = new Float32Array(maxPoints);
  const cls = new Uint8Array(maxPoints);
  const ret = new Uint8Array(maxPoints);

  let idx = 0;
  const classCounts = {};
  const returnCounts = { 1: 0, 2: 0, 3: 0 };

  const pushPoint = (x, y, z, nx, ny, nz, r, g, b, intensityVal, classCode, returnNum, numReturns) => {
    if (idx >= maxPoints) return;
    const p3 = idx * 3;
    pos[p3] = x;
    pos[p3 + 1] = y;
    pos[p3 + 2] = z;

    const len = Math.hypot(nx, ny, nz) || 1;
    norm[p3] = nx / len;
    norm[p3 + 1] = ny / len;
    norm[p3 + 2] = nz / len;

    col[p3] = Math.max(0, Math.min(255, Math.round(r)));
    col[p3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
    col[p3 + 2] = Math.max(0, Math.min(255, Math.round(b)));

    inten[idx] = Math.max(0, Math.min(1, intensityVal));
    cls[idx] = classCode;
    ret[idx] = ((returnNum & 0x0f) << 4) | (numReturns & 0x0f);

    classCounts[classCode] = (classCounts[classCode] || 0) + 1;
    returnCounts[returnNum] = (returnCounts[returnNum] || 0) + 1;
    idx++;
  };

  // Helper to check dew pond water level
  const pondFloorCenter = evaluateChalkDownlandHeight(42, -42);
  const pondWaterZ = pondFloorCenter + 0.95;

  // 1. Bare Earth + Dew Pond Water points
  const eps = 0.45;
  for (let iy = 0; iy < gridN; iy++) {
    for (let ix = 0; ix < gridN; ix++) {
      const jitterX = (rand() - 0.5) * step * 0.65;
      const jitterY = (rand() - 0.5) * step * 0.65;
      const x = -half + ix * step + jitterX;
      const y = -half + iy * step + jitterY;
      const zBase = evaluateChalkDownlandHeight(x, y);

      // Dew pond water check
      const dPond = Math.hypot(x - 42, y + 42);
      if (dPond < 7.2 && zBase < pondWaterZ) {
        const wz = pondWaterZ + (rand() - 0.5) * 0.02;
        pushPoint(
          x,
          y,
          wz,
          0,
          0,
          1,
          38 + rand() * 14,
          78 + rand() * 20,
          118 + rand() * 22,
          0.12 + rand() * 0.06,
          9, // ASPRS Water
          1,
          1
        );
        continue;
      }

      // Compute analytic finite-difference normal for razor-sharp hillshade
      const dzdx = (evaluateChalkDownlandHeight(x + eps, y) - evaluateChalkDownlandHeight(x - eps, y)) / (2 * eps);
      const dzdy = (evaluateChalkDownlandHeight(x, y + eps) - evaluateChalkDownlandHeight(x, y - eps)) / (2 * eps);
      const nx = -dzdx;
      const ny = -dzdy;
      const nz = 1.0;

      const microNoise = (rand() - 0.5) * 0.06;
      const z = zBase + microNoise;

      // Chalky downland grass colouring — paler chalk on steep banks & barrow slopes
      const slope = Math.min(1, Math.hypot(dzdx, dzdy) * 1.4);
      const rCol = 88 + slope * 82 + (rand() - 0.5) * 16;
      const gCol = 112 + slope * 58 + (rand() - 0.5) * 18;
      const bCol = 66 + slope * 72 + (rand() - 0.5) * 14;
      const intensityVal = 0.42 + slope * 0.34 + (rand() - 0.5) * 0.08;

      pushPoint(x, y, z, nx, ny, nz, rCol, gCol, bCol, intensityVal, 2, 1, 1);
    }
  }

  // 2. Ruined Romano-British Rectangular Stone Foundation / Field Barn (ASPRS Class 6: Building)
  // Positioned at (10, -34), rotated slightly
  const bCx = 10;
  const bCy = -34;
  const bAng = 0.24;
  const cosA = Math.cos(bAng);
  const sinA = Math.sin(bAng);
  const wallHalfL = 7.5;
  const wallHalfW = 4.6;
  const wallThick = 0.9;
  const bPoints = 4200;
  for (let i = 0; i < bPoints; i++) {
    // Sample along the 4 perimeter walls + interior cross-wall
    const edge = Math.floor(rand() * 5);
    let lx = 0;
    let ly = 0;
    if (edge === 0) {
      lx = (rand() * 2 - 1) * wallHalfL;
      ly = wallHalfW + (rand() - 0.5) * wallThick;
    } else if (edge === 1) {
      lx = (rand() * 2 - 1) * wallHalfL;
      ly = -wallHalfW + (rand() - 0.5) * wallThick;
    } else if (edge === 2) {
      lx = wallHalfL + (rand() - 0.5) * wallThick;
      ly = (rand() * 2 - 1) * wallHalfW;
    } else if (edge === 3) {
      lx = -wallHalfL + (rand() - 0.5) * wallThick;
      ly = (rand() * 2 - 1) * wallHalfW;
    } else {
      // Interior dividing wall
      lx = -1.5 + (rand() - 0.5) * 0.7;
      ly = (rand() * 2 - 1) * (wallHalfW - 0.5);
    }

    // Leave a doorway gap on the southern wall
    if (edge === 1 && Math.abs(lx - 1.8) < 1.1) continue;

    const wx = bCx + lx * cosA - ly * sinA;
    const wy = bCy + lx * sinA + ly * cosA;
    const groundZ = evaluateChalkDownlandHeight(wx, wy);
    // Ruined variable wall height (higher on west gable)
    const maxWallH = 1.6 + Math.max(0, (-lx / wallHalfL) * 1.1) + 0.35 * Math.sin(lx * 0.7);
    const h = rand() * maxWallH;
    const wz = groundZ + h;

    const isTop = h > maxWallH * 0.85;
    const nx = isTop ? 0 : (rand() - 0.5) * 0.7;
    const ny = isTop ? 0 : (rand() - 0.5) * 0.7;
    const nz = isTop ? 1 : 0.4;

    // Warm limestone / flint masonry tones
    const shade = 158 + (rand() - 0.5) * 34;
    pushPoint(
      wx,
      wy,
      wz,
      nx,
      ny,
      nz,
      shade + 12,
      shade + 4,
      shade - 12,
      0.72 + (rand() - 0.5) * 0.14,
      6, // ASPRS Building
      1,
      1
    );
  }

  // 3. Woodland Canopy & Hedgerow Scrub overhanging the hillfort ditch & barrow edge!
  // Stripping these with "Ground Only" (G) reveals the hidden earthworks underneath.
  const treeClusters = [
    // Overhanging Iron Age rampart & ditch
    { cx: 14, cy: 48, count: 16, spread: 14, maxH: 13.5 },
    { cx: 48, cy: 42, count: 14, spread: 13, maxH: 14.5 },
    { cx: 56, cy: 14, count: 12, spread: 12, maxH: 12.0 },
    // Small copse encroaching on the Bronze Age bell barrow ditch
    { cx: -6, cy: -26, count: 10, spread: 10, maxH: 11.5 },
    { cx: -32, cy: -6, count: 8, spread: 9, maxH: 10.0 },
    // Hedgerow along eastern margin
    { cx: 64, cy: -18, count: 12, spread: 14, maxH: 9.5 },
  ];

  for (const cluster of treeClusters) {
    for (let t = 0; t < cluster.count; t++) {
      const ang = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * cluster.spread;
      const tx = Math.max(-half + 4, Math.min(half - 4, cluster.cx + Math.cos(ang) * dist));
      const ty = Math.max(-half + 4, Math.min(half - 4, cluster.cy + Math.sin(ang) * dist));
      const baseZ = evaluateChalkDownlandHeight(tx, ty);
      const treeH = 5.5 + rand() * (cluster.maxH - 5.5);
      const crownR = 2.4 + rand() * 2.8;
      const crownBase = treeH * 0.34;
      const ptsPerTree = 360;

      for (let p = 0; p < ptsPerTree; p++) {
        // Spherical/ellipsoidal foliage crown with occasional trunk/understory returns
        const isUnderstory = p < 55;
        let px;
        let py;
        let pz;
        let classCode;
        let retNum;

        if (isUnderstory) {
          const rU = Math.sqrt(rand()) * crownR * 0.85;
          const aU = rand() * Math.PI * 2;
          px = tx + Math.cos(aU) * rU;
          py = ty + Math.sin(aU) * rU;
          const relH = 0.4 + rand() * (crownBase + 1.2);
          pz = baseZ + relH;
          classCode = relH < 1.6 ? 3 : 4; // Low or Medium Vegetation
          retNum = relH < 1.6 ? 3 : 2;
        } else {
          // Crown ellipsoid
          const u = rand() * 2 - 1;
          const theta = rand() * Math.PI * 2;
          const rad = Math.cbrt(rand());
          const s = Math.sqrt(1 - u * u);
          px = tx + rad * s * Math.cos(theta) * crownR;
          py = ty + rad * s * Math.sin(theta) * crownR;
          const crownMid = crownBase + (treeH - crownBase) * 0.55;
          const crownHalfZ = (treeH - crownBase) * 0.52;
          pz = baseZ + crownMid + rad * u * crownHalfZ;
          const relZ = pz - baseZ;
          classCode = relZ > 4.2 ? 5 : relZ > 1.8 ? 4 : 3;
          retNum = relZ > treeH * 0.68 ? 1 : 2;
        }

        const nx = (px - tx) / crownR;
        const ny = (py - ty) / crownR;
        const nz = 0.65;
        const foliageLift = (pz - baseZ) / treeH;
        const rCol = 42 + foliageLift * 36 + (rand() - 0.5) * 18;
        const gCol = 78 + foliageLift * 54 + (rand() - 0.5) * 24;
        const bCol = 34 + foliageLift * 20 + (rand() - 0.5) * 14;
        const intenVal = 0.28 + foliageLift * 0.25 + (rand() - 0.5) * 0.1;

        pushPoint(px, py, pz, nx, ny, nz, rCol, gCol, bCol, intenVal, classCode, retNum, 3);
      }
    }
  }

  // Trim typed arrays to exact count
  const positions = pos.subarray(0, idx * 3);
  const normals = norm.subarray(0, idx * 3);
  const colors = col.subarray(0, idx * 3);
  const intensities = inten.subarray(0, idx);
  const classifications = cls.subarray(0, idx);
  const returns = ret.subarray(0, idx);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < idx; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const sizeZ = maxZ - minZ;
  const center = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const radius = Math.hypot(sizeX, sizeY, sizeZ) * 0.5;

  const rawDataset = {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Uint8Array(colors),
    intensities: new Float32Array(intensities),
    classifications: new Uint8Array(classifications),
    returns: new Uint8Array(returns),
    pointCount: idx,
    rtcOffset,
    localBounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      center,
      size: [sizeX, sizeY, sizeZ],
      radius,
    },
    worldBounds: {
      min: [rtcOffset[0] + minX, rtcOffset[1] + minY, rtcOffset[2] + minZ],
      max: [rtcOffset[0] + maxX, rtcOffset[1] + maxY, rtcOffset[2] + maxZ],
    },
    hasRGB: true,
    hasIntensity: true,
    hasClassification: true,
    hasNormals: true,
    classCounts,
    returnCounts,
    metadata: {
      title: 'Chalk Downland Barrow & Multivallate Enclosure (Synthetic)',
      fileName: 'chalk-downland-sample.las',
      format: 'Procedural Archaeological LiDAR (LAS 1.4 Equivalent)',
      version: '1.4',
      crs: 'OSGB36 / British National Grid',
      epsg: 'EPSG:27700',
      pointFormat: 'Format 7 (XYZ + Intensity + Return + ASPRS Class + RGB)',
      pointDensity: `${(idx / (span * span)).toFixed(1)} pts/m²`,
      sensor: 'Synthetic Airborne Laser Scanner (Multi-Return, 1064 nm)',
      captureDate: '2026-03-14',
      herRef: 'MWI-48219 (Illustrative)',
      nhleRef: '1012487 (Illustrative)',
      accessionId: 'MP-LIDAR-DEMO-001',
      licence: 'CC0 1.0 Public Domain (Procedural Sample)',
      description:
        'A built-in procedural Wessex chalk-downland LiDAR landscape generated 100% client-side so the viewer works offline immediately with zero external dependencies. The 160m × 160m parcel combines a Bronze Age bell barrow with concentric ring-ditch, a smaller satellite bowl barrow, the ramparts and staggered entrance causeway of an Iron Age multivallate enclosure, medieval reversed-S ridge-and-furrow cultivation strips, ruined Romano-British limestone wall footings, a chalk dew pond, and multi-return woodland canopy. Press G or toggle "Ground Only" in the Layers panel to strip away overhanging trees and reveal the concealed earthworks beneath.',
      isSynthetic: true,
    },
  };

  return buildSpatialChunks(rawDataset);
}
