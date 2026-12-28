/**
 * Client-side GeoTIFF (.tif / .tiff) DTM/DSM raster parser and XML (.xml / .aux.xml / LandXML / GML)
 * metadata & 3D point-cloud parsers for archaeological LiDAR workflows (e.g. UK Environment Agency
 * DEFRA DTM/DSM GeoTIFF + ISO 19139 / UK GEMINI XML metadata bundles).
 */

import { fromArrayBuffer } from 'geotiff';
import { buildSpatialChunks, estimatePointNormals } from './parsers';

function computeRasterBounds(positions, pointCount, rtcOffset) {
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
 * Parse an ESRI / GDAL World File (.tfw, .tifw, .wld) 6-line affine transform.
 */
export function parseWorldFile(text) {
  const nums = String(text || '')
    .trim()
    .split(/\r?\n/)
    .map((line) => parseFloat(line.trim()))
    .filter((n) => Number.isFinite(n));
  if (nums.length < 6) return null;
  return {
    pixelSizeX: nums[0],
    rotY: nums[1],
    rotX: nums[2],
    pixelSizeY: nums[3],
    originX: nums[4],
    originY: nums[5],
  };
}

/**
 * Detect raster product role from filename (DTM, VOM, or DSM).
 */
export function detectRasterRole(fileName = '') {
  const lower = fileName.toLowerCase();
  if (/(^|[_\-\s])vom([_\-\s.]|$)|vegetation/.test(lower)) return 'vom';
  if (/(^|[_\-\s])dsm([_\-\s.]|$)|first[_\-\s]?return/.test(lower)) return 'dsm';
  return 'dtm';
}

/**
 * Read raw elevation band + geotransform from a GeoTIFF ArrayBuffer.
 */
export async function readGeoTiffRaster(arrayBuffer, options = {}) {
  const { fileName = 'elevation.tif', worldFile = null, sidecarMetadata = null } = options;
  const tiff = await fromArrayBuffer(arrayBuffer);
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const samplesPerPixel = image.getSamplesPerPixel();

  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid GeoTIFF dimensions (${width}×${height}) in ${fileName}.`);
  }

  let originX = 0;
  let originY = height;
  let resX = 1;
  let resY = -1;
  let hasGeoTransform = false;

  try {
    const origin = image.getOrigin();
    const res = image.getResolution();
    if (
      Array.isArray(origin) &&
      Array.isArray(res) &&
      Number.isFinite(origin[0]) &&
      Number.isFinite(origin[1]) &&
      Number.isFinite(res[0]) &&
      Number.isFinite(res[1]) &&
      res[0] !== 0 &&
      res[1] !== 0
    ) {
      originX = origin[0];
      originY = origin[1];
      resX = res[0];
      resY = res[1];
      hasGeoTransform = true;
    }
  } catch {
    // Plain TIFF without embedded tiepoint/scale
  }

  if (!hasGeoTransform && worldFile) {
    originX = worldFile.originX;
    originY = worldFile.originY;
    resX = worldFile.pixelSizeX;
    resY = worldFile.pixelSizeY;
    hasGeoTransform = true;
  }

  let epsg = sidecarMetadata?.epsg || null;
  let crs = sidecarMetadata?.crs || null;
  try {
    const geoKeys = image.getGeoKeys() || {};
    const projCode = geoKeys.ProjectedCSTypeGeoKey;
    const geogCode = geoKeys.GeographicTypeGeoKey;
    if (projCode && projCode > 0 && projCode < 32767) epsg = `EPSG:${projCode}`;
    else if (geogCode && geogCode > 0 && geogCode < 32767) epsg = `EPSG:${geogCode}`;
    if (geoKeys.PCSCitationGeoKey || geoKeys.GTCitationGeoKey) {
      crs = String(geoKeys.PCSCitationGeoKey || geoKeys.GTCitationGeoKey).replace(/\|$/, '').trim();
    }
  } catch {
    // ignore
  }

  const gdalNoData = image.getGDALNoData();
  const noDataVal =
    Number.isFinite(gdalNoData)
      ? gdalNoData
      : Number.isFinite(sidecarMetadata?.noData)
        ? sidecarMetadata.noData
        : null;

  const rasters = await image.readRasters({ samples: [0] });
  const elevBand = rasters[0];
  if (!elevBand || elevBand.length === 0) {
    throw new Error(`No elevation band data found in ${fileName}.`);
  }

  return {
    fileName,
    fileSize: arrayBuffer.byteLength,
    role: detectRasterRole(fileName),
    width,
    height,
    samplesPerPixel,
    originX,
    originY,
    resX,
    resY,
    hasGeoTransform,
    epsg,
    crs,
    noDataVal,
    elevBand,
    sidecarMetadata,
  };
}

/**
 * Sample an elevation value from a raw GeoTIFF raster at world coordinates (wx, wy).
 */
function sampleRasterAtWorld(raster, wx, wy) {
  const col = Math.floor((wx - raster.originX) / raster.resX);
  const row = Math.floor((wy - raster.originY) / raster.resY);
  if (col < 0 || col >= raster.width || row < 0 || row >= raster.height) return null;
  const val = raster.elevBand[row * raster.width + col];
  if (!Number.isFinite(val)) return null;
  if (
    raster.noDataVal !== null &&
    Math.abs(val - raster.noDataVal) <= Math.max(1e-4, Math.abs(raster.noDataVal) * 1e-5)
  ) {
    return null;
  }
  if (val <= -9000 || val >= 1e6) return null;
  return val;
}

/**
 * Combine a bare-earth DTM GeoTIFF with a matching VOM (Vegetation Object Model)
 * or DSM (Digital Surface Model) GeoTIFF into a single 3D layered archaeological dataset:
 *  - Every valid DTM pixel becomes ASPRS Class 2 (Bare Earth) with exact raster normals.
 *  - Every VOM (or DSM − DTM) pixel with canopy height >= `minCanopyHeight` (default 0.5m;
 *    runtime GPU shader further filters dynamically!) floats directly over the bare-earth DTM
 *    at `z = z_DTM + heightAboveGround`, classified as ASPRS Class 3/4/5 (Low/Med/High Veg)
 *    with `heightsAboveGround` stored for real-time height thresholding & translucent green overlay!
 */
export function buildPairedDtmCanopyDataset(dtmRaster, canopyRaster, options = {}) {
  const { maxPoints = 5000000, minStoredCanopyHeight = 0.5 } = options;
  const isVom = canopyRaster.role === 'vom';

  const isValidDtm = (z) => {
    if (!Number.isFinite(z)) return false;
    if (
      dtmRaster.noDataVal !== null &&
      Math.abs(z - dtmRaster.noDataVal) <= Math.max(1e-4, Math.abs(dtmRaster.noDataVal) * 1e-5)
    ) {
      return false;
    }
    return z > -9000 && z < 1e6;
  };

  const { width, height, originX, originY, resX, resY, elevBand } = dtmRaster;
  const totalPixels = width * height;
  // Reserve headroom for both DTM ground + VOM/DSM canopy layers
  const step = totalPixels * 1.6 > maxPoints ? Math.ceil(Math.sqrt((totalPixels * 1.6) / maxPoints)) : 1;

  // Pass 1: compute exact Float64 world bounds and total points (ground + canopy)
  let groundCount = 0;
  let canopyCount = 0;
  let minWX = Infinity;
  let minWY = Infinity;
  let minWZ = Infinity;
  let maxWX = -Infinity;
  let maxWY = -Infinity;
  let maxWZ = -Infinity;

  for (let row = 0; row < height; row += step) {
    const wy = originY + (row + 0.5) * resY;
    const rowOff = row * width;
    for (let col = 0; col < width; col += step) {
      const zGround = elevBand[rowOff + col];
      if (!isValidDtm(zGround)) continue;
      const wx = originX + (col + 0.5) * resX;
      if (wx < minWX) minWX = wx;
      if (wx > maxWX) maxWX = wx;
      if (wy < minWY) minWY = wy;
      if (wy > maxWY) maxWY = wy;
      if (zGround < minWZ) minWZ = zGround;
      if (zGround > maxWZ) maxWZ = zGround;
      groundCount++;

      const cVal = sampleRasterAtWorld(canopyRaster, wx, wy);
      if (cVal !== null) {
        const hag = isVom ? cVal : cVal - zGround;
        if (hag >= minStoredCanopyHeight && hag < 80) {
          const zTop = zGround + hag;
          if (zTop > maxWZ) maxWZ = zTop;
          canopyCount++;
        }
      }
    }
  }

  if (groundCount === 0) {
    throw new Error(`DTM GeoTIFF "${dtmRaster.fileName}" contains no valid elevation pixels.`);
  }

  const totalOut = groundCount + canopyCount;
  const rtcOffset = [(minWX + maxWX) * 0.5, (minWY + maxWY) * 0.5, (minWZ + maxWZ) * 0.5];

  const positions = new Float32Array(totalOut * 3);
  const normals = new Float32Array(totalOut * 3);
  const colors = new Uint8Array(totalOut * 3);
  const intensities = new Float32Array(totalOut);
  const classifications = new Uint8Array(totalOut);
  const returns = new Uint8Array(totalOut);

  const absResX = Math.abs(resX) * step;
  const absResY = Math.abs(resY) * step;
  const dxSign = resX >= 0 ? 1 : -1;
  const dySign = resY >= 0 ? 1 : -1;
  const elevSpan = Math.max(0.01, maxWZ - minWZ);
  const classCounts = {};
  const returnCounts = { 1: 0, 2: 0 };

  let idx = 0;
  for (let row = 0; row < height; row += step) {
    const wy = originY + (row + 0.5) * resY;
    const localY = wy - rtcOffset[1];
    const rowOff = row * width;
    const prevRowOff = Math.max(0, row - step) * width;
    const nextRowOff = Math.min(height - 1, row + step) * width;

    for (let col = 0; col < width; col += step) {
      const zGround = elevBand[rowOff + col];
      if (!isValidDtm(zGround)) continue;
      const wx = originX + (col + 0.5) * resX;
      const localX = wx - rtcOffset[0];

      // Exact DTM bare-earth normal
      const colL = Math.max(0, col - step);
      const colR = Math.min(width - 1, col + step);
      const vL = isValidDtm(elevBand[rowOff + colL]) ? elevBand[rowOff + colL] : zGround;
      const vR = isValidDtm(elevBand[rowOff + colR]) ? elevBand[rowOff + colR] : zGround;
      const vU = isValidDtm(elevBand[prevRowOff + col]) ? elevBand[prevRowOff + col] : zGround;
      const vD = isValidDtm(elevBand[nextRowOff + col]) ? elevBand[nextRowOff + col] : zGround;

      const dzdx = ((vR - vL) / (2 * absResX)) * dxSign;
      const dzdy = ((vD - vU) / (2 * absResY)) * dySign;
      const invLen = 1 / Math.hypot(-dzdx, -dzdy, 1.0);
      const nx = -dzdx * invLen;
      const ny = -dzdy * invLen;
      const nz = invLen;

      // 1. Push Bare-Earth DTM point (ASPRS Class 2)
      const p3 = idx * 3;
      positions[p3] = localX;
      positions[p3 + 1] = localY;
      positions[p3 + 2] = zGround - rtcOffset[2];
      normals[p3] = nx;
      normals[p3 + 1] = ny;
      normals[p3 + 2] = nz;
      const elevNorm = (zGround - minWZ) / elevSpan;
      colors[p3] = Math.round(112 + elevNorm * 70);
      colors[p3 + 1] = Math.round(122 + elevNorm * 58);
      colors[p3 + 2] = Math.round(94 + elevNorm * 50);
      intensities[idx] = Math.max(0, Math.min(1, 0.35 + 0.45 * elevNorm + 0.2 * Math.min(1, Math.hypot(dzdx, dzdy))));
      classifications[idx] = 2;
      returns[idx] = 0x22;
      classCounts[2] = (classCounts[2] || 0) + 1;
      returnCounts[2]++;
      idx++;

      // 2. Push Floating VOM / DSM Canopy point above bare earth
      const cVal = sampleRasterAtWorld(canopyRaster, wx, wy);
      if (cVal !== null) {
        const hag = isVom ? cVal : cVal - zGround;
        if (hag >= minStoredCanopyHeight && hag < 80) {
          const cp3 = idx * 3;
          positions[cp3] = localX;
          positions[cp3 + 1] = localY;
          positions[cp3 + 2] = zGround + hag - rtcOffset[2];
          normals[cp3] = nx * 0.4;
          normals[cp3 + 1] = ny * 0.4;
          normals[cp3 + 2] = 0.92;
          // Botanical green colour ramp scaled by canopy height above ground
          const hNorm = Math.min(1, hag / 18.0);
          colors[cp3] = Math.round(48 + (1 - hNorm) * 44);
          colors[cp3 + 1] = Math.round(118 + hNorm * 62);
          colors[cp3 + 2] = Math.round(46 + (1 - hNorm) * 24);
          // Encode normalized height-above-ground (0..25m -> 0..1) in intensity for canopy height filtering!
          intensities[idx] = Math.min(1, hag / 25.0);
          const clsCode = hag >= 5.0 ? 5 : hag >= 2.0 ? 4 : 3;
          classifications[idx] = clsCode;
          returns[idx] = 0x12;
          classCounts[clsCode] = (classCounts[clsCode] || 0) + 1;
          returnCounts[1]++;
          idx++;
        }
      }
    }
  }

  const trimmedPos = new Float32Array(positions.subarray(0, idx * 3));
  const { localBounds, worldBounds } = computeRasterBounds(trimmedPos, idx, rtcOffset);
  const area = Math.max(1e-2, localBounds.size[0] * localBounds.size[1]);

  return buildSpatialChunks({
    positions: trimmedPos,
    normals: new Float32Array(normals.subarray(0, idx * 3)),
    colors: new Uint8Array(colors.subarray(0, idx * 3)),
    intensities: new Float32Array(intensities.subarray(0, idx)),
    classifications: new Uint8Array(classifications.subarray(0, idx)),
    returns: new Uint8Array(returns.subarray(0, idx)),
    pointCount: idx,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB: true,
    hasIntensity: true,
    hasClassification: true,
    hasNormals: true,
    hasPairedCanopy: true,
    classCounts,
    returnCounts,
    metadata: {
      ...(dtmRaster.sidecarMetadata || {}),
      title: `DTM + ${isVom ? 'VOM' : 'DSM'} Layered Relief (${dtmRaster.fileName.replace(/\.(tif|tiff)$/i, '')})`,
      fileName: `${dtmRaster.fileName} + ${canopyRaster.fileName}`,
      fileSize: dtmRaster.fileSize + canopyRaster.fileSize,
      format: `Paired GeoTIFF DTM + ${isVom ? 'VOM Canopy' : 'DSM Surface'} (${width}×${height}, ${Math.abs(resX).toFixed(2)} m/px)`,
      crs: dtmRaster.crs || canopyRaster.crs || (dtmRaster.epsg ? dtmRaster.epsg : 'Georeferenced Raster'),
      epsg: dtmRaster.epsg || canopyRaster.epsg || null,
      pointFormat: `Bare-Earth DTM (Class 2) + ${isVom ? 'VOM' : 'DSM−DTM'} Canopy (Classes 3–5)`,
      pointDensity: `${(idx / area).toFixed(2)} pts/m²`,
      sourcePointCount: totalPixels,
      isSynthetic: false,
    },
  });
}

/**
 * Decode a single GeoTIFF (.tif / .tiff) DTM, VOM, or DSM raster into a georeferenced 3D PointCloudDataset
 * with Float64 RTC centering, NoData filtering, and exact analytical raster surface normals.
 */
export async function parseGeoTiffBuffer(arrayBuffer, options = {}) {
  const {
    fileName = 'elevation.tif',
    maxPoints = 5000000,
    worldFile = null,
    sidecarMetadata = null,
  } = options;

  const raster = await readGeoTiffRaster(arrayBuffer, { fileName, worldFile, sidecarMetadata });
  const {
    width,
    height,
    samplesPerPixel,
    originX,
    originY,
    resX,
    resY,
    hasGeoTransform,
    epsg,
    crs,
    noDataVal,
    elevBand,
    role,
  } = raster;

  const totalPixels = width * height;
  const step = totalPixels > maxPoints ? Math.ceil(Math.sqrt(totalPixels / maxPoints)) : 1;

  const isValidZ = (z) => {
    if (!Number.isFinite(z)) return false;
    if (noDataVal !== null && Math.abs(z - noDataVal) <= Math.max(1e-4, Math.abs(noDataVal) * 1e-5)) {
      return false;
    }
    // Filter common unflagged GDAL sentinel NoData values (-9999, -32768, -3.4e38)
    if (z <= -9000 || z >= 1e6) return false;
    return true;
  };

  // Pass 1: count valid elevation cells and compute exact Float64 world bounds for RTC centering
  let validCount = 0;
  let minWX = Infinity;
  let minWY = Infinity;
  let minWZ = Infinity;
  let maxWX = -Infinity;
  let maxWY = -Infinity;
  let maxWZ = -Infinity;

  for (let row = 0; row < height; row += step) {
    const wy = originY + (row + 0.5) * resY;
    const rowOff = row * width;
    for (let col = 0; col < width; col += step) {
      const z = elevBand[rowOff + col];
      if (!isValidZ(z)) continue;
      const wx = originX + (col + 0.5) * resX;
      if (wx < minWX) minWX = wx;
      if (wx > maxWX) maxWX = wx;
      if (wy < minWY) minWY = wy;
      if (wy > maxWY) maxWY = wy;
      if (z < minWZ) minWZ = z;
      if (z > maxWZ) maxWZ = z;
      validCount++;
    }
  }

  if (validCount === 0) {
    throw new Error(`GeoTIFF "${fileName}" contains only NoData / invalid elevation pixels.`);
  }

  const rtcOffset = [
    (minWX + maxWX) * 0.5,
    (minWY + maxWY) * 0.5,
    (minWZ + maxWZ) * 0.5,
  ];

  const positions = new Float32Array(validCount * 3);
  const normals = new Float32Array(validCount * 3);
  const colors = new Uint8Array(validCount * 3);
  const intensities = new Float32Array(validCount);
  const classifications = new Uint8Array(validCount);
  const returns = new Uint8Array(validCount);

  const absResX = Math.abs(resX) * step;
  const absResY = Math.abs(resY) * step;
  const dxSign = resX >= 0 ? 1 : -1;
  const dySign = resY >= 0 ? 1 : -1;
  const elevSpan = Math.max(0.01, maxWZ - minWZ);
  const isDsm = role === 'dsm';
  const isVom = role === 'vom';

  // Pass 2: populate RTC-centered 3D positions + exact finite-difference raster normals
  let idx = 0;
  for (let row = 0; row < height; row += step) {
    const wy = originY + (row + 0.5) * resY;
    const localY = wy - rtcOffset[1];
    const rowOff = row * width;
    const prevRowOff = Math.max(0, row - step) * width;
    const nextRowOff = Math.min(height - 1, row + step) * width;

    for (let col = 0; col < width; col += step) {
      const z = elevBand[rowOff + col];
      if (!isValidZ(z)) continue;

      const wx = originX + (col + 0.5) * resX;
      const p3 = idx * 3;
      positions[p3] = wx - rtcOffset[0];
      positions[p3 + 1] = localY;
      positions[p3 + 2] = z - rtcOffset[2];

      // Exact central-difference terrain normal from neighbouring GeoTIFF pixels
      const colL = Math.max(0, col - step);
      const colR = Math.min(width - 1, col + step);
      const zL = elevBand[rowOff + colL];
      const zR = elevBand[rowOff + colR];
      const zU = elevBand[prevRowOff + col];
      const zD = elevBand[nextRowOff + col];

      const vL = isValidZ(zL) ? zL : z;
      const vR = isValidZ(zR) ? zR : z;
      const vU = isValidZ(zU) ? zU : z;
      const vD = isValidZ(zD) ? zD : z;

      const dzdx = ((vR - vL) / (2 * absResX)) * dxSign;
      const dzdy = ((vD - vU) / (2 * absResY)) * dySign;
      const nx = -dzdx;
      const ny = -dzdy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      normals[p3] = nx * invLen;
      normals[p3 + 1] = ny * invLen;
      normals[p3 + 2] = nz * invLen;

      // Synthetic reflectance intensity from local slope/elevation for Intensity mode
      const slope = Math.min(1, Math.hypot(dzdx, dzdy) * 0.8);
      const elevNorm = (z - minWZ) / elevSpan;
      intensities[idx] = Math.max(0, Math.min(1, 0.35 + 0.45 * elevNorm + 0.2 * slope));

      // Subtle natural earth colouring when RGB mode is toggled
      colors[p3] = Math.round(108 + elevNorm * 72);
      colors[p3 + 1] = Math.round(124 + elevNorm * 58);
      colors[p3 + 2] = Math.round(92 + elevNorm * 52);

      // DTM = Class 2 (Bare Earth); VOM = Class 3/4/5 by height; DSM = Class 1
      classifications[idx] = isVom ? (z >= 5 ? 5 : z >= 2 ? 4 : 3) : isDsm ? 1 : 2;
      returns[idx] = 0x11;
      idx++;
    }
  }

  const classCounts = {};
  for (let i = 0; i < idx; i++) {
    const c = classifications[i];
    classCounts[c] = (classCounts[c] || 0) + 1;
  }
  const { localBounds, worldBounds } = computeRasterBounds(positions, idx, rtcOffset);
  const area = Math.max(1e-2, localBounds.size[0] * localBounds.size[1]);

  return buildSpatialChunks({
    positions,
    normals,
    colors,
    intensities,
    classifications,
    returns,
    pointCount: idx,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB: false,
    hasIntensity: true,
    hasClassification: true,
    hasNormals: true,
    classCounts,
    returnCounts: { 1: idx },
    metadata: {
      ...(sidecarMetadata || {}),
      title: sidecarMetadata?.title || fileName.replace(/\.(tif|tiff)$/i, ''),
      fileName,
      fileSize: arrayBuffer.byteLength,
      format: `GeoTIFF ${isVom ? 'VOM' : isDsm ? 'DSM' : 'DTM'} (${width}×${height}, ${Math.abs(resX).toFixed(2)} m/px)`,
      crs: crs || sidecarMetadata?.crs || (epsg ? epsg : hasGeoTransform ? 'Georeferenced Raster' : 'Local Grid'),
      epsg: epsg || sidecarMetadata?.epsg || null,
      pointFormat: `Elevation Raster Band 1/${samplesPerPixel}${step > 1 ? ` (strided ${step}×)` : ''}`,
      pointDensity: `${(idx / area).toFixed(2)} pts/m²`,
      sourcePointCount: totalPixels,
      isSynthetic: false,
    },
  });
}

function getFirstTagText(doc, localNames) {
  for (const name of localNames) {
    // Match both prefixed (gmd:title) and unprefixed (title) XML elements cleanly
    const all = doc.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const local = (el.localName || el.tagName || '').split(':').pop().toLowerCase();
      if (local === name.toLowerCase()) {
        const text = (el.textContent || '').trim();
        if (text) return text;
      }
    }
  }
  return null;
}

function getAllElementsByLocalName(doc, localName) {
  const target = localName.toLowerCase();
  const out = [];
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const local = (el.localName || el.tagName || '').split(':').pop().toLowerCase();
    if (local === target) out.push(el);
  }
  return out;
}

function extractEpsgFromText(text) {
  if (!text) return null;
  const m =
    text.match(/EPSG[:\s/"]+0*(\d{4,5})/i) ||
    text.match(/AUTHORITY\["EPSG","(\d+)"\]/i) ||
    text.match(/ID\["EPSG",(\d+)\]/i) ||
    text.match(/\b(27700|4326|3857|326\d{2}|327\d{2})\b/);
  return m ? `EPSG:${m[1]}` : null;
}

/**
 * Parse an XML file (ISO 19115/19139 / UK GEMINI metadata, GDAL .aux.xml sidecar,
 * LandXML survey DTM points, or GML 3D elevation features).
 *
 * Returns either:
 *  - `{ kind: 'dataset', dataset }` for 3D point/surface XML (LandXML / GML)
 *  - `{ kind: 'metadata', metadata }` for sidecar metadata XML (ISO 19139 / UK GEMINI / GDAL .aux.xml)
 */
export function parseXmlDocument(xmlText, options = {}) {
  const { fileName = 'lidar.xml', maxPoints = 2500000 } = options;
  if (!xmlText || !xmlText.trim()) {
    throw new Error(`XML file "${fileName}" is empty.`);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error(`Invalid XML syntax in ${fileName}: ${parseErr.textContent?.slice(0, 120)}`);
  }

  const rootLocal = (doc.documentElement?.localName || doc.documentElement?.tagName || '')
    .split(':')
    .pop()
    .toLowerCase();

  // 1. LandXML (<LandXML> with <Pnts><P> or <CgPoints><CgPoint>)
  if (rootLocal === 'landxml') {
    const pEls = [
      ...getAllElementsByLocalName(doc, 'P'),
      ...getAllElementsByLocalName(doc, 'CgPoint'),
    ];
    const rawCoords = [];
    for (const el of pEls) {
      const nums = (el.textContent || '')
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => Number.isFinite(n));
      if (nums.length >= 3) {
        // LandXML standard order is Northing Easting Elevation; swap to (Easting X, Northing Y, Z)
        rawCoords.push([nums[1], nums[0], nums[2]]);
      }
    }
    if (rawCoords.length > 0) {
      return {
        kind: 'dataset',
        dataset: buildDatasetFromTriples(rawCoords, {
          fileName,
          fileSize: xmlText.length,
          format: 'LandXML 3D Survey Points',
          maxPoints,
          title:
            doc.documentElement.getAttribute('name') ||
            getFirstTagText(doc, ['Project', 'Surface']) ||
            fileName.replace(/\.xml$/i, ''),
          epsg: extractEpsgFromText(xmlText),
        }),
      };
    }
  }

  // 2. GML / XML with 3D <posList>, <pos>, or <coordinates>
  const posListEls = getAllElementsByLocalName(doc, 'posList');
  const posEls = getAllElementsByLocalName(doc, 'pos');
  const coordEls = getAllElementsByLocalName(doc, 'coordinates');
  const gmlCoords = [];

  for (const el of posListEls) {
    const dim = parseInt(el.getAttribute('srsDimension') || '3', 10);
    if (dim < 3) continue;
    const nums = (el.textContent || '')
      .trim()
      .split(/\s+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    for (let i = 0; i + 2 < nums.length; i += dim) {
      gmlCoords.push([nums[i], nums[i + 1], nums[i + 2]]);
    }
  }
  for (const el of posEls) {
    const nums = (el.textContent || '')
      .trim()
      .split(/\s+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    if (nums.length >= 3) gmlCoords.push([nums[0], nums[1], nums[2]]);
  }
  for (const el of coordEls) {
    const tuples = (el.textContent || '').trim().split(/\s+/);
    for (const tup of tuples) {
      const nums = tup.split(',').map(Number).filter((n) => Number.isFinite(n));
      if (nums.length >= 3) gmlCoords.push([nums[0], nums[1], nums[2]]);
    }
  }

  if (gmlCoords.length >= 3) {
    return {
      kind: 'dataset',
      dataset: buildDatasetFromTriples(gmlCoords, {
        fileName,
        fileSize: xmlText.length,
        format: 'GML / XML 3D Coordinates',
        maxPoints,
        title: getFirstTagText(doc, ['name', 'title']) || fileName.replace(/\.(xml|gml)$/i, ''),
        epsg: extractEpsgFromText(xmlText),
      }),
    };
  }

  // 3. GDAL / ESRI .aux.xml (<PAMDataset>) or ISO 19115 / 19139 / UK GEMINI Metadata XML
  const metadata = {
    xmlSidecarFile: fileName,
  };

  if (rootLocal === 'pamdataset') {
    const srsText = getFirstTagText(doc, ['SRS']);
    const noDataText = getFirstTagText(doc, ['NoDataValue']);
    if (srsText) {
      metadata.crs = srsText.slice(0, 120);
      metadata.epsg = extractEpsgFromText(srsText);
    }
    if (noDataText !== null && Number.isFinite(Number(noDataText))) {
      metadata.noData = Number(noDataText);
    }
    const mdiEls = getAllElementsByLocalName(doc, 'MDI');
    const stats = {};
    for (const el of mdiEls) {
      const k = el.getAttribute('key');
      if (k) stats[k] = (el.textContent || '').trim();
    }
    if (stats.STATISTICS_MINIMUM && stats.STATISTICS_MAXIMUM) {
      metadata.surveyNotes = `GDAL Stats — Min: ${Number(stats.STATISTICS_MINIMUM).toFixed(2)} m, Max: ${Number(stats.STATISTICS_MAXIMUM).toFixed(2)} m${stats.STATISTICS_MEAN ? `, Mean: ${Number(stats.STATISTICS_MEAN).toFixed(2)} m` : ''}.`;
    }
    return { kind: 'metadata', metadata };
  }

  // ISO 19115 / 19139 / UK GEMINI / INSPIRE / FGDC Metadata XML
  const title = getFirstTagText(doc, ['title', 'fileIdentifier']);
  const abstract = getFirstTagText(doc, ['abstract', 'purpose', 'description']);
  const lineage = getFirstTagText(doc, ['statement', 'lineage', 'supplementalInformation']);
  const licence = getFirstTagText(doc, ['otherConstraints', 'useLimitation', 'useConstraints']);
  const org = getFirstTagText(doc, ['organisationName', 'origin']);
  const dateStr = getFirstTagText(doc, ['Date', 'DateTime', 'beginPosition', 'pubdate']);
  const refSysEl = getAllElementsByLocalName(doc, 'referenceSystemIdentifier')[0];
  const epsg = extractEpsgFromText(refSysEl?.textContent || '') || extractEpsgFromText(xmlText);

  if (title) metadata.title = title;
  if (abstract) metadata.description = abstract;
  if (lineage) metadata.sensor = lineage.slice(0, 140);
  if (licence) metadata.licence = licence.slice(0, 120);
  if (org) metadata.accessionId = org.slice(0, 80);
  if (dateStr) metadata.captureDate = dateStr.slice(0, 20);
  if (epsg) {
    metadata.epsg = epsg;
    metadata.crs = epsg === 'EPSG:27700' ? 'OSGB36 / British National Grid' : epsg;
  }

  return { kind: 'metadata', metadata };
}

function buildDatasetFromTriples(triples, opts) {
  const { fileName, fileSize, format, maxPoints, title, epsg } = opts;
  const total = triples.length;
  const stride = total > maxPoints ? Math.ceil(total / maxPoints) : 1;
  const count = Math.ceil(total / stride);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < total; i += stride) {
    const [x, y, z] = triples[i];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const rtcOffset = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const positions = new Float32Array(count * 3);
  const colors = new Uint8Array(count * 3);
  const intensities = new Float32Array(count);
  const classifications = new Uint8Array(count);
  const returns = new Uint8Array(count);

  let actual = 0;
  for (let i = 0; i < total; i += stride) {
    const [x, y, z] = triples[i];
    positions[actual * 3] = x - rtcOffset[0];
    positions[actual * 3 + 1] = y - rtcOffset[1];
    positions[actual * 3 + 2] = z - rtcOffset[2];
    colors[actual * 3] = 185;
    colors[actual * 3 + 1] = 190;
    colors[actual * 3 + 2] = 198;
    intensities[actual] = 0.65;
    classifications[actual] = 2;
    returns[actual] = 0x11;
    actual++;
  }

  const trimmedPos = new Float32Array(positions.subarray(0, actual * 3));
  const { localBounds, worldBounds } = computeRasterBounds(trimmedPos, actual, rtcOffset);
  const normals = estimatePointNormals(trimmedPos, localBounds, actual);

  return buildSpatialChunks({
    positions: trimmedPos,
    normals,
    colors: new Uint8Array(colors.subarray(0, actual * 3)),
    intensities: new Float32Array(intensities.subarray(0, actual)),
    classifications: new Uint8Array(classifications.subarray(0, actual)),
    returns: new Uint8Array(returns.subarray(0, actual)),
    pointCount: actual,
    rtcOffset,
    localBounds,
    worldBounds,
    hasRGB: false,
    hasIntensity: true,
    hasClassification: true,
    hasNormals: true,
    classCounts: { 2: actual },
    returnCounts: { 1: actual },
    metadata: {
      title: title || fileName,
      fileName,
      fileSize,
      format,
      epsg: epsg || null,
      crs: epsg === 'EPSG:27700' ? 'OSGB36 / British National Grid' : epsg || 'Local / Unspecified',
      sourcePointCount: total,
      isSynthetic: false,
    },
  });
}
