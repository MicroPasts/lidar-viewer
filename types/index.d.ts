import type * as React from 'react';

export type ViewerTheme = 'light' | 'dark' | 'auto';
export type ColourMode = 'elevation' | 'intensity' | 'classification' | 'rgb' | 'hillshade';
export type ElevationRampId = 'hypsometric' | 'lrm' | 'viridis' | 'svf' | 'hillshade-warm';

export interface SpatialBounds {
  min: [number, number, number];
  max: [number, number, number];
  center?: [number, number, number];
  size?: [number, number, number];
  radius?: number;
}

export interface SpatialChunk {
  id: string;
  offset: number;
  count: number;
  bounds: SpatialBounds;
}

export interface LidarMetadata {
  title?: string;
  fileName?: string;
  fileSize?: number;
  format?: string;
  version?: string;
  crs?: string;
  epsg?: string | null;
  pointFormat?: string;
  pointDensity?: string;
  sensor?: string;
  captureDate?: string | null;
  herRef?: string;
  nhleRef?: string;
  accessionId?: string;
  licence?: string;
  description?: string | null;
  surveyNotes?: string | null;
  sourcePointCount?: number;
  isSynthetic?: boolean;
}

export interface PointCloudDataset {
  positions: Float32Array;
  normals: Float32Array;
  colors: Uint8Array;
  intensities: Float32Array;
  classifications: Uint8Array;
  returns: Uint8Array;
  pointCount: number;
  rtcOffset: [number, number, number];
  localBounds: Required<SpatialBounds>;
  worldBounds: { min: [number, number, number]; max: [number, number, number] };
  hasRGB: boolean;
  hasIntensity: boolean;
  hasClassification: boolean;
  hasNormals: boolean;
  classCounts: Record<number, number>;
  returnCounts: Record<number, number>;
  chunks: SpatialChunk[];
  metadata: LidarMetadata;
}

export interface LidarLoadedDetail {
  pointCount: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  localBounds: Required<SpatialBounds>;
  rtcOffset: [number, number, number];
  hasRGB: boolean;
  hasClassification: boolean;
  classCounts: Record<number, number>;
  isSynthetic: boolean;
  metadata: LidarMetadata;
}

export interface CameraChangeDetail {
  target: [number, number, number];
  eye: [number, number, number];
  yawDeg: number;
  pitchDeg: number;
  distance: number;
  fov: number;
}

export interface FilterChangeDetail {
  colourMode: ColourMode;
  elevationRamp: ElevationRampId;
  groundOnly: boolean;
  hiddenClasses: number[];
}

export interface ProfileChangeDetail {
  distance: number;
  minElevation: number;
  maxElevation: number;
  reliefDelta: number;
  sampleCount: number;
  corridorWidth: number;
}

export interface LidarErrorDetail {
  message: string;
}

export interface LidarViewerProps {
  src?: string;
  theme?: ViewerTheme;
  colourMode?: ColourMode;
  pointBudget?: number;
  showMetadata?: boolean;
  showProfile?: boolean;
  showMap?: boolean;
  showGrid?: boolean;
  showGridLabels?: boolean;
  className?: string;
  onLidarLoaded?: (detail: LidarLoadedDetail) => void;
  onCameraChange?: (detail: CameraChangeDetail) => void;
  onFilterChange?: (detail: FilterChangeDetail) => void;
  onProfileChange?: (detail: ProfileChangeDetail) => void;
  onLidarError?: (detail: LidarErrorDetail) => void;
}

export const LidarViewer: React.FC<LidarViewerProps>;
export const PointCloudCanvas: React.FC<Record<string, unknown>>;
export const ProfileDrawer: React.FC<Record<string, unknown>>;
export const LayerPanel: React.FC<Record<string, unknown>>;
export const Toolbar: React.FC<Record<string, unknown>>;
export const MetadataPanel: React.FC<Record<string, unknown>>;
export const MapPanel: React.FC<Record<string, unknown>>;
export const ThemeToggle: React.FC<{ theme?: ViewerTheme; onChange?: (theme: ViewerTheme) => void }>;

export function useLidarLoader(options?: {
  src?: string;
  maxPoints?: number;
  onLoaded?: (dataset: PointCloudDataset) => void;
  onError?: (err: Error) => void;
}): {
  dataset: PointCloudDataset | null;
  loading: boolean;
  progress: { stage: string; percent: number };
  error: string | null;
  sourceLabel: string;
  loadFiles: (files: FileList | File[]) => Promise<void>;
  loadUrl: (url: string) => Promise<void>;
  loadSynthetic: (variant?: string) => void;
};

export function generateProceduralLidarSample(variant?: string): PointCloudDataset;
export function evaluateChalkDownlandHeight(x: number, y: number): number;

export function parseLasHeader(arrayBuffer: ArrayBuffer): Record<string, unknown>;
export function parseLasBuffer(
  arrayBuffer: ArrayBuffer,
  options?: { fileName?: string; maxPoints?: number }
): Promise<PointCloudDataset>;
export function fetchCopcMetadataViaRange(
  url: string,
  fetchImpl?: typeof fetch
): Promise<{ header: Record<string, unknown>; hierarchyEntries: Array<Record<string, unknown>> }>;
export function parseEptFromUrl(
  eptJsonUrl: string,
  options?: { fetchImpl?: typeof fetch; maxPoints?: number }
): Promise<PointCloudDataset>;
export function parsePlyBuffer(
  arrayBuffer: ArrayBuffer,
  options?: { fileName?: string; maxPoints?: number }
): PointCloudDataset;
export function parseXyzText(
  text: string,
  options?: { fileName?: string; maxPoints?: number }
): PointCloudDataset;
export function parseGeoTiffBuffer(
  arrayBuffer: ArrayBuffer,
  options?: {
    fileName?: string;
    maxPoints?: number;
    worldFile?: Record<string, number> | null;
    sidecarMetadata?: Record<string, unknown> | null;
  }
): Promise<PointCloudDataset>;
export function parseXmlDocument(
  xmlText: string,
  options?: { fileName?: string; maxPoints?: number }
): { kind: 'dataset'; dataset: PointCloudDataset } | { kind: 'metadata'; metadata: Record<string, unknown> };
export function parseWorldFile(text: string): {
  pixelSizeX: number;
  rotY: number;
  rotX: number;
  pixelSizeY: number;
  originX: number;
  originY: number;
} | null;
export function sampleElevationProfile(
  dataset: PointCloudDataset,
  pointA: [number, number, number],
  pointB: [number, number, number],
  corridorWidth?: number,
  hiddenClasses?: Set<number>
): Record<string, unknown> | null;
export function registerLazDecoder(
  decoderFn: ((buffer: ArrayBuffer, header: Record<string, unknown>, options?: Record<string, unknown>) => Promise<PointCloudDataset>) | null
): void;
export function getLazPerf(override?: { wasmBinary?: Uint8Array; wasmUrl?: string }): Promise<Record<string, unknown>>;
export function decompressLazPoints(
  arrayBuffer: ArrayBuffer,
  header: Record<string, unknown>,
  options?: { maxPoints?: number }
): Promise<Record<string, unknown>>;

export class MicroPastsLidarViewerElement extends HTMLElement {
  src: string;
  theme: ViewerTheme;
  colourMode: ColourMode;
  pointBudget: number;
  showMetadata: boolean;
  showProfile: boolean;
  showMap: boolean;
  showGrid: boolean;
  showGridLabels: boolean;
}

export function registerLidarViewer(tagName?: string): void;

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'micropasts-lidar-viewer': React.DetailedHTMLProps<
        React.HTMLAttributes<MicroPastsLidarViewerElement>,
        MicroPastsLidarViewerElement
      > & {
        src?: string;
        theme?: ViewerTheme;
        'colour-mode'?: ColourMode;
        'point-budget'?: string | number;
        'show-metadata'?: string | boolean;
        'show-profile'?: string | boolean;
        'show-map'?: string | boolean;
        'show-grid'?: string | boolean;
        'show-grid-labels'?: string | boolean;
      };
    }
  }
}
