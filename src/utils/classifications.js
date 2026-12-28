/**
 * Standard ASPRS LAS 1.4 point classification codes and colours
 * tuned for archaeological and landscape LiDAR inspection.
 */

export const ASPRS_CLASSES = [
  { code: 0, name: 'Never Classified', shortName: 'Created', color: '#94a3b8', group: 'other' },
  { code: 1, name: 'Unclassified', shortName: 'Unclassified', color: '#cbd5e1', group: 'other' },
  { code: 2, name: 'Ground (Bare Earth)', shortName: 'Ground', color: '#c28135', group: 'ground' },
  { code: 3, name: 'Low Vegetation', shortName: 'Low Veg', color: '#84cc16', group: 'vegetation' },
  { code: 4, name: 'Medium Vegetation', shortName: 'Med Veg', color: '#22c55e', group: 'vegetation' },
  { code: 5, name: 'High Vegetation (Canopy)', shortName: 'High Veg', color: '#15803d', group: 'vegetation' },
  { code: 6, name: 'Building / Structure', shortName: 'Building', color: '#e11d48', group: 'structure' },
  { code: 7, name: 'Low Point (Noise)', shortName: 'Low Noise', color: '#64748b', group: 'noise' },
  { code: 8, name: 'Model Key-Point', shortName: 'Key-Point', color: '#f59e0b', group: 'other' },
  { code: 9, name: 'Water', shortName: 'Water', color: '#2563eb', group: 'water' },
  { code: 10, name: 'Rail', shortName: 'Rail', color: '#7c3aed', group: 'structure' },
  { code: 11, name: 'Road Surface', shortName: 'Road', color: '#475569', group: 'ground' },
  { code: 13, name: 'Wire - Guard', shortName: 'Wire Guard', color: '#a855f7', group: 'other' },
  { code: 14, name: 'Wire - Conductor', shortName: 'Wire', color: '#c084fc', group: 'other' },
  { code: 17, name: 'Bridge Deck', shortName: 'Bridge', color: '#ea580c', group: 'structure' },
  { code: 18, name: 'High Noise', shortName: 'High Noise', color: '#475569', group: 'noise' },
];

export const ASPRS_CLASS_MAP = Object.fromEntries(
  ASPRS_CLASSES.map((entry) => [entry.code, entry])
);

export const GROUND_CLASS_CODES = [2];
export const VEGETATION_CLASS_CODES = [3, 4, 5];

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const int = parseInt(clean, 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

/**
 * Look up an ASPRS class descriptor by numeric code.
 */
export function getClassificationInfo(code) {
  return (
    ASPRS_CLASS_MAP[code] || {
      code,
      name: `Class ${code}`,
      shortName: `Class ${code}`,
      color: '#94a3b8',
      group: 'other',
    }
  );
}

/**
 * Build a 32x1 RGBA Uint8Array lookup texture for GPU ASPRS classification colouring.
 * Alpha encodes class visibility (255 = visible, 0 = hidden) so the vertex shader
 * can test visibility in O(1) without a 32-iteration loop.
 */
export function buildClassificationPaletteTexture(hiddenSet = null) {
  const data = new Uint8Array(32 * 4);
  for (let i = 0; i < 32; i++) {
    const info = getClassificationInfo(i);
    const [r, g, b] = hexToRgb(info.color);
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = hiddenSet && hiddenSet.has(i) ? 0 : 255;
  }
  return data;
}

/**
 * Create a Float32Array(32) visibility mask for WebGL1/WebGL2 shader uniforms.
 * Value 1.0 means visible, 0.0 means culled.
 */
export function buildClassificationMaskArray(hiddenSet = new Set()) {
  const mask = new Float32Array(32);
  for (let i = 0; i < 32; i++) {
    mask[i] = hiddenSet && hiddenSet.has(i) ? 0.0 : 1.0;
  }
  return mask;
}
