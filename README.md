# `@micropasts/lidar-viewer`

[![npm version](https://img.shields.io/npm/v/%40micropasts%2Flidar-viewer)](https://www.npmjs.com/package/@micropasts/lidar-viewer)
[![License](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![CI](https://github.com/MicroPasts/lidar-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/MicroPasts/lidar-viewer/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-GitHub%20Pages-4338ca)](https://MicroPasts.github.io/lidar-viewer/)

A modular, zero-backend, open-source LiDAR & point-cloud viewer web component (`<micropasts-lidar-viewer>`) and React library tailored for **archaeological landscapes, hillforts, ridge-and-furrow earthworks, historic buildings, caves, and museum scan archives**.

Follows the architectural conventions and UI design language of [`MicroPasts/glb-viewer`](https://github.com/MicroPasts/glb-viewer), [`MicroPasts/dicom-viewer`](https://github.com/MicroPasts/dicom-viewer), and [`MicroPasts/rti-viewer`](https://github.com/MicroPasts/rti-viewer).

---

## Features

- **Open Shadow DOM Encapsulation**: Compiled Tailwind CSS is injected directly into the `ShadowRoot` via `adoptedStyleSheets` (with `<style>` fallback). Host page CSS never leaks in and viewer styles never leak out.
- **Zero-Backend Client-Side Processing**: Drag-and-drop or pick local `.las`, `.laz`, `.copc.laz`, `.tif`/`.tiff` (GeoTIFF DTM/DSM), `.xml`/`.aux.xml`/`.gml`, `.ply`, `.xyz`, `.pts`, `.csv`, or `.json` descriptors — parsed and rendered 100% in-browser with zero server upload (including built-in `laz-perf` WASM decompression and `geotiff` raster decoding).
- **Multi-Tile Mosaic Loading**: Select or drag-and-drop multiple `.laz` / `.las` / `.ply` / `.xyz` files at once (or click **+ Tiles** to stitch adjacent tiles onto an open scene)—automatically unified into a shared double-precision RTC coordinate frame.
- **Free MapLibre GL Context Map & Live Historic England Scheduled Monuments**: Toggle the **Map (`B`)** panel for a zero-API-key MapLibre map (Carto Light/Dark Vector, OpenTopoMap, or OSM) synced to the 3D camera with live **Historic England NHLE Scheduled Monument** polygons fetched directly from Historic England's public FeatureServer (plus optional Cadw WFS for Wales) and draped directly onto the 3D point cloud.
- **Double-Precision RTC Coordinate Centering**: Subtracting `Float64` bounding-box Relative-to-Center (RTC) offsets prior to uploading `Float32` GPU vertex buffers eliminates WebGL coordinate jitter on British National Grid (`EPSG:27700`) and UTM datasets.
- **Archaeological Surface & Classification Controls**:
  - One-click **Bare Earth / Ground Only (`G`)** filter to strip away woodland canopy (ASPRS classes 3–5) and reveal hidden earthworks underneath.
  - Five GPU-accelerated colour modes: *Elevation* (with *Hypsometric Downland*, *Local Relief Model / LRM*, *Viridis*, *Sky-View / Openness*, and *Parchment Relief* ramps), *Return Intensity*, *ASPRS Classification*, *True Colour RGB*, and *Directional Hillshade / Analytical Relief* with interactive sun azimuth & altitude.
- **Measurements, 3D Clipping Slab & Elevation Profile Transects**:
  - Point-to-point 3D distance measurement (`m`), horizontal run (`ΔXY`), vertical rise (`ΔZ`), and slope angle (`°`).
  - Interactive `A → B` cross-section elevation profile drawer (`P`) with hover elevation readout linked back to a live 3D marker on the cloud.
  - Real-time GPU 3D clipping box/slab along X, Y, and Z axes.
- **Collapsible Metadata & Heritage Paradata Drawer**: Inspects CRS/EPSG, local & world bounds, point density, return counts, and optional heritage paradata (HER/NHLE reference, accession ID, survey date, licence) with auto-collapsing descriptions (> 300 characters).
- **Offline Built-In Procedural Landscape**: Defaults to a synthetic Wessex chalk-downland dataset (Bell Barrow, multivallate enclosure rampart & ditch, medieval ridge-and-furrow strips, stone wall footings, dew pond, and overhanging woodland canopy) so demos work offline with zero external dependencies.

---

## Rendering Architecture & Trade-Offs

`@micropasts/lidar-viewer` uses a **dedicated, zero-dependency WebGL2/WebGL1 point-cloud shader pipeline** paired with client-side spatial tile chunking (`buildSpatialChunks`) rather than bundling Three.js or Potree:

1. **Compact Bundle Footprint**: The entire viewer library (UI + WebGL2/WebGL1 shaders + LAS/LAZ/COPC/EPT/PLY/XYZ parsers + embedded `laz-perf` WASM + procedural sample generator) compiles to ~556 KB minified (~172 KB gzip) ES / ~494 KB minified (~166 KB gzip) UMD (excluding React peer dependencies). On GitHub Pages (`docs/`), the `laz-perf.wasm` module (`215 KB`, `74 KB` gzip) is emitted as a separate asset and loaded lazily only when a `.laz` / `.copc.laz` file is opened.
2. **Clean Shadow DOM & Static Hosting**: Attaches directly to a `<canvas>` inside the ShadowRoot with zero COOP/COEP header requirements, zero external Web Worker script URLs, and full compatibility with GitHub Pages (`base: './'`).
3. **Budgeted Spatial Chunking**: Points are spatially tiled and stratified inside each tile so capping `point-budget` (e.g., `250000`–`2000000`) delivers uniform, gap-free LOD coverage across the entire landscape while maintaining interactive frame rates.
4. **Built-In `laz-perf` LAZ / COPC WASM Decompression**: Uncompressed `.las` (formats 0–10), `.ply` (ASCII & binary), and `.xyz`/`.pts`/`.csv` work directly in JS; compressed `.laz`, `.copc.laz`, and EPT `laszip` files lazily initialize the bundled `laz-perf` WASM decoder (~214 KB) automatically on first use (and can still be overridden via `registerLazDecoder()`).

---

## Supported Formats & Hosting Caveats

| Format | Client-Side Support | Notes & Caveats |
| --- | --- | --- |
| `.las` (LAS 1.0–1.4) | Full (formats 0–10) | Reads GeoKey/WKT CRS, XYZ, intensity, returns, ASPRS class, RGB. |
| `.tif` / `.tiff` (GeoTIFF DTM/DSM) | Full (uncompressed, LZW, Deflate, float32/int16) | Decodes elevation rasters into 3D point clouds with exact raster-grid normals, NoData filtering, GeoKey EPSG extraction, `.tfw` world-file support, and multi-tile stitching. |
| `.xml` / `.aux.xml` / `.gml` | Metadata sidecars + LandXML/GML 3D points | Extracts CRS, survey dates, lineage, licence & stats from ISO 19139 / UK GEMINI / GDAL `.aux.xml` sidecars (co-dropped or dropped onto an open tile), and parses LandXML `<Pnts>` / GML 3D coordinates directly into point clouds. |
| `.ply` | Full (ASCII, Binary LE/BE) | Auto-detects `x/y/z`, `nx/ny/nz`, RGB, intensity, classification. |
| `.xyz` / `.pts` / `.csv` / `.txt` | Full | Auto-detects delimiter and `XYZ`, `XYZI`, `XYZRGB`, `XYZIC` columns. |
| `ept.json` (Entwine Point Tile) | Binary, LAS & LAZ (`laszip`) tiles | Remote hosts must allow CORS (`Access-Control-Allow-Origin: *`). |
| `.copc.laz` / `.laz` | Built-in via bundled `laz-perf` WASM | Decodes LAS 1.0–1.4 LAZ formats 0–10 client-side (e.g., UK DEFRA/EA & USGS tiles). Remote COPC servers **must** support HTTP `Range` requests (`Accept-Ranges: bytes`, `206 Partial Content`) and CORS (`Access-Control-Allow-Headers: Range`, `Access-Control-Expose-Headers: Content-Range, Content-Length`). |
| `.json` Manifest | Full | MicroPasts JSON descriptor referencing a `src` URL plus heritage paradata. |

---

## Installation

```bash
npm install @micropasts/lidar-viewer
```

Peer dependencies: `react >= 18.0.0`, `react-dom >= 18.0.0`. Optional peer dependency for compressed LAZ/COPC point payloads: `laz-perf >= 0.0.6`.

---

## Quick Start

### 1. Shadow DOM Web Component (HTML)

```html
<script type="module">
  import '@micropasts/lidar-viewer';
</script>

<micropasts-lidar-viewer
  src="synthetic://chalk-downland"
  theme="dark"
  colour-mode="elevation"
  point-budget="2000000"
  show-metadata="false"
  show-profile="false"
  style="display: block; height: 640px;"
></micropasts-lidar-viewer>
```

### 2. React JSX Component

```jsx
import { LidarViewer } from '@micropasts/lidar-viewer';

export function LandscapeSurveyViewer() {
  return (
    <div style={{ height: '640px', width: '100%' }}>
      <LidarViewer
        src="/surveys/hillfort-bare-earth.las"
        theme="dark"
        colourMode="hillshade"
        pointBudget={2000000}
        showMetadata={true}
        showProfile={true}
        onLidarLoaded={(info) => console.log('Loaded:', info)}
      />
    </div>
  );
}
```

---

## API Reference

### Attributes & Reactive Properties

| Attribute | JS Property | Values | Default | Description |
| --- | --- | --- | --- | --- |
| `src` | `src` | URL (`.las`, `.laz`, `.copc.laz`, `.ply`, `.xyz`, `ept.json`, `.json`) or `synthetic://chalk-downland` | `""` | Data source to load automatically |
| `theme` | `theme` | `"light"` \| `"dark"` \| `"auto"` | `"dark"` | Slate palette mode inside Shadow DOM |
| `colour-mode` | `colourMode` | `"elevation"` \| `"intensity"` \| `"classification"` \| `"rgb"` \| `"hillshade"` | `"elevation"` | GPU point-cloud colourisation mode |
| `point-budget` | `pointBudget` | `number` (e.g. `250000`–`2000000`) | `2000000` | Target maximum rendered points per frame |
| `show-metadata` | `showMetadata` | `"true"` \| `"false"` | `"false"` | Controls CRS & heritage paradata drawer |
| `show-profile` | `showProfile` | `"true"` \| `"false"` | `"false"` | Controls elevation cross-section profile drawer |
| `show-map` | `showMap` | `"true"` \| `"false"` | `"false"` | Controls MapLibre context map & Historic England Scheduled Monuments panel |

### Custom DOM Events (`bubbles: true, composed: true`)

- `lidar-loaded`: `{ pointCount, bounds, localBounds, rtcOffset, hasRGB, hasClassification, classCounts, isSynthetic, metadata }`
- `camera-change`: `{ target, eye, yawDeg, pitchDeg, distance, fov }`
- `filter-change`: `{ colourMode, elevationRamp, groundOnly, hiddenClasses }`
- `profile-change`: `{ distance, minElevation, maxElevation, reliefDelta, sampleCount, corridorWidth }`
- `lidar-error`: `{ message }`

### Keyboard Shortcuts

- `W` / `A` / `S` / `D` or `Arrow` keys: Pan / nudge camera target
- `1`–`5`: Switch colour modes (*Elevation*, *Intensity*, *Classification*, *RGB*, *Hillshade*)
- `G`: Toggle Ground-Only (Bare Earth) filter to strip overhanging vegetation canopy
- `P`: Toggle cross-section elevation profile drawer
- `B`: Toggle MapLibre context map & Historic England Scheduled Monuments overlay
- `M`: Toggle survey metadata & heritage paradata drawer
- `R`: Reset camera view and 3D clip bounds
- `Escape`: Return to Orbit navigation mode

---

## Development, Publishing & GitHub Pages

```bash
# Start local demo dev server
npm run dev

# Run unit & Shadow DOM tests
npm test

# Build reusable ES & UMD library bundles into dist/
npm run build

# Build static GitHub Pages demo & docs site into docs/ (base: './')
npm run build:docs

# Publish to npm (runs build automatically via prepublishOnly)
npm publish --access public
```

To enable GitHub Pages on your repository:
1. Run `npm run build:docs` and commit the `docs/` directory.
2. In GitHub **Settings → Pages**, set **Source** to **Deploy from a branch**, select **`main`** and folder **`/docs`**, then save.

---

## Fetching UK DEFRA LiDAR Data (Python Companion Scripts)

Two companion Python scripts are included in [`scripts/`](scripts/) (and mirrored on the interactive **DEFRA Data** page in the demo site, where you can draw a bounding box on a map to generate commands automatically):

- [`scripts/defra.py`](scripts/defra.py) *(Python 3.10+ stdlib only — zero third-party packages)*: Queries the DEFRA Survey Open Data API (`https://environment.data.gov.uk/tiles/collections/survey/search`) by WGS84 bounding box, lists or filters products/years/resolutions/OS tiles, downloads with HTTP Range resume & retries, and extracts `.laz` / `.tif` files.
- [`scripts/split_laz.py`](scripts/split_laz.py) *(requires `pip install "laspy[lazrs]"`)*: Recursively splits oversized `.laz` files (> N MiB) into ~10 MiB valid `.laz` parts while preserving LAS headers, CRS VLRs, and ASPRS classifications for fast browser loading.

```bash
# 1. List available DEFRA products & tiles for a WGS84 bounding box (WEST SOUTH EAST NORTH)
python3 scripts/defra.py --bbox -1.829905 51.17659 -1.822741 51.181090 --list

# 2. Download and extract a specific product (resumable, deletes zip archives)
python3 scripts/defra.py --bbox -1.829905 51.17659 -1.822741 51.181090 \
  --product national_lidar_programme_intensity \
  --per-file --workers 1 --delete-zips --retries 6 --timeout 900 \
  --out henge_dtm_1m

# 3. Optional: split any .laz files larger than 10 MiB into browser-friendly chunks
pip install "laspy[lazrs]"
python3 scripts/split_laz.py henge_dtm_1m --mb 10 --mirror-in-place
```

---

## AI-Assisted Development Disclosure

Portions of this codebase, including component scaffolding, WebGL point-cloud shader integration, client-side LAS/PLY/XYZ/COPC/EPT parsers, procedural chalk-downland sample generation, and documentation, were developed with assistance from AI coding tools alongside human architectural direction, review, and verification.

## License

MIT
