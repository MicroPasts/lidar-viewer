import React from 'react';
import { X, Layers, Sun, Sliders, Trees, Scissors } from 'lucide-react';
import { COLOUR_MODES, ELEVATION_RAMPS, getRampCssGradient } from '../utils/colourRamps';
import { getClassificationInfo } from '../utils/classifications';

export const LayerPanel = React.memo(function LayerPanel({
  dataset,
  colourMode,
  onColourModeChange,
  elevationRamp,
  onElevationRampChange,
  pointBudget,
  onPointBudgetChange,
  pointSize,
  onPointSizeChange,
  intensityGamma = 1.0,
  onIntensityGammaChange,
  zScale = 1.0,
  onZScaleChange,
  smoothSurface = true,
  onToggleSmoothSurface,
  showContours = false,
  onToggleShowContours,
  contourInterval = 2.0,
  onContourIntervalChange,
  sunAzimuth,
  onSunAzimuthChange,
  sunElevation,
  onSunElevationChange,
  hiddenClasses,
  groundOnly,
  canopyOverlay,
  onToggleCanopyOverlay,
  canopyOpacity,
  onCanopyOpacityChange,
  minCanopyHeight,
  onMinCanopyHeightChange,
  onToggleClass,
  onToggleGroundOnly,
  onShowAllClasses,
  clipEnabled,
  clipRatios,
  onClipRatioChange,
  onResetClip,
  onClose,
}) {
  const presentCodes = dataset?.classCounts
    ? Object.keys(dataset.classCounts)
        .map((c) => Number(c))
        .sort((a, b) => a - b)
    : [];

  const minZWorld = dataset
    ? (dataset.elevStats?.groundMin ?? dataset.localBounds.min[2]) + dataset.rtcOffset[2]
    : 0;
  const maxZWorld = dataset
    ? (dataset.elevStats?.groundMax ?? dataset.localBounds.max[2]) + dataset.rtcOffset[2]
    : 0;

  return (
    <aside
      aria-label="LiDAR Layers, Colour Ramps, and Classification Filters"
      className="lidar-scroll flex h-full w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-300 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 sm:w-72"
    >
      <div className="flex items-center justify-between border-b border-slate-300 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
          <Layers className="h-3.5 w-3.5 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden="true" />
          <span>Layers &amp; Rendering</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close layers panel"
          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5 p-3.5">
        {/* Colour Modes (1–5) */}
        <section>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            Colour Mode (Keys 1–5)
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {COLOUR_MODES.map((m) => {
              const active = colourMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onColourModeChange?.(m.id)}
                  aria-pressed={active}
                  title={m.description}
                  className={`flex items-center justify-between rounded-[3px] border px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32] ${
                    active
                      ? 'border-[#4338ca] bg-[#e0e7ff] text-[#312e81] dark:border-[#a5b4fc] dark:bg-indigo-500/15 dark:text-[#a5b4fc]'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-slate-400 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span>{m.shortLabel}</span>
                  <span className="font-mono text-[10px] opacity-60">{m.key}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Elevation Palette Selector */}
        {colourMode === 'elevation' && (
          <section>
            <label
              htmlFor="lidar-ramp-select"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              Elevation Ramp
            </label>
            <select
              id="lidar-ramp-select"
              value={elevationRamp}
              onChange={(e) => onElevationRampChange?.(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {ELEVATION_RAMPS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <div
              className="mt-2 h-2.5 w-full rounded-full border border-slate-300/60 dark:border-slate-700"
              style={{ background: getRampCssGradient(elevationRamp) }}
              aria-hidden="true"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500 dark:text-slate-400">
              <span>{minZWorld.toFixed(1)} m</span>
              <span>{((minZWorld + maxZWorld) * 0.5).toFixed(1)} m</span>
              <span>{maxZWorld.toFixed(1)} m</span>
            </div>
          </section>
        )}

        {/* Intensity Contrast / Gamma Control */}
        {colourMode === 'intensity' && (
          <section className="space-y-2 rounded-lg border border-slate-300 bg-slate-100/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Intensity Gamma
              </span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {intensityGamma.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min="0.4"
              max="2.0"
              step="0.05"
              value={intensityGamma}
              onChange={(e) => onIntensityGammaChange?.(Number(e.target.value))}
              aria-label="Intensity gamma brightness adjustment"
              className="w-full accent-[#4338ca]"
            />
            <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400">
              <span>Brighter (lift darks)</span>
              <button
                type="button"
                onClick={() => onIntensityGammaChange?.(1.0)}
                className="font-semibold text-[#4338ca] hover:underline dark:text-[#a5b4fc]"
              >
                Auto
              </button>
              <span>Darker</span>
            </div>
          </section>
        )}

        {/* Directional Hillshade / Relief Sun Angle */}
        {(colourMode === 'hillshade' || colourMode === 'elevation') && (
          <section className="space-y-2.5 rounded-lg border border-slate-300 bg-slate-100/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-400">
              <Sun className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>Relief Lighting</span>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-400">Sun Azimuth</span>
                <span className="font-mono">{Math.round(sunAzimuth)}°</span>
              </div>
              <input
                type="range"
                min="0"
                max="360"
                step="5"
                value={sunAzimuth}
                onChange={(e) => onSunAzimuthChange?.(Number(e.target.value))}
                aria-label="Sun azimuth in degrees"
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-400">Sun Altitude</span>
                <span className="font-mono">{Math.round(sunElevation)}°</span>
              </div>
              <input
                type="range"
                min="8"
                max="85"
                step="1"
                value={sunElevation}
                onChange={(e) => onSunElevationChange?.(Number(e.target.value))}
                aria-label="Sun elevation altitude in degrees"
                className="w-full accent-amber-500"
              />
            </div>
          </section>
        )}

        {/* ASPRS Classification Filters */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Trees className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              <span>ASPRS Classes</span>
            </h3>
            <button
              type="button"
              onClick={onShowAllClasses}
              className="text-[11px] font-medium text-amber-600 hover:underline dark:text-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
            >
              Show all
            </button>
          </div>

          <div className="mb-2.5 grid grid-cols-1 gap-1.5">
            <button
              type="button"
              onClick={onToggleGroundOnly}
              aria-pressed={groundOnly}
              className={`flex w-full items-center justify-center gap-1.5 rounded-[3px] border px-2.5 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32] ${
                groundOnly
                  ? 'border-emerald-600 bg-emerald-700 text-white'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
              }`}
            >
              <Trees className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{groundOnly ? 'Bare Earth Active (Press G)' : 'Strip Canopy — Ground Only (G)'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleCanopyOverlay}
              aria-pressed={canopyOverlay}
              title="Render bare-earth ground in Hillshade/LRM/Elevation relief with vegetation floating above in translucent green (works on DTM+VOM and classified LAZ)"
              className={`flex w-full items-center justify-center gap-1.5 rounded-[3px] border px-2.5 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#b27b32] ${
                canopyOverlay
                  ? 'border-[#4338ca] bg-[#4338ca] text-white'
                  : 'border-[#4338ca]/40 bg-[#eef2ff] text-[#4338ca] hover:bg-indigo-100 dark:border-[#a5b4fc]/30 dark:bg-indigo-500/10 dark:text-[#a5b4fc] dark:hover:bg-indigo-500/20'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{canopyOverlay ? 'Translucent Canopy ON' : 'Translucent Canopy over Relief'}</span>
            </button>
          </div>

          {canopyOverlay && (
            <div className="mb-3 space-y-2 rounded border border-emerald-500/30 bg-emerald-500/5 p-2">
              <div>
                <div className="mb-0.5 flex justify-between text-[10px]">
                  <span className="text-slate-600 dark:text-slate-300">Canopy Opacity</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {Math.round(canopyOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={canopyOpacity}
                  onChange={(e) => onCanopyOpacityChange?.(Number(e.target.value))}
                  aria-label="Translucent vegetation canopy opacity"
                  className="w-full accent-emerald-600"
                />
              </div>

              {dataset?.hasPairedCanopy && (
                <div>
                  <div className="mb-0.5 flex justify-between text-[10px]">
                    <span className="text-slate-600 dark:text-slate-300">Min VOM Height</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {minCanopyHeight.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="6.0"
                    step="0.25"
                    value={minCanopyHeight}
                    onChange={(e) => onMinCanopyHeightChange?.(Number(e.target.value))}
                    aria-label="Minimum VOM vegetation height threshold in meters"
                    className="w-full accent-emerald-600"
                  />
                </div>
              )}
            </div>
          )}

          <div className="space-y-1">
            {presentCodes.map((code) => {
              const info = getClassificationInfo(code);
              const visible = !hiddenClasses.has(code);
              const count = dataset.classCounts[code] || 0;
              return (
                <label
                  key={code}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800/70"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={visible}
                      onChange={() => onToggleClass?.(code)}
                      className="rounded border-slate-300 accent-amber-500 dark:border-slate-600"
                    />
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/20"
                      style={{ backgroundColor: info.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {code}: {info.shortName}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {count.toLocaleString()}
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Point Budget & Point Size */}
        <section className="space-y-2.5 rounded-lg border border-slate-300 bg-slate-100/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-400">
            <Sliders className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span>Point Budget &amp; Splat</span>
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px]">
              <span className="text-slate-600 dark:text-slate-400">Max Points / Frame</span>
              <span className="font-mono">
                {pointBudget >= 1000000
                  ? `${(pointBudget / 1000000).toFixed(1)}M`
                  : `${(pointBudget / 1000).toFixed(0)}k`}
              </span>
            </div>
            <input
              type="range"
              min="50000"
              max="5000000"
              step="50000"
              value={pointBudget}
              onChange={(e) => onPointBudgetChange?.(Number(e.target.value))}
              aria-label="Maximum rendered point budget per frame"
              className="w-full accent-[#4338ca]"
            />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px]">
              <span className="text-slate-600 dark:text-slate-400">Point Size</span>
              <span className="font-mono">{pointSize.toFixed(1)} px</span>
            </div>
            <input
              type="range"
              min="0.8"
              max="6.0"
              step="0.1"
              value={pointSize}
              onChange={(e) => onPointSizeChange?.(Number(e.target.value))}
              aria-label="Point splat size"
              className="w-full accent-[#4338ca]"
            />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px]">
              <span className="text-slate-600 dark:text-slate-400">Vertical Exaggeration</span>
              <span className="font-mono">{zScale.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="4.0"
              step="0.1"
              value={zScale}
              onChange={(e) => onZScaleChange?.(Number(e.target.value))}
              aria-label="Vertical height exaggeration scale"
              className="w-full accent-[#4338ca]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={smoothSurface}
                onChange={(e) => onToggleSmoothSurface?.(e.target.checked)}
                className="rounded border-slate-300 accent-[#4338ca] dark:border-slate-600"
              />
              <span>Smooth Surface</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={showContours}
                onChange={(e) => onToggleShowContours?.(e.target.checked)}
                className="rounded border-slate-300 accent-[#4338ca] dark:border-slate-600"
              />
              <span>Contours</span>
            </label>
          </div>
          {showContours && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-600 dark:text-slate-400">Contour Interval</span>
              <select
                value={contourInterval}
                onChange={(e) => onContourIntervalChange?.(Number(e.target.value))}
                aria-label="Elevation contour interval in meters"
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
              >
                <option value={0.5}>0.5 m</option>
                <option value={1}>1 m</option>
                <option value={2}>2 m</option>
                <option value={5}>5 m</option>
                <option value={10}>10 m</option>
              </select>
            </div>
          )}
        </section>

        {/* 3D Clipping Box / Slab Controls */}
        {clipEnabled && (
          <section className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                <span>3D Clip Slab</span>
              </div>
              <button
                type="button"
                onClick={onResetClip}
                className="text-[11px] font-medium text-amber-600 hover:underline dark:text-amber-400"
              >
                Reset
              </button>
            </div>

            {['x', 'y', 'z'].map((axis, idx) => (
              <div key={axis} className="space-y-1">
                <div className="flex justify-between font-mono text-[10px] text-slate-600 dark:text-slate-300">
                  <span className="uppercase">{axis} Slab</span>
                  <span>
                    {Math.round(clipRatios.min[idx] * 100)}% – {Math.round(clipRatios.max[idx] * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="range"
                    min="0"
                    max="0.95"
                    step="0.02"
                    value={clipRatios.min[idx]}
                    onChange={(e) =>
                      onClipRatioChange?.('min', idx, Math.min(Number(e.target.value), clipRatios.max[idx] - 0.04))
                    }
                    aria-label={`${axis.toUpperCase()} minimum clip bound`}
                    className="w-full accent-amber-500"
                  />
                  <input
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.02"
                    value={clipRatios.max[idx]}
                    onChange={(e) =>
                      onClipRatioChange?.('max', idx, Math.max(Number(e.target.value), clipRatios.min[idx] + 0.04))
                    }
                    aria-label={`${axis.toUpperCase()} maximum clip bound`}
                    className="w-full accent-amber-500"
                  />
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </aside>
  );
});
