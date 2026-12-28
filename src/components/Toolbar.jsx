import React from 'react';
import {
  Layers,
  Compass,
  Map,
  Eye,
  Ruler,
  Scissors,
  Activity,
  Trees,
  RotateCcw,
  Camera,
  Maximize2,
  Minimize2,
  Info,
  FolderOpen,
  FilePlus2,
  Globe2,
  Landmark,
  Grid3x3,
  MousePointer2,
  Boxes,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

function ToolButton({ active, onClick, title, ariaLabel, children, badge, accent = 'indigo', compact = false }) {
  const activeClass =
    accent === 'emerald'
      ? 'bg-emerald-700 text-white shadow-sm hover:bg-emerald-600'
      : accent === 'red'
        ? 'bg-red-700 text-white shadow-sm hover:bg-red-600'
        : 'bg-[#4338ca] text-white shadow-sm hover:bg-[#312e81]';

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel || title}
      aria-pressed={active !== undefined ? Boolean(active) : undefined}
      className={`inline-flex items-center gap-1 rounded-[3px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32] ${
        compact ? 'px-1.5 py-1 text-[11px]' : 'px-2 py-1 text-xs'
      } ${
        active
          ? activeClass
          : 'text-slate-700 hover:bg-[#e0e7ff] hover:text-[#312e81] dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-[#f0c77e]'
      }`}
    >
      {children}
      {badge && (
        <span
          className={`rounded px-1 font-mono text-[10px] ${
            active
              ? 'bg-black/20 text-white'
              : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

export const Toolbar = React.memo(function Toolbar({
  sourceLabel,
  colourMode = 'elevation',
  onColourModeChange,
  pointSize = 2.0,
  onPointSizeChange,
  activeTool,
  onToolChange,
  groundOnly,
  onToggleGroundOnly,
  clipEnabled,
  onToggleClip,
  showChunkInspector = false,
  onToggleChunkInspector,
  tileCount = 1,
  showLayers,
  onToggleLayers,
  showProfile,
  onToggleProfile,
  showMap,
  onToggleMap,
  showNationalGrid,
  onToggleNationalGrid,
  showGridLabels,
  onToggleGridLabels,
  imposeMonuments,
  onToggleImposeMonuments,
  showMonuments = true,
  onToggleShowMonuments,
  showListed = false,
  onToggleShowListed,
  showWorldHeritage = false,
  onToggleShowWorldHeritage,
  showMonumentLabels = true,
  onToggleMonumentLabels,
  monumentsLoading = false,
  drapedSmCount = 0,
  drapedListedCount = 0,
  drapedWhsCount = 0,
  drapedMonumentCount = 0,
  monumentCount = 0,
  showMetadata,
  onToggleMetadata,
  isFullscreen,
  onToggleFullscreen,
  onApplyPreset,
  onReset,
  onSnapshot,
  onOpenFilePicker,
  onAddTilesPicker,
  theme,
  onThemeChange,
}) {
  return (
    <header
      role="toolbar"
      aria-label="LiDAR Viewer Controls"
      className="flex flex-col border-b border-slate-300 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Row 1: Primary Files, Quick Rendering Mode, Overlays & Panels */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2.5 py-1.5">
        {/* Left: Layers & File Input */}
        <div className="flex items-center gap-1">
          <ToolButton
            active={showLayers}
            onClick={onToggleLayers}
            title="Toggle Layers, Ramps & Classification Panel"
            ariaLabel="Toggle layers and filters panel"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Layers</span>
          </ToolButton>

          <ToolButton
            onClick={onOpenFilePicker}
            title="Open one or multiple local .laz, .las, .tif/.tiff (DTM/DSM/VOM), .xml, .ply, or .xyz files"
            ariaLabel="Open local LiDAR, GeoTIFF, or XML files"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Open</span>
          </ToolButton>

          <ToolButton
            onClick={onAddTilesPicker}
            title="Stitch additional .laz / .las / .tif tiles or attach .xml metadata onto the current scene"
            ariaLabel="Add and stitch additional LiDAR or GeoTIFF tiles"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">+ Tiles</span>
          </ToolButton>

          <span
            className="ml-1 hidden max-w-[260px] truncate font-mono text-[11px] text-slate-600 dark:text-slate-400 2xl:inline"
            title={sourceLabel}
          >
            {sourceLabel || 'LiDAR'}
          </span>
        </div>

        {/* Center: Quick Colour Mode Switcher, Point Size & Bare Earth */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Quick colour mode"
            className="inline-flex items-center rounded-[4px] border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800/80"
          >
            {[
              { id: 'elevation', label: 'Elevation' },
              { id: 'classification', label: 'Class' },
              { id: 'intensity', label: 'Intensity' },
              { id: 'hillshade', label: 'Relief' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onColourModeChange?.(m.id)}
                aria-pressed={colourMode === m.id}
                className={`rounded-[3px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  colourMode === m.id
                    ? 'bg-[#4338ca] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <label
            className="hidden items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 md:inline-flex"
            title="Adjust point pixel size"
          >
            <span className="font-medium">Size</span>
            <input
              type="range"
              min="0.8"
              max="5.0"
              step="0.1"
              value={pointSize}
              onChange={(e) => onPointSizeChange?.(Number(e.target.value))}
              aria-label="Point pixel size"
              className="h-1.5 w-14 cursor-pointer accent-[#4338ca] dark:accent-[#818cf8]"
            />
          </label>

          <ToolButton
            active={groundOnly}
            accent="emerald"
            onClick={onToggleGroundOnly}
            title="Bare Earth / Ground Only — Strip Vegetation Canopy (G)"
            ariaLabel="Toggle ground-only bare earth filter"
          >
            <Trees className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Ground</span>
          </ToolButton>
        </div>

        {/* Right: GIS Overlays, Drawers, Theme & Fullscreen */}
        <div className="flex items-center gap-1">
          <ToolButton
            active={showNationalGrid}
            onClick={onToggleNationalGrid}
            title="Toggle OS National Grid Lines (N)"
            ariaLabel="Toggle OS National Grid lines"
          >
            <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">OS Grid</span>
          </ToolButton>

          <ToolButton
            active={imposeMonuments}
            accent="red"
            onClick={onToggleImposeMonuments}
            title="Impose Historic England Scheduled Monuments, Listed Buildings & World Heritage Sites onto 3D LiDAR (H)"
            ariaLabel="Impose Historic England layers on 3D LiDAR"
            badge={drapedMonumentCount > 0 ? String(drapedMonumentCount) : undefined}
          >
            <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">NHLE 3D</span>
          </ToolButton>

          <ToolButton
            active={showMap}
            onClick={onToggleMap}
            title="Toggle MapLibre Context Map & Historic England Panel (B)"
            ariaLabel="Toggle MapLibre context map"
            badge={monumentCount > 0 ? String(monumentCount) : undefined}
          >
            <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Map</span>
          </ToolButton>

          <ToolButton
            active={activeTool === 'profile' || showProfile}
            onClick={onToggleProfile}
            title="Elevation Profile & Transect Drawer (P)"
            ariaLabel="Toggle elevation profile drawer"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Profile</span>
          </ToolButton>

          <ToolButton
            active={showMetadata}
            onClick={onToggleMetadata}
            title="Metadata & Heritage Paradata Drawer (M)"
            ariaLabel="Toggle metadata and paradata drawer"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </ToolButton>

          <ThemeToggle theme={theme} onChange={onThemeChange} />

          <ToolButton
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            ariaLabel={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </ToolButton>
        </div>
      </div>

      {/* Row 2: Slim Secondary Strip — Camera Presets, Measurement Tools & Active Overlay Checkboxes */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-200 bg-slate-100/90 px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-950/90">
        {/* Left: View Presets + Navigation/Measure/Clip Tools */}
        <div className="flex flex-wrap items-center gap-0.5">
          <ToolButton compact onClick={() => onApplyPreset?.('plan')} title="Top-Down Plan View">
            <Map className="h-3 w-3" aria-hidden="true" />
            <span>Plan</span>
          </ToolButton>
          <ToolButton compact onClick={() => onApplyPreset?.('oblique')} title="Oblique Relief View">
            <Compass className="h-3 w-3" aria-hidden="true" />
            <span>Oblique</span>
          </ToolButton>
          <ToolButton compact onClick={() => onApplyPreset?.('raking')} title="Low Raking Relief View">
            <Eye className="h-3 w-3" aria-hidden="true" />
            <span>Raking</span>
          </ToolButton>
          <ToolButton compact onClick={onReset} title="Reset Camera & Clip Bounds (R)">
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Reset</span>
          </ToolButton>
          <ToolButton compact onClick={onSnapshot} title="Save PNG Snapshot">
            <Camera className="h-3 w-3" aria-hidden="true" />
            <span className="hidden md:inline">Snapshot</span>
          </ToolButton>

          <span className="mx-1 h-3.5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

          <ToolButton
            compact
            active={activeTool === 'orbit'}
            onClick={() => onToolChange?.('orbit')}
            title="Orbit & Pan Navigation"
          >
            <MousePointer2 className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Orbit</span>
          </ToolButton>
          <ToolButton
            compact
            active={activeTool === 'measure'}
            onClick={() => onToolChange?.(activeTool === 'measure' ? 'orbit' : 'measure')}
            title="Point-to-Point 3D Distance Measure"
          >
            <Ruler className="h-3 w-3" aria-hidden="true" />
            <span>Measure</span>
          </ToolButton>
          <ToolButton
            compact
            active={clipEnabled}
            onClick={onToggleClip}
            title="Toggle 3D Clipping Box / Slab"
          >
            <Scissors className="h-3 w-3" aria-hidden="true" />
            <span>Clip</span>
          </ToolButton>
          <ToolButton
            compact
            active={showChunkInspector}
            onClick={onToggleChunkInspector}
            title="Inspect which .laz tile or spatial chunk is active in each part of the viewport"
            badge={tileCount > 1 ? String(tileCount) : undefined}
          >
            <Boxes className="h-3 w-3" aria-hidden="true" />
            <span>Chunks</span>
          </ToolButton>
        </div>

        {/* Right: Contextual Overlay Checkboxes (never obscures the 3D viewport or compass!) */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
          {showNationalGrid && (
            <label className="flex cursor-pointer items-center gap-1.5 font-medium text-indigo-800 dark:text-indigo-300">
              <input
                type="checkbox"
                checked={showGridLabels}
                onChange={onToggleGridLabels}
                className="rounded border-slate-400 accent-[#4338ca] dark:border-slate-600"
              />
              <span>Grid Labels</span>
            </label>
          )}

          {imposeMonuments && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                NHLE 3D:
              </span>
              <label className="flex cursor-pointer items-center gap-1 font-medium text-red-800 dark:text-red-300">
                <input
                  type="checkbox"
                  checked={showMonuments}
                  onChange={(e) => onToggleShowMonuments?.(e.target.checked)}
                  className="rounded border-slate-400 accent-red-600 dark:border-slate-600"
                />
                <span>Monuments ({monumentsLoading && showMonuments ? '…' : drapedSmCount})</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1 font-medium text-amber-800 dark:text-amber-300">
                <input
                  type="checkbox"
                  checked={showListed}
                  onChange={(e) => onToggleShowListed?.(e.target.checked)}
                  className="rounded border-slate-400 accent-amber-600 dark:border-slate-600"
                />
                <span>Listed ({monumentsLoading && showListed ? '…' : drapedListedCount})</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1 font-medium text-purple-800 dark:text-purple-300">
                <input
                  type="checkbox"
                  checked={showWorldHeritage}
                  onChange={(e) => onToggleShowWorldHeritage?.(e.target.checked)}
                  className="rounded border-slate-400 accent-purple-600 dark:border-slate-600"
                />
                <span>World Heritage ({monumentsLoading && showWorldHeritage ? '…' : drapedWhsCount})</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={showMonumentLabels}
                  onChange={onToggleMonumentLabels}
                  className="rounded border-slate-400 accent-red-600 dark:border-slate-600"
                />
                <span>3D Labels</span>
              </label>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
