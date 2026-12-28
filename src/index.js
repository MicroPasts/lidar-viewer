export { LidarViewer } from './components/LidarViewer';
export { PointCloudCanvas } from './components/PointCloudCanvas';
export { ProfileDrawer } from './components/ProfileDrawer';
export { LayerPanel } from './components/LayerPanel';
export { Toolbar } from './components/Toolbar';
export { MetadataPanel } from './components/MetadataPanel';
export { MapPanel } from './components/MapPanel';
export { ThemeToggle } from './components/ThemeToggle';

export { useLidarLoader } from './hooks/useLidarLoader';
export {
  useCameraState,
  CAMERA_PRESETS,
  createDefaultCamera,
  computeCameraMatrices,
  extractFrustumPlanes,
  isSphereInFrustum,
  projectPoint,
  pickPointOnCloud,
} from './hooks/useCameraState';

export {
  parseLasHeader,
  parseLasBuffer,
  fetchCopcMetadataViaRange,
  parseEptFromUrl,
  parsePlyBuffer,
  parseXyzText,
  estimatePointNormals,
  buildSpatialChunks,
  sampleElevationProfile,
  mergePointCloudDatasets,
  registerLazDecoder,
} from './utils/parsers';

export { getLazPerf, decompressLazPoints } from './utils/lazDecoder';

export {
  parseGeoTiffBuffer,
  readGeoTiffRaster,
  buildPairedDtmCanopyDataset,
  detectRasterRole,
  parseXmlDocument,
  parseWorldFile,
} from './utils/rasterXmlParsers';

export {
  osgbToLngLat,
  lngLatToOsgb,
  mercatorToLngLat,
  lngLatToMercator,
  detectDatasetGeoReference,
  worldPointToLngLat,
  lngLatToWorldPoint,
  worldBoundsToWgs84BBox,
  buildTileFootprintsGeoJSON,
  formatOsGridRef,
  buildNationalGrid3D,
  buildNationalGridGeoJSON,
} from './utils/geoTransform';

export {
  HE_SCHEDULED_MONUMENTS_URL,
  HE_LISTED_BUILDINGS_URL,
  HE_WORLD_HERITAGE_URL,
  fetchHistoricEnglandScheduledMonuments,
  fetchHistoricEnglandListedBuildings,
  fetchHistoricEnglandWorldHeritageSites,
  normalizeMonumentProperties,
  projectMonumentsToLocal3D,
  projectListedBuildingsToLocal3D,
  findHeritageOverlayAtLocalXY,
  computeMonumentPointMask,
} from './utils/historicEngland';

export {
  COLOUR_MODES,
  ELEVATION_RAMPS,
  resolveColourMode,
  resolveElevationRamp,
  sampleRampRGB,
  buildRampTextureData,
  getRampCssGradient,
} from './utils/colourRamps';

export {
  ASPRS_CLASSES,
  ASPRS_CLASS_MAP,
  GROUND_CLASS_CODES,
  VEGETATION_CLASS_CODES,
  getClassificationInfo,
  buildClassificationPaletteTexture,
  buildClassificationMaskArray,
} from './utils/classifications';

export {
  generateProceduralLidarSample,
  evaluateChalkDownlandHeight,
} from './utils/proceduralSample';

export {
  MicroPastsLidarViewerElement,
  registerLidarViewer,
} from './web-component';
