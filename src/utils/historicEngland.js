/**
 * Live Historic England National Heritage List for England (NHLE) & Cadw WFS client.
 * Fetches official statutory Scheduled Monument (and optional heritage designation)
 * polygons directly in GeoJSON from public CORS-enabled ArcGIS FeatureServer / WFS endpoints.
 */

import { lngLatToWorldPoint } from './geoTransform';

export const HE_ARCGIS_BASE =
  'https://services-eu1.arcgis.com/ZOdPfBS3aqqDYPUQ/arcgis/rest/services';

export const HE_SCHEDULED_MONUMENTS_URL = `${HE_ARCGIS_BASE}/National_Heritage_List_for_England_NHLE_v02_VIEW/FeatureServer/6`;
export const HE_PARKS_GARDENS_URL = `${HE_ARCGIS_BASE}/National_Heritage_List_for_England_NHLE_v02_VIEW/FeatureServer/7`;
export const HE_BATTLEFIELDS_URL = `${HE_ARCGIS_BASE}/National_Heritage_List_for_England_NHLE_v02_VIEW/FeatureServer/8`;
export const HE_WORLD_HERITAGE_URL = `${HE_ARCGIS_BASE}/National_Heritage_List_for_England_NHLE_v02_VIEW/FeatureServer/10`;
export const HE_LISTED_BUILDINGS_URL = `${HE_ARCGIS_BASE}/National_Heritage_List_for_England_NHLE_v02_VIEW/FeatureServer/0`;
export const CADW_WFS_URL = 'https://datamap.gov.wales/geoserver/ows';

function formatArcGisDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  return String(val);
}

export function normalizeMonumentProperties(props = {}, defaultName = 'Scheduled Monument') {
  const listEntry =
    props.ListEntry ||
    props.LISTENTRY ||
    props.list_entry ||
    props.RecordNumber ||
    props.SAM_NUM ||
    props.WHS_ID ||
    null;
  const name =
    props.Name ||
    props.NAME ||
    props.name ||
    props.SiteName ||
    props.WHS_NAME ||
    props.Title ||
    defaultName;
  const hyperlink =
    props.hyperlink ||
    props.Hyperlink ||
    props.HYPERLINK ||
    (listEntry ? `https://historicengland.org.uk/listing/the-list/list-entry/${listEntry}` : null);
  const captureScale = props.CaptureScale || props.CAPTURESCA || props.capture_scale || null;
  const listDate = formatArcGisDate(
    props.ListDate || props.LISTDATE || props.DateListed || props.InscribeDate || props.INSCRIBEDATE || null
  );
  const amendDate = formatArcGisDate(props.AmendDate || props.AMENDDATE || null);
  const ngr = props.NGR || props.ngr || null;
  const grade = props.Grade || props.GRADE || null;
  const notes = props.Notes || props.NOTES || props.Description || null;

  return {
    listEntry: listEntry ? String(listEntry) : null,
    name: String(name),
    hyperlink,
    captureScale,
    listDate,
    amendDate,
    ngr,
    grade: grade ? String(grade) : null,
    notes: notes ? String(notes) : null,
    raw: props,
  };
}

/**
 * Query Historic England's live NHLE Scheduled Monuments FeatureServer/6 (GeoJSON)
 * for all monument polygons intersecting the given WGS84 bounding box.
 *
 * @param {{ minLng: number, minLat: number, maxLng: number, maxLat: number }} bbox
 * @param {{ bufferDeg?: number, signal?: AbortSignal, fetchImpl?: typeof fetch, includeCadw?: boolean }} [options]
 */
export async function fetchHistoricEnglandScheduledMonuments(bbox, options = {}) {
  const {
    bufferDeg = 0.015, // ~1.2–1.6 km surrounding context around the LiDAR footprint
    signal,
    fetchImpl = fetch,
    includeCadw = true,
  } = options;

  if (!bbox) {
    return { type: 'FeatureCollection', features: [] };
  }

  const xmin = bbox.minLng - bufferDeg;
  const ymin = bbox.minLat - bufferDeg;
  const xmax = bbox.maxLng + bufferDeg;
  const ymax = bbox.maxLat + bufferDeg;

  const envelope = {
    xmin,
    ymin,
    xmax,
    ymax,
    spatialReference: { wkid: 4326 },
  };

  const params = new URLSearchParams({
    where: '1=1',
    geometry: JSON.stringify(envelope),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    returnGeometry: 'true',
    resultRecordCount: '2000',
    f: 'geojson',
  });

  const features = [];
  const res = await fetchImpl(`${HE_SCHEDULED_MONUMENTS_URL}/query?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Historic England FeatureServer returned HTTP ${res.status}`);
  }
  const data = await res.json();
  if (data?.error) {
    throw new Error(data.error.message || 'Historic England FeatureServer query failed');
  }
  if (Array.isArray(data?.features)) {
    for (const feat of data.features) {
      const norm = normalizeMonumentProperties(feat.properties, 'Scheduled Monument');
      features.push({
        ...feat,
        properties: {
          ...feat.properties,
          ...norm,
          designation: 'scheduled-monument',
          source: 'Historic England (NHLE)',
        },
      });
    }
  }

  // Optional Cadw WFS Scheduled Ancient Monuments when footprint intersects Wales
  const intersectsWales = xmin <= -2.6 && xmax >= -5.5 && ymin <= 53.5 && ymax >= 51.3;
  if (includeCadw && intersectsWales) {
    try {
      const wfsParams = new URLSearchParams({
        service: 'WFS',
        version: '1.1.0',
        request: 'GetFeature',
        typename: 'inspire-wg:Cadw_SAM',
        outputFormat: 'application/json',
        srsName: 'EPSG:4326',
        bbox: `${xmin},${ymin},${xmax},${ymax},EPSG:4326`,
        maxFeatures: '500',
      });
      const cadwRes = await fetchImpl(`${CADW_WFS_URL}?${wfsParams.toString()}`, { signal });
      if (cadwRes.ok) {
        const cadwData = await cadwRes.json();
        if (Array.isArray(cadwData?.features)) {
          for (const feat of cadwData.features) {
            const norm = normalizeMonumentProperties(feat.properties, 'Scheduled Monument');
            features.push({
              ...feat,
              properties: {
                ...feat.properties,
                ...norm,
                designation: 'scheduled-monument',
                source: 'Cadw (Wales WFS)',
              },
            });
          }
        }
      }
    } catch {
      // Ignore optional Cadw fallback errors so England results still render
    }
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Query Historic England's live NHLE Listed Buildings FeatureServer/0 (GeoJSON points)
 * for the given WGS84 bounding box.
 */
export async function fetchHistoricEnglandListedBuildings(bbox, options = {}) {
  const { bufferDeg = 0.005, signal, fetchImpl = fetch } = options;
  if (!bbox) return { type: 'FeatureCollection', features: [] };

  const envelope = {
    xmin: bbox.minLng - bufferDeg,
    ymin: bbox.minLat - bufferDeg,
    xmax: bbox.maxLng + bufferDeg,
    ymax: bbox.maxLat + bufferDeg,
    spatialReference: { wkid: 4326 },
  };

  const params = new URLSearchParams({
    where: '1=1',
    geometry: JSON.stringify(envelope),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    returnGeometry: 'true',
    resultRecordCount: '500',
    f: 'geojson',
  });

  const res = await fetchImpl(`${HE_LISTED_BUILDINGS_URL}/query?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Historic England Listed Buildings returned HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(data.error.message || 'Listed Buildings query failed');

  const features = (data?.features || []).map((feat) => ({
    ...feat,
    properties: {
      ...feat.properties,
      ...normalizeMonumentProperties(feat.properties, 'Listed Building'),
      grade: feat.properties?.Grade || feat.properties?.GRADE || null,
      designation: 'listed-building',
      source: 'Historic England (Listed Buildings)',
    },
  }));

  return { type: 'FeatureCollection', features };
}

/**
 * Query Historic England's live NHLE World Heritage Sites FeatureServer/10 (GeoJSON polygons)
 * for the given WGS84 bounding box.
 */
export async function fetchHistoricEnglandWorldHeritageSites(bbox, options = {}) {
  const { bufferDeg = 0.015, signal, fetchImpl = fetch } = options;
  if (!bbox) return { type: 'FeatureCollection', features: [] };

  const envelope = {
    xmin: bbox.minLng - bufferDeg,
    ymin: bbox.minLat - bufferDeg,
    xmax: bbox.maxLng + bufferDeg,
    ymax: bbox.maxLat + bufferDeg,
    spatialReference: { wkid: 4326 },
  };

  const params = new URLSearchParams({
    where: '1=1',
    geometry: JSON.stringify(envelope),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    returnGeometry: 'true',
    resultRecordCount: '200',
    f: 'geojson',
  });

  const res = await fetchImpl(`${HE_WORLD_HERITAGE_URL}/query?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Historic England World Heritage Sites returned HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(data.error.message || 'World Heritage Sites query failed');

  const features = (data?.features || []).map((feat) => ({
    ...feat,
    properties: {
      ...feat.properties,
      ...normalizeMonumentProperties(feat.properties, 'World Heritage Site'),
      designation: 'world-heritage',
      source: 'Historic England (World Heritage Sites)',
    },
  }));

  return { type: 'FeatureCollection', features };
}

/**
 * Sample bare-earth local surface elevation Z from the point cloud near (lx, ly)
 * so draped Scheduled Monument boundaries hug actual ground earthworks even under trees.
 */
function buildElevationLookupGrid(dataset) {
  const { positions, classifications, localBounds, pointCount } = dataset;
  const [minX, minY, minZ] = localBounds.min;
  const [sizeX, sizeY] = localBounds.size;
  const res = 256;
  const gndSumZ = new Float64Array(res * res);
  const gndCntZ = new Uint32Array(res * res);
  const allMinZ = new Float32Array(res * res).fill(Infinity);
  const stride = pointCount > 500000 ? Math.ceil(pointCount / 500000) : 1;

  for (let i = 0; i < pointCount; i += stride) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const gx = Math.max(0, Math.min(res - 1, Math.floor(((x - minX) / sizeX) * (res - 1))));
    const gy = Math.max(0, Math.min(res - 1, Math.floor(((y - minY) / sizeY) * (res - 1))));
    const idx = gy * res + gx;
    if (z < allMinZ[idx]) allMinZ[idx] = z;
    if (classifications[i] === 2) {
      gndSumZ[idx] += z;
      gndCntZ[idx]++;
    }
  }

  const defaultZ = localBounds.center[2] + 0.5;
  return (lx, ly) => {
    const gx = Math.max(0, Math.min(res - 1, Math.floor(((lx - minX) / sizeX) * (res - 1))));
    const gy = Math.max(0, Math.min(res - 1, Math.floor(((ly - minY) / sizeY) * (res - 1))));
    const idx = gy * res + gx;
    if (gndCntZ[idx] > 0) return gndSumZ[idx] / gndCntZ[idx] + 0.35;
    if (Number.isFinite(allMinZ[idx])) return allMinZ[idx] + 0.35;
    return defaultZ || minZ;
  };
}

/**
 * Project GeoJSON polygon heritage features (Scheduled Monuments or World Heritage Sites)
 * from WGS84 into the dataset's 3D local RTC coordinate frame, subdividing long edges to
 * conform tightly to LAZ terrain relief and building WebGL curtain & outline vertex arrays.
 */
export function projectMonumentsToLocal3D(geojson, dataset, geoRef, options = {}) {
  if (!geojson?.features?.length || !dataset || !geoRef?.supported) return [];

  const defaultDesignation = options.designation || 'scheduled-monument';
  const heightMult = options.curtainHeightScale || 1.0;

  const sampleZ = buildElevationLookupGrid(dataset);
  const [rtcX, rtcY] = dataset.rtcOffset;
  const { min, max } = dataset.localBounds;
  const marginX = dataset.localBounds.size[0] * 0.15;
  const marginY = dataset.localBounds.size[1] * 0.15;
  const curtainHeight = Math.max(1.8, Math.min(8.0, dataset.localBounds.size[2] * 0.12)) * heightMult;

  const overlays = [];

  for (let fIdx = 0; fIdx < geojson.features.length; fIdx++) {
    const feat = geojson.features[fIdx];
    const geom = feat.geometry;
    if (!geom) continue;

    const rawRings = [];
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
      rawRings.push(...geom.coordinates);
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const poly of geom.coordinates) {
        if (Array.isArray(poly)) rawRings.push(...poly);
      }
    }

    const projectedRings = [];
    const rings2D = [];
    const curtainFloats = [];
    const outlineFloats = [];

    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let ptCount = 0;
    let anyInsideTile = false;
    let minLX = Infinity;
    let minLY = Infinity;
    let maxLX = -Infinity;
    let maxLY = -Infinity;

    for (const ring of rawRings) {
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const worldPts = [];
      for (let i = 0; i < ring.length; i++) {
        const [lng, lat] = ring[i];
        const worldXY = lngLatToWorldPoint(lng, lat, geoRef);
        if (!worldXY) continue;
        const lx = worldXY[0] - rtcX;
        const ly = worldXY[1] - rtcY;
        worldPts.push([lx, ly]);
        if (lx < minLX) minLX = lx;
        if (ly < minLY) minLY = ly;
        if (lx > maxLX) maxLX = lx;
        if (ly > maxLY) maxLY = ly;
        if (
          lx >= min[0] - marginX &&
          lx <= max[0] + marginX &&
          ly >= min[1] - marginY &&
          ly <= max[1] + marginY
        ) {
          anyInsideTile = true;
        }
      }

      if (worldPts.length < 3) continue;
      rings2D.push(worldPts);

      // Subdivide long polygon edges every ~3.5m so the 3D boundary conforms to ditches & banks
      const dense3D = [];
      const maxSegLen = 3.5;
      for (let i = 0; i < worldPts.length; i++) {
        const a = worldPts[i];
        const b = worldPts[(i + 1) % worldPts.length];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.min(40, Math.ceil(segLen / maxSegLen)));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const lx = a[0] + (b[0] - a[0]) * t;
          const ly = a[1] + (b[1] - a[1]) * t;
          const lz = sampleZ(lx, ly);
          dense3D.push([lx, ly, lz]);
          sumX += lx;
          sumY += ly;
          sumZ += lz;
          ptCount++;
        }
      }

      if (dense3D.length >= 3) {
        projectedRings.push(dense3D);
        // Build WebGL triangles (vertical translucent ribbon) and top/ground outline segments
        for (let i = 0; i < dense3D.length; i++) {
          const p0 = dense3D[i];
          const p1 = dense3D[(i + 1) % dense3D.length];
          const z0Top = p0[2] + curtainHeight;
          const z1Top = p1[2] + curtainHeight;

          // Two triangles per quad segment
          curtainFloats.push(
            p0[0], p0[1], p0[2],
            p1[0], p1[1], p1[2],
            p1[0], p1[1], z1Top,
            p0[0], p0[1], p0[2],
            p1[0], p1[1], z1Top,
            p0[0], p0[1], z0Top
          );

          // Ground-hugging line + raised rim line
          outlineFloats.push(
            p0[0], p0[1], p0[2] + 0.12,
            p1[0], p1[1], p1[2] + 0.12,
            p0[0], p0[1], z0Top,
            p1[0], p1[1], z1Top
          );
        }
      }
    }

    // Also include polygons whose bounding box fully encloses the tile (e.g., huge monument)
    const enclosesTile =
      minLX <= max[0] && maxLX >= min[0] && minLY <= max[1] && maxLY >= min[1];

    if ((anyInsideTile || enclosesTile) && projectedRings.length > 0 && ptCount > 0) {
      const props = feat.properties || {};
      const designation = props.designation || defaultDesignation;
      overlays.push({
        id: `${designation}-${props.listEntry || fIdx}`,
        designation,
        name: props.name || (designation === 'world-heritage' ? 'World Heritage Site' : 'Scheduled Monument'),
        listEntry: props.listEntry || null,
        hyperlink: props.hyperlink || null,
        ngr: props.ngr || null,
        listDate: props.listDate || null,
        amendDate: props.amendDate || null,
        captureScale: props.captureScale || null,
        notes: props.notes || null,
        source: props.source || 'Historic England (NHLE)',
        feature: feat,
        rings: projectedRings,
        rings2D,
        bbox2D: [minLX, minLY, maxLX, maxLY],
        curtainVertices: new Float32Array(curtainFloats),
        outlineVertices: new Float32Array(outlineFloats),
        centroid: [sumX / ptCount, sumY / ptCount, sumZ / ptCount + curtainHeight + 1.0],
      });
    }
  }

  return overlays;
}

/**
 * Project GeoJSON Listed Building points from WGS84 into the dataset's 3D local RTC
 * coordinate frame, draping vertical beacon pins onto bare-earth terrain elevation.
 */
export function projectListedBuildingsToLocal3D(geojson, dataset, geoRef) {
  if (!geojson?.features?.length || !dataset || !geoRef?.supported) return [];

  const sampleZ = buildElevationLookupGrid(dataset);
  const [rtcX, rtcY] = dataset.rtcOffset;
  const { min, max } = dataset.localBounds;
  const marginX = dataset.localBounds.size[0] * 0.08;
  const marginY = dataset.localBounds.size[1] * 0.08;
  const pinHeight = Math.max(4.5, Math.min(18.0, dataset.localBounds.size[2] * 0.28));

  const pins = [];
  for (let i = 0; i < geojson.features.length; i++) {
    const feat = geojson.features[i];
    const geom = feat.geometry;
    if (!geom) continue;
    let coords = null;
    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      coords = geom.coordinates;
    } else if (geom.type === 'MultiPoint' && Array.isArray(geom.coordinates?.[0])) {
      coords = geom.coordinates[0];
    }
    if (!coords || coords.length < 2) continue;

    const worldXY = lngLatToWorldPoint(coords[0], coords[1], geoRef);
    if (!worldXY) continue;
    const lx = worldXY[0] - rtcX;
    const ly = worldXY[1] - rtcY;

    if (
      lx < min[0] - marginX ||
      lx > max[0] + marginX ||
      ly < min[1] - marginY ||
      ly > max[1] + marginY
    ) {
      continue;
    }

    const lz = sampleZ(lx, ly);
    const props = feat.properties || {};
    pins.push({
      id: `listed-building-${props.listEntry || i}`,
      designation: 'listed-building',
      name: props.name || 'Listed Building',
      listEntry: props.listEntry || null,
      grade: props.grade || null,
      hyperlink: props.hyperlink || null,
      ngr: props.ngr || null,
      listDate: props.listDate || null,
      amendDate: props.amendDate || null,
      source: props.source || 'Historic England (Listed Buildings)',
      position: [lx, ly, lz],
      topPosition: [lx, ly, lz + pinHeight],
      pinVertices: new Float32Array([lx, ly, lz, lx, ly, lz + pinHeight]),
      feature: feat,
    });
  }

  return pins;
}

/**
 * Find the first superimposed polygon overlay (Scheduled Monument or World Heritage Site)
 * containing the given 3D local (lx, ly) terrain coordinate.
 */
export function findHeritageOverlayAtLocalXY(lx, ly, overlays) {
  if (!Array.isArray(overlays) || overlays.length === 0) return null;
  for (let i = 0; i < overlays.length; i++) {
    const ov = overlays[i];
    const bb = ov.bbox2D;
    if (!bb || lx < bb[0] || lx > bb[2] || ly < bb[1] || ly > bb[3]) continue;
    let inPoly = false;
    for (let r = 0; r < ov.rings2D.length; r++) {
      if (pointInRing2D(lx, ly, ov.rings2D[r])) inPoly = !inPoly;
    }
    if (inPoly) return ov;
  }
  return null;
}

function pointInRing2D(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Compute a per-point Uint8Array(pointCount) mask indicating which LAZ/LAS points
 * fall directly inside any projected Historic England Scheduled Monument polygon.
 * Uses AABB pre-rejection so 1.5M+ points classify in a few milliseconds.
 */
export function computeMonumentPointMask(monumentOverlays, dataset) {
  if (!dataset || !dataset.pointCount) return null;
  const mask = new Uint8Array(dataset.pointCount);
  if (!monumentOverlays || monumentOverlays.length === 0) return mask;

  // Global AABB across all active monuments for fast rejection
  let gMinX = Infinity;
  let gMinY = Infinity;
  let gMaxX = -Infinity;
  let gMaxY = -Infinity;
  for (const m of monumentOverlays) {
    if (!m.bbox2D) continue;
    if (m.bbox2D[0] < gMinX) gMinX = m.bbox2D[0];
    if (m.bbox2D[1] < gMinY) gMinY = m.bbox2D[1];
    if (m.bbox2D[2] > gMaxX) gMaxX = m.bbox2D[2];
    if (m.bbox2D[3] > gMaxY) gMaxY = m.bbox2D[3];
  }

  const { positions, pointCount } = dataset;
  for (let i = 0; i < pointCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    if (x < gMinX || x > gMaxX || y < gMinY || y > gMaxY) continue;

    for (let mIdx = 0; mIdx < monumentOverlays.length; mIdx++) {
      const m = monumentOverlays[mIdx];
      const bb = m.bbox2D;
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
      // Outer ring is index 0; any subsequent rings are polygon holes (even-odd)
      let inPoly = false;
      for (let r = 0; r < m.rings2D.length; r++) {
        if (pointInRing2D(x, y, m.rings2D[r])) inPoly = !inPoly;
      }
      if (inPoly) {
        mask[i] = 255;
        break;
      }
    }
  }

  return mask;
}
