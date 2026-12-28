import React, { useState } from 'react';
import { Activity, X, Crosshair, Trash2 } from 'lucide-react';
import { getClassificationInfo } from '../utils/classifications';

export const ProfileDrawer = React.memo(function ProfileDrawer({
  profile,
  corridorWidth,
  onCorridorWidthChange,
  isDrawingTransect,
  onStartDrawTransect,
  onClearTransect,
  onLoadQuickTransect,
  onHoverPointChange,
  onClose,
}) {
  const [hoverSample, setHoverSample] = useState(null);

  const chartW = 760;
  const chartH = 148;
  const padL = 48;
  const padR = 16;
  const padT = 12;
  const padB = 24;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const distMax = Math.max(0.1, profile?.distance || 1);
  const zMin = profile ? profile.minElevation - 0.5 : 0;
  const zMax = profile ? profile.maxElevation + 0.5 : 10;
  const zSpan = Math.max(0.5, zMax - zMin);

  const toX = (d) => padL + (d / distMax) * plotW;
  const toY = (z) => padT + (1 - (z - zMin) / zSpan) * plotH;

  const polylinePoints =
    profile?.profileLine?.map((pt) => `${toX(pt.dist).toFixed(1)},${toY(pt.elevation).toFixed(1)}`).join(' ') ||
    '';

  const areaPath =
    profile?.profileLine?.length > 1
      ? `M ${toX(profile.profileLine[0].dist).toFixed(1)} ${(padT + plotH).toFixed(1)} ` +
        profile.profileLine.map((pt) => `L ${toX(pt.dist).toFixed(1)} ${toY(pt.elevation).toFixed(1)}`).join(' ') +
        ` L ${toX(profile.profileLine[profile.profileLine.length - 1].dist).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const handleSvgMouseMove = (e) => {
    if (!profile || !profile.profileLine || profile.profileLine.length === 0) return;
    const svgRect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - svgRect.left) / svgRect.width) * chartW;
    const clampedX = Math.max(padL, Math.min(padL + plotW, relX));
    const dist = ((clampedX - padL) / plotW) * distMax;

    // Nearest profile bin
    let nearest = profile.profileLine[0];
    let bestD = Infinity;
    for (const pt of profile.profileLine) {
      const dd = Math.abs(pt.dist - dist);
      if (dd < bestD) {
        bestD = dd;
        nearest = pt;
      }
    }

    const t = nearest.dist / distMax;
    const lx = profile.pointA[0] + (profile.pointB[0] - profile.pointA[0]) * t;
    const ly = profile.pointA[1] + (profile.pointB[1] - profile.pointA[1]) * t;
    const lz = nearest.elevation - (profile.pointA[2] !== undefined ? 0 : 0);

    setHoverSample({
      dist: nearest.dist,
      elevation: nearest.elevation,
      minZ: nearest.minZ,
      maxZ: nearest.maxZ,
      svgX: toX(nearest.dist),
      svgY: toY(nearest.elevation),
    });

    // Convert world Z back to local Z via linear interpolation offset
    const approxLocalZ =
      profile.pointA[2] +
      (profile.pointB[2] - profile.pointA[2]) * t +
      (nearest.elevation - (profile.minElevation + profile.maxElevation) * 0.5) * 0.0;
    onHoverPointChange?.([lx, ly, Number.isFinite(approxLocalZ) ? approxLocalZ : lz]);
  };

  const handleSvgMouseLeave = () => {
    setHoverSample(null);
    onHoverPointChange?.(null);
  };

  return (
    <section
      aria-label="Cross-Section Elevation Profile Drawer"
      className="flex h-52 shrink-0 flex-col border-t border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-1.5 text-xs dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Activity className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
          <span className="font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Elevation Profile
          </span>
          {profile && (
            <span className="hidden font-mono text-[11px] text-slate-500 dark:text-slate-400 sm:inline">
              Length {profile.distance.toFixed(1)} m · Relief ΔZ {profile.reliefDelta.toFixed(2)} m ·{' '}
              {profile.sampleCount.toLocaleString()} pts
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
            <span>Width</span>
            <select
              value={corridorWidth}
              onChange={(e) => onCorridorWidthChange?.(Number(e.target.value))}
              aria-label="Transect corridor width"
              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value={1}>1 m</option>
              <option value={2}>2 m</option>
              <option value={4}>4 m</option>
              <option value={8}>8 m</option>
            </select>
          </label>

          <button
            type="button"
            onClick={onStartDrawTransect}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
              isDrawingTransect
                ? 'bg-sky-600 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Crosshair className="h-3 w-3" aria-hidden="true" />
            <span>{isDrawingTransect ? 'Click A → B…' : 'Draw Transect'}</span>
          </button>

          {!profile && (
            <button
              type="button"
              onClick={onLoadQuickTransect}
              className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
            >
              Auto Section
            </button>
          )}

          {profile && (
            <button
              type="button"
              onClick={onClearTransect}
              aria-label="Clear elevation transect"
              title="Clear transect"
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-rose-500 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close elevation profile drawer"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Chart Area */}
      <div className="relative flex-1 overflow-hidden px-2 py-1">
        {profile && profile.profileLine?.length > 1 ? (
          <>
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              preserveAspectRatio="none"
              onMouseMove={handleSvgMouseMove}
              onMouseLeave={handleSvgMouseLeave}
              className="h-full w-full cursor-crosshair"
              role="img"
              aria-label="Cross-section elevation chart along transect A to B"
            >
              {/* Horizontal Grid Lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const zVal = zMin + frac * zSpan;
                const y = toY(zVal);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.12"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="currentColor"
                      fillOpacity="0.55"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {zVal.toFixed(1)}m
                    </text>
                  </g>
                );
              })}

              {/* Distance Axis Ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const dVal = frac * distMax;
                const x = toX(dVal);
                return (
                  <text
                    key={frac}
                    x={x}
                    y={chartH - 6}
                    textAnchor="middle"
                    fill="currentColor"
                    fillOpacity="0.55"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {dVal.toFixed(0)}m
                  </text>
                );
              })}

              {/* Shaded Area under Ground Profile */}
              {areaPath && <path d={areaPath} fill="#38bdf8" fillOpacity="0.14" />}

              {/* Individual LiDAR Point Scatter (shows tree canopy above bare earth!) */}
              {profile.scatter.map((pt, i) => {
                const info = getClassificationInfo(pt.cls);
                return (
                  <circle
                    key={i}
                    cx={toX(pt.dist)}
                    cy={toY(pt.z)}
                    r="1.4"
                    fill={info.color}
                    fillOpacity="0.65"
                  />
                );
              })}

              {/* Ground Profile Line */}
              <polyline
                fill="none"
                stroke="#0284c7"
                strokeWidth="2"
                points={polylinePoints}
              />

              {/* Hover Crosshair */}
              {hoverSample && (
                <g>
                  <line
                    x1={hoverSample.svgX}
                    y1={padT}
                    x2={hoverSample.svgX}
                    y2={padT + plotH}
                    stroke="#f43f5e"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={hoverSample.svgX}
                    cy={hoverSample.svgY}
                    r="4"
                    fill="#f43f5e"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </g>
              )}
            </svg>

            {hoverSample && (
              <div className="pointer-events-none absolute right-4 top-2 rounded border border-slate-300 bg-white/95 px-2.5 py-1 font-mono text-[11px] text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-950/95 dark:text-slate-100">
                Dist <span className="font-semibold text-sky-600 dark:text-sky-400">{hoverSample.dist.toFixed(2)} m</span>{' '}
                · Elev <span className="font-semibold text-amber-600 dark:text-amber-400">{hoverSample.elevation.toFixed(2)} m</span>
              </div>
            )}
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-slate-500 dark:text-slate-400">
            <p>
              Click <strong className="text-slate-700 dark:text-slate-200">Draw Transect</strong> and pick two points (A → B) on the 3D cloud to plot an earthwork cross-section.
            </p>
            <button
              type="button"
              onClick={onLoadQuickTransect}
              className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              Generate Barrow &amp; Rampart Cross-Section
            </button>
          </div>
        )}
      </div>
    </section>
  );
});
