/**
 * Archaeological & scientific colour modes and elevation ramps
 * tuned for earthwork micro-topography, hillforts, and museum scans.
 */

export const COLOUR_MODES = [
  {
    id: 'elevation',
    key: '1',
    label: 'Elevation',
    shortLabel: 'Elevation',
    description: 'Hypsometric colour ramp mapped across local elevation range',
  },
  {
    id: 'intensity',
    key: '2',
    label: 'Intensity',
    shortLabel: 'Intensity',
    description: 'LiDAR return pulse reflectance intensity',
  },
  {
    id: 'classification',
    key: '3',
    label: 'Classification',
    shortLabel: 'Class',
    description: 'ASPRS point classes (Ground, Vegetation, Buildings, Water)',
  },
  {
    id: 'rgb',
    key: '4',
    label: 'True Colour (RGB)',
    shortLabel: 'RGB',
    description: 'Per-point colourised aerial/photogrammetric RGB values',
  },
  {
    id: 'hillshade',
    key: '5',
    label: 'Hillshade / Relief',
    shortLabel: 'Hillshade',
    description: 'Directional analytical hillshade relief from estimated surface normals',
  },
];

export const VALID_COLOUR_MODES = new Set(COLOUR_MODES.map((m) => m.id));

export const ELEVATION_RAMPS = [
  {
    id: 'hypsometric',
    label: 'Hypsometric Downland',
    description: 'Classic landscape archaeology terrain ramp (valley teal to chalk summit)',
    stops: [
      [0.0, [26, 67, 99]],
      [0.18, [46, 118, 128]],
      [0.36, [95, 158, 108]],
      [0.54, [186, 189, 109]],
      [0.72, [209, 141, 79]],
      [0.88, [168, 92, 67]],
      [1.0, [242, 236, 226]],
    ],
  },
  {
    id: 'lrm',
    label: 'Local Relief (LRM)',
    description: 'Diverging blue-ivory-terracotta ramp highlighting ditches & banks',
    stops: [
      [0.0, [23, 55, 115]],
      [0.25, [69, 133, 196]],
      [0.45, [196, 224, 240]],
      [0.5, [245, 243, 236]],
      [0.58, [242, 198, 151]],
      [0.78, [204, 102, 56]],
      [1.0, [128, 30, 24]],
    ],
  },
  {
    id: 'viridis',
    label: 'Viridis (Perceptual)',
    description: 'Colour-blind friendly perceptually uniform scientific ramp',
    stops: [
      [0.0, [68, 1, 84]],
      [0.25, [59, 82, 139]],
      [0.5, [33, 145, 140]],
      [0.75, [94, 201, 98]],
      [1.0, [253, 231, 37]],
    ],
  },
  {
    id: 'svf',
    label: 'Sky-View / Openness',
    description: 'High-contrast charcoal-to-chalk relief ramp inspired by SVF visualisation',
    stops: [
      [0.0, [18, 22, 30]],
      [0.25, [58, 66, 78]],
      [0.5, [122, 130, 140]],
      [0.75, [196, 198, 194]],
      [1.0, [248, 247, 242]],
    ],
  },
  {
    id: 'hillshade-warm',
    label: 'Parchment Relief',
    description: 'Warm sepia-to-limestone archival cartography palette',
    stops: [
      [0.0, [48, 34, 28]],
      [0.3, [104, 73, 52]],
      [0.6, [168, 129, 87]],
      [0.85, [219, 194, 152]],
      [1.0, [250, 244, 232]],
    ],
  },
];

export const ELEVATION_RAMP_MAP = Object.fromEntries(
  ELEVATION_RAMPS.map((r) => [r.id, r])
);

export function resolveColourMode(mode) {
  if (typeof mode === 'string' && VALID_COLOUR_MODES.has(mode.toLowerCase())) {
    return mode.toLowerCase();
  }
  return 'elevation';
}

export function resolveElevationRamp(rampId) {
  return ELEVATION_RAMP_MAP[rampId] || ELEVATION_RAMPS[0];
}

/**
 * Sample RGB (0..255) along a named elevation ramp at normalized parameter t in [0, 1].
 */
export function sampleRampRGB(rampId, t) {
  const ramp = resolveElevationRamp(rampId);
  const clamped = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const stops = ramp.stops;
  if (clamped <= stops[0][0]) return [...stops[0][1]];
  if (clamped >= stops[stops.length - 1][0]) return [...stops[stops.length - 1][1]];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (clamped >= t0 && clamped <= t1) {
      const f = (clamped - t0) / Math.max(1e-6, t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return [...stops[stops.length - 1][1]];
}

/**
 * Build a 256x1 RGBA Uint8Array texture for GPU ramp lookups.
 */
export function buildRampTextureData(rampId, width = 256) {
  const data = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) {
    const t = i / (width - 1);
    const [r, g, b] = sampleRampRGB(rampId, t);
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return data;
}

/**
 * Generate a CSS linear-gradient string representing the elevation ramp for UI legends.
 */
export function getRampCssGradient(rampId) {
  const ramp = resolveElevationRamp(rampId);
  const parts = ramp.stops.map(
    ([pos, [r, g, b]]) => `rgb(${r}, ${g}, ${b}) ${Math.round(pos * 100)}%`
  );
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}
