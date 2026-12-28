/**
 * Client-side LiDAR & point-cloud parsers and spatial chunking utilities.
 * Supports:
 *  - LAS 1.0 – 1.4 (uncompressed point formats 0–10 + VLR/GeoKey/WKT CRS inspection)
 *  - COPC (.copc.laz) & LAZ (.laz) headers, COPC octree hierarchy via HTTP Range requests,
 *    and pluggable / optional `laz-perf` WASM point decompression
 *  - EPT (Entwine Point Tile `ept.json` + hierarchy + binary/LAS tiles)
 *  - PLY (ASCII, Binary Little-Endian, Binary Big-Endian)
 *  - XYZ / ASCII / PTS / CSV
 *  - MicroPasts JSON LiDAR manifest descriptors
 *
 * All parsers apply Float64 Relative-to-Center (RTC) offset subtraction before
 * populating Float32 GPU buffers so BNG / UTM coordinates never suffer WebGL jitter.
 */

import { decompressLazPoints } from './lazDecoder';

let customLazDecoder = null;

/**
 * Register a custom LAZ / COPC chunk decompression function.
 * Signature: async (buffer, header, options) => PointCloudDataset | Uint8Array
 */
export function registerLazDecoder(decoderFn) {
  customLazDecoder = typeof decoderFn === 'function' ? decoderFn : null;
}

/**
 * Compute bounding box statistics from Float32 local positions and Float64 rtcOffset.
 */
function computeBounds(positions, pointCount, rtcOffset) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < pointCount; i++) {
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

  if (!Number.isFinite(minX)) {
    minX = minY = minZ = -1;
    maxX = maxY = maxZ = 1;
  }

  const sizeX = Math.max(1e-4, maxX - minX);
  const sizeY = Math.max(1e-4, maxY - minY);
  const sizeZ = Math.max(1e-4, maxZ - minZ);
  const center = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const radius = Math.hypot(sizeX, sizeY, sizeZ) * 0.5;

  return {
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
  };
}

/**
 * Fast O(N) heightfield-grid normal estimator so uploaded LAS/PLY/XYZ datasets
 * without explicit normals still render crisp directional hillshade relief.
 */
export function estimatePointNormals(positions, localBounds, pointCount) {
  const normals = new Float32Array(pointCount * 3);
  if (pointCount === 0) return normals;

  const [minX, minY] = localBounds.min;
  const [sizeX, sizeY] = localBounds.size;
  // High-resolution heightfield normal grid (up to 1024x1024 -> <1m cells on 1km UK EA LiDAR tiles)
  const gridRes = Math.min(1024, Math.max(128, Math.round(Math.sqrt(pointCount) * 0.9)));
  const cellW = Math.max(1e-4, sizeX / (gridRes - 1));
  const cellH = Math.max(1e-4, sizeY / (gridRes - 1));
  const totalCells = gridRes * gridRes;

  const sumZ = new Float64Array(totalCells);
  const countZ = new Uint32Array(totalCells);

  for (let i = 0; i < pointCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const gx = Math.max(0, Math.min(gridRes - 1, Math.floor((x - minX) / cellW)));
    const gy = Math.max(0, Math.min(gridRes - 1, Math.floor((y - minY) / cellH)));
    const idx = gy * gridRes + gx;
    sumZ[idx] += z;
    countZ[idx]++;
  }

  const heightGrid = new Float32Array(totalCells);
  const validGrid = new Uint8Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    if (countZ[i] > 0) {
      heightGrid[i] = sumZ[i] / countZ[i];
      validGrid[i] = 1;
    }
  }

  // Single-pass 4-neighbour hole fill so sparse cells never produce flat normal artefacts
  for (let gy = 1; gy < gridRes - 1; gy++) {
    const row = gy * gridRes;
    for (let gx = 1; gx < gridRes - 1; gx++) {
      const idx = row + gx;
      if (validGrid[idx]) continue;
      let acc = 0;
      let nValid = 0;
      if (validGrid[idx - 1]) { acc += heightGrid[idx - 1]; nValid++; }
      if (validGrid[idx + 1]) { acc += heightGrid[idx + 1]; nValid++; }
      if (validGrid[idx - gridRes]) { acc += heightGrid[idx - gridRes]; nValid++; }
      if (validGrid[idx + gridRes]) { acc += heightGrid[idx + gridRes]; nValid++; }
      if (nValid > 0) {
        heightGrid[idx] = acc / nValid;
        validGrid[idx] = 1;
      }
    }
  }

  // Zero-allocation unrolled 3x3 Gaussian smoothing pass on the normal heightfield
  // (avoids ~9M temporary array allocations on 1024x1024 grids)
  const smoothGrid = new Float32Array(heightGrid);
  for (let gy = 1; gy < gridRes - 1; gy++) {
    const row = gy * gridRes;
    const prevRow = row - gridRes;
    const nextRow = row + gridRes;
    for (let gx = 1; gx < gridRes - 1; gx++) {
      const idx = row + gx;
      if (!validGrid[idx]) continue;
      let wSum = 4.0;
      let zAcc = heightGrid[idx] * 4.0;
      let nIdx = idx - 1;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx] * 2.0; wSum += 2.0; }
      nIdx = idx + 1;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx] * 2.0; wSum += 2.0; }
      nIdx = prevRow + gx;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx] * 2.0; wSum += 2.0; }
      nIdx = nextRow + gx;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx] * 2.0; wSum += 2.0; }
      nIdx = prevRow + gx - 1;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx]; wSum += 1.0; }
      nIdx = prevRow + gx + 1;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx]; wSum += 1.0; }
      nIdx = nextRow + gx - 1;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx]; wSum += 1.0; }
      nIdx = nextRow + gx + 1;
      if (validGrid[nIdx]) { zAcc += heightGrid[nIdx]; wSum += 1.0; }
      smoothGrid[idx] = zAcc / wSum;
    }
  }

  for (let i = 0; i < pointCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const gx = Math.max(0, Math.min(gridRes - 1, Math.floor((x - minX) / cellW)));
    const gy = Math.max(0, Math.min(gridRes - 1, Math.floor((y - minY) / cellH)));
    const cIdx = gy * gridRes + gx;
    const zC = validGrid[cIdx] ? smoothGrid[cIdx] : positions[i * 3 + 2];

    const lIdx = gy * gridRes + Math.max(0, gx - 1);
    const rIdx = gy * gridRes + Math.min(gridRes - 1, gx + 1);
    const dIdx = Math.max(0, gy - 1) * gridRes + gx;
    const uIdx = Math.min(gridRes - 1, gy + 1) * gridRes + gx;

    const zL = validGrid[lIdx] ? smoothGrid[lIdx] : zC;
    const zR = validGrid[rIdx] ? smoothGrid[rIdx] : zC;
    const zD = validGrid[dIdx] ? smoothGrid[dIdx] : zC;
    const zU = validGrid[uIdx] ? smoothGrid[uIdx] : zC;

    const dzdx = (zR - zL) / (2 * cellW);
    const dzdy = (zU - zD) / (2 * cellH);

    const nx = -dzdx;
    const ny = -dzdy;
    const nz = 1.0;
    const invLen = 1 / Math.hypot(nx, ny, nz);
    normals[i * 3] = nx * invLen;
    normals[i * 3 + 1] = ny * invLen;
    normals[i * 3 + 2] = nz * invLen;
  }

  return normals;
}

/**
 * Organize points into spatial tiles (4x4 grid cells) with stratified random permutation
 * inside each chunk so budgeted rendering (`pointBudget`) draws uniform, gap-free coverage
 * across the entire dataset while enabling per-chunk frustum culling.
 */
export function buildSpatialChunks(dataset, gridDim = 4) {
  const { pointCount, positions, normals, colors, intensities, classifications, returns, localBounds } =
    dataset;
  if (!pointCount || pointCount <= 0) {
    return { ...dataset, chunks: [] };
  }

  const [minX, minY] = localBounds.min;
  const [sizeX, sizeY] = localBounds.size;
  const numBuckets = gridDim * gridDim;
  const bucketCounts = new Uint32Array(numBuckets);
  const bucketOfPoint = new Uint8Array(pointCount);

  for (let i = 0; i < pointCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const bx = Math.max(0, Math.min(gridDim - 1, Math.floor(((x - minX) / sizeX) * gridDim)));
    const by = Math.max(0, Math.min(gridDim - 1, Math.floor(((y - minY) / sizeY) * gridDim)));
    const b = by * gridDim + bx;
    bucketOfPoint[i] = b;
    bucketCounts[b]++;
  }

  const bucketOffsets = new Uint32Array(numBuckets);
  let running = 0;
  for (let b = 0; b < numBuckets; b++) {
    bucketOffsets[b] = running;
    running += bucketCounts[b];
  }

  // Deterministic pseudo-random permutation inside each spatial chunk so taking the
  // first K points of a chunk yields an even multi-resolution LOD subsample!
  const writePos = new Uint32Array(bucketOffsets);
  const order = new Uint32Array(pointCount);
  for (let i = 0; i < pointCount; i++) {
    const b = bucketOfPoint[i];
    order[writePos[b]++] = i;
  }

  // Inlined deterministic LCG Fisher-Yates shuffle inside each bucket (zero closure overhead)
  let seed = 0x517cc1b7;
  for (let b = 0; b < numBuckets; b++) {
    const start = bucketOffsets[b];
    const count = bucketCounts[b];
    for (let i = count - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      const aIdx = start + i;
      const bIdx = start + j;
      const tmp = order[aIdx];
      order[aIdx] = order[bIdx];
      order[bIdx] = tmp;
    }
  }

  const outPos = new Float32Array(pointCount * 3);
  const outNorm = new Float32Array(pointCount * 3);
  const outCol = new Uint8Array(pointCount * 3);
  const outInt = new Float32Array(pointCount);
  const outCls = new Uint8Array(pointCount);
  const outRet = new Uint8Array(pointCount);
  const inTileIdx = dataset.tileIndices;
  const outTileIdx = inTileIdx ? new Uint16Array(pointCount) : null;

  // Permute points and compute per-chunk 3D bounds in a single linear pass
  const chunks = [];
  for (let b = 0; b < numBuckets; b++) {
    const count = bucketCounts[b];
    if (count === 0) continue;
    const offset = bucketOffsets[b];
    const end = offset + count;
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMinZ = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    let cMaxZ = -Infinity;

    for (let dst = offset; dst < end; dst++) {
      const src = order[dst];
      const d3 = dst * 3;
      const s3 = src * 3;
      const px = positions[s3];
      const py = positions[s3 + 1];
      const pz = positions[s3 + 2];
      outPos[d3] = px;
      outPos[d3 + 1] = py;
      outPos[d3 + 2] = pz;

      if (px < cMinX) cMinX = px;
      if (py < cMinY) cMinY = py;
      if (pz < cMinZ) cMinZ = pz;
      if (px > cMaxX) cMaxX = px;
      if (py > cMaxY) cMaxY = py;
      if (pz > cMaxZ) cMaxZ = pz;

      outNorm[d3] = normals[s3];
      outNorm[d3 + 1] = normals[s3 + 1];
      outNorm[d3 + 2] = normals[s3 + 2];

      outCol[d3] = colors[s3];
      outCol[d3 + 1] = colors[s3 + 1];
      outCol[d3 + 2] = colors[s3 + 2];

      outInt[dst] = intensities[src];
      outCls[dst] = classifications[src];
      outRet[dst] = returns[src];
      if (outTileIdx) outTileIdx[dst] = inTileIdx[src];
    }

    const cx = (cMinX + cMaxX) * 0.5;
    const cy = (cMinY + cMaxY) * 0.5;
    const cz = (cMinZ + cMaxZ) * 0.5;
    chunks.push({
      id: `tile-${b}`,
      offset,
      count,
      bounds: {
        min: [cMinX, cMinY, cMinZ],
        max: [cMaxX, cMaxY, cMaxZ],
        center: [cx, cy, cz],
        radius: Math.hypot(cMaxX - cMinX, cMaxY - cMinY, cMaxZ - cMinZ) * 0.5,
      },
    });
  }

  // Compute robust elevation & intensity quantiles + automatic median-anchored gamma
  // so heavily right-skewed LAZ tiles (e.g. 95% dark soil/grass + 4% bright roofs/signs)
  // render with crisp photographic contrast instead of crushing to near-black.
  const sampleStep = Math.max(1, Math.floor(pointCount / 32000));
  const allSampleZ = [];
  const gndSampleZ = [];
  const sampleIntNonZero = [];
  const sampleIntAll = [];
  for (let i = 0; i < pointCount; i += sampleStep) {
    const z = outPos[i * 3 + 2];
    allSampleZ.push(z);
    if (outCls[i] === 2) gndSampleZ.push(z);
    const iv = outInt[i];
    if (Number.isFinite(iv)) {
      sampleIntAll.push(iv);
      if (iv > 0) sampleIntNonZero.push(iv);
    }
  }
  allSampleZ.sort((a, b) => a - b);
  gndSampleZ.sort((a, b) => a - b);
  const sampleInt = sampleIntNonZero.length > 32 ? sampleIntNonZero : sampleIntAll;
  sampleInt.sort((a, b) => a - b);
  const pickQuantile = (arr, q, fallback) =>
    arr.length > 0 ? arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * q)))] : fallback;

  const p2 = pickQuantile(allSampleZ, 0.02, localBounds.min[2]);
  const p98 = pickQuantile(allSampleZ, 0.98, localBounds.max[2]);
  const groundP2 = gndSampleZ.length > 50 ? pickQuantile(gndSampleZ, 0.01, p2) : p2;
  const groundP98 = gndSampleZ.length > 50 ? pickQuantile(gndSampleZ, 0.99, p98) : p98;
  let intP2 = pickQuantile(sampleInt, 0.02, 0.0);
  let intP50 = pickQuantile(sampleInt, 0.50, 0.5);
  let intP96 = pickQuantile(sampleInt, 0.96, 1.0);
  if (intP96 - intP2 < 1e-6) {
    intP2 = pickQuantile(sampleInt, 0.0, 0.0);
    intP96 = pickQuantile(sampleInt, 1.0, 1.0);
  }
  if (intP96 - intP2 < 1e-6) {
    intP2 = 0.0;
    intP50 = 0.5;
    intP96 = 1.0;
  }

  // Median-anchored automatic gamma: lifts dark right-skewed histograms so median lands near mid-grey (0.50)
  const medianNorm = Math.max(0.02, Math.min(0.95, (intP50 - intP2) / Math.max(1e-6, intP96 - intP2)));
  const autoGamma = Math.max(0.32, Math.min(1.15, Math.log(0.5) / Math.log(medianNorm)));
  const avgSpacing = Math.sqrt(Math.max(1e-2, sizeX * sizeY) / Math.max(1, pointCount));

  return {
    ...dataset,
    positions: outPos,
    normals: outNorm,
    colors: outCol,
    intensities: outInt,
    classifications: outCls,
    returns: outRet,
    ...(outTileIdx ? { tileIndices: outTileIdx } : {}),
    chunks,
    elevStats: {
      p2,
      p98,
      groundMin: groundP2,
      groundMax: groundP98,
      avgSpacing,
    },
    intensityStats: {
      p2: intP2,
      p50: intP50,
      p98: intP96,
      autoGamma,
    },
  };
}

function readAscii(view, start, length) {
  let out = '';
  const end = Math.min(view.byteLength, start + length);
  for (let i = start; i < end; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

/**
 * Parse LAS 1.0 – 1.4 public header block + Variable Length Records (VLRs),
 * including COPC Info VLR (`copc`, recordId 1) and CRS GeoKey/WKT records.
 */
export function parseLasHeader(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 227) {
    throw new Error('Buffer too small to contain a valid LAS/LAZ header (minimum 227 bytes).');
  }
  const view = new DataView(arrayBuffer);
  const sig = readAscii(view, 0, 4);
  if (sig !== 'LASF') {
    throw new Error(`Invalid LAS/LAZ signature "${sig}" (expected "LASF").`);
  }

  const versionMajor = view.getUint8(24);
  const versionMinor = view.getUint8(25);
  const systemIdentifier = readAscii(view, 26, 32);
  const generatingSoftware = readAscii(view, 58, 32);
  const creationDoy = view.getUint16(90, true);
  const creationYear = view.getUint16(92, true);
  const headerSize = view.getUint16(94, true);
  const offsetToPointData = view.getUint32(96, true);
  const numVlrs = view.getUint32(100, true);
  const rawPointFormat = view.getUint8(104);
  const isCompressed = (rawPointFormat & 0x80) !== 0;
  const pointDataFormat = rawPointFormat & 0x3f;
  const pointDataRecordLength = view.getUint16(105, true);
  const legacyPointCount = view.getUint32(107, true);

  const scale = [
    view.getFloat64(131, true),
    view.getFloat64(139, true),
    view.getFloat64(147, true),
  ];
  const offset = [
    view.getFloat64(155, true),
    view.getFloat64(163, true),
    view.getFloat64(171, true),
  ];
  const max = [
    view.getFloat64(179, true),
    view.getFloat64(195, true),
    view.getFloat64(211, true),
  ];
  const min = [
    view.getFloat64(187, true),
    view.getFloat64(203, true),
    view.getFloat64(219, true),
  ];

  let pointCount = legacyPointCount;
  if (versionMajor >= 1 && versionMinor >= 4 && arrayBuffer.byteLength >= 255) {
    // 64-bit number of point records at byte 247
    const low = view.getUint32(247, true);
    const high = view.getUint32(251, true);
    const count64 = high * 4294967296 + low;
    if (count64 > 0) pointCount = count64;
  }

  // Parse VLRs (when available in the provided buffer)
  const vlrs = [];
  let copcInfo = null;
  let crsWkt = null;
  let epsg = null;
  let cursor = headerSize;

  for (let i = 0; i < numVlrs; i++) {
    if (cursor + 54 > arrayBuffer.byteLength) break;
    const userId = readAscii(view, cursor + 2, 16);
    const recordId = view.getUint16(cursor + 18, true);
    const recordLength = view.getUint16(cursor + 20, true);
    const description = readAscii(view, cursor + 22, 32);
    const dataOffset = cursor + 54;
    if (dataOffset + recordLength > arrayBuffer.byteLength) break;

    vlrs.push({ userId, recordId, recordLength, description, dataOffset });

    // COPC Info VLR (userId === 'copc', recordId === 1, 160 bytes)
    if (userId === 'copc' && recordId === 1 && recordLength >= 160) {
      const readU64 = (off) =>
        view.getUint32(off + 4, true) * 4294967296 + view.getUint32(off, true);
      copcInfo = {
        centerX: view.getFloat64(dataOffset, true),
        centerY: view.getFloat64(dataOffset + 8, true),
        centerZ: view.getFloat64(dataOffset + 16, true),
        halfSize: view.getFloat64(dataOffset + 24, true),
        spacing: view.getFloat64(dataOffset + 32, true),
        rootHierOffset: readU64(dataOffset + 40),
        rootHierSize: readU64(dataOffset + 48),
      };
    }

    // CRS WKT VLR (LASF_Projection, recordId 2112)
    if (userId === 'LASF_Projection' && recordId === 2112) {
      crsWkt = readAscii(view, dataOffset, recordLength);
      const epsgMatch = crsWkt.match(/AUTHORITY\["EPSG","(\d+)"\]/i) || crsWkt.match(/ID\["EPSG",(\d+)\]/i);
      if (epsgMatch) epsg = `EPSG:${epsgMatch[1]}`;
    }

    // GeoKeyDirectoryTag (LASF_Projection, recordId 34735)
    if (userId === 'LASF_Projection' && recordId === 34735 && recordLength >= 8) {
      const numKeys = view.getUint16(dataOffset + 6, true);
      for (let k = 0; k < numKeys; k++) {
        const kOff = dataOffset + 8 + k * 8;
        if (kOff + 8 > dataOffset + recordLength) break;
        const keyId = view.getUint16(kOff, true);
        const tiffTagLoc = view.getUint16(kOff + 2, true);
        const valueOffset = view.getUint16(kOff + 6, true);
        // 3072 = ProjectedCSTypeGeoKey, 2048 = GeographicTypeGeoKey
        if ((keyId === 3072 || keyId === 2048) && tiffTagLoc === 0 && valueOffset > 0 && valueOffset < 32767) {
          epsg = `EPSG:${valueOffset}`;
        }
      }
    }

    cursor = dataOffset + recordLength;
  }

  return {
    version: `${versionMajor}.${versionMinor}`,
    versionMajor,
    versionMinor,
    systemIdentifier,
    generatingSoftware,
    creationDoy,
    creationYear,
    headerSize,
    offsetToPointData,
    numVlrs,
    isCompressed,
    isCopc: Boolean(copcInfo),
    copcInfo,
    pointDataFormat,
    pointDataRecordLength,
    pointCount,
    scale,
    offset,
    min,
    max,
    crsWkt,
    epsg,
    vlrs,
  };
}

/**
 * Decode an uncompressed LAS 1.0–1.4 ArrayBuffer into a normalized RTC-centered PointCloudDataset.
 * If the buffer is LAZ/COPC compressed, invokes a registered LAZ decoder or optional `laz-perf`.
 */
export async function parseLasBuffer(arrayBuffer, options = {}) {
  const { fileName = 'pointcloud.las', maxPoints = 5000000 } = options;
  const header = parseLasHeader(arrayBuffer);

  if (header.isCompressed) {
    if (customLazDecoder) {
      return customLazDecoder(arrayBuffer, header, options);
    }
    const decoded = await decompressLazPoints(arrayBuffer, header, { maxPoints });
    const { localBounds, worldBounds } = computeBounds(
      decoded.positions,
      decoded.pointCount,
      decoded.rtcOffset
    );
    const normals = estimatePointNormals(decoded.positions, localBounds, decoded.pointCount);
    const area = Math.max(1e-2, localBounds.size[0] * localBounds.size[1]);
    return buildSpatialChunks({
      positions: decoded.positions,
      normals,
      colors: decoded.colors,
      intensities: decoded.intensities,
      classifications: decoded.classifications,
      returns: decoded.returns,
      pointCount: decoded.pointCount,
      rtcOffset: decoded.rtcOffset,
      localBounds,
      worldBounds,
      hasRGB: decoded.hasRGB,
      hasIntensity: decoded.hasIntensity,
      hasClassification:
        Object.keys(decoded.classCounts).length > 1 || !decoded.classCounts[0],
      hasNormals: true,
      classCounts: decoded.classCounts,
      returnCounts: decoded.returnCounts,
      metadata: {
        title: fileName.replace(/\.(copc\.)?[^.]+$/i, ''),
        fileName,
        fileSize: arrayBuffer.byteLength,
        format: header.isCopc
          ? `COPC LAZ ${header.version} (Format ${decoded.pointFormat})`
          : `LAZ ${header.version} (Format ${decoded.pointFormat})`,
        version: header.version,
        crs: header.crsWkt ? header.crsWkt.slice(0, 120) : header.epsg || 'Local / Unspecified',
        epsg: header.epsg || null,
        pointFormat: `Point Data Record Format ${decoded.pointFormat} (${decoded.pointRecordLength} bytes/pt, LAZ)`,
        pointDensity: `${(decoded.pointCount / area).toFixed(1)} pts/m²`,
        sensor: header.generatingSoftware || header.systemIdentifier || 'Unknown Scanner',
        captureDate: header.creationYear ? `${header.creationYear} (DOY ${header.creationDoy})` : null,
        sourcePointCount: decoded.sourcePointCount,
        subsampledStride: decoded.subsampledStride,
        isSynthetic: false,
      },
    });
  }

  const view = new DataView(arrayBuffer);
  const totalPoints = header.pointCount;
  if (totalPoints === 0) {
    throw new Error('LAS file contains 0 point records.');
  }

  // Deterministic stride when a file exceeds maxPoints so browser memory stays bounded
  const stride = totalPoints > maxPoints ? Math.ceil(totalPoints / maxPoints) : 1;
  const outCount = Math.ceil(totalPoints / stride);

  // Double-precision RTC center derived from LAS header bounds
  const rtcOffset = [
    (header.min[0] + header.max[0]) * 0.5,
    (header.min[1] + header.max[1]) * 0.5,
    (header.min[2] + header.max[2]) * 0.5,
  ];

  const positions = new Float32Array(outCount * 3);
  const colors = new Uint8Array(outCount * 3);
  const intensities = new Float32Array(outCount);
  const classifications = new Uint8Array(outCount);
  const returns = new Uint8Array(outCount);

  const fmt = header.pointDataFormat;
  const recLen = header.pointDataRecordLength;
  const baseOffset = header.offsetToPointData;

  const isFormat6Plus = fmt >= 6;
  const rgbOffset =
    fmt === 2 ? 20 : fmt === 3 || fmt === 5 ? 28 : fmt === 7 || fmt === 8 || fmt === 10 ? 30 : -1;
  const hasRGB = rgbOffset >= 0 && rgbOffset + 6 <= recLen;

  let maxInt = 1;
  let actual = 0;
  const classCounts = {};
  const returnCounts = {};
  const rawIntensities = new Uint16Array(outCount);

  for (let i = 0; i < totalPoints; i += stride) {
    const off = baseOffset + i * recLen;
    if (off + recLen > arrayBuffer.byteLength) break;

    const xi = view.getInt32(off, true);
    const yi = view.getInt32(off + 4, true);
    const zi = view.getInt32(off + 8, true);

    // Float64 world -> Float64 RTC subtraction -> Float32 local
    const wx = xi * header.scale[0] + header.offset[0];
    const wy = yi * header.scale[1] + header.offset[1];
    const wz = zi * header.scale[2] + header.offset[2];

    positions[actual * 3] = wx - rtcOffset[0];
    positions[actual * 3 + 1] = wy - rtcOffset[1];
    positions[actual * 3 + 2] = wz - rtcOffset[2];

    const intensityRaw = view.getUint16(off + 12, true);
    rawIntensities[actual] = intensityRaw;
    if (intensityRaw > maxInt) maxInt = intensityRaw;

    let returnNum = 1;
    let numReturns = 1;
    let clsCode = 0;

    if (isFormat6Plus) {
      const retByte = view.getUint8(off + 14);
      returnNum = retByte & 0x0f;
      numReturns = (retByte >> 4) & 0x0f;
      clsCode = view.getUint8(off + 16) & 0x1f;
    } else {
      const retByte = view.getUint8(off + 14);
      returnNum = retByte & 0x07;
      numReturns = (retByte >> 3) & 0x07;
      clsCode = view.getUint8(off + 15) & 0x1f;
    }

    classifications[actual] = clsCode;
    returns[actual] = ((returnNum & 0x0f) << 4) | (numReturns & 0x0f);
    classCounts[clsCode] = (classCounts[clsCode] || 0) + 1;
    if (returnNum > 0) returnCounts[returnNum] = (returnCounts[returnNum] || 0) + 1;

    if (hasRGB) {
      const r16 = view.getUint16(off + rgbOffset, true);
      const g16 = view.getUint16(off + rgbOffset + 2, true);
      const b16 = view.getUint16(off + rgbOffset + 4, true);
      // Handle both 16-bit (standard LAS) and 8-bit values stored in low byte
      const shift = r16 > 255 || g16 > 255 || b16 > 255 ? 8 : 0;
      colors[actual * 3] = (r16 >> shift) & 0xff;
      colors[actual * 3 + 1] = (g16 >> shift) & 0xff;
      colors[actual * 3 + 2] = (b16 >> shift) & 0xff;
    } else {
      colors[actual * 3] = 180;
      colors[actual * 3 + 1] = 186;
      colors[actual * 3 + 2] = 194;
    }

    actual++;
  }

  // Preserve exact physical LAS uint16 reflectance scale (1/65535) for seamless multi-tile consistency
  const invUint16 = 1 / 65535;
  for (let i = 0; i < actual; i++) {
    intensities[i] = rawIntensities[i] * invUint16;
  }

  const trimmedPos = positions.subarray(0, actual * 3);
  const { localBounds, worldBounds } = computeBounds(trimmedPos, actual, rtcOffset);
  const normals = estimatePointNormals(trimmedPos, localBounds, actual);

  const area = Math.max(1e-2, localBounds.size[0] * localBounds.size[1]);
  return buildSpatialChunks({
    positions: new Float32Array(trimmedPos),
    normals,
    colors: new Uint8Array(colors.subarray(0, actual * 3)),
    intensities: new Float32Array(intensities.subarray(0, actual)),
    classifications: new Uint8Array(classifications.subarray(0, actual)),
    returns: new Uint8Array(returns.subarray(0, actual)),
    pointCount: actual,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB,
    hasIntensity: maxInt > 1,
    hasClassification: Object.keys(classCounts).length > 1 || !classCounts[0],
    hasNormals: true,
    classCounts,
    returnCounts,
    metadata: {
      title: fileName.replace(/\.[^.]+$/, ''),
      fileName,
      fileSize: arrayBuffer.byteLength,
      format: `LAS ${header.version} (Format ${fmt})`,
      version: header.version,
      crs: header.crsWkt ? header.crsWkt.slice(0, 120) : header.epsg || 'Local / Unspecified',
      epsg: header.epsg || null,
      pointFormat: `Point Data Record Format ${fmt} (${recLen} bytes/pt)`,
      pointDensity: `${(actual / area).toFixed(1)} pts/m²`,
      sensor: header.generatingSoftware || header.systemIdentifier || 'Unknown Scanner',
      captureDate: header.creationYear ? `${header.creationYear} (DOY ${header.creationDoy})` : null,
      sourcePointCount: totalPoints,
      subsampledStride: stride,
      isSynthetic: false,
    },
  });
}

/**
 * Inspect a remote COPC (.copc.laz) file using HTTP Range requests to fetch the
 * 375-byte LAS 1.4 header, COPC VLR, and root octree hierarchy page.
 */
export async function fetchCopcMetadataViaRange(url, fetchImpl = fetch) {
  // Fetch initial 4 KB via HTTP Range to read LAS 1.4 header + COPC VLR
  const headerRes = await fetchImpl(url, {
    headers: { Range: 'bytes=0-4095' },
  });
  if (!headerRes.ok && headerRes.status !== 206) {
    throw new Error(
      `COPC HTTP Range request failed (${headerRes.status}). Ensure the host sends Access-Control-Allow-Origin and Access-Control-Allow-Headers: Range.`
    );
  }
  const headBuf = await headerRes.arrayBuffer();
  const header = parseLasHeader(headBuf);
  if (!header.isCopc || !header.copcInfo) {
    return { header, hierarchyEntries: [] };
  }

  const { rootHierOffset, rootHierSize } = header.copcInfo;
  const hierEnd = rootHierOffset + rootHierSize - 1;
  const hierRes = await fetchImpl(url, {
    headers: { Range: `bytes=${rootHierOffset}-${hierEnd}` },
  });
  const hierarchyEntries = [];
  if (hierRes.ok || hierRes.status === 206) {
    const hierBuf = await hierRes.arrayBuffer();
    const view = new DataView(hierBuf);
    // Each COPC hierarchy entry is 32 bytes: key (4 x int32), offset (uint64), byteSize (int32), pointCount (int32)
    const count = Math.floor(hierBuf.byteLength / 32);
    for (let i = 0; i < count; i++) {
      const off = i * 32;
      const d = view.getInt32(off, true);
      const x = view.getInt32(off + 4, true);
      const y = view.getInt32(off + 8, true);
      const z = view.getInt32(off + 12, true);
      const offset64 = view.getUint32(off + 20, true) * 4294967296 + view.getUint32(off + 16, true);
      const byteSize = view.getInt32(off + 24, true);
      const pointCount = view.getInt32(off + 28, true);
      hierarchyEntries.push({ key: `${d}-${x}-${y}-${z}`, d, x, y, z, offset: offset64, byteSize, pointCount });
    }
  }
  return { header, hierarchyEntries };
}

/**
 * Parse an Entwine Point Tile (EPT) descriptor (`ept.json`) and optionally load
 * binary tiles into a normalized PointCloudDataset.
 */
export async function parseEptFromUrl(eptJsonUrl, options = {}) {
  const { fetchImpl = fetch, maxPoints = 1500000 } = options;
  const res = await fetchImpl(eptJsonUrl);
  if (!res.ok) throw new Error(`Failed to fetch EPT descriptor (${res.status}): ${eptJsonUrl}`);
  const ept = await res.json();

  if (!Array.isArray(ept.bounds) || !Array.isArray(ept.schema)) {
    throw new Error('Invalid EPT descriptor: missing bounds or schema.');
  }

  const baseUrl = eptJsonUrl.replace(/ept\.json(\?.*)?$/i, '');
  const dataType = (ept.dataType || 'laszip').toLowerCase();

  if (dataType !== 'binary' && dataType !== 'las' && dataType !== 'laszip') {
    throw new Error(`Unsupported EPT tile encoding "${dataType}". Supported: binary, las, laszip.`);
  }

  // Fetch root hierarchy to enumerate available tiles
  const hierRes = await fetchImpl(`${baseUrl}ept-hierarchy/0-0-0-0.json`);
  if (!hierRes.ok) {
    throw new Error(`Failed to fetch EPT root hierarchy (${hierRes.status}).`);
  }
  const hierarchy = await hierRes.json();
  const tileKeys = Object.entries(hierarchy)
    .filter(([, count]) => count > 0)
    .sort((a, b) => Number(a[0].split('-')[0]) - Number(b[0].split('-')[0]));

  if ((dataType === 'las' || dataType === 'laszip') && tileKeys.length > 0) {
    const rootKey = tileKeys[0][0];
    const ext = dataType === 'laszip' ? 'laz' : 'las';
    const tileRes = await fetchImpl(`${baseUrl}ept-data/${rootKey}.${ext}`);
    if (!tileRes.ok) throw new Error(`Failed to fetch EPT ${ext.toUpperCase()} tile ${rootKey}.${ext}`);
    const buf = await tileRes.arrayBuffer();
    const dataset = await parseLasBuffer(buf, { fileName: `${rootKey}.${ext}`, maxPoints });
    dataset.metadata.crs = ept.srs?.wkt || dataset.metadata.crs;
    dataset.metadata.epsg = ept.srs?.authority && ept.srs?.horizontal
      ? `${ept.srs.authority}:${ept.srs.horizontal}`
      : dataset.metadata.epsg;
    return dataset;
  }

  // Decode EPT binary schema tiles
  const dims = [];
  let strideBytes = 0;
  for (const field of ept.schema) {
    dims.push({ ...field, byteOffset: strideBytes });
    strideBytes += field.size;
  }
  const byName = Object.fromEntries(dims.map((d) => [d.name, d]));
  const rtcOffset = [
    (ept.bounds[0] + ept.bounds[3]) * 0.5,
    (ept.bounds[1] + ept.bounds[4]) * 0.5,
    (ept.bounds[2] + ept.bounds[5]) * 0.5,
  ];

  const readField = (view, base, dim) => {
    if (!dim) return 0;
    const o = base + dim.byteOffset;
    if (dim.type === 'floating') {
      return dim.size === 8 ? view.getFloat64(o, true) : view.getFloat32(o, true);
    }
    if (dim.type === 'signed') {
      if (dim.size === 4) return view.getInt32(o, true);
      if (dim.size === 2) return view.getInt16(o, true);
      return view.getInt8(o);
    }
    if (dim.size === 4) return view.getUint32(o, true);
    if (dim.size === 2) return view.getUint16(o, true);
    return view.getUint8(o);
  };

  const buffers = [];
  let totalPts = 0;
  for (const [key, count] of tileKeys) {
    if (totalPts + count > maxPoints && buffers.length > 0) break;
    const tileRes = await fetchImpl(`${baseUrl}ept-data/${key}.bin`);
    if (!tileRes.ok) continue;
    const buf = await tileRes.arrayBuffer();
    buffers.push(buf);
    totalPts += Math.floor(buf.byteLength / strideBytes);
    if (buffers.length >= 16) break;
  }

  const positions = new Float32Array(totalPts * 3);
  const colors = new Uint8Array(totalPts * 3);
  const intensities = new Float32Array(totalPts);
  const classifications = new Uint8Array(totalPts);
  const returns = new Uint8Array(totalPts);
  const classCounts = {};
  const returnCounts = {};

  const dX = byName.X;
  const dY = byName.Y;
  const dZ = byName.Z;
  const dI = byName.Intensity;
  const dC = byName.Classification;
  const dR = byName.Red;
  const dG = byName.Green;
  const dB = byName.Blue;

  let pIdx = 0;
  for (const buf of buffers) {
    const view = new DataView(buf);
    const n = Math.floor(buf.byteLength / strideBytes);
    for (let i = 0; i < n; i++) {
      const base = i * strideBytes;
      const wx = readField(view, base, dX) * (dX?.scale ?? 1) + (dX?.offset ?? 0);
      const wy = readField(view, base, dY) * (dY?.scale ?? 1) + (dY?.offset ?? 0);
      const wz = readField(view, base, dZ) * (dZ?.scale ?? 1) + (dZ?.offset ?? 0);
      positions[pIdx * 3] = wx - rtcOffset[0];
      positions[pIdx * 3 + 1] = wy - rtcOffset[1];
      positions[pIdx * 3 + 2] = wz - rtcOffset[2];

      intensities[pIdx] = dI ? Math.min(1, readField(view, base, dI) / 65535) : 0.5;
      const clsCode = dC ? readField(view, base, dC) & 0x1f : 0;
      classifications[pIdx] = clsCode;
      classCounts[clsCode] = (classCounts[clsCode] || 0) + 1;
      returns[pIdx] = 0x11;
      returnCounts[1] = (returnCounts[1] || 0) + 1;

      if (dR && dG && dB) {
        const r = readField(view, base, dR);
        const g = readField(view, base, dG);
        const b = readField(view, base, dB);
        const shift = r > 255 || g > 255 || b > 255 ? 8 : 0;
        colors[pIdx * 3] = (r >> shift) & 0xff;
        colors[pIdx * 3 + 1] = (g >> shift) & 0xff;
        colors[pIdx * 3 + 2] = (b >> shift) & 0xff;
      } else {
        colors[pIdx * 3] = 180;
        colors[pIdx * 3 + 1] = 186;
        colors[pIdx * 3 + 2] = 194;
      }
      pIdx++;
    }
  }

  const { localBounds, worldBounds } = computeBounds(positions, pIdx, rtcOffset);
  const normals = estimatePointNormals(positions, localBounds, pIdx);
  return buildSpatialChunks({
    positions,
    normals,
    colors,
    intensities,
    classifications,
    returns,
    pointCount: pIdx,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB: Boolean(dR && dG && dB),
    hasIntensity: Boolean(dI),
    hasClassification: Boolean(dC),
    hasNormals: true,
    classCounts,
    returnCounts,
    metadata: {
      title: 'Entwine Point Tile (EPT)',
      fileName: 'ept.json',
      format: `EPT (${dataType})`,
      crs: ept.srs?.wkt ? ept.srs.wkt.slice(0, 120) : 'Unspecified',
      epsg: ept.srs?.authority && ept.srs?.horizontal ? `${ept.srs.authority}:${ept.srs.horizontal}` : null,
      sourcePointCount: ept.points,
      isSynthetic: false,
    },
  });
}

const PLY_TYPE_SIZE = {
  char: 1,
  int8: 1,
  uchar: 1,
  uint8: 1,
  short: 2,
  int16: 2,
  ushort: 2,
  uint16: 2,
  int: 4,
  int32: 4,
  uint: 4,
  uint32: 4,
  float: 4,
  float32: 4,
  double: 8,
  float64: 8,
};

function readPlyScalar(view, offset, type, littleEndian) {
  switch (type) {
    case 'char':
    case 'int8':
      return view.getInt8(offset);
    case 'uchar':
    case 'uint8':
      return view.getUint8(offset);
    case 'short':
    case 'int16':
      return view.getInt16(offset, littleEndian);
    case 'ushort':
    case 'uint16':
      return view.getUint16(offset, littleEndian);
    case 'int':
    case 'int32':
      return view.getInt32(offset, littleEndian);
    case 'uint':
    case 'uint32':
      return view.getUint32(offset, littleEndian);
    case 'double':
    case 'float64':
      return view.getFloat64(offset, littleEndian);
    default:
      return view.getFloat32(offset, littleEndian);
  }
}

/**
 * Parse ASCII, Binary Little-Endian, or Binary Big-Endian PLY point clouds.
 */
export function parsePlyBuffer(arrayBuffer, options = {}) {
  const { fileName = 'scan.ply', maxPoints = 2500000 } = options;
  const bytes = new Uint8Array(arrayBuffer);
  // Scan for end_header
  const maxHeaderScan = Math.min(bytes.length, 65536);
  const headerTextRaw = new TextDecoder('ascii').decode(bytes.subarray(0, maxHeaderScan));
  const endMarker = headerTextRaw.indexOf('end_header');
  if (endMarker < 0) {
    throw new Error('Invalid PLY file: missing "end_header".');
  }
  let dataStart = endMarker + 'end_header'.length;
  if (bytes[dataStart] === 13) dataStart++;
  if (bytes[dataStart] === 10) dataStart++;

  const headerLines = headerTextRaw.slice(0, endMarker).split(/\r?\n/);
  let format = 'ascii';
  let vertexCount = 0;
  let inVertexElement = false;
  const props = [];
  const comments = [];

  for (const rawLine of headerLines) {
    const line = rawLine.trim();
    if (!line || line === 'ply') continue;
    if (line.startsWith('comment ')) {
      comments.push(line.slice(8).trim());
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts[0] === 'format') {
      format = parts[1];
    } else if (parts[0] === 'element') {
      inVertexElement = parts[1] === 'vertex';
      if (inVertexElement) vertexCount = parseInt(parts[2], 10) || 0;
    } else if (parts[0] === 'property' && inVertexElement && parts[1] !== 'list') {
      const type = parts[1];
      const name = parts[2];
      props.push({ type, name, size: PLY_TYPE_SIZE[type] || 4 });
    }
  }

  if (vertexCount <= 0) {
    throw new Error('PLY file contains 0 vertex records.');
  }

  const propIdx = (names) => props.findIndex((p) => names.includes(p.name.toLowerCase()));
  const iX = propIdx(['x']);
  const iY = propIdx(['y']);
  const iZ = propIdx(['z']);
  if (iX < 0 || iY < 0 || iZ < 0) {
    throw new Error('PLY vertex element must define x, y, z properties.');
  }
  const iR = propIdx(['red', 'r', 'diffuse_red']);
  const iG = propIdx(['green', 'g', 'diffuse_green']);
  const iB = propIdx(['blue', 'b', 'diffuse_blue']);
  const iNx = propIdx(['nx']);
  const iNy = propIdx(['ny']);
  const iNz = propIdx(['nz']);
  const iInt = propIdx(['intensity', 'scalar_intensity', 'reflectance']);
  const iCls = propIdx(['classification', 'class', 'scalar_classification', 'label']);

  const stride = vertexCount > maxPoints ? Math.ceil(vertexCount / maxPoints) : 1;
  const outCap = Math.ceil(vertexCount / stride);

  const rawX = new Float64Array(outCap);
  const rawY = new Float64Array(outCap);
  const rawZ = new Float64Array(outCap);
  const colors = new Uint8Array(outCap * 3);
  const normals = new Float32Array(outCap * 3);
  const intensities = new Float32Array(outCap);
  const classifications = new Uint8Array(outCap);
  const returns = new Uint8Array(outCap);

  const hasRGB = iR >= 0 && iG >= 0 && iB >= 0;
  const hasNormals = iNx >= 0 && iNy >= 0 && iNz >= 0;
  const hasIntensity = iInt >= 0;
  const hasClassification = iCls >= 0;
  const classCounts = {};
  let maxInt = 1;
  let actual = 0;

  if (format === 'ascii') {
    const bodyText = new TextDecoder('utf-8').decode(bytes.subarray(dataStart));
    const lines = bodyText.split(/\r?\n/);
    let seen = 0;
    for (let li = 0; li < lines.length && seen < vertexCount; li++) {
      const line = lines[li].trim();
      if (!line) continue;
      if (seen % stride === 0) {
        const cols = line.split(/\s+/);
        rawX[actual] = parseFloat(cols[iX]) || 0;
        rawY[actual] = parseFloat(cols[iY]) || 0;
        rawZ[actual] = parseFloat(cols[iZ]) || 0;

        if (hasRGB) {
          let r = parseFloat(cols[iR]) || 0;
          let g = parseFloat(cols[iG]) || 0;
          let b = parseFloat(cols[iB]) || 0;
          if (r <= 1 && g <= 1 && b <= 1 && (props[iR].type.includes('float') || props[iR].type === 'double')) {
            r *= 255;
            g *= 255;
            b *= 255;
          }
          colors[actual * 3] = Math.max(0, Math.min(255, Math.round(r)));
          colors[actual * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
          colors[actual * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
        } else {
          colors[actual * 3] = 185;
          colors[actual * 3 + 1] = 190;
          colors[actual * 3 + 2] = 198;
        }

        if (hasNormals) {
          normals[actual * 3] = parseFloat(cols[iNx]) || 0;
          normals[actual * 3 + 1] = parseFloat(cols[iNy]) || 0;
          normals[actual * 3 + 2] = parseFloat(cols[iNz]) || 1;
        }

        const iv = hasIntensity ? parseFloat(cols[iInt]) || 0 : 0.6;
        intensities[actual] = iv;
        if (iv > maxInt) maxInt = iv;

        const cc = hasClassification ? (parseInt(cols[iCls], 10) || 0) & 0x1f : 2;
        classifications[actual] = cc;
        classCounts[cc] = (classCounts[cc] || 0) + 1;
        returns[actual] = 0x11;
        actual++;
      }
      seen++;
    }
  } else {
    const littleEndian = format === 'binary_little_endian';
    const propOffsets = [];
    let recBytes = 0;
    for (const p of props) {
      propOffsets.push(recBytes);
      recBytes += p.size;
    }
    const view = new DataView(arrayBuffer, dataStart);
    for (let i = 0; i < vertexCount; i += stride) {
      const off = i * recBytes;
      if (off + recBytes > view.byteLength) break;
      rawX[actual] = readPlyScalar(view, off + propOffsets[iX], props[iX].type, littleEndian);
      rawY[actual] = readPlyScalar(view, off + propOffsets[iY], props[iY].type, littleEndian);
      rawZ[actual] = readPlyScalar(view, off + propOffsets[iZ], props[iZ].type, littleEndian);

      if (hasRGB) {
        let r = readPlyScalar(view, off + propOffsets[iR], props[iR].type, littleEndian);
        let g = readPlyScalar(view, off + propOffsets[iG], props[iG].type, littleEndian);
        let b = readPlyScalar(view, off + propOffsets[iB], props[iB].type, littleEndian);
        if (props[iR].type.includes('float') || props[iR].type === 'double') {
          r *= 255;
          g *= 255;
          b *= 255;
        }
        colors[actual * 3] = Math.max(0, Math.min(255, Math.round(r)));
        colors[actual * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
        colors[actual * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      } else {
        colors[actual * 3] = 185;
        colors[actual * 3 + 1] = 190;
        colors[actual * 3 + 2] = 198;
      }

      if (hasNormals) {
        normals[actual * 3] = readPlyScalar(view, off + propOffsets[iNx], props[iNx].type, littleEndian);
        normals[actual * 3 + 1] = readPlyScalar(view, off + propOffsets[iNy], props[iNy].type, littleEndian);
        normals[actual * 3 + 2] = readPlyScalar(view, off + propOffsets[iNz], props[iNz].type, littleEndian);
      }

      const iv = hasIntensity
        ? readPlyScalar(view, off + propOffsets[iInt], props[iInt].type, littleEndian)
        : 0.6;
      intensities[actual] = iv;
      if (iv > maxInt) maxInt = iv;

      const cc = hasClassification
        ? (Math.round(readPlyScalar(view, off + propOffsets[iCls], props[iCls].type, littleEndian)) || 0) & 0x1f
        : 2;
      classifications[actual] = cc;
      classCounts[cc] = (classCounts[cc] || 0) + 1;
      returns[actual] = 0x11;
      actual++;
    }
  }

  // Float64 RTC centering
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < actual; i++) {
    if (rawX[i] < minX) minX = rawX[i];
    if (rawY[i] < minY) minY = rawY[i];
    if (rawZ[i] < minZ) minZ = rawZ[i];
    if (rawX[i] > maxX) maxX = rawX[i];
    if (rawY[i] > maxY) maxY = rawY[i];
    if (rawZ[i] > maxZ) maxZ = rawZ[i];
  }
  const rtcOffset = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const positions = new Float32Array(actual * 3);
  const invMaxInt = maxInt > 1 ? 1 / maxInt : 1;
  for (let i = 0; i < actual; i++) {
    positions[i * 3] = rawX[i] - rtcOffset[0];
    positions[i * 3 + 1] = rawY[i] - rtcOffset[1];
    positions[i * 3 + 2] = rawZ[i] - rtcOffset[2];
    intensities[i] = Math.max(0, Math.min(1, intensities[i] * invMaxInt));
  }

  const { localBounds, worldBounds } = computeBounds(positions, actual, rtcOffset);
  const finalNormals = hasNormals
    ? new Float32Array(normals.subarray(0, actual * 3))
    : estimatePointNormals(positions, localBounds, actual);

  return buildSpatialChunks({
    positions,
    normals: finalNormals,
    colors: new Uint8Array(colors.subarray(0, actual * 3)),
    intensities: new Float32Array(intensities.subarray(0, actual)),
    classifications: new Uint8Array(classifications.subarray(0, actual)),
    returns: new Uint8Array(returns.subarray(0, actual)),
    pointCount: actual,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB,
    hasIntensity,
    hasClassification,
    hasNormals: true,
    classCounts,
    returnCounts: { 1: actual },
    metadata: {
      title: fileName.replace(/\.[^.]+$/, ''),
      fileName,
      fileSize: arrayBuffer.byteLength,
      format: `PLY (${format})`,
      crs: 'Local / Scanner Frame',
      description: comments.length ? comments.join(' ') : null,
      sourcePointCount: vertexCount,
      isSynthetic: false,
    },
  });
}

/**
 * Parse ASCII point-cloud files (.xyz, .txt, .pts, .csv, .asc)
 * supporting XYZ, XYZI, XYZRGB, XYZIRGB, and XYZIC column layouts.
 */
export function parseXyzText(text, options = {}) {
  const { fileName = 'cloud.xyz', maxPoints = 2000000 } = options;
  const lines = text.split(/\r?\n/);
  const dataLines = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;
    // Skip header lines or single-integer PTS count line
    const parts = trimmed.split(/[\s,;]+/);
    if (parts.length < 3 || Number.isNaN(Number(parts[0]))) continue;
    dataLines.push(parts);
  }

  if (dataLines.length === 0) {
    throw new Error('No valid XYZ coordinate rows found in text file.');
  }

  const total = dataLines.length;
  const stride = total > maxPoints ? Math.ceil(total / maxPoints) : 1;
  const count = Math.ceil(total / stride);

  const sampleCols = dataLines[0].length;
  const rawX = new Float64Array(count);
  const rawY = new Float64Array(count);
  const rawZ = new Float64Array(count);
  const colors = new Uint8Array(count * 3);
  const intensities = new Float32Array(count);
  const classifications = new Uint8Array(count);
  const returns = new Uint8Array(count);

  const hasRGB = sampleCols >= 6;
  const hasIntensity = sampleCols === 4 || sampleCols === 5 || sampleCols >= 7;
  const hasClassification = sampleCols === 5 || sampleCols >= 8;

  const classCounts = {};
  let maxInt = 1;
  let actual = 0;

  for (let i = 0; i < total; i += stride) {
    const p = dataLines[i];
    const x = parseFloat(p[0]);
    const y = parseFloat(p[1]);
    const z = parseFloat(p[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

    rawX[actual] = x;
    rawY[actual] = y;
    rawZ[actual] = z;

    if (sampleCols === 6) {
      // X Y Z R G B
      let r = parseFloat(p[3]) || 0;
      let g = parseFloat(p[4]) || 0;
      let b = parseFloat(p[5]) || 0;
      if (r <= 1 && g <= 1 && b <= 1) {
        r *= 255;
        g *= 255;
        b *= 255;
      }
      colors[actual * 3] = Math.max(0, Math.min(255, Math.round(r)));
      colors[actual * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      colors[actual * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      intensities[actual] = 0.6;
      classifications[actual] = 2;
    } else if (sampleCols >= 7) {
      // X Y Z I R G B [C]
      const iv = parseFloat(p[3]) || 0;
      intensities[actual] = iv;
      if (iv > maxInt) maxInt = iv;
      let r = parseFloat(p[4]) || 0;
      let g = parseFloat(p[5]) || 0;
      let b = parseFloat(p[6]) || 0;
      if (r <= 1 && g <= 1 && b <= 1) {
        r *= 255;
        g *= 255;
        b *= 255;
      }
      colors[actual * 3] = Math.max(0, Math.min(255, Math.round(r)));
      colors[actual * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      colors[actual * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      classifications[actual] = sampleCols >= 8 ? (parseInt(p[7], 10) || 2) & 0x1f : 2;
    } else if (sampleCols === 4 || sampleCols === 5) {
      // X Y Z I [C]
      const iv = parseFloat(p[3]) || 0;
      intensities[actual] = iv;
      if (iv > maxInt) maxInt = iv;
      classifications[actual] = sampleCols === 5 ? (parseInt(p[4], 10) || 2) & 0x1f : 2;
      colors[actual * 3] = 185;
      colors[actual * 3 + 1] = 190;
      colors[actual * 3 + 2] = 198;
    } else {
      intensities[actual] = 0.6;
      classifications[actual] = 2;
      colors[actual * 3] = 185;
      colors[actual * 3 + 1] = 190;
      colors[actual * 3 + 2] = 198;
    }

    const cc = classifications[actual];
    classCounts[cc] = (classCounts[cc] || 0) + 1;
    returns[actual] = 0x11;
    actual++;
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < actual; i++) {
    if (rawX[i] < minX) minX = rawX[i];
    if (rawY[i] < minY) minY = rawY[i];
    if (rawZ[i] < minZ) minZ = rawZ[i];
    if (rawX[i] > maxX) maxX = rawX[i];
    if (rawY[i] > maxY) maxY = rawY[i];
    if (rawZ[i] > maxZ) maxZ = rawZ[i];
  }
  const rtcOffset = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const positions = new Float32Array(actual * 3);
  const invMaxInt = maxInt > 1 ? 1 / maxInt : 1;
  for (let i = 0; i < actual; i++) {
    positions[i * 3] = rawX[i] - rtcOffset[0];
    positions[i * 3 + 1] = rawY[i] - rtcOffset[1];
    positions[i * 3 + 2] = rawZ[i] - rtcOffset[2];
    intensities[i] = Math.max(0, Math.min(1, intensities[i] * invMaxInt));
  }

  const { localBounds, worldBounds } = computeBounds(positions, actual, rtcOffset);
  const normals = estimatePointNormals(positions, localBounds, actual);

  return buildSpatialChunks({
    positions,
    normals,
    colors: new Uint8Array(colors.subarray(0, actual * 3)),
    intensities: new Float32Array(intensities.subarray(0, actual)),
    classifications: new Uint8Array(classifications.subarray(0, actual)),
    returns: new Uint8Array(returns.subarray(0, actual)),
    pointCount: actual,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB,
    hasIntensity,
    hasClassification,
    hasNormals: true,
    classCounts,
    returnCounts: { 1: actual },
    metadata: {
      title: fileName.replace(/\.[^.]+$/, ''),
      fileName,
      fileSize: text.length,
      format: `ASCII Point Cloud (${sampleCols} cols)`,
      crs: 'Local / Unspecified',
      sourcePointCount: total,
      isSynthetic: false,
    },
  });
}

/**
 * Sample an elevation profile transect along a 2D line segment (A -> B in local XY)
 * with configurable corridor half-width (in meters), returning elevation bins & points.
 */
export function sampleElevationProfile(dataset, pointA, pointB, corridorWidth = 2.0, hiddenClasses = new Set()) {
  if (!dataset || !pointA || !pointB) return null;
  const dx = pointB[0] - pointA[0];
  const dy = pointB[1] - pointA[1];
  const totalDist = Math.hypot(dx, dy);
  if (totalDist < 0.05) return null;

  const ux = dx / totalDist;
  const uy = dy / totalDist;
  const halfW = Math.max(0.25, corridorWidth * 0.5);

  const { positions, classifications, pointCount, rtcOffset } = dataset;
  const samples = [];
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < pointCount; i++) {
    const clsCode = classifications[i];
    if (hiddenClasses && hiddenClasses.has(clsCode)) continue;
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const relX = x - pointA[0];
    const relY = y - pointA[1];
    const along = relX * ux + relY * uy;
    if (along < 0 || along > totalDist) continue;
    const perp = Math.abs(-relX * uy + relY * ux);
    if (perp > halfW) continue;

    const z = positions[i * 3 + 2];
    const worldZ = z + rtcOffset[2];
    if (worldZ < minZ) minZ = worldZ;
    if (worldZ > maxZ) maxZ = worldZ;
    samples.push({ dist: along, z: worldZ, localZ: z, cls: clsCode });
  }

  // Sort along transect and create smoothed terrain profile envelope (120 bins)
  const binCount = 120;
  const bins = Array.from({ length: binCount }, (_, idx) => ({
    dist: (idx / (binCount - 1)) * totalDist,
    minZ: Infinity,
    maxZ: -Infinity,
    sumZ: 0,
    count: 0,
    groundSumZ: 0,
    groundCount: 0,
  }));

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const bi = Math.min(binCount - 1, Math.max(0, Math.floor((s.dist / totalDist) * (binCount - 1))));
    const bin = bins[bi];
    if (s.z < bin.minZ) bin.minZ = s.z;
    if (s.z > bin.maxZ) bin.maxZ = s.z;
    bin.sumZ += s.z;
    bin.count++;
    if (s.cls === 2) {
      bin.groundSumZ += s.z;
      bin.groundCount++;
    }
  }

  const profileLine = bins
    .filter((b) => b.count > 0)
    .map((b) => ({
      dist: b.dist,
      elevation: b.groundCount > 0 ? b.groundSumZ / b.groundCount : b.sumZ / b.count,
      minZ: b.minZ,
      maxZ: b.maxZ,
      count: b.count,
    }));

  // Cap raw scatter points for crisp SVG rendering
  const maxScatter = 1200;
  const scatter =
    samples.length > maxScatter
      ? samples.filter((_, i) => i % Math.ceil(samples.length / maxScatter) === 0)
      : samples;

  return {
    pointA,
    pointB,
    distance: totalDist,
    corridorWidth,
    sampleCount: samples.length,
    minElevation: Number.isFinite(minZ) ? minZ : 0,
    maxElevation: Number.isFinite(maxZ) ? maxZ : 0,
    reliefDelta: Number.isFinite(maxZ - minZ) ? maxZ - minZ : 0,
    profileLine,
    scatter,
  };
}

const TILE_PALETTE = [
  '#38bdf8', // sky
  '#f59e0b', // amber
  '#34d399', // emerald
  '#f472b6', // pink
  '#a78bfa', // violet
  '#fb923c', // orange
  '#2dd4bf', // teal
  '#facc15', // yellow
  '#60a5fa', // blue
  '#fb7185', // rose
];

function buildTileLocalBounds(worldBounds, rtcOffset) {
  const min = [
    worldBounds.min[0] - rtcOffset[0],
    worldBounds.min[1] - rtcOffset[1],
    worldBounds.min[2] - rtcOffset[2],
  ];
  const max = [
    worldBounds.max[0] - rtcOffset[0],
    worldBounds.max[1] - rtcOffset[1],
    worldBounds.max[2] - rtcOffset[2],
  ];
  const center = [
    (min[0] + max[0]) * 0.5,
    (min[1] + max[1]) * 0.5,
    (min[2] + max[2]) * 0.5,
  ];
  const radius = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.5;
  return { min, max, center, radius };
}

/**
 * Stitch multiple georeferenced or local PointCloudDatasets (e.g. adjacent UK EA `.laz` tiles)
 * into a single unified dataset with a shared Float64 RTC origin, combined bounds,
 * per-tile footprint metadata, per-point tile indices, and unified spatial chunks.
 */
export function mergePointCloudDatasets(datasets = [], options = {}) {
  const valid = (datasets || []).filter((d) => d && d.pointCount > 0);
  if (valid.length === 0) {
    throw new Error('No valid point-cloud datasets provided to merge.');
  }

  if (valid.length === 1) {
    const single = valid[0];
    const tiles =
      Array.isArray(single.tiles) && single.tiles.length > 0
        ? single.tiles.map((t, idx) => ({
            ...t,
            index: idx,
            color: t.color || TILE_PALETTE[idx % TILE_PALETTE.length],
            localBounds: t.localBounds || buildTileLocalBounds(t.worldBounds, single.rtcOffset),
          }))
        : [
            {
              index: 0,
              fileName: single.metadata?.fileName || 'Tile 1',
              pointCount: single.pointCount,
              worldBounds: single.worldBounds,
              localBounds: buildTileLocalBounds(single.worldBounds, single.rtcOffset),
              color: TILE_PALETTE[0],
            },
          ];
    return { ...single, tiles };
  }

  const maxTotalPoints = options.maxPoints || 5000000;

  // 1. Combined Float64 world bounding box across all tiles
  let minWX = Infinity;
  let minWY = Infinity;
  let minWZ = Infinity;
  let maxWX = -Infinity;
  let maxWY = -Infinity;
  let maxWZ = -Infinity;

  let rawTotalPoints = 0;
  const rawTiles = [];
  const dsTileBaseOffset = [];

  for (const ds of valid) {
    dsTileBaseOffset.push(rawTiles.length);
    rawTotalPoints += ds.pointCount;
    const wb = ds.worldBounds;
    if (wb.min[0] < minWX) minWX = wb.min[0];
    if (wb.min[1] < minWY) minWY = wb.min[1];
    if (wb.min[2] < minWZ) minWZ = wb.min[2];
    if (wb.max[0] > maxWX) maxWX = wb.max[0];
    if (wb.max[1] > maxWY) maxWY = wb.max[1];
    if (wb.max[2] > maxWZ) maxWZ = wb.max[2];

    if (Array.isArray(ds.tiles) && ds.tiles.length > 0) {
      rawTiles.push(...ds.tiles);
    } else {
      rawTiles.push({
        fileName: ds.metadata?.fileName || `Tile ${rawTiles.length + 1}`,
        pointCount: ds.pointCount,
        worldBounds: ds.worldBounds,
      });
    }
  }

  const sharedRtc = [
    (minWX + maxWX) * 0.5,
    (minWY + maxWY) * 0.5,
    (minWZ + maxWZ) * 0.5,
  ];

  const tiles = rawTiles.map((t, idx) => ({
    ...t,
    index: idx,
    color: TILE_PALETTE[idx % TILE_PALETTE.length],
    localBounds: buildTileLocalBounds(t.worldBounds, sharedRtc),
  }));

  const stride = rawTotalPoints > maxTotalPoints ? Math.ceil(rawTotalPoints / maxTotalPoints) : 1;
  let outCap = 0;
  for (const ds of valid) {
    outCap += Math.ceil(ds.pointCount / stride);
  }

  const positions = new Float32Array(outCap * 3);
  const normals = new Float32Array(outCap * 3);
  const colors = new Uint8Array(outCap * 3);
  const intensities = new Float32Array(outCap);
  const classifications = new Uint8Array(outCap);
  const returns = new Uint8Array(outCap);
  const tileIndices = new Uint16Array(outCap);

  const classCounts = {};
  const returnCounts = {};
  let hasRGB = false;
  let hasIntensity = false;
  let hasClassification = false;
  let totalFileSize = 0;
  let totalSourcePoints = 0;
  let dst = 0;

  for (let dIdx = 0; dIdx < valid.length; dIdx++) {
    const ds = valid[dIdx];
    const baseTileIdx = dsTileBaseOffset[dIdx];
    const srcTileIndices = ds.tileIndices;
    if (ds.hasRGB) hasRGB = true;
    if (ds.hasIntensity) hasIntensity = true;
    if (ds.hasClassification) hasClassification = true;
    totalFileSize += ds.metadata?.fileSize || 0;
    totalSourcePoints += ds.metadata?.sourcePointCount || ds.pointCount;

    // Exact Float64 shift from tile's RTC origin to the shared mosaic RTC origin
    const dx = ds.rtcOffset[0] - sharedRtc[0];
    const dy = ds.rtcOffset[1] - sharedRtc[1];
    const dz = ds.rtcOffset[2] - sharedRtc[2];

    const n = ds.pointCount;
    for (let i = 0; i < n; i += stride) {
      const s3 = i * 3;
      const d3 = dst * 3;
      positions[d3] = ds.positions[s3] + dx;
      positions[d3 + 1] = ds.positions[s3 + 1] + dy;
      positions[d3 + 2] = ds.positions[s3 + 2] + dz;

      normals[d3] = ds.normals[s3];
      normals[d3 + 1] = ds.normals[s3 + 1];
      normals[d3 + 2] = ds.normals[s3 + 2];

      colors[d3] = ds.colors[s3];
      colors[d3 + 1] = ds.colors[s3 + 1];
      colors[d3 + 2] = ds.colors[s3 + 2];

      intensities[dst] = ds.intensities[i];
      const cc = ds.classifications[i];
      classifications[dst] = cc;
      classCounts[cc] = (classCounts[cc] || 0) + 1;

      const retVal = ds.returns[i];
      returns[dst] = retVal;
      const retNum = (retVal >> 4) & 0x0f;
      if (retNum > 0) returnCounts[retNum] = (returnCounts[retNum] || 0) + 1;

      tileIndices[dst] = srcTileIndices ? baseTileIdx + srcTileIndices[i] : baseTileIdx;
      dst++;
    }
  }

  const trimmedPos = positions.subarray(0, dst * 3);
  const { localBounds, worldBounds } = computeBounds(trimmedPos, dst, sharedRtc);
  const area = Math.max(1e-2, localBounds.size[0] * localBounds.size[1]);
  const primaryMeta = valid[0].metadata || {};
  const epsgFound = valid.map((d) => d.metadata?.epsg).find(Boolean) || null;
  const crsFound =
    valid.map((d) => d.metadata?.crs).find((c) => c && c !== 'Local / Unspecified') ||
    primaryMeta.crs ||
    'Local / Unspecified';

  return buildSpatialChunks({
    positions: new Float32Array(trimmedPos),
    normals: new Float32Array(normals.subarray(0, dst * 3)),
    colors: new Uint8Array(colors.subarray(0, dst * 3)),
    intensities: new Float32Array(intensities.subarray(0, dst)),
    classifications: new Uint8Array(classifications.subarray(0, dst)),
    returns: new Uint8Array(returns.subarray(0, dst)),
    tileIndices: new Uint16Array(tileIndices.subarray(0, dst)),
    pointCount: dst,
    rtcOffset: sharedRtc,
    localBounds,
    worldBounds,
    hasRGB,
    hasIntensity,
    hasClassification,
    hasNormals: true,
    classCounts,
    returnCounts,
    tiles,
    metadata: {
      ...primaryMeta,
      title: `${tiles.length} Stitched LiDAR Tiles`,
      fileName: tiles.map((t) => t.fileName).join(', '),
      fileSize: totalFileSize || undefined,
      format: `${primaryMeta.format || 'LiDAR'} (${tiles.length} tiles)`,
      crs: crsFound,
      epsg: epsgFound,
      pointDensity: `${(dst / area).toFixed(1)} pts/m²`,
      sourcePointCount: totalSourcePoints,
      tileCount: tiles.length,
      isSynthetic: false,
    },
  });
}
