// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  generateProceduralLidarSample,
  parseLasHeader,
  parseLasBuffer,
  parsePlyBuffer,
  parseXyzText,
  sampleElevationProfile,
  buildRampTextureData,
  buildClassificationPaletteTexture,
  buildClassificationMaskArray,
  registerLidarViewer,
  getLazPerf,
  mergePointCloudDatasets,
  osgbToLngLat,
  lngLatToOsgb,
  detectDatasetGeoReference,
  worldBoundsToWgs84BBox,
  buildTileFootprintsGeoJSON,
  projectMonumentsToLocal3D,
  projectListedBuildingsToLocal3D,
  findHeritageOverlayAtLocalXY,
  computeMonumentPointMask,
  parseGeoTiffBuffer,
  buildPairedDtmCanopyDataset,
  detectRasterRole,
  formatOsGridRef,
  buildNationalGrid3D,
  parseXmlDocument,
  parseWorldFile,
} from '../src/index.js';

function createSyntheticLas12Buffer() {
  // Minimal valid LAS 1.2 Format 2 (XYZ + Intensity + Return + Class + RGB = 26 bytes/pt)
  const headerSize = 227;
  const pointLen = 26;
  const pointCount = 4;
  const buf = new ArrayBuffer(headerSize + pointCount * pointLen);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  // Signature "LASF"
  bytes[0] = 76;
  bytes[1] = 65;
  bytes[2] = 83;
  bytes[3] = 70;
  view.setUint8(24, 1); // version major
  view.setUint8(25, 2); // version minor
  view.setUint16(94, headerSize, true);
  view.setUint32(96, headerSize, true); // offsetToPointData
  view.setUint32(100, 0, true); // numVlrs
  view.setUint8(104, 2); // point format 2 (with RGB)
  view.setUint16(105, pointLen, true);
  view.setUint32(107, pointCount, true);

  // British National Grid high-magnitude coordinates to verify Float64 RTC precision
  view.setFloat64(131, 0.01, true); // scaleX
  view.setFloat64(139, 0.01, true); // scaleY
  view.setFloat64(147, 0.01, true); // scaleZ
  view.setFloat64(155, 412345.0, true); // offsetX
  view.setFloat64(163, 142190.0, true); // offsetY
  view.setFloat64(171, 120.0, true); // offsetZ

  // min/max
  view.setFloat64(179, 412355.0, true); // maxX
  view.setFloat64(187, 412345.0, true); // minX
  view.setFloat64(195, 142200.0, true); // maxY
  view.setFloat64(203, 142190.0, true); // minY
  view.setFloat64(211, 125.0, true); // maxZ
  view.setFloat64(219, 120.0, true); // minZ

  const pts = [
    [0, 0, 0, 2, 12000, 65535, 0, 0],
    [1000, 0, 200, 2, 24000, 0, 65535, 0],
    [0, 1000, 400, 5, 18000, 0, 0, 65535],
    [1000, 1000, 500, 6, 30000, 32768, 32768, 32768],
  ];

  pts.forEach(([xi, yi, zi, cls, inten, r, g, b], i) => {
    const off = headerSize + i * pointLen;
    view.setInt32(off, xi, true);
    view.setInt32(off + 4, yi, true);
    view.setInt32(off + 8, zi, true);
    view.setUint16(off + 12, inten, true);
    view.setUint8(off + 14, 0b00001001); // return 1 of 1
    view.setUint8(off + 15, cls);
    view.setUint16(off + 20, r, true);
    view.setUint16(off + 22, g, true);
    view.setUint16(off + 24, b, true);
  });

  return buf;
}

describe('@micropasts/lidar-viewer core utilities & Shadow DOM', () => {
  it('generates procedural archaeological chalk-downland sample with ASPRS ground & canopy classes', () => {
    const ds = generateProceduralLidarSample('chalk-downland');
    expect(ds.pointCount).toBeGreaterThan(80000);
    expect(ds.metadata.epsg).toBe('EPSG:27700');
    expect(ds.classCounts[2]).toBeGreaterThan(50000); // Bare Earth ground
    expect(ds.classCounts[5]).toBeGreaterThan(5000); // High Vegetation tree canopy
    expect(ds.classCounts[6]).toBeGreaterThan(1000); // Stone structure
    expect(ds.chunks.length).toBeGreaterThan(0);
    expect(ds.rtcOffset[0]).toBe(412340.0);
  });

  it('decodes LAS 1.2 binary buffer with Float64 RTC centering', async () => {
    const buf = createSyntheticLas12Buffer();
    const header = parseLasHeader(buf);
    expect(header.version).toBe('1.2');
    expect(header.pointDataFormat).toBe(2);
    expect(header.pointCount).toBe(4);

    const ds = await parseLasBuffer(buf, { fileName: 'bng-survey.las' });
    expect(ds.pointCount).toBe(4);
    expect(ds.hasRGB).toBe(true);
    expect(ds.rtcOffset[0]).toBeCloseTo(412350.0, 4);
    expect(ds.localBounds.size[0]).toBeCloseTo(10.0, 2);
    expect(ds.classCounts[2]).toBe(2);
    expect(ds.classCounts[5]).toBe(1);
    expect(ds.classCounts[6]).toBe(1);
  });

  it('parses ASCII PLY and XYZ point clouds accurately', () => {
    const plyText = [
      'ply',
      'format ascii 1.0',
      'comment Test monument scan',
      'element vertex 3',
      'property float x',
      'property float y',
      'property float z',
      'property uchar red',
      'property uchar green',
      'property uchar blue',
      'end_header',
      '500000.0 200000.0 10.0 255 128 0',
      '500005.0 200000.0 12.5 100 200 50',
      '500002.5 200004.0 11.0 50 100 220',
    ].join('\n');
    const plyBuf = new TextEncoder().encode(plyText).buffer;
    const plyDs = parsePlyBuffer(plyBuf, { fileName: 'monument.ply' });
    expect(plyDs.pointCount).toBe(3);
    expect(plyDs.hasRGB).toBe(true);
    expect(plyDs.metadata.description).toContain('Test monument scan');

    const xyzDs = parseXyzText(
      '# X Y Z I C\n412300.0 142100.0 100.0 500 2\n412310.0 142100.0 103.0 800 2\n412305.0 142110.0 101.5 650 5\n',
      { fileName: 'earthwork.xyz' }
    );
    expect(xyzDs.pointCount).toBe(3);
    expect(xyzDs.classCounts[2]).toBe(2);
    expect(xyzDs.classCounts[5]).toBe(1);
  });

  it('extracts cross-section elevation profiles along a transect', () => {
    const ds = generateProceduralLidarSample('chalk-downland');
    const profile = sampleElevationProfile(ds, [-40, -20, 0], [40, 20, 0], 3.0);
    expect(profile).not.toBeNull();
    expect(profile.distance).toBeGreaterThan(85);
    expect(profile.sampleCount).toBeGreaterThan(100);
    expect(profile.profileLine.length).toBeGreaterThan(20);
  });

  it('builds GPU ramp LUTs and ASPRS classification masks', () => {
    const rampData = buildRampTextureData('lrm', 256);
    expect(rampData.length).toBe(256 * 4);
    const clsTex = buildClassificationPaletteTexture();
    expect(clsTex.length).toBe(32 * 4);
    const mask = buildClassificationMaskArray(new Set([3, 4, 5]));
    expect(mask[2]).toBe(1.0);
    expect(mask[5]).toBe(0.0);
  });

  it('registers <micropasts-lidar-viewer> with open Shadow DOM and reactive properties', async () => {
    registerLidarViewer();
    expect(customElements.get('micropasts-lidar-viewer')).toBeDefined();

    const el = document.createElement('micropasts-lidar-viewer');
    el.setAttribute('theme', 'light');
    el.setAttribute('colour-mode', 'hillshade');
    el.setAttribute('point-budget', '500000');
    el.setAttribute('show-metadata', 'true');
    el.setAttribute('show-profile', 'true');
    document.body.appendChild(el);

    expect(el.shadowRoot).not.toBeNull();
    expect(el.shadowRoot.mode).toBe('open');
    expect(el.theme).toBe('light');
    expect(el.colourMode).toBe('hillshade');
    expect(el.pointBudget).toBe(500000);
    expect(el.showMetadata).toBe(true);
    expect(el.showProfile).toBe(true);

    // Style injection check (either adoptedStyleSheets or <style> inside ShadowRoot)
    const hasAdopted = (el.shadowRoot.adoptedStyleSheets?.length || 0) > 0;
    const styleEl = el.shadowRoot.querySelector('style');
    expect(hasAdopted || Boolean(styleEl)).toBe(true);

    // Shadow DOM boundary check: inner DOM nodes inside ShadowRoot are isolated from host queries
    const innerBtn = document.createElement('button');
    innerBtn.className = 'shadow-isolated-probe';
    el.shadowRoot.appendChild(innerBtn);
    expect(document.querySelector('.shadow-isolated-probe')).toBeNull();
    expect(el.shadowRoot.querySelector('.shadow-isolated-probe')).toBe(innerBtn);

    el.remove();
    await new Promise((r) => setTimeout(r, 0));
  });

  it('initializes bundled laz-perf WASM module with LASZip & ChunkDecoder', async () => {
    const fsMod = process.getBuiltinModule('node:fs');
    const pathMod = process.getBuiltinModule('node:path');
    const wasmPath = pathMod.resolve(process.cwd(), 'node_modules/laz-perf/lib/web/laz-perf.wasm');
    const wasmBinary = new Uint8Array(fsMod.readFileSync(wasmPath));
    const lazPerf = await getLazPerf({ wasmBinary });
    expect(typeof lazPerf.LASZip).toBe('function');
    expect(typeof lazPerf.ChunkDecoder).toBe('function');
    const laszip = new lazPerf.LASZip();
    expect(typeof laszip.open).toBe('function');
    expect(typeof laszip.getPoint).toBe('function');
    laszip.delete();
  });

  it('stitches multiple adjacent BNG tiles into a unified shared RTC coordinate frame', () => {
    const tileA = parseXyzText(
      '488000.0 197000.0 80.0 500 2\n488500.0 197500.0 85.0 600 2\n',
      { fileName: 'SU8897_P_7539.laz' }
    );
    const tileB = parseXyzText(
      '489000.0 197000.0 82.0 550 2\n489500.0 197500.0 90.0 700 5\n',
      { fileName: 'SU8997_P_7539.laz' }
    );

    const mosaic = mergePointCloudDatasets([tileA, tileB]);
    expect(mosaic.pointCount).toBe(4);
    expect(mosaic.tiles.length).toBe(2);
    expect(mosaic.tiles[0].localBounds).toBeDefined();
    expect(mosaic.tiles[1].localBounds).toBeDefined();
    expect(mosaic.tileIndices).toBeInstanceOf(Uint16Array);
    expect(mosaic.tileIndices.length).toBe(4);
    expect(new Set(mosaic.tileIndices)).toEqual(new Set([0, 1]));
    expect(mosaic.worldBounds.min[0]).toBeCloseTo(488000, 1);
    expect(mosaic.worldBounds.max[0]).toBeCloseTo(489500, 1);
    expect(mosaic.localBounds.size[0]).toBeCloseTo(1500, 1);
    expect(mosaic.classCounts[2]).toBe(3);
    expect(mosaic.classCounts[5]).toBe(1);

    // Auto-detects UK OSGB36 from SU8897 filename/coordinates even without CRS VLR
    const geoRef = detectDatasetGeoReference(mosaic);
    expect(geoRef.supported).toBe(true);
    expect(geoRef.epsg).toBe('EPSG:27700');

    const footprints = buildTileFootprintsGeoJSON(mosaic, geoRef);
    expect(footprints.features.length).toBe(2);
  });

  it('converts OSGB36 (EPSG:27700) <-> WGS84 accurately and drapes Scheduled Monument polygons into 3D', () => {
    // Stonehenge approximate BNG coordinates (SU 1225 4220)
    const [lng, lat] = osgbToLngLat(412250, 142200);
    expect(lng).toBeCloseTo(-1.826, 2);
    expect(lat).toBeCloseTo(51.179, 2);

    const [e, n] = lngLatToOsgb(lng, lat);
    expect(Math.abs(e - 412250)).toBeLessThan(2);
    expect(Math.abs(n - 142200)).toBeLessThan(2);

    const ds = generateProceduralLidarSample('chalk-downland');
    const geoRef = detectDatasetGeoReference(ds);
    const bbox = worldBoundsToWgs84BBox(ds.worldBounds, geoRef);
    expect(bbox).not.toBeNull();

    const mockMonument = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { listEntry: '1012487', name: 'Bell Barrow Group' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [bbox.center[0] - 0.0002, bbox.center[1] - 0.0002],
                [bbox.center[0] + 0.0002, bbox.center[1] - 0.0002],
                [bbox.center[0] + 0.0002, bbox.center[1] + 0.0002],
                [bbox.center[0] - 0.0002, bbox.center[1] + 0.0002],
                [bbox.center[0] - 0.0002, bbox.center[1] - 0.0002],
              ],
            ],
          },
        },
      ],
    };

    const overlays = projectMonumentsToLocal3D(mockMonument, ds, geoRef);
    expect(overlays.length).toBe(1);
    expect(overlays[0].listEntry).toBe('1012487');
    expect(overlays[0].rings[0].length).toBeGreaterThanOrEqual(4);
    expect(overlays[0].curtainVertices.length).toBeGreaterThan(0);
    expect(overlays[0].outlineVertices.length).toBeGreaterThan(0);

    const pointMask = computeMonumentPointMask(overlays, ds);
    expect(pointMask.length).toBe(ds.pointCount);
    let insideCount = 0;
    for (let i = 0; i < pointMask.length; i++) if (pointMask[i] > 0) insideCount++;
    expect(insideCount).toBeGreaterThan(50);
    expect(insideCount).toBeLessThan(ds.pointCount);

    // Hit-test inside vs outside the draped Scheduled Monument polygon
    expect(findHeritageOverlayAtLocalXY(0, 0, overlays)?.listEntry).toBe('1012487');
    expect(findHeritageOverlayAtLocalXY(9999, 9999, overlays)).toBeNull();

    // Project a Listed Building point into a 3D terrain beacon pin
    const listedGeo = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            listEntry: '1131080',
            name: 'Downland Farmhouse',
            grade: 'II*',
            designation: 'listed-building',
          },
          geometry: { type: 'Point', coordinates: bbox.center },
        },
      ],
    };
    const pins = projectListedBuildingsToLocal3D(listedGeo, ds, geoRef);
    expect(pins.length).toBe(1);
    expect(pins[0].grade).toBe('II*');
    expect(pins[0].pinVertices.length).toBe(6);

    // Project a World Heritage Site polygon into 3D
    const whsOverlays = projectMonumentsToLocal3D(mockMonument, ds, geoRef, {
      designation: 'world-heritage',
      curtainHeightScale: 1.45,
    });
    expect(whsOverlays.length).toBe(1);
    expect(whsOverlays[0].designation).toBe('world-heritage');
  });

  it('decodes GeoTIFF (.tif) elevation raster with EPSG:27700 GeoKeys and NoData filtering', async () => {
    // Construct a minimal valid little-endian 4x4 Float32 GeoTIFF with ModelPixelScale, ModelTiepoint,
    // GeoKeyDirectory (EPSG:27700), and one -9999 NoData pixel.
    const w = 4;
    const h = 4;
    const numEntries = 13;
    const ifdOffset = 8;
    const scaleOff = 176; // 3 doubles = 24 bytes (after IFD: 8 + 2 + 13*12 + 4 = 170)
    const tieOff = 200; // 6 doubles = 48 bytes
    const geoKeyOff = 248; // 8 uint16 = 16 bytes
    const pixelOff = 264; // 16 float32 = 64 bytes
    const buf = new ArrayBuffer(pixelOff + w * h * 4);
    const dv = new DataView(buf);

    // TIFF Header ("II", 42, ifdOffset)
    dv.setUint8(0, 0x49);
    dv.setUint8(1, 0x49);
    dv.setUint16(2, 42, true);
    dv.setUint32(4, ifdOffset, true);

    dv.setUint16(ifdOffset, numEntries, true);
    let eOff = ifdOffset + 2;
    const writeTag = (tag, type, count, valOrOff) => {
      dv.setUint16(eOff, tag, true);
      dv.setUint16(eOff + 2, type, true);
      dv.setUint32(eOff + 4, count, true);
      if (type === 3 && count === 1) dv.setUint16(eOff + 8, valOrOff, true);
      else dv.setUint32(eOff + 8, valOrOff, true);
      eOff += 12;
    };

    // Tags sorted in ascending tag ID order
    writeTag(256, 4, 1, w); // ImageWidth
    writeTag(257, 4, 1, h); // ImageLength
    writeTag(258, 3, 1, 32); // BitsPerSample
    writeTag(259, 3, 1, 1); // Compression = None
    writeTag(262, 3, 1, 1); // Photometric = MinIsBlack
    writeTag(273, 4, 1, pixelOff); // StripOffsets
    writeTag(277, 3, 1, 1); // SamplesPerPixel
    writeTag(278, 4, 1, h); // RowsPerStrip
    writeTag(279, 4, 1, w * h * 4); // StripByteCounts
    writeTag(339, 3, 1, 3); // SampleFormat = IEEE Float
    writeTag(33550, 12, 3, scaleOff); // ModelPixelScaleTag (1m x 1m)
    writeTag(33922, 12, 6, tieOff); // ModelTiepointTag
    writeTag(34735, 3, 8, geoKeyOff); // GeoKeyDirectoryTag
    dv.setUint32(eOff, 0, true); // next IFD = 0

    // ModelPixelScale: [1.0, 1.0, 0.0]
    dv.setFloat64(scaleOff, 1.0, true);
    dv.setFloat64(scaleOff + 8, 1.0, true);
    dv.setFloat64(scaleOff + 16, 0.0, true);

    // ModelTiepoint: [0, 0, 0, 488000, 198000, 0]
    dv.setFloat64(tieOff + 24, 488000.0, true);
    dv.setFloat64(tieOff + 32, 198000.0, true);

    // GeoKeyDirectory: version=1, rev=1.0, numKeys=1 -> ProjectedCSTypeGeoKey (3072) = 27700
    [1, 1, 0, 1, 3072, 0, 1, 27700].forEach((v, idx) =>
      dv.setUint16(geoKeyOff + idx * 2, v, true)
    );

    // 16 elevation pixels (with 1 NoData pixel at index 0)
    for (let i = 0; i < w * h; i++) {
      dv.setFloat32(pixelOff + i * 4, i === 0 ? -9999.0 : 120.0 + i * 0.5, true);
    }

    const ds = await parseGeoTiffBuffer(buf, { fileName: 'SU8897_DTM_1m.tif' });
    expect(ds.pointCount).toBe(15); // 16 minus 1 NoData pixel
    expect(ds.metadata.epsg).toBe('EPSG:27700');
    expect(ds.worldBounds.min[0]).toBeGreaterThanOrEqual(488000);
    expect(ds.classCounts[2]).toBe(15); // DTM = Bare Earth ground
  });

  it('parses ISO 19139 / UK GEMINI metadata XML, GDAL .aux.xml, LandXML points, and .tfw world files', () => {
    const isoXml = `<?xml version="1.0" encoding="UTF-8"?>
      <gmd:MD_Metadata xmlns:gmd="http://www.isotc211.org/2005/gmd" xmlns:gco="http://www.isotc211.org/2005/gco">
        <gmd:referenceSystemInfo>
          <gmd:MD_ReferenceSystem>
            <gmd:referenceSystemIdentifier>
              <gmd:RS_Identifier><gmd:code><gco:CharacterString>27700</gco:CharacterString></gmd:code></gmd:RS_Identifier>
            </gmd:referenceSystemIdentifier>
          </gmd:MD_ReferenceSystem>
        </gmd:referenceSystemInfo>
        <gmd:identificationInfo>
          <gmd:MD_DataIdentification>
            <gmd:citation><gmd:CI_Citation><gmd:title><gco:CharacterString>DEFRA National LiDAR DTM 1m</gco:CharacterString></gmd:title></gmd:CI_Citation></gmd:citation>
            <gmd:abstract><gco:CharacterString>1m resolution bare-earth LiDAR DTM survey of Wessex downland.</gco:CharacterString></gmd:abstract>
            <gmd:resourceConstraints><gmd:MD_LegalConstraints><gmd:otherConstraints><gco:CharacterString>Open Government Licence v3.0</gco:CharacterString></gmd:otherConstraints></gmd:MD_LegalConstraints></gmd:resourceConstraints>
          </gmd:MD_DataIdentification>
        </gmd:identificationInfo>
      </gmd:MD_Metadata>`;
    const isoRes = parseXmlDocument(isoXml, { fileName: 'SU8897_metadata.xml' });
    expect(isoRes.kind).toBe('metadata');
    expect(isoRes.metadata.epsg).toBe('EPSG:27700');
    expect(isoRes.metadata.title).toBe('DEFRA National LiDAR DTM 1m');
    expect(isoRes.metadata.licence).toContain('Open Government Licence');

    const auxXml = `<PAMDataset><SRS>EPSG:27700</SRS><PAMRasterBand band="1"><NoDataValue>-9999</NoDataValue><Metadata><MDI key="STATISTICS_MINIMUM">82.4</MDI><MDI key="STATISTICS_MAXIMUM">144.2</MDI></Metadata></PAMRasterBand></PAMDataset>`;
    const auxRes = parseXmlDocument(auxXml, { fileName: 'SU8897_DTM_1m.tif.aux.xml' });
    expect(auxRes.kind).toBe('metadata');
    expect(auxRes.metadata.noData).toBe(-9999);
    expect(auxRes.metadata.epsg).toBe('EPSG:27700');

    const landXml = `<LandXML name="BarrowSurvey"><Surfaces><Surface name="Ground"><Definition><Pnts><P id="1">142180.0 412340.0 124.5</P><P id="2">142185.0 412345.0 126.0</P><P id="3">142190.0 412342.0 125.2</P></Pnts></Definition></Surface></Surfaces></LandXML>`;
    const landRes = parseXmlDocument(landXml, { fileName: 'barrow.xml' });
    expect(landRes.kind).toBe('dataset');
    expect(landRes.dataset.pointCount).toBe(3);
    expect(landRes.dataset.worldBounds.min[0]).toBeCloseTo(412340.0, 2);

    const wf = parseWorldFile('1.0\n0.0\n0.0\n-1.0\n488000.5\n197999.5\n');
    expect(wf.pixelSizeX).toBe(1.0);
    expect(wf.originX).toBe(488000.5);
  });

  it('formats British National Grid OS references, builds 3D OS grid, and pairs DTM + VOM rasters', () => {
    // Stonehenge (412340, 142180) -> SU 123 421; SU8897 (488500, 197500) -> SU 885 975
    expect(formatOsGridRef(412340, 142180, 6)).toBe('SU 123 421');
    expect(formatOsGridRef(488500, 197500, 6)).toBe('SU 885 975');
    expect(formatOsGridRef(491250, 204500, 6)).toBe('SP 912 045');

    const ds = generateProceduralLidarSample('chalk-downland');
    const geoRef = detectDatasetGeoReference(ds);
    const grid3D = buildNationalGrid3D(ds, geoRef);
    expect(grid3D.lineVertices.length).toBeGreaterThan(0);
    expect(grid3D.labels.some((l) => l.text.startsWith('SU '))).toBe(true);

    // Raster role detection & DTM + VOM pairing
    expect(detectRasterRole('national_lidar_programme_dtm_2020_1m.tif')).toBe('dtm');
    expect(detectRasterRole('national_lidar_programme_vom_2020_1m.tif')).toBe('vom');
    expect(detectRasterRole('lidar_composite_first_return_dsm_2022_1m.tif')).toBe('dsm');

    const dtmRaster = {
      fileName: 'SP91sw_DTM_1m.tif',
      fileSize: 64,
      role: 'dtm',
      width: 4,
      height: 4,
      samplesPerPixel: 1,
      originX: 490000,
      originY: 205000,
      resX: 1,
      resY: -1,
      hasGeoTransform: true,
      epsg: 'EPSG:27700',
      crs: 'OSGB36',
      noDataVal: -9999,
      elevBand: new Float32Array(16).fill(100),
    };
    const vomBand = new Float32Array(16).fill(0.1);
    vomBand[5] = 8.5; // Tall tree canopy (ASPRS 5)
    vomBand[6] = 3.2; // Medium scrub (ASPRS 4)
    vomBand[7] = 1.2; // Low hedgerow (ASPRS 3)
    const vomRaster = { ...dtmRaster, fileName: 'SP91sw_VOM_1m.tif', role: 'vom', elevBand: vomBand };

    const paired = buildPairedDtmCanopyDataset(dtmRaster, vomRaster);
    expect(paired.hasPairedCanopy).toBe(true);
    expect(paired.classCounts[2]).toBe(16); // All 16 bare-earth DTM pixels preserved
    expect(paired.classCounts[5]).toBe(1); // 8.5m tree floating above DTM
    expect(paired.classCounts[4]).toBe(1); // 3.2m scrub
    expect(paired.classCounts[3]).toBe(1); // 1.2m hedge
    expect(paired.worldBounds.max[2]).toBeCloseTo(108.5, 2);
  });
});
