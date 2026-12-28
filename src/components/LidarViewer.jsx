import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Loader2, AlertTriangle } from 'lucide-react';
import { useLidarLoader } from '../hooks/useLidarLoader';
import { useCameraState } from '../hooks/useCameraState';
import { PointCloudCanvas } from './PointCloudCanvas';
import { Toolbar } from './Toolbar';
import { LayerPanel } from './LayerPanel';
import { ProfileDrawer } from './ProfileDrawer';
import { MetadataPanel } from './MetadataPanel';
import { MapPanel } from './MapPanel';
import { COLOUR_MODES, resolveColourMode } from '../utils/colourRamps';
import { sampleElevationProfile } from '../utils/parsers';
import {
  detectDatasetGeoReference,
  worldBoundsToWgs84BBox,
  lngLatToWorldPoint,
  buildNationalGrid3D,
} from '../utils/geoTransform';
import {
  fetchHistoricEnglandScheduledMonuments,
  fetchHistoricEnglandListedBuildings,
  fetchHistoricEnglandWorldHeritageSites,
  projectMonumentsToLocal3D,
  projectListedBuildingsToLocal3D,
  computeMonumentPointMask,
} from '../utils/historicEngland';

const DEFAULT_CLIP_RATIOS = { min: [0, 0, 0], max: [1, 1, 1] };

export function LidarViewer({
  src = '',
  theme: initialTheme = 'dark',
  colourMode: initialColourMode = 'elevation',
  pointBudget: initialPointBudget = 2000000,
  showMetadata: initialShowMetadata = false,
  showProfile: initialShowProfile = false,
  showMap: initialShowMap = false,
  showGrid: initialShowGrid = false,
  showGridLabels: initialShowGridLabels = true,
  showMonumentLabels: initialShowMonumentLabels = true,
  className = '',
  onLidarLoaded,
  onCameraChange,
  onFilterChange,
  onProfileChange,
  onLidarError,
}) {
  const rootRef = useRef(null);
  const lidarPaneRef = useRef(null);
  const mapPaneRef = useRef(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const appendInputRef = useRef(null);

  const [theme, setTheme] = useState(initialTheme);
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [colourMode, setColourMode] = useState(() => resolveColourMode(initialColourMode));
  const [elevationRamp, setElevationRamp] = useState('hypsometric');
  const [pointBudget, setPointBudget] = useState(() => Number(initialPointBudget) || 2000000);
  const [pointSize, setPointSize] = useState(2.0);
  const [intensityGamma, setIntensityGamma] = useState(1.0);
  const [zScale, setZScale] = useState(1.2);
  const [smoothSurface, setSmoothSurface] = useState(true);
  const [showContours, setShowContours] = useState(false);
  const [contourInterval, setContourInterval] = useState(2.0);
  const [sunAzimuth, setSunAzimuth] = useState(315);
  const [sunElevation, setSunElevation] = useState(40);

  const [showLayers, setShowLayers] = useState(true);
  const [showMetadata, setShowMetadata] = useState(Boolean(initialShowMetadata));
  const [showProfile, setShowProfile] = useState(Boolean(initialShowProfile));
  const [showMap, setShowMap] = useState(Boolean(initialShowMap));
  const [showNationalGrid, setShowNationalGrid] = useState(Boolean(initialShowGrid));
  const [showGridLabels, setShowGridLabels] = useState(Boolean(initialShowGridLabels));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLidarFullscreen, setIsLidarFullscreen] = useState(false);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [cssFullscreenPane, setCssFullscreenPane] = useState(null); // fallback if native Fullscreen API is blocked

  const [activeTool, setActiveTool] = useState('orbit');
  const [hiddenClasses, setHiddenClasses] = useState(() => new Set());
  const [groundOnly, setGroundOnly] = useState(false);
  const [canopyOverlay, setCanopyOverlay] = useState(false);
  const [canopyOpacity, setCanopyOpacity] = useState(0.45);
  const [minCanopyHeight, setMinCanopyHeight] = useState(1.5);

  const [clipEnabled, setClipEnabled] = useState(false);
  const [clipRatios, setClipRatios] = useState(DEFAULT_CLIP_RATIOS);
  const [showChunkInspector, setShowChunkInspector] = useState(false);

  const [measurement, setMeasurement] = useState(null);
  const [transect, setTransect] = useState(null);
  const [corridorWidth, setCorridorWidth] = useState(2);
  const [profileHoverPoint, setProfileHoverPoint] = useState(null);

  // Historic England NHLE layers state (Scheduled Monuments, Listed Buildings, World Heritage Sites)
  const [imposeMonuments, setImposeMonuments] = useState(false);
  const [showMonuments, setShowMonuments] = useState(true);
  const [showListed, setShowListed] = useState(false);
  const [showWorldHeritage, setShowWorldHeritage] = useState(false);
  const [drapeMonuments3D, setDrapeMonuments3D] = useState(true);
  const [tintMonumentPoints, setTintMonumentPoints] = useState(true);
  const [showMonumentLabels, setShowMonumentLabels] = useState(Boolean(initialShowMonumentLabels));
  const [searchScope, setSearchScope] = useState('viewport');
  const [mapViewportBBox, setMapViewportBBox] = useState(null);
  const [monumentsGeoJSON, setMonumentsGeoJSON] = useState({
    type: 'FeatureCollection',
    features: [],
  });
  const [listedGeoJSON, setListedGeoJSON] = useState({
    type: 'FeatureCollection',
    features: [],
  });
  const [whsGeoJSON, setWhsGeoJSON] = useState({
    type: 'FeatureCollection',
    features: [],
  });
  const [monumentsLoading, setMonumentsLoading] = useState(false);
  const [monumentsError, setMonumentsError] = useState(null);
  const [selectedMonument, setSelectedMonument] = useState(null);
  const [monumentFetchNonce, setMonumentFetchNonce] = useState(0);

  // Keep reactive props synchronized from Web Component attributes or React parent
  useEffect(() => {
    setTheme(initialTheme || 'dark');
  }, [initialTheme]);

  useEffect(() => {
    setColourMode(resolveColourMode(initialColourMode));
  }, [initialColourMode]);

  useEffect(() => {
    const parsed = Number(initialPointBudget);
    if (Number.isFinite(parsed) && parsed > 0) setPointBudget(parsed);
  }, [initialPointBudget]);

  useEffect(() => {
    setShowMetadata(Boolean(initialShowMetadata));
  }, [initialShowMetadata]);

  useEffect(() => {
    setShowProfile(Boolean(initialShowProfile));
  }, [initialShowProfile]);

  useEffect(() => {
    setShowMap(Boolean(initialShowMap));
  }, [initialShowMap]);

  useEffect(() => {
    setShowNationalGrid(Boolean(initialShowGrid));
  }, [initialShowGrid]);

  useEffect(() => {
    setShowGridLabels(Boolean(initialShowGridLabels));
  }, [initialShowGridLabels]);

  useEffect(() => {
    setShowMonumentLabels(Boolean(initialShowMonumentLabels));
  }, [initialShowMonumentLabels]);

  // System dark-mode listener for theme="auto"
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isDark = theme === 'dark' || (theme === 'auto' && systemDark);

  const handleLoaded = useCallback(
    (ds) => {
      onLidarLoaded?.({
        pointCount: ds.pointCount,
        tileCount: ds.tiles?.length || 1,
        bounds: ds.worldBounds,
        localBounds: ds.localBounds,
        rtcOffset: ds.rtcOffset,
        hasRGB: ds.hasRGB,
        hasClassification: ds.hasClassification,
        classCounts: ds.classCounts,
        isSynthetic: Boolean(ds.metadata?.isSynthetic),
        metadata: ds.metadata,
      });
    },
    [onLidarLoaded]
  );

  const handleError = useCallback(
    (err) => {
      onLidarError?.({ message: err.message });
    },
    [onLidarError]
  );

  const { dataset, loading, progress, error, sourceLabel, loadFiles } = useLidarLoader({
    src,
    maxPoints: Math.max(5000000, pointBudget),
    onLoaded: handleLoaded,
    onError: handleError,
  });

  const { camera, resetCamera, applyPreset, orbitBy, panBy, zoomBy, focusTarget } = useCameraState({
    bounds: dataset?.localBounds,
    onCameraChange,
  });

  // Reset camera, clip bounds, and overlays whenever a new dataset loads
  useEffect(() => {
    if (!dataset) return;
    resetCamera(dataset.localBounds);
    // Ensure standard 1km tiles (up to 3M pts) render at full 100% density without missing holes
    if (dataset.pointCount > pointBudget && dataset.pointCount <= 3000000) {
      setPointBudget(dataset.pointCount);
    }
    setClipRatios(DEFAULT_CLIP_RATIOS);
    setHiddenClasses(new Set());
    setGroundOnly(false);
    // Automatically enable translucent green canopy over relief when a paired DTM+VOM/DSM is loaded!
    if (dataset.hasPairedCanopy) {
      setCanopyOverlay(true);
      setCanopyOpacity(0.45);
      setMinCanopyHeight(1.5);
    }
    setMeasurement(null);
    setTransect(null);
    setProfileHoverPoint(null);
    setSelectedMonument(null);
    setMapViewportBBox(null);
    setMonumentsGeoJSON({ type: 'FeatureCollection', features: [] });
    setListedGeoJSON({ type: 'FeatureCollection', features: [] });
    setWhsGeoJSON({ type: 'FeatureCollection', features: [] });
    setMonumentsError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset]);

  // Geospatial CRS detection & WGS84 bounding box for MapLibre + Historic England NHLE
  const geoRef = useMemo(() => detectDatasetGeoReference(dataset), [dataset]);
  const wgs84BBox = useMemo(
    () => (dataset && geoRef.supported ? worldBoundsToWgs84BBox(dataset.worldBounds, geoRef) : null),
    [dataset, geoRef]
  );
  const nationalGrid3D = useMemo(
    () => (showNationalGrid && dataset ? buildNationalGrid3D(dataset, geoRef) : null),
    [showNationalGrid, dataset, geoRef]
  );

  // Query Historic England NHLE Scheduled Monuments, Listed Buildings & World Heritage Sites
  useEffect(() => {
    const activeOverlay = imposeMonuments || showMap;
    const needMonuments = activeOverlay && showMonuments && wgs84BBox && geoRef.supported;
    const needListed = activeOverlay && showListed && wgs84BBox && geoRef.supported;
    const needWhs = activeOverlay && showWorldHeritage && wgs84BBox && geoRef.supported;
    if (!needMonuments && !needListed && !needWhs) return;

    const controller = new AbortController();
    setMonumentsLoading(true);
    setMonumentsError(null);

    const activeBBox =
      showMap && searchScope === 'viewport' && mapViewportBBox ? mapViewportBBox : wgs84BBox;
    const bufferDeg =
      searchScope === 'tile-5km' ? 0.05 : searchScope === 'tile-1km' ? 0.015 : 0.004;

    const tasks = [];
    if (needMonuments) {
      tasks.push(
        fetchHistoricEnglandScheduledMonuments(activeBBox, {
          bufferDeg,
          signal: controller.signal,
        }).then((geojson) => {
          if (!controller.signal.aborted) setMonumentsGeoJSON(geojson);
        })
      );
    }
    if (needListed) {
      tasks.push(
        fetchHistoricEnglandListedBuildings(activeBBox, {
          bufferDeg: Math.min(bufferDeg, 0.015),
          signal: controller.signal,
        }).then((geojson) => {
          if (!controller.signal.aborted) setListedGeoJSON(geojson);
        })
      );
    }
    if (needWhs) {
      tasks.push(
        fetchHistoricEnglandWorldHeritageSites(activeBBox, {
          bufferDeg,
          signal: controller.signal,
        }).then((geojson) => {
          if (!controller.signal.aborted) setWhsGeoJSON(geojson);
        })
      );
    }

    Promise.all(tasks)
      .then(() => {
        if (!controller.signal.aborted) setMonumentsLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setMonumentsError(err.message || 'Failed to query Historic England FeatureServer.');
        setMonumentsLoading(false);
      });

    return () => controller.abort();
  }, [
    imposeMonuments,
    showMap,
    showMonuments,
    showListed,
    showWorldHeritage,
    searchScope,
    mapViewportBBox,
    wgs84BBox,
    geoRef.supported,
    monumentFetchNonce,
  ]);

  // Project Scheduled Monument polygons into 3D local terrain coordinates for WebGL 3D draping
  const monumentOverlays = useMemo(() => {
    const active = (imposeMonuments || (showMap && drapeMonuments3D)) && showMonuments;
    if (!active || !dataset || !geoRef.supported) return [];
    return projectMonumentsToLocal3D(monumentsGeoJSON, dataset, geoRef, {
      designation: 'scheduled-monument',
      curtainHeightScale: 1.0,
    });
  }, [imposeMonuments, showMap, showMonuments, drapeMonuments3D, monumentsGeoJSON, dataset, geoRef]);

  // Project World Heritage Site polygons into 3D local terrain coordinates
  const whsOverlays = useMemo(() => {
    const active = (imposeMonuments || (showMap && drapeMonuments3D)) && showWorldHeritage;
    if (!active || !dataset || !geoRef.supported) return [];
    return projectMonumentsToLocal3D(whsGeoJSON, dataset, geoRef, {
      designation: 'world-heritage',
      curtainHeightScale: 1.45,
    });
  }, [imposeMonuments, showMap, showWorldHeritage, drapeMonuments3D, whsGeoJSON, dataset, geoRef]);

  // Project Listed Building points into 3D terrain beacon pins
  const listedBuildingPins = useMemo(() => {
    const active = (imposeMonuments || (showMap && drapeMonuments3D)) && showListed;
    if (!active || !dataset || !geoRef.supported) return [];
    return projectListedBuildingsToLocal3D(listedGeoJSON, dataset, geoRef);
  }, [imposeMonuments, showMap, showListed, drapeMonuments3D, listedGeoJSON, dataset, geoRef]);

  // Focus 3D camera onto any selected heritage GeoJSON feature (Point, Polygon, or MultiPolygon)
  const handleFocusHeritageFeature = useCallback(
    (feat) => {
      if (!feat?.geometry || !dataset || !geoRef?.supported) return;
      const geom = feat.geometry;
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
      const worldXY = lngLatToWorldPoint(cLng, cLat, geoRef);
      if (worldXY) {
        focusTarget([
          worldXY[0] - dataset.rtcOffset[0],
          worldXY[1] - dataset.rtcOffset[1],
          dataset.localBounds.center[2],
        ]);
      }
    },
    [dataset, geoRef, focusTarget]
  );

  // Compute per-point LAZ mask so points inside Scheduled Monuments are tinted on the GPU
  const monumentPointMask = useMemo(() => {
    if (!tintMonumentPoints || monumentOverlays.length === 0 || !dataset) return null;
    return computeMonumentPointMask(monumentOverlays, dataset);
  }, [tintMonumentPoints, monumentOverlays, dataset]);

  // Compute active 3D clip bounds in local coordinates
  const clipBounds = useMemo(() => {
    if (!clipEnabled || !dataset) return null;
    const { min, size } = dataset.localBounds;
    return {
      min: [
        min[0] + clipRatios.min[0] * size[0],
        min[1] + clipRatios.min[1] * size[1],
        min[2] + clipRatios.min[2] * size[2],
      ],
      max: [
        min[0] + clipRatios.max[0] * size[0],
        min[1] + clipRatios.max[1] * size[1],
        min[2] + clipRatios.max[2] * size[2],
      ],
    };
  }, [clipEnabled, clipRatios, dataset]);

  const emitFilterEvent = useCallback(
    (nextMode, nextHidden, nextGroundOnly, nextRamp = elevationRamp) => {
      onFilterChange?.({
        colourMode: nextMode,
        elevationRamp: nextRamp,
        groundOnly: nextGroundOnly,
        hiddenClasses: Array.from(nextHidden),
      });
    },
    [elevationRamp, onFilterChange]
  );

  const handleColourModeChange = useCallback(
    (nextMode) => {
      const resolved = resolveColourMode(nextMode);
      setColourMode(resolved);
      emitFilterEvent(resolved, hiddenClasses, groundOnly);
    },
    [hiddenClasses, groundOnly, emitFilterEvent]
  );

  const handleElevationRampChange = useCallback(
    (nextRamp) => {
      setElevationRamp(nextRamp);
      emitFilterEvent(colourMode, hiddenClasses, groundOnly, nextRamp);
    },
    [colourMode, hiddenClasses, groundOnly, emitFilterEvent]
  );

  const handleToggleClass = useCallback(
    (code) => {
      setHiddenClasses((prev) => {
        const next = new Set(prev);
        if (next.has(code)) next.delete(code);
        else next.add(code);
        setGroundOnly(false);
        emitFilterEvent(colourMode, next, false);
        return next;
      });
    },
    [colourMode, emitFilterEvent]
  );

  const handleToggleGroundOnly = useCallback(() => {
    if (!dataset) return;
    setGroundOnly((prev) => {
      const nextGround = !prev;
      const nextHidden = new Set();
      if (nextGround) {
        const codes = Object.keys(dataset.classCounts || {}).map(Number);
        for (const c of codes) {
          if (c !== 2) nextHidden.add(c);
        }
      }
      setHiddenClasses(nextHidden);
      emitFilterEvent(colourMode, nextHidden, nextGround);
      return nextGround;
    });
  }, [dataset, colourMode, emitFilterEvent]);

  const handleShowAllClasses = useCallback(() => {
    const empty = new Set();
    setHiddenClasses(empty);
    setGroundOnly(false);
    emitFilterEvent(colourMode, empty, false);
  }, [colourMode, emitFilterEvent]);

  const handleClipRatioChange = useCallback((boundKey, axisIdx, value) => {
    setClipRatios((prev) => {
      const nextArr = [...prev[boundKey]];
      nextArr[axisIdx] = value;
      return { ...prev, [boundKey]: nextArr };
    });
  }, []);

  const handleReset = useCallback(() => {
    if (dataset) resetCamera(dataset.localBounds);
    setClipRatios(DEFAULT_CLIP_RATIOS);
    setClipEnabled(false);
    setMeasurement(null);
  }, [dataset, resetCamera]);

  // Point-to-point 3D measurement picking
  const handleMeasurePoint = useCallback((picked) => {
    setMeasurement((prev) => {
      if (!prev || (prev.a && prev.b)) {
        return { a: picked, b: null };
      }
      const dx = picked.local[0] - prev.a.local[0];
      const dy = picked.local[1] - prev.a.local[1];
      const dz = picked.local[2] - prev.a.local[2];
      const distance2D = Math.hypot(dx, dy);
      const distance3D = Math.hypot(dx, dy, dz);
      const slopeDeg = Math.atan2(Math.abs(dz), Math.max(1e-5, distance2D)) * (180 / Math.PI);
      return { a: prev.a, b: picked, distance2D, distance3D, deltaZ: dz, slopeDeg };
    });
  }, []);

  // Elevation profile transect picking
  const handleTransectPoint = useCallback((picked) => {
    setTransect((prev) => {
      if (!prev || (prev.a && prev.b)) {
        return { a: picked, b: null };
      }
      setShowProfile(true);
      setActiveTool('orbit');
      return { a: prev.a, b: picked };
    });
  }, []);

  const handleLoadQuickTransect = useCallback(() => {
    if (!dataset) return;
    const { min, max, center } = dataset.localBounds;
    const isSynth = Boolean(dataset.metadata?.isSynthetic);
    const localA = isSynth
      ? [-46, -34, center[2]]
      : [min[0] + (max[0] - min[0]) * 0.15, center[1], center[2]];
    const localB = isSynth
      ? [54, 42, center[2]]
      : [max[0] - (max[0] - min[0]) * 0.15, center[1], center[2]];
    setTransect({
      a: { local: localA },
      b: { local: localB },
    });
  }, [dataset]);

  useEffect(() => {
    if (showProfile && dataset && !transect) {
      handleLoadQuickTransect();
    }
  }, [showProfile, dataset, transect, handleLoadQuickTransect]);

  const profileData = useMemo(() => {
    if (!dataset || !transect?.a || !transect?.b) return null;
    return sampleElevationProfile(
      dataset,
      transect.a.local,
      transect.b.local,
      corridorWidth,
      hiddenClasses
    );
  }, [dataset, transect, corridorWidth, hiddenClasses]);

  useEffect(() => {
    if (!profileData) return;
    onProfileChange?.({
      distance: Number(profileData.distance.toFixed(2)),
      minElevation: Number(profileData.minElevation.toFixed(2)),
      maxElevation: Number(profileData.maxElevation.toFixed(2)),
      reliefDelta: Number(profileData.reliefDelta.toFixed(2)),
      sampleCount: profileData.sampleCount,
      corridorWidth: profileData.corridorWidth,
    });
  }, [profileData, onProfileChange]);

  const handleSnapshot = useCallback(() => {
    const dataUrl = canvasRef.current?.captureSnapshot();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(dataset?.metadata?.fileName || 'lidar-view').replace(/\.[^.]+$/, '')}-snapshot.png`;
    a.click();
  }, [dataset]);

  const getActiveFullscreenElement = useCallback(() => {
    const rootNode = rootRef.current?.getRootNode?.();
    if (rootNode && 'fullscreenElement' in rootNode && rootNode.fullscreenElement) {
      return rootNode.fullscreenElement;
    }
    return document.fullscreenElement || null;
  }, []);

  const toggleTargetFullscreen = useCallback(
    async (targetEl, paneKey) => {
      if (!targetEl) return;
      const activeEl = getActiveFullscreenElement();

      // If this pane is currently in CSS-fallback fullscreen, exit it
      if (cssFullscreenPane === paneKey) {
        setCssFullscreenPane(null);
        return;
      }

      // If this exact element is already native fullscreen, exit fullscreen
      if (activeEl === targetEl) {
        try {
          await document.exitFullscreen?.();
        } catch {
          // ignore
        }
        return;
      }

      // If another element is currently native fullscreen, exit it first before switching
      if (document.fullscreenElement && activeEl !== targetEl) {
        try {
          await document.exitFullscreen?.();
        } catch {
          // ignore
        }
      }

      setCssFullscreenPane(null);
      if (typeof targetEl.requestFullscreen === 'function') {
        try {
          await targetEl.requestFullscreen();
          return;
        } catch {
          // Fall back to full-viewport CSS overlay (e.g., inside restricted iframes)
        }
      }
      setCssFullscreenPane(paneKey);
    },
    [cssFullscreenPane, getActiveFullscreenElement]
  );

  const handleToggleFullscreen = useCallback(() => {
    toggleTargetFullscreen(rootRef.current, 'viewer');
  }, [toggleTargetFullscreen]);

  const handleToggleLidarFullscreen = useCallback(() => {
    toggleTargetFullscreen(lidarPaneRef.current, 'lidar');
  }, [toggleTargetFullscreen]);

  const handleToggleMapFullscreen = useCallback(() => {
    toggleTargetFullscreen(mapPaneRef.current, 'map');
  }, [toggleTargetFullscreen]);

  useEffect(() => {
    const syncFsState = () => {
      const activeEl = getActiveFullscreenElement();
      setIsFullscreen(
        Boolean((activeEl && activeEl === rootRef.current) || cssFullscreenPane === 'viewer')
      );
      setIsLidarFullscreen(
        Boolean((activeEl && activeEl === lidarPaneRef.current) || cssFullscreenPane === 'lidar')
      );
      setIsMapFullscreen(
        Boolean((activeEl && activeEl === mapPaneRef.current) || cssFullscreenPane === 'map')
      );
    };

    syncFsState();
    const rootNode = rootRef.current?.getRootNode?.();
    document.addEventListener('fullscreenchange', syncFsState);
    if (rootNode && rootNode !== document) {
      rootNode.addEventListener('fullscreenchange', syncFsState);
    }
    return () => {
      document.removeEventListener('fullscreenchange', syncFsState);
      if (rootNode && rootNode !== document) {
        rootNode.removeEventListener('fullscreenchange', syncFsState);
      }
    };
  }, [cssFullscreenPane, getActiveFullscreenElement]);

  // Keyboard shortcuts (scoped to viewer container; disabled while tiles are loading)
  const handleKeyDown = useCallback(
    (e) => {
      if (loading) return;
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;

      const key = e.key.toLowerCase();
      if (key === 'arrowup' || key === 'w') {
        e.preventDefault();
        panBy(0, 28);
      } else if (key === 'arrowdown' || key === 's') {
        e.preventDefault();
        panBy(0, -28);
      } else if (key === 'arrowleft' || key === 'a') {
        e.preventDefault();
        panBy(-28, 0);
      } else if (key === 'arrowright' || key === 'd') {
        e.preventDefault();
        panBy(28, 0);
      } else if (key >= '1' && key <= '5') {
        const mode = COLOUR_MODES[Number(key) - 1];
        if (mode) handleColourModeChange(mode.id);
      } else if (key === 'g') {
        e.preventDefault();
        handleToggleGroundOnly();
      } else if (key === 'p') {
        e.preventDefault();
        setShowProfile((v) => !v);
      } else if (key === 'b') {
        e.preventDefault();
        setShowMap((v) => !v);
      } else if (key === 'h') {
        e.preventDefault();
        setImposeMonuments((v) => !v);
      } else if (key === 'n') {
        e.preventDefault();
        setShowNationalGrid((v) => !v);
      } else if (key === 'm') {
        e.preventDefault();
        setShowMetadata((v) => !v);
      } else if (key === 'r') {
        e.preventDefault();
        handleReset();
      } else if (key === 'escape') {
        setActiveTool('orbit');
        if (cssFullscreenPane) setCssFullscreenPane(null);
      }
    },
    [loading, panBy, handleColourModeChange, handleToggleGroundOnly, handleReset, cssFullscreenPane]
  );

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      role="region"
      aria-label="MicroPasts LiDAR Point Cloud Viewer"
      aria-busy={loading}
      className={`${isDark ? 'dark' : ''} relative flex h-full w-full flex-col overflow-hidden rounded-lg border border-slate-300 bg-slate-200 text-slate-900 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 ${className}`}
    >
      {/* Multi-file Open input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".las,.laz,.tif,.tiff,.xml,.gml,.tfw,.tifw,.wld,.ply,.xyz,.txt,.pts,.csv,.asc,.json"
        onChange={(e) => {
          if (e.target.files?.length) loadFiles(e.target.files, { append: false });
          e.target.value = '';
        }}
        className="hidden"
        aria-hidden="true"
      />

      {/* Multi-file Append (+ Tiles) input */}
      <input
        ref={appendInputRef}
        type="file"
        multiple
        accept=".las,.laz,.tif,.tiff,.xml,.gml,.tfw,.tifw,.wld,.ply,.xyz,.txt,.pts,.csv,.asc"
        onChange={(e) => {
          if (e.target.files?.length) loadFiles(e.target.files, { append: true });
          e.target.value = '';
        }}
        className="hidden"
        aria-hidden="true"
      />

      <Toolbar
        sourceLabel={sourceLabel}
        colourMode={colourMode}
        onColourModeChange={handleColourModeChange}
        pointSize={pointSize}
        onPointSizeChange={setPointSize}
        activeTool={activeTool}
        onToolChange={setActiveTool}
        groundOnly={groundOnly}
        onToggleGroundOnly={handleToggleGroundOnly}
        clipEnabled={clipEnabled}
        onToggleClip={() => {
          setClipEnabled((v) => !v);
          setShowLayers(true);
        }}
        showChunkInspector={showChunkInspector}
        onToggleChunkInspector={() => setShowChunkInspector((v) => !v)}
        tileCount={dataset?.tiles?.length || 1}
        showLayers={showLayers}
        onToggleLayers={() => setShowLayers((v) => !v)}
        showProfile={showProfile}
        onToggleProfile={() => setShowProfile((v) => !v)}
        showMap={showMap}
        onToggleMap={() => setShowMap((v) => !v)}
        showNationalGrid={showNationalGrid}
        onToggleNationalGrid={() => setShowNationalGrid((v) => !v)}
        showGridLabels={showGridLabels}
        onToggleGridLabels={() => setShowGridLabels((v) => !v)}
        imposeMonuments={imposeMonuments}
        onToggleImposeMonuments={() => setImposeMonuments((v) => !v)}
        showMonuments={showMonuments}
        onToggleShowMonuments={setShowMonuments}
        showListed={showListed}
        onToggleShowListed={setShowListed}
        showWorldHeritage={showWorldHeritage}
        onToggleShowWorldHeritage={setShowWorldHeritage}
        showMonumentLabels={showMonumentLabels}
        onToggleMonumentLabels={() => setShowMonumentLabels((v) => !v)}
        monumentsLoading={monumentsLoading}
        drapedSmCount={monumentOverlays.length}
        drapedListedCount={listedBuildingPins.length}
        drapedWhsCount={whsOverlays.length}
        drapedMonumentCount={monumentOverlays.length + whsOverlays.length + listedBuildingPins.length}
        monumentCount={
          (showMonuments ? monumentsGeoJSON?.features?.length || 0 : 0) +
          (showListed ? listedGeoJSON?.features?.length || 0 : 0) +
          (showWorldHeritage ? whsGeoJSON?.features?.length || 0 : 0)
        }
        showMetadata={showMetadata}
        onToggleMetadata={() => setShowMetadata((v) => !v)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        onApplyPreset={(presetId) => applyPreset(presetId, dataset?.localBounds)}
        onReset={handleReset}
        onSnapshot={handleSnapshot}
        onOpenFilePicker={() => fileInputRef.current?.click()}
        onAddTilesPicker={() => appendInputRef.current?.click()}
        theme={theme}
        onThemeChange={setTheme}
      />

      {/* Main Workspace: Left Layers + Center WebGL Canvas (+ Bottom Profile) + Right MapLibre & Metadata */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {showLayers && (
          <LayerPanel
            dataset={dataset}
            colourMode={colourMode}
            onColourModeChange={handleColourModeChange}
            elevationRamp={elevationRamp}
            onElevationRampChange={handleElevationRampChange}
            pointBudget={pointBudget}
            onPointBudgetChange={setPointBudget}
            pointSize={pointSize}
            onPointSizeChange={setPointSize}
            intensityGamma={intensityGamma}
            onIntensityGammaChange={setIntensityGamma}
            zScale={zScale}
            onZScaleChange={setZScale}
            smoothSurface={smoothSurface}
            onToggleSmoothSurface={setSmoothSurface}
            showContours={showContours}
            onToggleShowContours={setShowContours}
            contourInterval={contourInterval}
            onContourIntervalChange={setContourInterval}
            sunAzimuth={sunAzimuth}
            onSunAzimuthChange={setSunAzimuth}
            sunElevation={sunElevation}
            onSunElevationChange={setSunElevation}
            hiddenClasses={hiddenClasses}
            groundOnly={groundOnly}
            canopyOverlay={canopyOverlay}
            onToggleCanopyOverlay={() => {
              setCanopyOverlay((v) => {
                const next = !v;
                // Ensure vegetation classes are unhidden when turning translucent canopy ON
                if (next && groundOnly) {
                  setGroundOnly(false);
                  setHiddenClasses(new Set());
                }
                return next;
              });
            }}
            canopyOpacity={canopyOpacity}
            onCanopyOpacityChange={setCanopyOpacity}
            minCanopyHeight={minCanopyHeight}
            onMinCanopyHeightChange={setMinCanopyHeight}
            onToggleClass={handleToggleClass}
            onToggleGroundOnly={handleToggleGroundOnly}
            onShowAllClasses={handleShowAllClasses}
            clipEnabled={clipEnabled}
            clipRatios={clipRatios}
            onClipRatioChange={handleClipRatioChange}
            onResetClip={() => setClipRatios(DEFAULT_CLIP_RATIOS)}
            onClose={() => setShowLayers(false)}
          />
        )}

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <div
            ref={lidarPaneRef}
            className={`${isDark ? 'dark' : ''} relative min-h-0 flex-1 bg-slate-300 dark:bg-slate-950 ${
              cssFullscreenPane === 'lidar' ? 'fixed inset-0 z-50 h-screen w-screen' : ''
            }`}
          >
            <PointCloudCanvas
              ref={canvasRef}
              dataset={dataset}
              camera={camera}
              colourMode={colourMode}
              elevationRamp={elevationRamp}
              pointBudget={pointBudget}
              pointSize={pointSize}
              intensityGamma={intensityGamma}
              zScale={zScale}
              smoothSurface={smoothSurface}
              showContours={showContours}
              contourInterval={contourInterval}
              sunAzimuth={sunAzimuth}
              sunElevation={sunElevation}
              hiddenClasses={hiddenClasses}
              clipBounds={clipBounds}
              activeTool={activeTool}
              measurement={measurement}
              transect={transect}
              profileHoverPoint={profileHoverPoint}
              monumentOverlays={monumentOverlays}
              whsOverlays={whsOverlays}
              listedBuildingPins={listedBuildingPins}
              monumentPointMask={monumentPointMask}
              tintMonumentPoints={tintMonumentPoints}
              showMonumentLabels={showMonumentLabels}
              selectedMonument={selectedMonument}
              selectedMonumentId={selectedMonument?.properties?.listEntry || null}
              canopyOverlay={canopyOverlay}
              canopyOpacity={canopyOpacity}
              minCanopyHeight={minCanopyHeight}
              showNationalGrid={showNationalGrid}
              showGridLabels={showGridLabels}
              nationalGrid3D={nationalGrid3D}
              showChunkInspector={showChunkInspector}
              isDark={isDark}
              isLidarFullscreen={isLidarFullscreen}
              onToggleLidarFullscreen={handleToggleLidarFullscreen}
              onOrbit={orbitBy}
              onPan={panBy}
              onZoom={zoomBy}
              onMeasurePoint={handleMeasurePoint}
              onTransectPoint={handleTransectPoint}
              onSelectHeritageFeature={setSelectedMonument}
              onFocusHeritagePoint={handleFocusHeritageFeature}
              onFocusLocalPoint={focusTarget}
              onDropFiles={(files) => loadFiles(files, { append: false })}
            />

            {/* Interactive NHLE 3D Bar shown inside canvas ONLY in single-pane LiDAR Full Screen */}
            {imposeMonuments && isLidarFullscreen && !loading && (
              <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-260px)] flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-300 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-800 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                  NHLE 3D
                </span>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showMonuments}
                    onChange={(e) => setShowMonuments(e.target.checked)}
                    className="rounded border-slate-400 accent-red-600 dark:border-slate-600"
                  />
                  <span className="text-red-800 dark:text-red-300">
                    Monuments ({monumentsLoading && showMonuments ? '…' : monumentOverlays.length})
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showListed}
                    onChange={(e) => setShowListed(e.target.checked)}
                    className="rounded border-slate-400 accent-amber-600 dark:border-slate-600"
                  />
                  <span className="text-amber-800 dark:text-amber-300">
                    Listed ({monumentsLoading && showListed ? '…' : listedBuildingPins.length})
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showWorldHeritage}
                    onChange={(e) => setShowWorldHeritage(e.target.checked)}
                    className="rounded border-slate-400 accent-purple-600 dark:border-slate-600"
                  />
                  <span className="text-purple-800 dark:text-purple-300">
                    World Heritage ({monumentsLoading && showWorldHeritage ? '…' : whsOverlays.length})
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showMonumentLabels}
                    onChange={() => setShowMonumentLabels((v) => !v)}
                    className="rounded border-slate-400 accent-red-600 dark:border-slate-600"
                  />
                  <span className="text-slate-700 dark:text-slate-200">3D Labels</span>
                </label>
              </div>
            )}

            {/* Error Banner */}
            {error && !loading && (
              <div
                role="alert"
                className="absolute left-3 right-3 top-14 z-20 flex items-start gap-2.5 rounded-lg border border-rose-500/50 bg-rose-950/90 px-3.5 py-2.5 text-xs text-rose-100 shadow-lg backdrop-blur"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                <p className="leading-relaxed">{error}</p>
              </div>
            )}
          </div>

          {showProfile && (
            <ProfileDrawer
              profile={profileData}
              corridorWidth={corridorWidth}
              onCorridorWidthChange={setCorridorWidth}
              isDrawingTransect={activeTool === 'profile'}
              onStartDrawTransect={() => {
                setTransect(null);
                setActiveTool('profile');
              }}
              onClearTransect={() => {
                setTransect(null);
                setProfileHoverPoint(null);
              }}
              onLoadQuickTransect={handleLoadQuickTransect}
              onHoverPointChange={setProfileHoverPoint}
              onClose={() => setShowProfile(false)}
            />
          )}
        </div>

        {showMap && (
          <MapPanel
            panelRef={mapPaneRef}
            isFullscreen={isMapFullscreen}
            isCssFullscreen={cssFullscreenPane === 'map'}
            onToggleFullscreen={handleToggleMapFullscreen}
            dataset={dataset}
            geoRef={geoRef}
            wgs84BBox={wgs84BBox}
            camera={camera}
            isDark={isDark}
            monumentsGeoJSON={monumentsGeoJSON}
            listedGeoJSON={listedGeoJSON}
            whsGeoJSON={whsGeoJSON}
            monumentsLoading={monumentsLoading}
            monumentsError={monumentsError}
            showMonuments={showMonuments}
            showListed={showListed}
            showWorldHeritage={showWorldHeritage}
            showNationalGrid={showNationalGrid}
            showGridLabels={showGridLabels}
            drapeMonuments3D={drapeMonuments3D}
            tintMonumentPoints={tintMonumentPoints}
            showMonumentLabels={showMonumentLabels}
            searchScope={searchScope}
            selectedMonument={selectedMonument}
            onToggleShowMonuments={setShowMonuments}
            onToggleShowListed={setShowListed}
            onToggleShowWorldHeritage={setShowWorldHeritage}
            onToggleNationalGrid={setShowNationalGrid}
            onToggleGridLabels={setShowGridLabels}
            onToggleDrape3D={setDrapeMonuments3D}
            onToggleTintPoints={setTintMonumentPoints}
            onToggleMonumentLabels={setShowMonumentLabels}
            onSearchScopeChange={setSearchScope}
            onViewportBoundsChange={setMapViewportBBox}
            onRefreshMonuments={() => setMonumentFetchNonce((n) => n + 1)}
            onSelectMonument={setSelectedMonument}
            onFocusLocalPoint={focusTarget}
            onClose={() => {
              if (isMapFullscreen) handleToggleMapFullscreen();
              setShowMap(false);
            }}
          />
        )}

        {showMetadata && (
          <MetadataPanel dataset={dataset} onClose={() => setShowMetadata(false)} />
        )}
      </div>

      {/* Full-Viewer Blocking Loading Modal (covers toolbar, layers, canvas, map, and metadata until tiles finish) */}
      {loading && (
        <div
          role="dialog"
          aria-modal="true"
          aria-live="polite"
          aria-label="Loading LiDAR data"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="absolute inset-0 z-[60] flex cursor-wait items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm dark:bg-slate-950/80"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-300 bg-white p-5 text-center shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <Loader2
              className="mx-auto mb-3 h-8 w-8 animate-spin text-[#4338ca] dark:text-[#a5b4fc]"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Loading LiDAR Data…
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {progress.stage || 'Decoding tiles…'}
            </p>
            <div className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[#4338ca] transition-all duration-200 dark:bg-[#818cf8]"
                style={{ width: `${Math.max(8, Math.min(100, progress.percent || 12))}%` }}
              />
            </div>
            <p className="mt-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {progress.percent > 0 ? `${Math.round(progress.percent)}% · ` : ''}
              Processing 100% client-side — controls unlock when ready
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
