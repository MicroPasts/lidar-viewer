import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  AttributionControl,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  Map as MapIcon,
  X,
  Landmark,
  Building2,
  Globe2,
  Grid3x3,
  Tag,
  RefreshCw,
  ExternalLink,
  Crosshair,
  Layers,
  AlertCircle,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { getCameraEye } from '../hooks/useCameraState';
import {
  worldPointToLngLat,
  lngLatToWorldPoint,
  buildTileFootprintsGeoJSON,
  buildNationalGridGeoJSON,
} from '../utils/geoTransform';

let maplibreWorkerConfigured = false;

function ensureMapLibreWorker() {
  if (maplibreWorkerConfigured || typeof window === 'undefined' || !maplibreWorkerUrl) return;
  maplibreWorkerConfigured = true;

  if (maplibreWorkerUrl.startsWith('data:')) {
    const comma = maplibreWorkerUrl.indexOf(',');
    if (comma >= 0) {
      const code = maplibreWorkerUrl.includes(';base64,')
        ? atob(maplibreWorkerUrl.slice(comma + 1))
        : decodeURIComponent(maplibreWorkerUrl.slice(comma + 1));
      const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      setWorkerUrl(blobUrl);
      return;
    }
  }

  try {
    setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
  } catch {
    setWorkerUrl(maplibreWorkerUrl);
  }
}

function getMapStyle(basemapId, isDark) {
  if (basemapId === 'opentopo') {
    return {
      version: 8,
      sources: {
        opentopo: {
          type: 'raster',
          tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 17,
          attribution: '© OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)',
        },
      },
      layers: [{ id: 'opentopo-layer', type: 'raster', source: 'opentopo' }],
    };
  }
  if (basemapId === 'osm') {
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
      layers: [{ id: 'osm-layer', type: 'raster', source: 'osm' }],
    };
  }
  return isDark
    ? 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
    : 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
}

function syncNationalGridLayers(map, gridLinesGeoJSON, gridLabelsGeoJSON, showNationalGrid, showGridLabels) {
  if (!map) return;
  try {
    // 1. OS National Grid lines (dedicated source)
    if (showNationalGrid && gridLinesGeoJSON?.features?.length > 0) {
      if (!map.getSource('os-grid-lines-src')) {
        map.addSource('os-grid-lines-src', { type: 'geojson', data: gridLinesGeoJSON });
      } else {
        map.getSource('os-grid-lines-src').setData(gridLinesGeoJSON);
      }
      if (!map.getLayer('os-grid-lines')) {
        map.addLayer({
          id: 'os-grid-lines',
          type: 'line',
          source: 'os-grid-lines-src',
          paint: { 'line-color': '#6366f1', 'line-width': 1.5, 'line-opacity': 0.8 },
        });
      }
    } else {
      if (map.getLayer('os-grid-lines')) map.removeLayer('os-grid-lines');
      if (map.getSource('os-grid-lines-src')) map.removeSource('os-grid-lines-src');
    }

    // 2. OS National Grid reference labels (dedicated source; physically removed when OFF)
    if (showNationalGrid && showGridLabels && gridLabelsGeoJSON?.features?.length > 0) {
      if (!map.getSource('os-grid-labels-src')) {
        map.addSource('os-grid-labels-src', { type: 'geojson', data: gridLabelsGeoJSON });
      } else {
        map.getSource('os-grid-labels-src').setData(gridLabelsGeoJSON);
      }
      if (!map.getLayer('os-grid-labels')) {
        map.addLayer({
          id: 'os-grid-labels',
          type: 'symbol',
          source: 'os-grid-labels-src',
          layout: {
            'text-field': ['get', 'label'],
            'text-size': 10,
            'text-offset': [0, 0],
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#4338ca',
            'text-halo-color': '#ffffff',
            'text-halo-width': 1.5,
          },
        });
      }
    } else {
      if (map.getLayer('os-grid-labels')) map.removeLayer('os-grid-labels');
      if (map.getSource('os-grid-labels-src')) map.removeSource('os-grid-labels-src');
    }

    // Clean up any legacy combined 'os-grid' source if present
    if (map.getSource('os-grid')) {
      if (map.getLayer('os-grid-labels')) map.removeLayer('os-grid-labels');
      if (map.getLayer('os-grid-lines')) map.removeLayer('os-grid-lines');
      map.removeSource('os-grid');
    }

    map.triggerRepaint?.();
  } catch {
    // Style may still be initializing; style.load / load will re-sync
  }
}

function addOverlayLayers(
  map,
  footprintsGeoJSON,
  monumentsGeoJSON,
  showMonuments,
  listedGeoJSON,
  showListed,
  whsGeoJSON,
  showWorldHeritage,
  gridLinesGeoJSON,
  gridLabelsGeoJSON,
  showNationalGrid,
  showGridLabels
) {
  if (!map.getSource('lidar-tiles')) {
    map.addSource('lidar-tiles', { type: 'geojson', data: footprintsGeoJSON });
    map.addLayer({
      id: 'lidar-tiles-fill',
      type: 'fill',
      source: 'lidar-tiles',
      paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.14 },
    });
    map.addLayer({
      id: 'lidar-tiles-outline',
      type: 'line',
      source: 'lidar-tiles',
      paint: { 'line-color': '#f59e0b', 'line-width': 2, 'line-dasharray': [3, 2] },
    });
  } else {
    map.getSource('lidar-tiles').setData(footprintsGeoJSON);
  }

  if (!map.getSource('he-monuments')) {
    map.addSource('he-monuments', { type: 'geojson', data: monumentsGeoJSON });
    map.addLayer({
      id: 'he-monuments-fill',
      type: 'fill',
      source: 'he-monuments',
      layout: { visibility: showMonuments ? 'visible' : 'none' },
      paint: { 'fill-color': '#dc2626', 'fill-opacity': 0.28 },
    });
    map.addLayer({
      id: 'he-monuments-outline',
      type: 'line',
      source: 'he-monuments',
      layout: { visibility: showMonuments ? 'visible' : 'none' },
      paint: { 'line-color': '#ef4444', 'line-width': 2.2 },
    });
  } else {
    map.getSource('he-monuments').setData(monumentsGeoJSON);
    const vis = showMonuments ? 'visible' : 'none';
    if (map.getLayer('he-monuments-fill')) map.setLayoutProperty('he-monuments-fill', 'visibility', vis);
    if (map.getLayer('he-monuments-outline')) map.setLayoutProperty('he-monuments-outline', 'visibility', vis);
  }

  if (!map.getSource('he-listed')) {
    map.addSource('he-listed', { type: 'geojson', data: listedGeoJSON });
    map.addLayer({
      id: 'he-listed-points',
      type: 'circle',
      source: 'he-listed',
      layout: { visibility: showListed ? 'visible' : 'none' },
      paint: {
        'circle-radius': 4.5,
        'circle-color': '#d97706',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.25,
      },
    });
  } else {
    map.getSource('he-listed').setData(listedGeoJSON);
    const vis = showListed ? 'visible' : 'none';
    if (map.getLayer('he-listed-points')) map.setLayoutProperty('he-listed-points', 'visibility', vis);
  }

  if (!map.getSource('he-whs')) {
    map.addSource('he-whs', { type: 'geojson', data: whsGeoJSON });
    map.addLayer({
      id: 'he-whs-fill',
      type: 'fill',
      source: 'he-whs',
      layout: { visibility: showWorldHeritage ? 'visible' : 'none' },
      paint: { 'fill-color': '#9333ea', 'fill-opacity': 0.2 },
    });
    map.addLayer({
      id: 'he-whs-outline',
      type: 'line',
      source: 'he-whs',
      layout: { visibility: showWorldHeritage ? 'visible' : 'none' },
      paint: { 'line-color': '#a855f7', 'line-width': 2.2, 'line-dasharray': [4, 2] },
    });
  } else {
    map.getSource('he-whs').setData(whsGeoJSON);
    const vis = showWorldHeritage ? 'visible' : 'none';
    if (map.getLayer('he-whs-fill')) map.setLayoutProperty('he-whs-fill', 'visibility', vis);
    if (map.getLayer('he-whs-outline')) map.setLayoutProperty('he-whs-outline', 'visibility', vis);
  }

  syncNationalGridLayers(map, gridLinesGeoJSON, gridLabelsGeoJSON, showNationalGrid, showGridLabels);

  if (!map.getSource('camera-sync')) {
    map.addSource('camera-sync', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    map.addLayer({
      id: 'camera-sightline',
      type: 'line',
      source: 'camera-sync',
      filter: ['==', '$type', 'LineString'],
      paint: { 'line-color': '#38bdf8', 'line-width': 2, 'line-dasharray': [2, 2] },
    });
    map.addLayer({
      id: 'camera-points',
      type: 'circle',
      source: 'camera-sync',
      filter: ['==', '$type', 'Point'],
      paint: {
        'circle-radius': ['case', ['==', ['get', 'role'], 'target'], 5.5, 4],
        'circle-color': ['case', ['==', ['get', 'role'], 'target'], '#0ea5e9', '#fbbf24'],
        'circle-stroke-color': '#0f172a',
        'circle-stroke-width': 1.5,
      },
    });
  }
}

export function MapPanel({
  panelRef,
  isFullscreen = false,
  isCssFullscreen = false,
  onToggleFullscreen,
  dataset,
  geoRef,
  wgs84BBox,
  camera,
  isDark = true,
  monumentsGeoJSON,
  listedGeoJSON,
  whsGeoJSON,
  monumentsLoading = false,
  monumentsError = null,
  showMonuments = true,
  showListed = false,
  showWorldHeritage = false,
  showNationalGrid = false,
  showGridLabels = true,
  drapeMonuments3D = true,
  tintMonumentPoints = true,
  showMonumentLabels = true,
  searchScope = 'viewport',
  selectedMonument = null,
  onToggleShowMonuments,
  onToggleShowListed,
  onToggleShowWorldHeritage,
  onToggleNationalGrid,
  onToggleGridLabels,
  onToggleDrape3D,
  onToggleTintPoints,
  onToggleMonumentLabels,
  onSearchScopeChange,
  onViewportBoundsChange,
  onRefreshMonuments,
  onSelectMonument,
  onFocusLocalPoint,
  onClose,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const styleReadyRef = useRef(false);
  const appliedStyleKeyRef = useRef(null);
  const moveTimerRef = useRef(null);
  const camSyncTimerRef = useRef(null);
  const lastCamSyncRef = useRef(0);
  const [basemap, setBasemap] = useState('carto');

  // Memoize tile footprints & OS grid GeoJSON so 60fps camera orbiting does not recompute them
  const footprintsGeoJSON = useMemo(
    () => buildTileFootprintsGeoJSON(dataset, geoRef),
    [dataset, geoRef]
  );
  const { gridLinesGeoJSON, gridLabelsGeoJSON } = useMemo(() => {
    const raw = buildNationalGridGeoJSON(dataset, geoRef);
    return {
      gridLinesGeoJSON: {
        type: 'FeatureCollection',
        features: raw.features.filter((f) => f.properties?.kind === 'line'),
      },
      gridLabelsGeoJSON: {
        type: 'FeatureCollection',
        features: raw.features.filter((f) => f.properties?.kind === 'label'),
      },
    };
  }, [dataset, geoRef]);

  const footprintsRef = useRef(footprintsGeoJSON);
  const gridLinesRef = useRef(gridLinesGeoJSON);
  const gridLabelsRef = useRef(gridLabelsGeoJSON);
  const monumentsRef = useRef(monumentsGeoJSON || { type: 'FeatureCollection', features: [] });
  const listedRef = useRef(listedGeoJSON || { type: 'FeatureCollection', features: [] });
  const whsRef = useRef(whsGeoJSON || { type: 'FeatureCollection', features: [] });
  const showMonumentsRef = useRef(showMonuments);
  const showListedRef = useRef(showListed);
  const showWhsRef = useRef(showWorldHeritage);
  const showGridRef = useRef(showNationalGrid);
  const showGridLabelsRef = useRef(showGridLabels);
  const onSelectRef = useRef(onSelectMonument);
  const onFocusRef = useRef(onFocusLocalPoint);
  const onBoundsRef = useRef(onViewportBoundsChange);
  const geoRefLatest = useRef(geoRef);
  const datasetRef = useRef(dataset);

  footprintsRef.current = footprintsGeoJSON;
  gridLinesRef.current = gridLinesGeoJSON;
  gridLabelsRef.current = gridLabelsGeoJSON;
  monumentsRef.current = monumentsGeoJSON || { type: 'FeatureCollection', features: [] };
  listedRef.current = listedGeoJSON || { type: 'FeatureCollection', features: [] };
  whsRef.current = whsGeoJSON || { type: 'FeatureCollection', features: [] };
  showMonumentsRef.current = showMonuments;
  showListedRef.current = showListed;
  showWhsRef.current = showWorldHeritage;
  showGridRef.current = showNationalGrid;
  showGridLabelsRef.current = showGridLabels;
  onSelectRef.current = onSelectMonument;
  onFocusRef.current = onFocusLocalPoint;
  onBoundsRef.current = onViewportBoundsChange;
  geoRefLatest.current = geoRef;
  datasetRef.current = dataset;

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !geoRef?.supported || !wgs84BBox) return;

    ensureMapLibreWorker();

    const initialStyleKey = `${basemap}:${isDark}`;
    appliedStyleKeyRef.current = initialStyleKey;

    const map = new MapLibreMap({
      container,
      style: getMapStyle(basemap, isDark),
      center: wgs84BBox.center,
      zoom: 13.5,
      attributionControl: false,
    });

    map.addControl(
      new AttributionControl({
        compact: true,
        customAttribution: [
          '<a href="https://historicengland.org.uk/listing/the-list/" target="_blank" rel="noreferrer">NHLE © Historic England</a>',
        ],
      }),
      'bottom-right'
    );
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    const emitBounds = () => {
      const b = map.getBounds();
      if (!b) return;
      onBoundsRef.current?.({
        minLng: b.getWest(),
        minLat: b.getSouth(),
        maxLng: b.getEast(),
        maxLat: b.getNorth(),
      });
    };

    const syncLayers = () => {
      styleReadyRef.current = true;
      addOverlayLayers(
        map,
        footprintsRef.current,
        monumentsRef.current,
        showMonumentsRef.current,
        listedRef.current,
        showListedRef.current,
        whsRef.current,
        showWhsRef.current,
        gridLinesRef.current,
        gridLabelsRef.current,
        showGridRef.current,
        showGridLabelsRef.current
      );
    };

    map.on('load', () => {
      syncLayers();
      map.fitBounds(
        [
          [wgs84BBox.minLng, wgs84BBox.minLat],
          [wgs84BBox.maxLng, wgs84BBox.maxLat],
        ],
        { padding: 48, maxZoom: 15, duration: 0 }
      );
      emitBounds();
    });
    map.on('style.load', syncLayers);

    map.on('moveend', () => {
      if (moveTimerRef.current) clearTimeout(moveTimerRef.current);
      moveTimerRef.current = setTimeout(emitBounds, 320);
    });

    map.on('click', (e) => {
      const queryLayers = [];
      if (map.getLayer('he-listed-points')) queryLayers.push('he-listed-points');
      if (map.getLayer('he-monuments-fill')) queryLayers.push('he-monuments-fill');
      if (map.getLayer('he-whs-fill')) queryLayers.push('he-whs-fill');
      if (queryLayers.length > 0) {
        const hits = map.queryRenderedFeatures(e.point, { layers: queryLayers });
        if (hits && hits.length > 0) {
          onSelectRef.current?.(hits[0]);
          return;
        }
      }

      const gRef = geoRefLatest.current;
      const ds = datasetRef.current;
      if (gRef?.supported && ds) {
        const worldXY = lngLatToWorldPoint(e.lngLat.lng, e.lngLat.lat, gRef);
        if (worldXY) {
          const lx = worldXY[0] - ds.rtcOffset[0];
          const ly = worldXY[1] - ds.rtcOffset[1];
          onFocusRef.current?.([lx, ly, ds.localBounds.center[2]]);
        }
      }
    });

    for (const layerId of ['he-monuments-fill', 'he-listed-points', 'he-whs-fill']) {
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
    }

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
      if (moveTimerRef.current) clearTimeout(moveTimerRef.current);
      if (camSyncTimerRef.current) clearTimeout(camSyncTimerRef.current);
      ro?.disconnect();
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoRef?.supported, geoRef?.epsg]);

  useEffect(() => {
    const map = mapRef.current;
    const nextKey = `${basemap}:${isDark}`;
    if (!map || appliedStyleKeyRef.current === nextKey) return;
    appliedStyleKeyRef.current = nextKey;
    styleReadyRef.current = false;
    map.setStyle(getMapStyle(basemap, isDark));
  }, [basemap, isDark]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !wgs84BBox) return;
    if (styleReadyRef.current && map.getSource('lidar-tiles')) {
      map.getSource('lidar-tiles').setData(footprintsRef.current);
    }
    map.fitBounds(
      [
        [wgs84BBox.minLng, wgs84BBox.minLat],
        [wgs84BBox.maxLng, wgs84BBox.maxLat],
      ],
      { padding: 48, maxZoom: 15, duration: 400 }
    );
  }, [dataset, wgs84BBox]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    if (map.getSource('he-monuments')) {
      map.getSource('he-monuments').setData(monumentsRef.current);
    }
    const vis = showMonuments ? 'visible' : 'none';
    if (map.getLayer('he-monuments-fill')) map.setLayoutProperty('he-monuments-fill', 'visibility', vis);
    if (map.getLayer('he-monuments-outline')) map.setLayoutProperty('he-monuments-outline', 'visibility', vis);
  }, [monumentsGeoJSON, showMonuments]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    if (map.getSource('he-listed')) {
      map.getSource('he-listed').setData(listedRef.current);
    }
    const vis = showListed ? 'visible' : 'none';
    if (map.getLayer('he-listed-points')) map.setLayoutProperty('he-listed-points', 'visibility', vis);
  }, [listedGeoJSON, showListed]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    if (map.getSource('he-whs')) {
      map.getSource('he-whs').setData(whsRef.current);
    }
    const vis = showWorldHeritage ? 'visible' : 'none';
    if (map.getLayer('he-whs-fill')) map.setLayoutProperty('he-whs-fill', 'visibility', vis);
    if (map.getLayer('he-whs-outline')) map.setLayoutProperty('he-whs-outline', 'visibility', vis);
  }, [whsGeoJSON, showWorldHeritage]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const applyGrid = () => {
      syncNationalGridLayers(
        map,
        gridLinesRef.current,
        gridLabelsRef.current,
        showGridRef.current,
        showGridLabelsRef.current
      );
    };
    if (styleReadyRef.current || map.isStyleLoaded()) {
      applyGrid();
    } else {
      map.once('style.load', applyGrid);
      map.once('load', applyGrid);
      return () => {
        map.off('style.load', applyGrid);
        map.off('load', applyGrid);
      };
    }
  }, [showNationalGrid, showGridLabels, gridLinesGeoJSON, gridLabelsGeoJSON]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current || !dataset || !geoRef?.supported || !camera) return;

    const pushCameraSync = () => {
      const src = map.getSource('camera-sync');
      if (!src) return;
      lastCamSyncRef.current = performance.now();

      const eyeLocal = getCameraEye(camera);
      const targetLngLat = worldPointToLngLat(
        dataset.rtcOffset[0] + camera.target[0],
        dataset.rtcOffset[1] + camera.target[1],
        geoRef
      );
      const eyeLngLat = worldPointToLngLat(
        dataset.rtcOffset[0] + eyeLocal[0],
        dataset.rtcOffset[1] + eyeLocal[1],
        geoRef
      );

      if (!targetLngLat || !eyeLngLat) return;

      src.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { role: 'sightline' },
            geometry: { type: 'LineString', coordinates: [eyeLngLat, targetLngLat] },
          },
          {
            type: 'Feature',
            properties: { role: 'eye' },
            geometry: { type: 'Point', coordinates: eyeLngLat },
          },
          {
            type: 'Feature',
            properties: { role: 'target' },
            geometry: { type: 'Point', coordinates: targetLngLat },
          },
        ],
      });
    };

    // Throttle MapLibre GeoJSON worker updates during rapid 3D camera orbiting (~10 Hz)
    const elapsed = performance.now() - lastCamSyncRef.current;
    if (camSyncTimerRef.current) clearTimeout(camSyncTimerRef.current);
    if (elapsed >= 90) {
      pushCameraSync();
    } else {
      camSyncTimerRef.current = setTimeout(pushCameraSync, 90 - elapsed);
    }
  }, [camera, dataset, geoRef]);

    // Trigger MapLibre resize whenever fullscreen state toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t = setTimeout(() => {
      try {
        map.resize();
      } catch {
        // ignore
      }
    }, 60);
    return () => clearTimeout(t);
  }, [isFullscreen, isCssFullscreen]);

  const monumentList = monumentsGeoJSON?.features || [];
  const listedList = listedGeoJSON?.features || [];
  const whsList = whsGeoJSON?.features || [];

  const handleFocusFeature = (feat) => {
    onSelectMonument?.(feat);
    const geom = feat?.geometry;
    if (!geom || !dataset || !geoRef?.supported) return;

    let cLng = null;
    let cLat = null;
    if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      [cLng, cLat] = geom.coordinates;
    } else {
      const ring =
        geom.type === 'Polygon'
          ? geom.coordinates?.[0]
          : geom.type === 'MultiPolygon'
            ? geom.coordinates?.[0]?.[0]
            : null;
      if (ring?.length) {
        let sLng = 0;
        let sLat = 0;
        for (const [lng, lat] of ring) {
          sLng += lng;
          sLat += lat;
        }
        cLng = sLng / ring.length;
        cLat = sLat / ring.length;
      }
    }
    if (cLng === null || cLat === null) return;

    mapRef.current?.flyTo({ center: [cLng, cLat], zoom: 16, duration: 500 });
    const worldXY = lngLatToWorldPoint(cLng, cLat, geoRef);
    if (worldXY) {
      onFocusLocalPoint?.([
        worldXY[0] - dataset.rtcOffset[0],
        worldXY[1] - dataset.rtcOffset[1],
        dataset.localBounds.center[2],
      ]);
    }
  };

  return (
    <aside
      ref={panelRef}
      aria-label="MapLibre Context Map and Historic England NHLE"
      className={`${isDark ? 'dark' : ''} flex flex-col border-l border-slate-300 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 ${
        isCssFullscreen
          ? 'fixed inset-0 z-50 h-screen w-screen border-l-0'
          : isFullscreen
            ? 'h-full w-full border-l-0'
            : 'h-full w-72 shrink-0 sm:w-80 lg:w-96'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-300 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
          <MapIcon className="h-3.5 w-3.5 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden="true" />
          <span>Context Map &amp; NHLE</span>
        </div>
        <div className="flex items-center gap-1">
          <select
            value={basemap}
            onChange={(e) => setBasemap(e.target.value)}
            aria-label="MapLibre basemap style"
            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="carto">Carto GL</option>
            <option value="opentopo">OpenTopoMap</option>
            <option value="osm">OpenStreetMap</option>
          </select>
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit map full screen' : 'View map pane full screen'}
              aria-label={isFullscreen ? 'Exit map pane full screen' : 'Enter map pane full screen'}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32]"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close context map panel"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Historic England Layer & Scope Controls */}
      <div className="space-y-1.5 border-b border-slate-300 bg-slate-100/75 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showMonuments}
              onChange={(e) => onToggleShowMonuments?.(e.target.checked)}
              className="rounded border-slate-300 accent-red-600 dark:border-slate-600"
            />
            <Landmark className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
            <span>Scheduled Monuments</span>
            <span className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono text-[10px] text-red-600 dark:text-red-400">
              {monumentsLoading ? '…' : monumentList.length}
            </span>
          </label>

          <div className="flex items-center gap-2">
            <label
              className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400"
              title="Drape 3D Scheduled Monument boundary ribbons onto the LiDAR terrain"
            >
              <input
                type="checkbox"
                checked={drapeMonuments3D}
                onChange={(e) => onToggleDrape3D?.(e.target.checked)}
                className="rounded border-slate-300 accent-red-600 dark:border-slate-600"
              />
              <span>3D Ribbon</span>
            </label>
            <label
              className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400"
              title="Highlight LAZ points falling directly inside Scheduled Monument boundaries"
            >
              <input
                type="checkbox"
                checked={tintMonumentPoints}
                onChange={(e) => onToggleTintPoints?.(e.target.checked)}
                className="rounded border-slate-300 accent-red-600 dark:border-slate-600"
              />
              <span>Tint LAZ</span>
            </label>
            <label
              className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400"
              title="Show or hide red Scheduled Monument (SM) reference labels in the 3D view"
            >
              <input
                type="checkbox"
                checked={showMonumentLabels}
                onChange={(e) => onToggleMonumentLabels?.(e.target.checked)}
                className="rounded border-slate-300 accent-red-600 dark:border-slate-600"
              />
              <span>3D Labels</span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showListed}
              onChange={(e) => onToggleShowListed?.(e.target.checked)}
              className="rounded border-slate-300 accent-amber-600 dark:border-slate-600"
            />
            <Building2 className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span>Listed Buildings</span>
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-400">
              {monumentsLoading ? '…' : listedList.length}
            </span>
          </label>

          <div className="flex items-center gap-1">
            <select
              value={searchScope}
              onChange={(e) => onSearchScopeChange?.(e.target.value)}
              aria-label="Historic England search area"
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="viewport">Map Viewport (Live)</option>
              <option value="tile-1km">Tile + 1.5 km</option>
              <option value="tile-5km">Tile + 5 km</option>
            </select>
            <button
              type="button"
              onClick={onRefreshMonuments}
              disabled={monumentsLoading || !geoRef?.supported}
              title="Re-query Historic England NHLE FeatureServer"
              aria-label="Refresh Historic England layers"
              className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <RefreshCw className={`h-3 w-3 ${monumentsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* World Heritage Sites Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showWorldHeritage}
              onChange={(e) => onToggleShowWorldHeritage?.(e.target.checked)}
              className="rounded border-slate-300 accent-purple-600 dark:border-slate-600"
            />
            <Globe2 className="h-3.5 w-3.5 text-purple-500" aria-hidden="true" />
            <span>World Heritage Sites</span>
            <span className="rounded bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] text-purple-700 dark:text-purple-400">
              {monumentsLoading ? '…' : whsList.length}
            </span>
          </label>
        </div>

        {/* Direct OS National Grid & Grid Square Label controls inside Map Panel */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-1.5 dark:border-slate-800">
          <label className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showNationalGrid}
              onChange={(e) => onToggleNationalGrid?.(e.target.checked)}
              className="rounded border-slate-300 accent-[#4338ca] dark:border-slate-600"
            />
            <Grid3x3 className="h-3.5 w-3.5 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden="true" />
            <span>OS Grid Lines</span>
          </label>

          <label
            className={`flex cursor-pointer items-center gap-1.5 text-[10px] font-medium ${
              showNationalGrid
                ? 'text-slate-700 dark:text-slate-200'
                : 'text-slate-400 dark:text-slate-500'
            }`}
            title="Show or hide OS Grid Square Reference labels on both the 2D Map and 3D view"
          >
            <input
              type="checkbox"
              checked={showGridLabels}
              onChange={(e) => onToggleGridLabels?.(e.target.checked)}
              className="rounded border-slate-300 accent-[#4338ca] dark:border-slate-600"
            />
            <Tag className="h-3 w-3 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden="true" />
            <span>Grid Square Labels</span>
          </label>
        </div>
      </div>

      {/* MapLibre Canvas */}
      {geoRef?.supported ? (
        <div className="relative min-h-[240px] flex-1">
          <div ref={mapContainerRef} className="h-full w-full" />
          <div className="pointer-events-none absolute left-2 top-2 rounded bg-white/90 px-2 py-0.5 font-mono text-[10px] text-slate-700 shadow dark:bg-slate-900/90 dark:text-slate-300">
            {geoRef.epsg} · Zoom/pan to search NHLE
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          <Layers className="mb-2 h-6 w-6 opacity-50" aria-hidden="true" />
          <p className="font-semibold text-slate-700 dark:text-slate-200">Unprojected Local Cloud</p>
          <p className="mt-1">
            Load an OSGB36 (EPSG:27700), Web Mercator (EPSG:3857), or WGS84 georeferenced .laz / .las tile to sync MapLibre and query Historic England.
          </p>
        </div>
      )}

      {monumentsError && (
        <div className="flex items-start gap-2 border-t border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>NHLE query: {monumentsError}</span>
        </div>
      )}

      {/* Selected Feature & Scrollable Results List */}
      <div className="lidar-scroll max-h-44 shrink-0 overflow-y-auto border-t border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
        {selectedMonument && (
          <div className="mb-2 rounded border border-red-500/40 bg-red-500/10 p-2">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {selectedMonument.properties?.name || 'Heritage Entry'}
              </div>
              {selectedMonument.properties?.listEntry && (
                <span className="shrink-0 rounded bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                  NHLE {selectedMonument.properties.listEntry}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
              {selectedMonument.properties?.grade && (
                <span className="font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  Grade {selectedMonument.properties.grade}
                </span>
              )}
              {selectedMonument.properties?.hyperlink && (
                <a
                  href={selectedMonument.properties.hyperlink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-red-600 hover:underline dark:text-red-400"
                >
                  <span>Official List Entry</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                onClick={() => handleFocusFeature(selectedMonument)}
                className="inline-flex items-center gap-1 font-medium text-[#4338ca] hover:underline dark:text-[#a5b4fc]"
              >
                <Crosshair className="h-3 w-3" aria-hidden="true" />
                <span>Focus in 3D</span>
              </button>
            </div>
          </div>
        )}

        {monumentList.length > 0 && showMonuments && (
          <div className="mb-2 space-y-1">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
              Scheduled Monuments ({monumentList.length})
            </div>
            {monumentList.slice(0, 20).map((feat, idx) => {
              const id = feat.properties?.listEntry || idx;
              const isSel = selectedMonument?.properties?.listEntry === feat.properties?.listEntry && selectedMonument;
              return (
                <button
                  key={`sm-${id}`}
                  type="button"
                  onClick={() => handleFocusFeature(feat)}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] transition-colors ${
                    isSel
                      ? 'bg-red-500/15 font-medium text-red-700 dark:text-red-300'
                      : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{feat.properties?.name || 'Scheduled Monument'}</span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {feat.properties?.listEntry || ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {whsList.length > 0 && showWorldHeritage && (
          <div className="mb-2 space-y-1">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-purple-700 dark:text-purple-400">
              World Heritage Sites ({whsList.length})
            </div>
            {whsList.slice(0, 15).map((feat, idx) => {
              const id = feat.properties?.listEntry || idx;
              return (
                <button
                  key={`whs-${id}`}
                  type="button"
                  onClick={() => handleFocusFeature(feat)}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <span className="truncate">{feat.properties?.name || 'World Heritage Site'}</span>
                  <span className="shrink-0 font-mono text-[10px] text-purple-700 dark:text-purple-400">
                    {feat.properties?.listEntry || 'WHS'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {listedList.length > 0 && showListed && (
          <div className="space-y-1">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Listed Buildings ({listedList.length})
            </div>
            {listedList.slice(0, 20).map((feat, idx) => {
              const id = feat.properties?.listEntry || idx;
              return (
                <button
                  key={`lb-${id}`}
                  type="button"
                  onClick={() => handleFocusFeature(feat)}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] text-slate-700 transition-colors hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <span className="truncate">{feat.properties?.name || 'Listed Building'}</span>
                  <span className="shrink-0 font-mono text-[10px] text-amber-700 dark:text-amber-400">
                    {feat.properties?.grade ? `Gr ${feat.properties.grade}` : feat.properties?.listEntry || ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!monumentsLoading && monumentList.length === 0 && (!showListed || listedList.length === 0) && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            No Scheduled Monuments found in this area. Try zooming out on the map or switching to{' '}
            <strong>Tile + 5 km</strong> above.
          </p>
        )}
      </div>
    </aside>
  );
}
