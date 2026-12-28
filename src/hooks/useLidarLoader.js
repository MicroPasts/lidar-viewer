import { useState, useEffect, useCallback, useRef } from 'react';
import {
  parseLasBuffer,
  parsePlyBuffer,
  parseXyzText,
  parseEptFromUrl,
  fetchCopcMetadataViaRange,
  mergePointCloudDatasets,
} from '../utils/parsers';
import {
  parseGeoTiffBuffer,
  readGeoTiffRaster,
  buildPairedDtmCanopyDataset,
  parseXmlDocument,
  parseWorldFile,
} from '../utils/rasterXmlParsers';
import { generateProceduralLidarSample } from '../utils/proceduralSample';

function getExtension(name = '') {
  const clean = name.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.copc.laz')) return '.copc.laz';
  if (clean.endsWith('.aux.xml')) return '.aux.xml';
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot) : '';
}

function isSyntheticSource(src) {
  if (!src) return true;
  return src.startsWith('synthetic://') || src === 'sample' || src === 'default';
}

const SUPPORTED_EXT_RE = /\.(las|laz|ply|xyz|pts|csv|txt|asc|json|tif|tiff|xml|gml|tfw|tifw|wld)$/i;

function mergeMetadataIntoDataset(ds, extraMeta) {
  if (!ds || !extraMeta) return ds;
  const cleaned = {};
  for (const [k, v] of Object.entries(extraMeta)) {
    if (v !== undefined && v !== null && v !== '') cleaned[k] = v;
  }
  return {
    ...ds,
    metadata: {
      ...ds.metadata,
      ...cleaned,
      // Prefer dataset's specific format/fileName while enriching paradata & CRS
      format: ds.metadata?.format || cleaned.format,
      fileName: ds.metadata?.fileName || cleaned.fileName,
      epsg: ds.metadata?.epsg || cleaned.epsg || null,
      crs:
        ds.metadata?.crs && ds.metadata.crs !== 'Local / Unspecified'
          ? ds.metadata.crs
          : cleaned.crs || ds.metadata?.crs,
    },
  };
}

export function useLidarLoader({ src = '', maxPoints = 5000000, onLoaded, onError } = {}) {
  const [dataset, setDataset] = useState(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ stage: 'Idle', percent: 0 });
  const [error, setError] = useState(null);
  const [sourceLabel, setSourceLabel] = useState('');

  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;
  const onLoadedRef = useRef(onLoaded);
  const onErrorRef = useRef(onError);
  onLoadedRef.current = onLoaded;
  onErrorRef.current = onError;

  const emitLoaded = useCallback((ds, label) => {
    setDataset(ds);
    setSourceLabel(label);
    setError(null);
    setLoading(false);
    setProgress({ stage: 'Ready', percent: 100 });
    onLoadedRef.current?.(ds);
  }, []);

  const emitError = useCallback((err) => {
    const message = err instanceof Error ? err.message : String(err);
    setError(message);
    setLoading(false);
    setProgress({ stage: 'Error', percent: 0 });
    onErrorRef.current?.(new Error(message));
  }, []);

  const loadSynthetic = useCallback(
    (variant = 'chalk-downland') => {
      setLoading(true);
      setError(null);
      setProgress({ stage: 'Generating archaeological chalk-downland sample…', percent: 40 });
      try {
        const cleanVariant = String(variant || 'chalk-downland').replace(/^synthetic:\/\//, '');
        const ds = generateProceduralLidarSample(cleanVariant);
        emitLoaded(ds, ds.metadata.title || 'Procedural Chalk Downland Sample');
      } catch (err) {
        emitError(err);
      }
    },
    [emitLoaded, emitError]
  );

  const loadFiles = useCallback(
    async (fileList, { append = false } = {}) => {
      const allFiles = Array.from(fileList || []).filter((f) => f && f.name);
      if (allFiles.length === 0) return;

      const supportedFiles = allFiles.filter((f) => SUPPORTED_EXT_RE.test(f.name));
      if (supportedFiles.length === 0) {
        emitError(
          new Error(
            `Unsupported file format "${allFiles[0].name}". Supported local formats: .las, .laz, .copc.laz, .tif, .tiff, .xml, .gml, .ply, .xyz, .pts, .csv, .txt.`
          )
        );
        return;
      }

      // Single JSON manifest file
      if (supportedFiles.length === 1 && getExtension(supportedFiles[0].name) === '.json') {
        setLoading(true);
        setError(null);
        try {
          const text = await supportedFiles[0].text();
          const manifest = JSON.parse(text);
          if (manifest.src) {
            await loadUrl(manifest.src, manifest);
            return;
          }
          throw new Error('JSON descriptor must include a "src" URL pointing to a point cloud.');
        } catch (err) {
          emitError(err);
          return;
        }
      }

      setLoading(true);
      setError(null);

      try {
        // 1. Parse any world files (.tfw/.tifw/.wld) and XML sidecars (.xml/.aux.xml/.gml)
        const worldFilesByBase = new Map();
        const sidecarMetadataList = [];
        const xmlDatasets = [];
        const primaryFiles = [];

        for (const file of supportedFiles) {
          const ext = getExtension(file.name);
          if (ext === '.tfw' || ext === '.tifw' || ext === '.wld') {
            const wf = parseWorldFile(await file.text());
            if (wf) {
              const base = file.name.replace(/\.[^.]+$/, '').toLowerCase();
              worldFilesByBase.set(base, wf);
            }
          } else if (ext === '.xml' || ext === '.aux.xml' || ext === '.gml') {
            setProgress({ stage: `Parsing XML (${file.name})…`, percent: 15 });
            const parsed = parseXmlDocument(await file.text(), { fileName: file.name, maxPoints });
            if (parsed.kind === 'dataset' && parsed.dataset) {
              xmlDatasets.push(parsed.dataset);
            } else if (parsed.kind === 'metadata' && parsed.metadata) {
              sidecarMetadataList.push(parsed.metadata);
            }
          } else if (ext !== '.json') {
            primaryFiles.push(file);
          }
        }

        const combinedSidecarMeta = sidecarMetadataList.reduce(
          (acc, cur) => ({ ...acc, ...cur }),
          {}
        );

        // If the user dropped ONLY metadata XML sidecar(s) onto an already-open dataset,
        // merge the extracted ISO 19139 / UK GEMINI / GDAL paradata straight into it!
        if (primaryFiles.length === 0 && xmlDatasets.length === 0) {
          if (sidecarMetadataList.length > 0 && datasetRef.current) {
            const enriched = mergeMetadataIntoDataset(datasetRef.current, combinedSidecarMeta);
            emitLoaded(enriched, enriched.metadata?.title || sourceLabel);
            return;
          }
          throw new Error(
            'This XML file contains survey metadata rather than 3D points. Drop it together with its .tif / .laz / .las file (or after loading a tile) to attach its CRS & heritage paradata.'
          );
        }

        const existing =
          append && datasetRef.current && !datasetRef.current.metadata?.isSynthetic
            ? datasetRef.current
            : null;
        const totalTileCount =
          primaryFiles.length +
          xmlDatasets.length +
          (existing?.tiles?.length || (existing ? 1 : 0));
        const perFileBudget = Math.max(
          250000,
          Math.floor(Math.max(maxPoints, 5000000) / Math.max(1, totalTileCount))
        );

        const decodedList = [];
        if (existing) decodedList.push(existing);
        for (const xds of xmlDatasets) {
          decodedList.push(
            sidecarMetadataList.length ? mergeMetadataIntoDataset(xds, combinedSidecarMeta) : xds
          );
        }

        // Separate GeoTIFF files so matching DTM + VOM / DSM pairs automatically layer
        // vegetation canopy height directly on top of bare-earth DTM elevation!
        const tiffFiles = primaryFiles.filter((f) => /\.(tif|tiff)$/i.test(f.name));
        const otherPrimaryFiles = primaryFiles.filter((f) => !/\.(tif|tiff)$/i.test(f.name));

        if (tiffFiles.length > 0) {
          const rawRasters = [];
          for (let i = 0; i < tiffFiles.length; i++) {
            const file = tiffFiles[i];
            setProgress({
              stage: `Reading GeoTIFF ${i + 1} / ${tiffFiles.length}: ${file.name}…`,
              percent: Math.round(20 + (i / tiffFiles.length) * 35),
            });
            await new Promise((r) => setTimeout(r, 0));
            const buf = await file.arrayBuffer();
            const base = file.name.replace(/\.(tif|tiff)$/i, '').toLowerCase();
            const wf = worldFilesByBase.get(base) || null;
            rawRasters.push(
              await readGeoTiffRaster(buf, {
                fileName: file.name,
                worldFile: wf,
                sidecarMetadata: sidecarMetadataList.length ? combinedSidecarMeta : null,
              })
            );
          }

          // Check if appending a VOM/DSM directly onto an existing single DTM raster
          const dtmRasters = rawRasters.filter((r) => r.role === 'dtm');
          const canopyRasters = rawRasters.filter((r) => r.role === 'vom' || r.role === 'dsm');

          if (existing?._rawDtmRaster && dtmRasters.length === 0 && canopyRasters.length === 1) {
            setProgress({
              stage: `Layering ${canopyRasters[0].role.toUpperCase()} canopy over bare-earth DTM…`,
              percent: 72,
            });
            const paired = buildPairedDtmCanopyDataset(existing._rawDtmRaster, canopyRasters[0], {
              maxPoints: Math.max(maxPoints, 5000000),
            });
            paired._rawDtmRaster = existing._rawDtmRaster;
            // Replace existing DTM with paired DTM+VOM dataset
            decodedList.length = 0;
            decodedList.push(
              sidecarMetadataList.length ? mergeMetadataIntoDataset(paired, combinedSidecarMeta) : paired
            );
          } else {
            const usedCanopy = new Set();
            const overlaps = (a, b) => {
              const aMinX = Math.min(a.originX, a.originX + a.width * a.resX);
              const aMaxX = Math.max(a.originX, a.originX + a.width * a.resX);
              const aMinY = Math.min(a.originY, a.originY + a.height * a.resY);
              const aMaxY = Math.max(a.originY, a.originY + a.height * a.resY);
              const bMinX = Math.min(b.originX, b.originX + b.width * b.resX);
              const bMaxX = Math.max(b.originX, b.originX + b.width * b.resX);
              const bMinY = Math.min(b.originY, b.originY + b.height * b.resY);
              const bMaxY = Math.max(b.originY, b.originY + b.height * b.resY);
              return aMinX < bMaxX && aMaxX > bMinX && aMinY < bMaxY && aMaxY > bMinY;
            };

            for (const dtm of dtmRasters) {
              const matchIdx = canopyRasters.findIndex(
                (c, idx) => !usedCanopy.has(idx) && overlaps(dtm, c)
              );
              if (matchIdx >= 0) {
                usedCanopy.add(matchIdx);
                const canopy = canopyRasters[matchIdx];
                setProgress({
                  stage: `Pairing DTM + ${canopy.role.toUpperCase()} (${dtm.fileName})…`,
                  percent: 68,
                });
                const paired = buildPairedDtmCanopyDataset(dtm, canopy, { maxPoints: perFileBudget * 2 });
                paired._rawDtmRaster = dtm;
                decodedList.push(
                  sidecarMetadataList.length ? mergeMetadataIntoDataset(paired, combinedSidecarMeta) : paired
                );
              } else {
                const fileObj = tiffFiles.find((f) => f.name === dtm.fileName);
                const ds = await parseGeoTiffBuffer(await fileObj.arrayBuffer(), {
                  fileName: dtm.fileName,
                  maxPoints: perFileBudget,
                  worldFile: worldFilesByBase.get(dtm.fileName.replace(/\.(tif|tiff)$/i, '').toLowerCase()) || null,
                  sidecarMetadata: sidecarMetadataList.length ? combinedSidecarMeta : null,
                });
                ds._rawDtmRaster = dtm;
                decodedList.push(
                  sidecarMetadataList.length ? mergeMetadataIntoDataset(ds, combinedSidecarMeta) : ds
                );
              }
            }

            // Decode any unpaired standalone VOM/DSM GeoTIFFs
            for (let ci = 0; ci < canopyRasters.length; ci++) {
              if (usedCanopy.has(ci)) continue;
              const c = canopyRasters[ci];
              const fileObj = tiffFiles.find((f) => f.name === c.fileName);
              const ds = await parseGeoTiffBuffer(await fileObj.arrayBuffer(), {
                fileName: c.fileName,
                maxPoints: perFileBudget,
                worldFile: worldFilesByBase.get(c.fileName.replace(/\.(tif|tiff)$/i, '').toLowerCase()) || null,
                sidecarMetadata: sidecarMetadataList.length ? combinedSidecarMeta : null,
              });
              decodedList.push(
                sidecarMetadataList.length ? mergeMetadataIntoDataset(ds, combinedSidecarMeta) : ds
              );
            }
          }
        }

        for (let i = 0; i < otherPrimaryFiles.length; i++) {
          const file = otherPrimaryFiles[i];
          const ext = getExtension(file.name);
          const tileProgress = Math.round(55 + (i / Math.max(1, otherPrimaryFiles.length)) * 35);
          setProgress({
            stage:
              otherPrimaryFiles.length > 1
                ? `Decoding tile ${i + 1} / ${otherPrimaryFiles.length}: ${file.name}…`
                : `Decoding ${ext.toUpperCase()} (${file.name})…`,
            percent: tileProgress,
          });

          await new Promise((r) => setTimeout(r, 0));

          let ds = null;
          if (ext === '.las' || ext === '.laz' || ext === '.copc.laz') {
            const buf = await file.arrayBuffer();
            ds = await parseLasBuffer(buf, { fileName: file.name, maxPoints: perFileBudget });
          } else if (ext === '.ply') {
            const buf = await file.arrayBuffer();
            ds = parsePlyBuffer(buf, { fileName: file.name, maxPoints: perFileBudget });
          } else {
            const text = await file.text();
            ds = parseXyzText(text, { fileName: file.name, maxPoints: perFileBudget });
          }

          if (ds) {
            decodedList.push(
              sidecarMetadataList.length ? mergeMetadataIntoDataset(ds, combinedSidecarMeta) : ds
            );
          }
        }

        if (decodedList.length === 0) {
          throw new Error('No elevation or point records could be decoded from the selected files.');
        }

        setProgress({
          stage:
            decodedList.length > 1
              ? `Stitching ${decodedList.length} tiles into shared RTC frame…`
              : 'Indexing spatial chunks…',
          percent: 92,
        });

        let finalDataset = mergePointCloudDatasets(decodedList, {
          maxPoints: Math.max(maxPoints, 5000000),
        });
        if (sidecarMetadataList.length) {
          finalDataset = mergeMetadataIntoDataset(finalDataset, combinedSidecarMeta);
        }

        const label =
          finalDataset.tiles && finalDataset.tiles.length > 1
            ? `${finalDataset.tiles.length} Tiles (${finalDataset.tiles[0].fileName} + ${finalDataset.tiles.length - 1})`
            : primaryFiles[0]?.name || finalDataset.metadata?.fileName || 'LiDAR Dataset';

        emitLoaded(finalDataset, label);
      } catch (err) {
        emitError(err);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [maxPoints, emitLoaded, emitError]
  );

  const loadUrl = useCallback(
    async (url, paradataOverride = null) => {
      if (!url || isSyntheticSource(url)) {
        loadSynthetic(url || 'chalk-downland');
        return;
      }

      const ext = getExtension(url);
      const fileName = url.split('?')[0].split('/').pop() || 'remote-lidar';

      setLoading(true);
      setError(null);
      setProgress({ stage: `Fetching ${fileName}…`, percent: 20 });

      try {
        let ds = null;

        if (ext === '.json') {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`Failed to fetch descriptor (${res.status}): ${url}`);
          const json = await res.json();
          if (json.bounds && json.schema) {
            setProgress({ stage: 'Streaming Entwine Point Tiles (EPT)…', percent: 55 });
            ds = await parseEptFromUrl(url, { maxPoints });
          } else if (json.src) {
            const resolvedSrc = new URL(json.src, new URL(url, window.location.href)).href;
            await loadUrl(resolvedSrc, json);
            return;
          } else {
            throw new Error('Unrecognized JSON descriptor (expected EPT ept.json or MicroPasts manifest with "src").');
          }
        } else if (ext === '.copc.laz') {
          setProgress({ stage: 'Probing COPC octree via HTTP Range requests…', percent: 35 });
          const { header, hierarchyEntries } = await fetchCopcMetadataViaRange(url);
          setProgress({ stage: 'Fetching COPC payload…', percent: 60 });
          const fullRes = await fetch(url);
          if (!fullRes.ok) throw new Error(`Failed to fetch COPC file (${fullRes.status})`);
          const buf = await fullRes.arrayBuffer();
          ds = await parseLasBuffer(buf, {
            fileName,
            maxPoints,
            copcHeader: header,
            hierarchyEntries,
          });
        } else {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status} while fetching ${url}`);
          setProgress({ stage: `Decoding ${fileName}…`, percent: 65 });
          if (ext === '.las' || ext === '.laz') {
            const buf = await res.arrayBuffer();
            ds = await parseLasBuffer(buf, { fileName, maxPoints });
          } else if (ext === '.tif' || ext === '.tiff') {
            const buf = await res.arrayBuffer();
            ds = await parseGeoTiffBuffer(buf, { fileName, maxPoints });
          } else if (ext === '.xml' || ext === '.gml') {
            const text = await res.text();
            const parsed = parseXmlDocument(text, { fileName, maxPoints });
            if (parsed.kind === 'dataset') {
              ds = parsed.dataset;
            } else {
              throw new Error('Remote XML URL contains metadata rather than 3D elevation coordinates.');
            }
          } else if (ext === '.ply') {
            const buf = await res.arrayBuffer();
            ds = parsePlyBuffer(buf, { fileName, maxPoints });
          } else if (ext === '.xyz' || ext === '.txt' || ext === '.pts' || ext === '.csv' || ext === '.asc') {
            const text = await res.text();
            ds = parseXyzText(text, { fileName, maxPoints });
          } else {
            const buf = await res.arrayBuffer();
            const sig = new TextDecoder('ascii').decode(new Uint8Array(buf.slice(0, 4)));
            if (sig === 'LASF') {
              ds = await parseLasBuffer(buf, { fileName, maxPoints });
            } else if (sig.startsWith('II*\0') || sig.startsWith('MM\0*')) {
              ds = await parseGeoTiffBuffer(buf, { fileName, maxPoints });
            } else if (sig.startsWith('ply')) {
              ds = parsePlyBuffer(buf, { fileName, maxPoints });
            } else {
              const text = new TextDecoder('utf-8').decode(buf);
              ds = parseXyzText(text, { fileName, maxPoints });
            }
          }
        }

        if (paradataOverride && ds) {
          ds = mergeMetadataIntoDataset(ds, {
            ...(paradataOverride.metadata || {}),
            ...(paradataOverride.paradata || {}),
            title: paradataOverride.title,
            description: paradataOverride.description,
            herRef: paradataOverride.herRef,
            nhleRef: paradataOverride.nhleRef,
            accessionId: paradataOverride.accessionId,
            licence: paradataOverride.licence,
          });
        }

        emitLoaded(ds, ds?.metadata?.title || fileName);
      } catch (err) {
        emitError(err);
      }
    },
    [loadSynthetic, maxPoints, emitLoaded, emitError]
  );

  useEffect(() => {
    if (isSyntheticSource(src)) {
      loadSynthetic(src || 'chalk-downland');
    } else {
      loadUrl(src);
    }
  }, [src, loadSynthetic, loadUrl]);

  return {
    dataset,
    loading,
    progress,
    error,
    sourceLabel,
    loadFiles,
    loadUrl,
    loadSynthetic,
  };
}
