/**
 * Lightweight, zero-dependency geospatial coordinate transforms and CRS detection
 * for UK & international archaeological LiDAR datasets.
 *
 * Implements exact Airy 1830 Transverse Mercator + 7-parameter Helmert datum
 * transformation for OSGB36 / British National Grid (EPSG:27700) <-> WGS84 (EPSG:4326),
 * plus Web Mercator (EPSG:3857) and WGS84 pass-through.
 */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SEC2RAD = Math.PI / (180 * 3600);

// Airy 1830 (OSGB36) & WGS84 ellipsoids
const AIRY = { a: 6377563.396, b: 6356256.909 };
const WGS84 = { a: 6378137.0, b: 6356752.31414 };

// OS National Grid projection parameters
const F0 = 0.9996012717;
const LAT0 = 49 * DEG2RAD;
const LON0 = -2 * DEG2RAD;
const N0 = -100000;
const E0 = 400000;

// OSGB36 -> WGS84 Helmert 7-parameter transform
const HELMERT_OSGB_TO_WGS84 = {
  tx: 446.448,
  ty: -125.157,
  tz: 542.06,
  s: -20.4894e-6,
  rx: 0.1502 * SEC2RAD,
  ry: 0.247 * SEC2RAD,
  rz: 0.8421 * SEC2RAD,
};

const HELMERT_WGS84_TO_OSGB = {
  tx: -HELMERT_OSGB_TO_WGS84.tx,
  ty: -HELMERT_OSGB_TO_WGS84.ty,
  tz: -HELMERT_OSGB_TO_WGS84.tz,
  s: -HELMERT_OSGB_TO_WGS84.s,
  rx: -HELMERT_OSGB_TO_WGS84.rx,
  ry: -HELMERT_OSGB_TO_WGS84.ry,
  rz: -HELMERT_OSGB_TO_WGS84.rz,
};

// Valid British National Grid 100 km 2-letter prefixes (for auto-detecting UK EA .laz filenames)
const UK_OS_GRID_REGEX =
  /^(?:H[LPQRUVWXYZ]|J[LMQR]|N[ABCDEFGHJKLMNORSTUVWXYZ]|O[AFGLMQV]|S[ABCDEFGHJKLMNOPQRSTUVWXYZ]|T[AFGLMQRV])\d{2,8}/i;

function helmertTransform(latRad, lonRad, srcEllip, dstEllip, params) {
  const e2Src = (srcEllip.a * srcEllip.a - srcEllip.b * srcEllip.b) / (srcEllip.a * srcEllip.a);
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinLon = Math.sin(lonRad);
  const cosLon = Math.cos(lonRad);

  const nu = srcEllip.a / Math.sqrt(1 - e2Src * sinLat * sinLat);
  const x1 = nu * cosLat * cosLon;
  const y1 = nu * cosLat * sinLon;
  const z1 = (1 - e2Src) * nu * sinLat;

  const s1 = 1 + params.s;
  const x2 = params.tx + x1 * s1 - y1 * params.rz + z1 * params.ry;
  const y2 = params.ty + x1 * params.rz + y1 * s1 - z1 * params.rx;
  const z2 = params.tz - x1 * params.ry + y1 * params.rx + z1 * s1;

  const e2Dst = (dstEllip.a * dstEllip.a - dstEllip.b * dstEllip.b) / (dstEllip.a * dstEllip.a);
  const p = Math.hypot(x2, y2);
  let lat = Math.atan2(z2, p * (1 - e2Dst));
  for (let i = 0; i < 6; i++) {
    const sinL = Math.sin(lat);
    const nu2 = dstEllip.a / Math.sqrt(1 - e2Dst * sinL * sinL);
    lat = Math.atan2(z2 + e2Dst * nu2 * sinL, p);
  }
  const lon = Math.atan2(y2, x2);
  return { lat, lon };
}

/**
 * Convert British National Grid Easting/Northing (EPSG:27700) to WGS84 [lng, lat].
 */
export function osgbToLngLat(easting, northing) {
  const { a, b } = AIRY;
  const e2 = 1 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n * n * n;

  let lat = LAT0;
  let M = 0;
  for (let i = 0; i < 8; i++) {
    lat = (northing - N0 - M) / (a * F0) + lat;
    const Ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * (lat - LAT0);
    const Mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(lat - LAT0) * Math.cos(lat + LAT0);
    const Mc = ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * (lat - LAT0)) * Math.cos(2 * (lat + LAT0));
    const Md = (35 / 24) * n3 * Math.sin(3 * (lat - LAT0)) * Math.cos(3 * (lat + LAT0));
    M = b * F0 * (Ma - Mb + Mc - Md);
    if (Math.abs(northing - N0 - M) < 1e-5) break;
  }

  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const nu = (a * F0) / Math.sqrt(1 - e2 * sinLat * sinLat);
  const rho = (a * F0 * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  const eta2 = nu / rho - 1;
  const tanLat = Math.tan(lat);
  const tan2 = tanLat * tanLat;
  const tan4 = tan2 * tan2;
  const tan6 = tan4 * tan2;
  const secLat = 1 / cosLat;

  const nu3 = nu * nu * nu;
  const nu5 = nu3 * nu * nu;
  const nu7 = nu5 * nu * nu;

  const VII = tanLat / (2 * rho * nu);
  const VIII = (tanLat / (24 * rho * nu3)) * (5 + 3 * tan2 + eta2 - 9 * tan2 * eta2);
  const IX = (tanLat / (720 * rho * nu5)) * (61 + 90 * tan2 + 45 * tan4);
  const X = secLat / nu;
  const XI = (secLat / (6 * nu3)) * (nu / rho + 2 * tan2);
  const XII = (secLat / (120 * nu5)) * (5 + 28 * tan2 + 24 * tan4);
  const XIIA = (secLat / (5040 * nu7)) * (61 + 662 * tan2 + 1320 * tan4 + 720 * tan6);

  const dE = easting - E0;
  const dE2 = dE * dE;
  const dE3 = dE2 * dE;
  const dE4 = dE2 * dE2;
  const dE5 = dE4 * dE;
  const dE6 = dE4 * dE2;
  const dE7 = dE6 * dE;

  const latOsgb = lat - VII * dE2 + VIII * dE4 - IX * dE6;
  const lonOsgb = LON0 + X * dE - XI * dE3 + XII * dE5 - XIIA * dE7;

  const wgs = helmertTransform(latOsgb, lonOsgb, AIRY, WGS84, HELMERT_OSGB_TO_WGS84);
  return [wgs.lon * RAD2DEG, wgs.lat * RAD2DEG];
}

/**
 * Convert WGS84 [lng, lat] to British National Grid [easting, northing] (EPSG:27700).
 */
export function lngLatToOsgb(lng, lat) {
  const osgb = helmertTransform(lat * DEG2RAD, lng * DEG2RAD, WGS84, AIRY, HELMERT_WGS84_TO_OSGB);
  const phi = osgb.lat;
  const lam = osgb.lon;
  const { a, b } = AIRY;
  const e2 = 1 - (b * b) / (a * a);
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n * n * n;

  const cosLat = Math.cos(phi);
  const sinLat = Math.sin(phi);
  const nu = (a * F0) / Math.sqrt(1 - e2 * sinLat * sinLat);
  const rho = (a * F0 * (1 - e2)) / Math.pow(1 - e2 * sinLat * sinLat, 1.5);
  const eta2 = nu / rho - 1;

  const Ma = (1 + n + (5 / 4) * n2 + (5 / 4) * n3) * (phi - LAT0);
  const Mb = (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(phi - LAT0) * Math.cos(phi + LAT0);
  const Mc = ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * (phi - LAT0)) * Math.cos(2 * (phi + LAT0));
  const Md = (35 / 24) * n3 * Math.sin(3 * (phi - LAT0)) * Math.cos(3 * (phi + LAT0));
  const M = b * F0 * (Ma - Mb + Mc - Md);

  const cos3 = cosLat * cosLat * cosLat;
  const cos5 = cos3 * cosLat * cosLat;
  const tan2 = Math.tan(phi) * Math.tan(phi);
  const tan4 = tan2 * tan2;

  const I = M + N0;
  const II = (nu / 2) * sinLat * cosLat;
  const III = (nu / 24) * sinLat * cos3 * (5 - tan2 + 9 * eta2);
  const IIIA = (nu / 720) * sinLat * cos5 * (61 - 58 * tan2 + tan4);
  const IV = nu * cosLat;
  const V = (nu / 6) * cos3 * (nu / rho - tan2);
  const VI = (nu / 120) * cos5 * (5 - 18 * tan2 + tan4 + 14 * eta2 - 58 * tan2 * eta2);

  const dLon = lam - LON0;
  const dLon2 = dLon * dLon;
  const dLon3 = dLon2 * dLon;
  const dLon4 = dLon2 * dLon2;
  const dLon5 = dLon4 * dLon;
  const dLon6 = dLon4 * dLon2;

  const N = I + II * dLon2 + III * dLon4 + IIIA * dLon6;
  const E = E0 + IV * dLon + V * dLon3 + VI * dLon5;
  return [E, N];
}

export function mercatorToLngLat(x, y) {
  const R = 6378137.0;
  const lng = (x / R) * RAD2DEG;
  const lat = (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * RAD2DEG;
  return [lng, lat];
}

export function lngLatToMercator(lng, lat) {
  const R = 6378137.0;
  const x = lng * DEG2RAD * R;
  const y = Math.log(Math.tan(Math.PI / 4 + (lat * DEG2RAD) / 2)) * R;
  return [x, y];
}

/**
 * Inspect a dataset's metadata, filename, and worldBounds to determine how
 * to map its world XY coordinates to WGS84 longitude/latitude.
 */
export function detectDatasetGeoReference(dataset) {
  if (!dataset?.worldBounds) {
    return { supported: false, epsg: null, label: 'Unreferenced Local Coordinates', isUK: false };
  }

  const meta = dataset.metadata || {};
  const epsgRaw = String(meta.epsg || '').toUpperCase();
  const crsRaw = String(meta.crs || '').toUpperCase();
  const fileName = String(meta.fileName || '');
  const { min, max } = dataset.worldBounds;
  const cx = (min[0] + max[0]) * 0.5;
  const cy = (min[1] + max[1]) * 0.5;

  // 1. Explicit EPSG:27700 / OSGB36 / British National Grid
  if (
    epsgRaw === 'EPSG:27700' ||
    crsRaw.includes('27700') ||
    crsRaw.includes('OSGB') ||
    crsRaw.includes('BRITISH NATIONAL GRID') ||
    crsRaw.includes('BRITISH_NATIONAL_GRID')
  ) {
    return { supported: true, epsg: 'EPSG:27700', label: 'OSGB36 / British National Grid', isUK: true };
  }

  // 2. Explicit Web Mercator
  if (epsgRaw === 'EPSG:3857' || crsRaw.includes('3857') || crsRaw.includes('WEB MERCATOR')) {
    return { supported: true, epsg: 'EPSG:3857', label: 'WGS84 / Web Mercator', isUK: false };
  }

  // 3. Explicit Geographic WGS84
  if (
    epsgRaw === 'EPSG:4326' ||
    (Math.abs(cx) <= 180 && Math.abs(cy) <= 90 && (max[0] - min[0]) < 1 && (max[1] - min[1]) < 1 && Math.abs(cx) > 0.01)
  ) {
    return { supported: true, epsg: 'EPSG:4326', label: 'WGS84 Geographic', isUK: false };
  }

  // 4. Heuristic auto-detection for UK Environment Agency / DEFRA LAZ tiles lacking CRS VLRs
  // (e.g., SU8897_P_7539_20110310_20110310.laz with Easting in [0..700000], Northing in [0..1300000])
  const looksLikeUkFilename = UK_OS_GRID_REGEX.test(fileName);
  const inBngRange = cx >= 50000 && cx <= 660000 && cy >= 5000 && cy <= 1220000;
  if (looksLikeUkFilename || inBngRange) {
    return {
      supported: true,
      epsg: 'EPSG:27700',
      label: looksLikeUkFilename
        ? 'OSGB36 / BNG (Auto-detected from OS Tile)'
        : 'OSGB36 / BNG (Inferred from Coordinates)',
      isUK: true,
      inferred: true,
    };
  }

  return { supported: false, epsg: meta.epsg || null, label: 'Local / Unprojected Frame', isUK: false };
}

export function worldPointToLngLat(x, y, geoRef) {
  if (!geoRef?.supported) return null;
  if (geoRef.epsg === 'EPSG:27700') return osgbToLngLat(x, y);
  if (geoRef.epsg === 'EPSG:3857') return mercatorToLngLat(x, y);
  if (geoRef.epsg === 'EPSG:4326') return [x, y];
  return null;
}

export function lngLatToWorldPoint(lng, lat, geoRef) {
  if (!geoRef?.supported) return null;
  if (geoRef.epsg === 'EPSG:27700') return lngLatToOsgb(lng, lat);
  if (geoRef.epsg === 'EPSG:3857') return lngLatToMercator(lng, lat);
  if (geoRef.epsg === 'EPSG:4326') return [lng, lat];
  return null;
}

/**
 * Convert worldBounds { min: [x,y,z], max: [x,y,z] } into a WGS84 bounding box
 * { minLng, minLat, maxLng, maxLat, center: [lng, lat] }.
 */
export function worldBoundsToWgs84BBox(worldBounds, geoRef) {
  if (!worldBounds || !geoRef?.supported) return null;
  const corners = [
    [worldBounds.min[0], worldBounds.min[1]],
    [worldBounds.max[0], worldBounds.min[1]],
    [worldBounds.max[0], worldBounds.max[1]],
    [worldBounds.min[0], worldBounds.max[1]],
  ]
    .map(([x, y]) => worldPointToLngLat(x, y, geoRef))
    .filter(Boolean);

  if (corners.length < 4) return null;

  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of corners) {
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }

  return {
    minLng,
    minLat,
    maxLng,
    maxLat,
    center: [(minLng + maxLng) * 0.5, (minLat + maxLat) * 0.5],
    corners,
  };
}

/**
 * Build a GeoJSON FeatureCollection containing the footprint polygon(s)
 * of the dataset (one polygon per tile when multi-tile LAZ/LAS datasets are merged).
 */
export function buildTileFootprintsGeoJSON(dataset, geoRef) {
  if (!dataset || !geoRef?.supported) {
    return { type: 'FeatureCollection', features: [] };
  }

  const tileList =
    Array.isArray(dataset.tiles) && dataset.tiles.length > 0
      ? dataset.tiles
      : [
          {
            fileName: dataset.metadata?.fileName || 'LiDAR Tile',
            pointCount: dataset.pointCount,
            worldBounds: dataset.worldBounds,
          },
        ];

  const features = [];
  for (const tile of tileList) {
    const bbox = worldBoundsToWgs84BBox(tile.worldBounds, geoRef);
    if (!bbox) continue;
    const ring = [...bbox.corners, bbox.corners[0]];
    features.push({
      type: 'Feature',
      properties: {
        fileName: tile.fileName,
        pointCount: tile.pointCount,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

// Standard Ordnance Survey 500km & 100km letter grid lookup for EPSG:27700
const OS_GRID_LETTERS = [
  ['SV', 'SW', 'SX', 'SY', 'SZ', 'TV', 'TW'],
  ['SQ', 'SR', 'SS', 'ST', 'SU', 'TQ', 'TR'],
  ['SL', 'SM', 'SN', 'SO', 'SP', 'TL', 'TM'],
  ['SF', 'SG', 'SH', 'SJ', 'SK', 'TF', 'TG'],
  ['SA', 'SB', 'SC', 'SD', 'SE', 'TA', 'TB'],
  ['NV', 'NW', 'NX', 'NY', 'NZ', 'OV', 'OW'],
  ['NQ', 'NR', 'NS', 'NT', 'NU', 'OQ', 'OR'],
  ['NL', 'NM', 'NN', 'NO', 'NP', 'OL', 'OM'],
  ['NF', 'NG', 'NH', 'NJ', 'NK', 'OF', 'OG'],
  ['NA', 'NB', 'NC', 'ND', 'NE', 'OA', 'OB'],
  ['HV', 'HW', 'HX', 'HY', 'HZ', 'JV', 'JW'],
  ['HQ', 'HR', 'HS', 'HT', 'HU', 'JQ', 'JR'],
  ['HL', 'HM', 'HN', 'HO', 'HP', 'JL', 'JM'],
];

/**
 * Format British National Grid Easting/Northing (meters) as an OS Grid Reference
 * (e.g. `SU 123 421` for 6-fig, `SP 9125 0450` for 8-fig).
 */
export function formatOsGridRef(easting, northing, digits = 6) {
  if (!Number.isFinite(easting) || !Number.isFinite(northing)) return '';
  if (easting < 0 || easting >= 700000 || northing < 0 || northing >= 1300000) {
    return `${Math.round(easting)}, ${Math.round(northing)}`;
  }
  const e100 = Math.floor(easting / 100000);
  const n100 = Math.floor(northing / 100000);
  const letters = OS_GRID_LETTERS[n100]?.[e100];
  if (!letters) return `${Math.round(easting)}, ${Math.round(northing)}`;

  const half = Math.max(2, Math.min(5, Math.floor(digits / 2)));
  const divisor = Math.pow(10, 5 - half);
  const ePart = String(Math.floor((easting % 100000) / divisor)).padStart(half, '0');
  const nPart = String(Math.floor((northing % 100000) / divisor)).padStart(half, '0');
  return `${letters} ${ePart} ${nPart}`;
}

/**
 * Choose a clean metric grid spacing (m) for a given landscape span.
 */
export function chooseGridSpacing(spanMeters) {
  if (spanMeters <= 120) return 25;
  if (spanMeters <= 350) return 50;
  if (spanMeters <= 800) return 100;
  if (spanMeters <= 2500) return 250;
  if (spanMeters <= 6000) return 500;
  return 1000;
}

/**
 * Build terrain-draped 3D WebGL grid lines and intersection/axis labels for the dataset's
 * National Grid (EPSG:27700) or local metric coordinate system.
 */
export function buildNationalGrid3D(dataset, geoRef) {
  if (!dataset || !dataset.worldBounds || !dataset.localBounds) {
    return { lineVertices: new Float32Array(0), labels: [], spacing: 100 };
  }

  const { worldBounds, localBounds, rtcOffset, positions, classifications, pointCount } = dataset;
  const span = Math.max(localBounds.size[0], localBounds.size[1]);
  const spacing = chooseGridSpacing(span);

  const startE = Math.ceil(worldBounds.min[0] / spacing) * spacing;
  const endE = Math.floor(worldBounds.max[0] / spacing) * spacing;
  const startN = Math.ceil(worldBounds.min[1] / spacing) * spacing;
  const endN = Math.floor(worldBounds.max[1] / spacing) * spacing;

  // Lightweight bare-earth height lookup so grid lines hug terrain cleanly
  const res = 128;
  const [minX, minY, minZ] = localBounds.min;
  const [sizeX, sizeY] = localBounds.size;
  const sumZ = new Float64Array(res * res);
  const cntZ = new Uint32Array(res * res);
  const stride = pointCount > 250000 ? Math.ceil(pointCount / 250000) : 1;
  for (let i = 0; i < pointCount; i += stride) {
    if (classifications[i] !== 2 && dataset.classCounts?.[2] > 100) continue;
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const gx = Math.max(0, Math.min(res - 1, Math.floor(((x - minX) / sizeX) * (res - 1))));
    const gy = Math.max(0, Math.min(res - 1, Math.floor(((y - minY) / sizeY) * (res - 1))));
    const idx = gy * res + gx;
    sumZ[idx] += positions[i * 3 + 2];
    cntZ[idx]++;
  }

  const liftZ = Math.max(0.75, (localBounds.size[2] || 10) * 0.015);
  const sampleZ = (lx, ly) => {
    const gx = Math.max(0, Math.min(res - 1, Math.floor(((lx - minX) / sizeX) * (res - 1))));
    const gy = Math.max(0, Math.min(res - 1, Math.floor(((ly - minY) / sizeY) * (res - 1))));
    const idx = gy * res + gx;
    return cntZ[idx] > 0 ? sumZ[idx] / cntZ[idx] + liftZ : (localBounds.center[2] || minZ) + liftZ;
  };

  const lineFloats = [];
  const labels = [];
  const isBng = geoRef?.epsg === 'EPSG:27700';
  const digits = spacing < 100 ? 8 : 6;
  const segCount = 48;

  // North-South lines (constant Easting)
  for (let E = startE; E <= endE + 0.001; E += spacing) {
    const lx = E - rtcOffset[0];
    for (let s = 0; s < segCount; s++) {
      const y0 = localBounds.min[1] + (s / segCount) * sizeY;
      const y1 = localBounds.min[1] + ((s + 1) / segCount) * sizeY;
      lineFloats.push(lx, y0, sampleZ(lx, y0), lx, y1, sampleZ(lx, y1));
    }
    const labelY = localBounds.min[1];
    labels.push({
      id: `E-${E}`,
      text: isBng ? `E ${Math.round(E)}` : `X ${Math.round(E)}`,
      position: [lx, labelY, sampleZ(lx, labelY) + 0.6],
      kind: 'axis',
    });
  }

  // East-West lines (constant Northing)
  for (let N = startN; N <= endN + 0.001; N += spacing) {
    const ly = N - rtcOffset[1];
    for (let s = 0; s < segCount; s++) {
      const x0 = localBounds.min[0] + (s / segCount) * sizeX;
      const x1 = localBounds.min[0] + ((s + 1) / segCount) * sizeX;
      lineFloats.push(x0, ly, sampleZ(x0, ly), x1, ly, sampleZ(x1, ly));
    }
    const labelX = localBounds.min[0];
    labels.push({
      id: `N-${N}`,
      text: isBng ? `N ${Math.round(N)}` : `Y ${Math.round(N)}`,
      position: [labelX, ly, sampleZ(labelX, ly) + 0.6],
      kind: 'axis',
    });
  }

  // Intersection OS National Grid square reference labels (capped cleanly so viewport stays readable)
  const eVals = [];
  for (let E = startE; E <= endE + 0.001; E += spacing) eVals.push(E);
  const nVals = [];
  for (let N = startN; N <= endN + 0.001; N += spacing) nVals.push(N);
  const labelStep = Math.max(1, Math.ceil(Math.max(eVals.length, nVals.length) / 4));

  for (let ei = 0; ei < eVals.length; ei += labelStep) {
    for (let ni = 0; ni < nVals.length; ni += labelStep) {
      const E = eVals[ei];
      const N = nVals[ni];
      const lx = E - rtcOffset[0];
      const ly = N - rtcOffset[1];
      labels.push({
        id: `G-${E}-${N}`,
        text: isBng ? formatOsGridRef(E, N, digits) : `${Math.round(E)}, ${Math.round(N)}`,
        position: [lx, ly, sampleZ(lx, ly) + 0.8],
        kind: 'grid',
      });
    }
  }

  return {
    lineVertices: new Float32Array(lineFloats),
    labels,
    spacing,
  };
}

/**
 * Build GeoJSON grid lines & OS National Grid labels for the 2D MapLibre panel.
 */
export function buildNationalGridGeoJSON(dataset, geoRef) {
  if (!dataset?.worldBounds || !geoRef?.supported) {
    return { type: 'FeatureCollection', features: [] };
  }
  const { worldBounds, localBounds } = dataset;
  const span = Math.max(localBounds.size[0], localBounds.size[1]);
  const spacing = chooseGridSpacing(span);
  const isBng = geoRef.epsg === 'EPSG:27700';
  const digits = spacing < 100 ? 8 : 6;

  const startE = Math.ceil(worldBounds.min[0] / spacing) * spacing;
  const endE = Math.floor(worldBounds.max[0] / spacing) * spacing;
  const startN = Math.ceil(worldBounds.min[1] / spacing) * spacing;
  const endN = Math.floor(worldBounds.max[1] / spacing) * spacing;

  const features = [];
  for (let E = startE; E <= endE + 0.001; E += spacing) {
    const p0 = worldPointToLngLat(E, worldBounds.min[1], geoRef);
    const p1 = worldPointToLngLat(E, worldBounds.max[1], geoRef);
    if (p0 && p1) {
      features.push({
        type: 'Feature',
        properties: { kind: 'line' },
        geometry: { type: 'LineString', coordinates: [p0, p1] },
      });
    }
  }
  for (let N = startN; N <= endN + 0.001; N += spacing) {
    const p0 = worldPointToLngLat(worldBounds.min[0], N, geoRef);
    const p1 = worldPointToLngLat(worldBounds.max[0], N, geoRef);
    if (p0 && p1) {
      features.push({
        type: 'Feature',
        properties: { kind: 'line' },
        geometry: { type: 'LineString', coordinates: [p0, p1] },
      });
    }
  }

  const eVals = [];
  for (let E = startE; E <= endE + 0.001; E += spacing) eVals.push(E);
  const nVals = [];
  for (let N = startN; N <= endN + 0.001; N += spacing) nVals.push(N);
  const labelStep = Math.max(1, Math.ceil(Math.max(eVals.length, nVals.length) / 3));

  for (let ei = 0; ei < eVals.length; ei += labelStep) {
    for (let ni = 0; ni < nVals.length; ni += labelStep) {
      const E = eVals[ei];
      const N = nVals[ni];
      const pt = worldPointToLngLat(E, N, geoRef);
      if (pt) {
        features.push({
          type: 'Feature',
          properties: {
            kind: 'label',
            label: isBng ? formatOsGridRef(E, N, digits) : `${Math.round(E)}, ${Math.round(N)}`,
          },
          geometry: { type: 'Point', coordinates: pt },
        });
      }
    }
  }

  return { type: 'FeatureCollection', features };
}
