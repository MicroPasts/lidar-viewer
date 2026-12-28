import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  AttributionControl,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  Check,
  Clipboard,
  Code2,
  Download,
  ExternalLink,
  FolderDown,
  Layers,
  Loader2,
  MapPin,
  Scissors,
  Search,
  SquareDashedMousePointer,
  Terminal,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { lngLatToOsgb, formatOsGridRef } from '@micropasts/lidar-viewer';
import defraScriptRaw from '../../scripts/defra.py?raw';
import splitLazScriptRaw from '../../scripts/split_laz.py?raw';

let workerConfigured = false;
function ensureMapLibreWorker() {
  if (workerConfigured || typeof window === 'undefined' || !maplibreWorkerUrl) return;
  workerConfigured = true;
  if (maplibreWorkerUrl.startsWith('data:')) {
    const comma = maplibreWorkerUrl.indexOf(',');
    if (comma >= 0) {
      const code = maplibreWorkerUrl.includes(';base64,')
        ? atob(maplibreWorkerUrl.slice(comma + 1))
        : decodeURIComponent(maplibreWorkerUrl.slice(comma + 1));
      setWorkerUrl(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      return;
    }
  }
  try {
    setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
  } catch {
    setWorkerUrl(maplibreWorkerUrl);
  }
}

const DEFRA_SEARCH_URL = 'https://environment.data.gov.uk/tiles/collections/survey/search';

const HERITAGE_PRESETS = [
  {
    id: 'stonehenge',
    label: 'Stonehenge & Cursus',
    out: 'henge_dtm_1m',
    bbox: [-1.829905, 51.17659, -1.822741, 51.18109],
  },
  {
    id: 'avebury',
    label: 'Avebury Henge',
    out: 'avebury_lidar',
    bbox: [-1.862, 51.4235, -1.8455, 51.4345],
  },
  {
    id: 'maiden-castle',
    label: 'Maiden Castle Hillfort',
    out: 'maiden_castle_lidar',
    bbox: [-2.4785, 50.69, -2.4585, 50.6995],
  },
  {
    id: 'housesteads',
    label: "Hadrian's Wall (Housesteads)",
    out: 'housesteads_lidar',
    bbox: [-2.34, 55.008, -2.318, 55.019],
  },
  {
    id: 'sutton-hoo',
    label: 'Sutton Hoo Barrows',
    out: 'sutton_hoo_lidar',
    bbox: [1.335, 52.086, 1.351, 52.0955],
  },
];

const DEFRA_PRODUCTS = [
  {
    id: 'national_lidar_programme_intensity',
    label: 'National LiDAR Programme — Intensity',
    note: 'Photographic laser reflectance (hedgerows, tracks, parchmarks)',
  },
  {
    id: 'national_lidar_programme_point_cloud',
    label: 'National LiDAR Programme — Point Cloud (.laz)',
    note: 'Classified 3D returns (Ground, Vegetation, Buildings) — ideal for 3D canopy stripping',
  },
  {
    id: 'national_lidar_programme_dtm',
    label: 'National LiDAR Programme — DTM (1m GeoTIFF)',
    note: 'Bare-earth terrain model (banks, ditches, ridge-and-furrow, holloways)',
  },
  {
    id: 'national_lidar_programme_vom',
    label: 'National LiDAR Programme — VOM (1m GeoTIFF)',
    note: 'Vegetation Object Model (DSM − DTM); pair with DTM for translucent canopy overlay',
  },
  {
    id: 'national_lidar_programme_first_return_dsm',
    label: 'National LiDAR Programme — First-Return DSM',
    note: 'Surface model including canopy & buildings',
  },
  {
    id: 'lidar_composite_dtm',
    label: 'LiDAR Composite — DTM',
    note: 'Merged multi-year bare-earth elevation GeoTIFF',
  },
  {
    id: 'lidar_composite_first_return_dsm',
    label: 'LiDAR Composite — First-Return DSM',
    note: 'Merged multi-year surface GeoTIFF',
  },
  {
    id: '',
    label: 'All products (do not filter --product)',
    note: 'Downloads every available survey product intersecting the box',
  },
];

function getBasemapStyle(basemap, isDark) {
  if (basemap === 'opentopo') {
    return {
      version: 8,
      sources: {
        opentopo: {
          type: 'raster',
          tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 17,
          attribution: '© OpenStreetMap contributors, SRTM | OpenTopoMap',
        },
      },
      layers: [{ id: 'opentopo', type: 'raster', source: 'opentopo' }],
    };
  }
  if (basemap === 'osm') {
    return {
      version: 8,
      sources: {
        osm: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 19,
          attribution: '© OpenStreetMap contributors',
        },
      },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    };
  }
  return isDark
    ? 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
    : 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
}

function bboxToGeoJSON([w, s, e, n]) {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [w, s],
              [e, s],
              [e, n],
              [w, n],
              [w, s],
            ],
          ],
        },
      },
    ],
  };
}

function estimateBboxAreaHa([w, s, e, n]) {
  const midLat = ((s + n) * 0.5 * Math.PI) / 180;
  const kmLat = Math.abs(n - s) * 111.32;
  const kmLng = Math.abs(e - w) * 111.32 * Math.cos(midLat);
  return kmLat * kmLng * 100; // hectares
}

function ScriptCard({ fileName, badge, deps, summary, code, downloadHref }) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex flex-col border border-[#cbd5e1] bg-white dark:border-[#1e293b] dark:bg-[#0f172a]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#cbd5e1] bg-[#f8fafc] px-4 py-3 dark:border-[#1e293b] dark:bg-[#020617]/60">
        <div>
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden="true" />
            <code className="font-mono text-sm font-bold text-[#0f172a] dark:text-[#f1f5f9]">
              {fileName}
            </code>
            <span className="rounded bg-[#eef2ff] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#4338ca] dark:bg-indigo-500/15 dark:text-[#a5b4fc]">
              {badge}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#475569] dark:text-[#cbd5e1]">{summary}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0f172a] hover:border-[#4338ca] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9]"
          >
            {copied ? <Check size={13} className="text-emerald-500" /> : <Clipboard size={13} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <a
            href={downloadHref}
            download={fileName}
            className="inline-flex items-center gap-1.5 rounded-[3px] bg-[#4338ca] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#312e81]"
          >
            <Download size={13} aria-hidden="true" />
            <span>Download</span>
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[11px] text-[#475569] dark:text-[#a7b5ca]">
        <span>
          Requirements: <code className="font-mono text-[#7c4d12] dark:text-[#f0c77e]">{deps}</code>
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 font-semibold text-[#4338ca] hover:underline dark:text-[#a5b4fc]"
        >
          <span>{expanded ? 'Hide source' : 'Inspect Python source'}</span>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {expanded && (
        <pre className="max-h-96 overflow-auto border-t border-[#cbd5e1] bg-[#f1f5f9]/70 p-4 font-mono text-[11px] leading-relaxed text-[#0f172a] dark:border-[#1e293b] dark:bg-[#020617]/80 dark:text-[#cbd5e1]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

export function DefraToolsPage({ siteDark = false, onNavigate }) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const drawModeRef = useRef(false);
  const drawStartRef = useRef(null);
  const styleKeyRef = useRef(null);

  const [basemap, setBasemap] = useState('opentopo');
  const [drawMode, setDrawMode] = useState(false);

  // Bounding box [west, south, east, north] — starts on Stonehenge example
  const [bbox, setBbox] = useState([-1.829905, 51.17659, -1.822741, 51.18109]);

  // defra.py command options
  const [product, setProduct] = useState('national_lidar_programme_intensity');
  const [year, setYear] = useState('');
  const [resolution, setResolution] = useState('');
  const [tile, setTile] = useState('');
  const [outDir, setOutDir] = useState('henge_dtm_1m');
  const [extFilter, setExtFilter] = useState('');
  const [perFile, setPerFile] = useState(true);
  const [deleteZips, setDeleteZips] = useState(true);
  const [noExtract, setNoExtract] = useState(false);
  const [noSkip, setNoSkip] = useState(false);
  const [workers, setWorkers] = useState(1);
  const [retries, setRetries] = useState(6);
  const [timeoutSec, setTimeoutSec] = useState(900);

  // split_laz.py command options
  const [splitMb, setSplitMb] = useState(10);
  const [mirrorInPlace, setMirrorInPlace] = useState(false);
  const [deleteOriginals, setDeleteOriginals] = useState(false);
  const [splitDryRun, setSplitDryRun] = useState(false);
  const [splitManifest, setSplitManifest] = useState(false);

  // Live DEFRA tile search state
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [apiResults, setApiResults] = useState(null);

  const [copiedId, setCopiedId] = useState(null);

  drawModeRef.current = drawMode;

  const copyCommand = async (id, text) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // Initialize MapLibre bounding-box selector map
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    ensureMapLibreWorker();
    const initialKey = `${basemap}:${siteDark}`;
    styleKeyRef.current = initialKey;

    const map = new MapLibreMap({
      container,
      style: getBasemapStyle(basemap, siteDark),
      center: [(bbox[0] + bbox[2]) * 0.5, (bbox[1] + bbox[3]) * 0.5],
      zoom: 13.5,
      attributionControl: false,
    });

    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    const ensureBboxLayer = (currentBox) => {
      const geojson = bboxToGeoJSON(currentBox);
      if (!map.getSource('defra-bbox')) {
        map.addSource('defra-bbox', { type: 'geojson', data: geojson });
        map.addLayer({
          id: 'defra-bbox-fill',
          type: 'fill',
          source: 'defra-bbox',
          paint: { 'fill-color': '#4338ca', 'fill-opacity': 0.2 },
        });
        map.addLayer({
          id: 'defra-bbox-line',
          type: 'line',
          source: 'defra-bbox',
          paint: { 'line-color': '#4338ca', 'line-width': 2.5, 'line-dasharray': [3, 2] },
        });
      } else {
        map.getSource('defra-bbox').setData(geojson);
      }
    };

    const onStyleReady = () => ensureBboxLayer(bbox);
    map.on('load', onStyleReady);
    map.on('style.load', onStyleReady);

    // Interactive click-and-drag rectangle drawing (active in Draw Mode or with Shift+Drag)
    const onMouseDown = (e) => {
      if (!drawModeRef.current && !e.originalEvent?.shiftKey) return;
      e.preventDefault();
      map.dragPan.disable();
      drawStartRef.current = e.lngLat;
    };

    const onMouseMove = (e) => {
      if (!drawStartRef.current) return;
      const start = drawStartRef.current;
      const cur = e.lngLat;
      const next = [
        Number(Math.min(start.lng, cur.lng).toFixed(6)),
        Number(Math.min(start.lat, cur.lat).toFixed(6)),
        Number(Math.max(start.lng, cur.lng).toFixed(6)),
        Number(Math.max(start.lat, cur.lat).toFixed(6)),
      ];
      if (map.getSource('defra-bbox')) {
        map.getSource('defra-bbox').setData(bboxToGeoJSON(next));
      }
    };

    const finishDraw = (e) => {
      if (!drawStartRef.current) return;
      const start = drawStartRef.current;
      const cur = e.lngLat;
      drawStartRef.current = null;
      map.dragPan.enable();

      const w = Number(Math.min(start.lng, cur.lng).toFixed(6));
      const s = Number(Math.min(start.lat, cur.lat).toFixed(6));
      const east = Number(Math.max(start.lng, cur.lng).toFixed(6));
      const n = Number(Math.max(start.lat, cur.lat).toFixed(6));
      if (east - w > 0.0001 && n - s > 0.0001) {
        setBbox([w, s, east, n]);
        setApiResults(null);
        setApiError(null);
      }
      setDrawMode(false);
    };

    map.on('mousedown', onMouseDown);
    map.on('mousemove', onMouseMove);
    map.on('mouseup', finishDraw);

    mapRef.current = map;

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            try {
              map.resize();
            } catch {
              // ignore
            }
          })
        : null;
    ro?.observe(container);

    return () => {
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update basemap / dark mode style
  useEffect(() => {
    const map = mapRef.current;
    const nextKey = `${basemap}:${siteDark}`;
    if (!map || styleKeyRef.current === nextKey) return;
    styleKeyRef.current = nextKey;
    map.setStyle(getBasemapStyle(basemap, siteDark));
  }, [basemap, siteDark]);

  // Update cursor & dragPan when drawMode toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = drawMode ? 'crosshair' : '';
    if (drawMode) {
      map.dragPan.disable();
    } else if (!drawStartRef.current) {
      map.dragPan.enable();
    }
  }, [drawMode]);

  // Sync bbox polygon onto MapLibre whenever coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const update = () => {
      if (map.getSource('defra-bbox')) {
        map.getSource('defra-bbox').setData(bboxToGeoJSON(bbox));
      }
    };
    if (map.isStyleLoaded()) update();
    else map.once('style.load', update);
  }, [bbox]);

  const applyPreset = (preset) => {
    setBbox(preset.bbox);
    setOutDir(preset.out);
    setApiResults(null);
    setApiError(null);
    mapRef.current?.fitBounds(
      [
        [preset.bbox[0], preset.bbox[1]],
        [preset.bbox[2], preset.bbox[3]],
      ],
      { padding: 70, maxZoom: 14.5, duration: 500 }
    );
  };

  const handleUseCurrentMapView = () => {
    const b = mapRef.current?.getBounds();
    if (!b) return;
    const w = Number(b.getWest().toFixed(6));
    const s = Number(b.getSouth().toFixed(6));
    const e = Number(b.getEast().toFixed(6));
    const n = Number(b.getNorth().toFixed(6));
    // Inset slightly so the drawn rectangle stays visible inside the viewport
    const padX = (e - w) * 0.12;
    const padY = (n - s) * 0.12;
    setBbox([
      Number((w + padX).toFixed(6)),
      Number((s + padY).toFixed(6)),
      Number((e - padX).toFixed(6)),
      Number((n - padY).toFixed(6)),
    ]);
  };

  const handleCheckDefraApi = async () => {
    setApiLoading(true);
    setApiError(null);
    setApiResults(null);
    try {
      const res = await fetch(DEFRA_SEARCH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/geo+json' },
        body: JSON.stringify(bboxToGeoJSON(bbox).features[0].geometry),
      });
      if (!res.ok) throw new Error(`DEFRA Survey API returned HTTP ${res.status}`);
      const data = await res.json();
      setApiResults(Array.isArray(data?.results) ? data.results : []);
    } catch (err) {
      setApiError(
        `Browser direct query blocked or unavailable (${err.message}). Run the --list Python command below locally — defra.py queries the exact same endpoint with no CORS restrictions.`
      );
    } finally {
      setApiLoading(false);
    }
  };

  // Derived area & OS Grid Reference of bbox center
  const areaHa = useMemo(() => estimateBboxAreaHa(bbox), [bbox]);
  const centerOsRef = useMemo(() => {
    const cLng = (bbox[0] + bbox[2]) * 0.5;
    const cLat = (bbox[1] + bbox[3]) * 0.5;
    const [e, n] = lngLatToOsgb(cLng, cLat);
    return formatOsGridRef(e, n, 6);
  }, [bbox]);

  // Live generated CLI commands
  const bboxArg = `${bbox[0]} ${bbox[1]} ${bbox[2]} ${bbox[3]}`;
  const listCommand = `python3 defra.py --bbox ${bboxArg} --list`;

  const downloadCommand = useMemo(() => {
    const parts = ['python3 defra.py', `--bbox ${bboxArg}`];
    if (product) parts.push(`--product ${product}`);
    if (year.trim()) parts.push(`--year ${year.trim()}`);
    if (resolution.trim()) parts.push(`--resolution ${resolution.trim()}`);
    if (tile.trim()) parts.push(`--tile ${tile.trim()}`);
    if (extFilter.trim()) parts.push(`--ext ${extFilter.trim()}`);
    if (perFile) parts.push('--per-file');
    if (perFile) parts.push(`--workers ${workers}`);
    if (deleteZips && !noExtract) parts.push('--delete-zips');
    if (noExtract) parts.push('--no-extract');
    if (noSkip) parts.push('--no-skip');
    parts.push(`--retries ${retries}`);
    parts.push(`--timeout ${timeoutSec}`);
    parts.push(`--out ${outDir.trim() || 'defra_lidar'}`);
    return parts.join(' ');
  }, [
    bboxArg,
    product,
    year,
    resolution,
    tile,
    extFilter,
    perFile,
    workers,
    deleteZips,
    noExtract,
    noSkip,
    retries,
    timeoutSec,
    outDir,
  ]);

  const splitCommand = useMemo(() => {
    const folder = outDir.trim() || 'defra_lidar';
    const parts = ['python3 split_laz.py', folder, `--mb ${splitMb}`];
    if (mirrorInPlace) parts.push('--mirror-in-place');
    if (deleteOriginals) parts.push('--delete-originals');
    if (splitDryRun) parts.push('--dry-run');
    if (splitManifest) parts.push(`--manifest ${folder}_split_manifest.jsonl`);
    return parts.join(' ');
  }, [outDir, splitMb, mirrorInPlace, deleteOriginals, splitDryRun, splitManifest]);

  const baseUrl = import.meta.env.BASE_URL;

  return (
    <main className="mx-auto max-w-[1360px] px-5 py-12 sm:px-14">
      {/* Editorial Header */}
      <header className="mb-10 flex flex-wrap items-end justify-between gap-6 border-b border-[#cbd5e1] pb-8 dark:border-[#1e293b]">
        <div className="max-w-3xl">
          <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
            <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
            <span>DEFRA SURVEY OPEN DATA API</span>
            <span className="text-[#475569] dark:text-[#a7b5ca]">/ PYTHON WORKFLOW</span>
          </div>
          <h1 className="mt-4 font-display text-3xl font-bold leading-[1.12] tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9] sm:text-5xl">
            Draw a bounding box, fetch <em className="not-italic text-[#4338ca] dark:text-[#a5b4fc]">DEFRA LiDAR</em>
            <span className="text-[#c1995d]">.</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#475569] dark:text-[#cbd5e1]">
            Select any archaeological site across England on the map below to generate ready-to-run
            Python commands for{' '}
            <code className="font-mono text-xs text-[#7c4d12] dark:text-[#f0c77e]">defra.py</code>{' '}
            (resumable DEFRA API downloader) and{' '}
            <code className="font-mono text-xs text-[#7c4d12] dark:text-[#f0c77e]">split_laz.py</code>{' '}
            (splits large <code className="font-mono text-xs">.laz</code> clouds into browser-friendly chunks).
            Then drop the downloaded files straight into the viewer.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate?.('#/viewer')}
          className="inline-flex items-center gap-2 rounded-[3px] bg-[#4338ca] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#312e81]"
        >
          <Layers size={15} aria-hidden="true" />
          <span>Open Full-Screen Viewer</span>
        </button>
      </header>

      {/* Main Split: Interactive Map BBox Drawer (Left) + Command Builder (Right) */}
      <section className="grid gap-6 lg:grid-cols-12">
        {/* Left 7 cols: Interactive MapLibre Bounding Box Drawer */}
        <div className="flex flex-col border border-[#cbd5e1] bg-white dark:border-[#1e293b] dark:bg-[#0f172a] lg:col-span-7">
          {/* Map Controls Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] bg-[#f8fafc] px-4 py-2.5 dark:border-[#1e293b] dark:bg-[#020617]/60">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDrawMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-[3px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                  drawMode
                    ? 'bg-[#4338ca] text-white shadow-sm'
                    : 'border border-[#4338ca]/40 bg-[#eef2ff] text-[#4338ca] hover:bg-[#4338ca] hover:text-white dark:border-[#a5b4fc]/40 dark:bg-indigo-500/15 dark:text-[#a5b4fc]'
                }`}
              >
                <SquareDashedMousePointer size={14} aria-hidden="true" />
                <span>{drawMode ? 'Drag on map to draw…' : 'Draw Bounding Box'}</span>
              </button>

              <button
                type="button"
                onClick={handleUseCurrentMapView}
                className="rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:border-[#4338ca]/50 hover:text-[#0f172a] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#cbd5e1]"
              >
                Fit Box to View
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={basemap}
                onChange={(e) => setBasemap(e.target.value)}
                aria-label="Basemap layer"
                className="rounded border border-[#cbd5e1] bg-white px-2 py-1 text-xs text-[#0f172a] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9]"
              >
                <option value="opentopo">OpenTopoMap</option>
                <option value="carto">Carto GL</option>
                <option value="osm">OpenStreetMap</option>
              </select>
            </div>
          </div>

          {/* Preset Site Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#cbd5e1] px-4 py-2 text-[11px] dark:border-[#1e293b]">
            <span className="mr-1 inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-[#475569] dark:text-[#a7b5ca]">
              <MapPin size={12} aria-hidden="true" /> Presets:
            </span>
            {HERITAGE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-2 py-0.5 font-medium text-[#475569] transition-colors hover:border-[#4338ca]/50 hover:text-[#4338ca] dark:border-[#1e293b] dark:bg-[#020617]/60 dark:text-[#cbd5e1] dark:hover:text-[#a5b4fc]"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* MapLibre Canvas */}
          <div className="relative h-[430px] w-full">
            <div ref={mapContainerRef} className="h-full w-full" />
            <div className="pointer-events-none absolute left-3 top-3 rounded bg-white/95 px-2.5 py-1 font-mono text-[10px] text-[#0f172a] shadow dark:bg-slate-900/95 dark:text-slate-200">
              {drawMode
                ? 'Click and drag a rectangle over your study area'
                : 'Tip: Click "Draw Bounding Box" or hold Shift + Drag anywhere'}
            </div>
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded bg-white/95 px-2.5 py-1 font-mono text-[10px] text-[#0f172a] shadow dark:bg-slate-900/95 dark:text-slate-200">
              <span>Area: ~{areaHa < 100 ? `${areaHa.toFixed(1)} ha` : `${(areaHa / 100).toFixed(2)} km²`}</span>
              <span className="opacity-40">·</span>
              <span>Centre OS Ref: {centerOsRef}</span>
            </div>
          </div>

          {/* Editable Exact WGS84 Bounding Box Inputs + Live API Probe */}
          <div className="border-t border-[#cbd5e1] bg-[#f8fafc] p-4 dark:border-[#1e293b] dark:bg-[#020617]/50">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: 'West (minLng)', idx: 0 },
                { label: 'South (minLat)', idx: 1 },
                { label: 'East (maxLng)', idx: 2 },
                { label: 'North (maxLat)', idx: 3 },
              ].map(({ label, idx }) => (
                <label key={label} className="block text-[11px]">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    {label}
                  </span>
                  <input
                    type="number"
                    step="0.0001"
                    value={bbox[idx]}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isFinite(val)) return;
                      setBbox((prev) => {
                        const next = [...prev];
                        next[idx] = val;
                        return next;
                      });
                    }}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-2 py-1 font-mono text-xs text-[#0f172a] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9]"
                  />
                </label>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCheckDefraApi}
                disabled={apiLoading}
                className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#4338ca]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#4338ca] transition-colors hover:bg-[#eef2ff] disabled:opacity-50 dark:border-[#a5b4fc]/40 dark:bg-[#0f172a] dark:text-[#a5b4fc] dark:hover:bg-indigo-500/15"
              >
                {apiLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                <span>Query Available Tiles from DEFRA API</span>
              </button>
              <a
                href="https://environment.data.gov.uk/survey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748b] hover:text-[#4338ca] dark:text-[#a7b5ca] dark:hover:text-[#a5b4fc]"
              >
                <span>DEFRA Data Services Platform</span>
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            </div>

            {apiError && (
              <p className="mt-2.5 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                {apiError}
              </p>
            )}

            {Array.isArray(apiResults) && (
              <div className="mt-3 max-h-44 overflow-auto rounded border border-[#cbd5e1] bg-white text-[11px] dark:border-[#1e293b] dark:bg-[#0f172a]">
                <div className="sticky top-0 flex items-center justify-between border-b border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-[#475569] dark:border-[#1e293b] dark:bg-[#020617] dark:text-[#cbd5e1]">
                  <span>FOUND {apiResults.length} TILE RECORDS — CLICK A ROW TO APPLY FILTER</span>
                </div>
                {apiResults.length === 0 ? (
                  <p className="p-3 text-center text-[#64748b]">No DEFRA survey tiles intersect this box.</p>
                ) : (
                  <table className="w-full text-left font-mono text-[10px]">
                    <tbody>
                      {apiResults.slice(0, 60).map((r, i) => {
                        const prod = r?.product?.id || '';
                        const yr = r?.year?.label || '';
                        const resLbl = r?.resolution?.label || '';
                        const tileLbl = r?.tile?.label || '';
                        return (
                          <tr
                            key={`${prod}-${yr}-${tileLbl}-${i}`}
                            onClick={() => {
                              if (prod) setProduct(prod);
                              if (yr) setYear(String(yr));
                              if (resLbl) setResolution(String(resLbl));
                            }}
                            className="cursor-pointer border-b border-[#cbd5e1]/60 hover:bg-[#eef2ff] dark:border-[#1e293b] dark:hover:bg-indigo-500/15"
                          >
                            <td className="px-2.5 py-1 text-[#4338ca] dark:text-[#a5b4fc]">{prod}</td>
                            <td className="px-2 py-1">{yr}</td>
                            <td className="px-2 py-1">{resLbl}</td>
                            <td className="px-2 py-1 font-semibold">{tileLbl}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right 5 cols: Python Command Generator */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* Card 1: defra.py Command Builder */}
          <div className="border border-[#cbd5e1] bg-white p-5 dark:border-[#1e293b] dark:bg-[#0f172a]">
            <div className="flex items-center justify-between gap-2 border-b border-[#cbd5e1] pb-3 dark:border-[#1e293b]">
              <div className="flex items-center gap-2">
                <FolderDown className="h-4 w-4 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden="true" />
                <h2 className="font-display text-base font-bold text-[#0f172a] dark:text-[#f1f5f9]">
                  1. Configure <code className="font-mono text-sm">defra.py</code>
                </h2>
              </div>
              <a
                href={`${baseUrl}scripts/defra.py`}
                download="defra.py"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#4338ca] hover:underline dark:text-[#a5b4fc]"
              >
                <Download size={12} /> defra.py
              </a>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <label className="block">
                <span className="mb-1 block font-mono text-[10px] font-semibold uppercase text-[#475569] dark:text-[#a7b5ca]">
                  DEFRA Product (--product)
                </span>
                <select
                  value={product}
                  onChange={(e) => setProduct(e.target.value)}
                  className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1.5 text-xs text-[#0f172a] dark:border-[#1e293b] dark:bg-[#020617] dark:text-[#f1f5f9]"
                >
                  {DEFRA_PRODUCTS.map((p) => (
                    <option key={p.id || 'all'} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-[11px] text-[#475569] dark:text-[#a7b5ca]">
                  {DEFRA_PRODUCTS.find((p) => p.id === product)?.note}
                </span>
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Year
                  </span>
                  <input
                    type="text"
                    placeholder="e.g. 2020"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Resolution
                  </span>
                  <input
                    type="text"
                    placeholder="e.g. 1m"
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    OS Tile
                  </span>
                  <input
                    type="text"
                    placeholder="e.g. SU14sw"
                    value={tile}
                    onChange={(e) => setTile(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Output Folder (--out)
                  </span>
                  <input
                    type="text"
                    value={outDir}
                    onChange={(e) => setOutDir(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Extract Only (--ext)
                  </span>
                  <select
                    value={extFilter}
                    onChange={(e) => setExtFilter(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  >
                    <option value="">All files in zip</option>
                    <option value=".laz">.laz only</option>
                    <option value=".tif">.tif only</option>
                    <option value=".laz .tif .xml">.laz + .tif + .xml</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Workers
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={workers}
                    onChange={(e) => setWorkers(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Retries
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="15"
                    value={retries}
                    onChange={(e) => setRetries(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                    Timeout (s)
                  </span>
                  <input
                    type="number"
                    min="60"
                    max="3600"
                    step="60"
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(Math.max(60, Number(e.target.value) || 900))}
                    className="w-full rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-[11px]">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={perFile}
                    onChange={(e) => setPerFile(e.target.checked)}
                    className="accent-[#4338ca]"
                  />
                  <span>--per-file</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={deleteZips}
                    onChange={(e) => setDeleteZips(e.target.checked)}
                    className="accent-[#4338ca]"
                  />
                  <span>--delete-zips</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={noExtract}
                    onChange={(e) => setNoExtract(e.target.checked)}
                    className="accent-[#4338ca]"
                  />
                  <span>--no-extract</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={noSkip}
                    onChange={(e) => setNoSkip(e.target.checked)}
                    className="accent-[#4338ca]"
                  />
                  <span>--no-skip</span>
                </label>
              </div>
            </div>

            {/* Generated List + Download Commands */}
            <div className="mt-4 space-y-3 border-t border-[#cbd5e1] pt-4 dark:border-[#1e293b]">
              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] font-semibold uppercase text-[#475569] dark:text-[#a7b5ca]">
                  <span className="inline-flex items-center gap-1">
                    <Terminal size={12} /> List available tiles first
                  </span>
                  <button
                    type="button"
                    onClick={() => copyCommand('list', listCommand)}
                    className="inline-flex items-center gap-1 text-[#4338ca] hover:underline dark:text-[#a5b4fc]"
                  >
                    {copiedId === 'list' ? <Check size={12} className="text-emerald-500" /> : <Clipboard size={12} />}
                    <span>{copiedId === 'list' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto rounded border border-[#cbd5e1] bg-[#f1f5f9] p-2.5 font-mono text-[11px] text-[#0f172a] dark:border-[#1e293b] dark:bg-[#020617] dark:text-[#cbd5e1]">
                  <code>{listCommand}</code>
                </pre>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] font-semibold uppercase text-[#4338ca] dark:text-[#a5b4fc]">
                  <span className="inline-flex items-center gap-1">
                    <Terminal size={12} /> Download &amp; extract tiles
                  </span>
                  <button
                    type="button"
                    onClick={() => copyCommand('download', downloadCommand)}
                    className="inline-flex items-center gap-1 text-[#4338ca] hover:underline dark:text-[#a5b4fc]"
                  >
                    {copiedId === 'download' ? <Check size={12} className="text-emerald-500" /> : <Clipboard size={12} />}
                    <span>{copiedId === 'download' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded border border-[#4338ca]/30 bg-[#eef2ff]/70 p-2.5 font-mono text-[11px] leading-relaxed text-[#0f172a] dark:border-[#a5b4fc]/30 dark:bg-[#11172e] dark:text-[#e2e8f0]">
                  <code>{downloadCommand}</code>
                </pre>
              </div>
            </div>
          </div>

          {/* Card 2: split_laz.py Chunking Command */}
          <div className="border border-[#cbd5e1] bg-white p-5 dark:border-[#1e293b] dark:bg-[#0f172a]">
            <div className="flex items-center justify-between gap-2 border-b border-[#cbd5e1] pb-3 dark:border-[#1e293b]">
              <div className="flex items-center gap-2">
                <Scissors className="h-4 w-4 text-[#7c4d12] dark:text-[#f0c77e]" aria-hidden="true" />
                <h2 className="font-display text-base font-bold text-[#0f172a] dark:text-[#f1f5f9]">
                  2. Split Large <code className="font-mono text-sm">.laz</code> Files
                </h2>
              </div>
              <a
                href={`${baseUrl}scripts/split_laz.py`}
                download="split_laz.py"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#94621e] hover:underline dark:text-[#f0c77e]"
              >
                <Download size={12} /> split_laz.py
              </a>
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-[#475569] dark:text-[#cbd5e1]">
              Dense 1 km DEFRA point clouds can exceed 50–150 MB. Split any{' '}
              <code className="font-mono">.laz</code> larger than ~10 MiB so individual chunks load
              instantly in-browser with low WebGL memory usage.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px]">
              <label className="flex items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase text-[#475569] dark:text-[#a7b5ca]">
                  Target MiB:
                </span>
                <select
                  value={splitMb}
                  onChange={(e) => setSplitMb(Number(e.target.value))}
                  className="rounded border border-[#cbd5e1] bg-[#f8fafc] px-2 py-0.5 font-mono text-xs dark:border-[#1e293b] dark:bg-[#020617]"
                >
                  <option value={5}>5 MiB</option>
                  <option value={10}>10 MiB</option>
                  <option value={15}>15 MiB</option>
                  <option value={25}>25 MiB</option>
                </select>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={mirrorInPlace}
                  onChange={(e) => setMirrorInPlace(e.target.checked)}
                  className="accent-[#94621e]"
                />
                <span>--mirror-in-place</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={deleteOriginals}
                  onChange={(e) => setDeleteOriginals(e.target.checked)}
                  className="accent-[#94621e]"
                />
                <span>--delete-originals</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={splitDryRun}
                  onChange={(e) => setSplitDryRun(e.target.checked)}
                  className="accent-[#94621e]"
                />
                <span>--dry-run</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={splitManifest}
                  onChange={(e) => setSplitManifest(e.target.checked)}
                  className="accent-[#94621e]"
                />
                <span>--manifest</span>
              </label>
            </div>

            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between font-mono text-[10px] text-[#475569] dark:text-[#a7b5ca]">
                <span>INSTALL ONCE: pip install &quot;laspy[lazrs]&quot;</span>
                <button
                  type="button"
                  onClick={() => copyCommand('split', splitCommand)}
                  className="inline-flex items-center gap-1 font-semibold text-[#94621e] hover:underline dark:text-[#f0c77e]"
                >
                  {copiedId === 'split' ? <Check size={12} className="text-emerald-500" /> : <Clipboard size={12} />}
                  <span>{copiedId === 'split' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded border border-[#cbd5e1] bg-[#f1f5f9] p-2.5 font-mono text-[11px] text-[#0f172a] dark:border-[#1e293b] dark:bg-[#020617] dark:text-[#cbd5e1]">
                <code>{splitCommand}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* Downloadable Python Scripts Reference */}
      <section className="mt-12 space-y-5">
        <div>
          <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
            <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
            <span>COMPANION PYTHON SCRIPTS</span>
          </div>
          <h2 className="mt-3 font-display text-2xl font-bold tracking-[-0.04em] text-[#0f172a] dark:text-[#f1f5f9]">
            Download or inspect the scripts<span className="text-[#c1995d]">.</span>
          </h2>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <ScriptCard
            fileName="defra.py"
            badge="Python 3 stdlib"
            deps="Python 3.10+ (zero external packages)"
            summary="Queries the DEFRA Survey Open Data API by WGS84 bounding box, filters by product/year/resolution/OS tile, resumes interrupted downloads via HTTP Range, extracts zips, and writes manifest.jsonl."
            code={defraScriptRaw}
            downloadHref={`${baseUrl}scripts/defra.py`}
          />
          <ScriptCard
            fileName="split_laz.py"
            badge="laspy + lazrs"
            deps='pip install "laspy[lazrs]"'
            summary="Recursively scans a folder for oversized .laz clouds (> N MiB) and adaptively splits them into ~10 MiB valid LAZ parts while preserving LAS headers, CRS VLRs, and ASPRS classifications."
            code={splitLazScriptRaw}
            downloadHref={`${baseUrl}scripts/split_laz.py`}
          />
        </div>
      </section>
    </main>
  );
}
