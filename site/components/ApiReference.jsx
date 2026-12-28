import React from 'react';
import { COLOUR_MODES } from '@micropasts/lidar-viewer';

const ATTRIBUTES = [
  {
    attr: 'src',
    prop: 'src',
    values: 'URL (.las, .laz, .copc.laz, .ply, .xyz, ept.json, .json) or synthetic://chalk-downland',
    def: '""',
    desc: 'Point-cloud resource URL or built-in procedural sample.',
  },
  {
    attr: 'theme',
    prop: 'theme',
    values: '"light" | "dark" | "auto"',
    def: '"dark"',
    desc: 'Tailwind slate colour scheme toggled inside the Shadow DOM root.',
  },
  {
    attr: 'colour-mode',
    prop: 'colourMode',
    values: '"elevation" | "intensity" | "classification" | "rgb" | "hillshade"',
    def: '"elevation"',
    desc: 'GPU point-cloud colourisation mode.',
  },
  {
    attr: 'point-budget',
    prop: 'pointBudget',
    values: 'number (e.g. "2000000")',
    def: '"2000000"',
    desc: 'Target maximum rendered points per frame across spatial tiles.',
  },
  {
    attr: 'show-metadata',
    prop: 'showMetadata',
    values: '"true" | "false"',
    def: '"false"',
    desc: 'Opens or closes the CRS, bounds, and heritage paradata drawer.',
  },
  {
    attr: 'show-profile',
    prop: 'showProfile',
    values: '"true" | "false"',
    def: '"false"',
    desc: 'Opens or closes the cross-section elevation profile drawer.',
  },
  {
    attr: 'show-map',
    prop: 'showMap',
    values: '"true" | "false"',
    def: '"false"',
    desc: 'Opens the free MapLibre GL context map and live Historic England Scheduled Monuments overlay.',
  },
];

const EVENTS = [
  {
    name: 'lidar-loaded',
    detail: '{ pointCount, bounds, localBounds, rtcOffset, hasRGB, hasClassification, classCounts, isSynthetic, metadata }',
  },
  {
    name: 'camera-change',
    detail: '{ target, eye, yawDeg, pitchDeg, distance, fov }',
  },
  {
    name: 'filter-change',
    detail: '{ colourMode, elevationRamp, groundOnly, hiddenClasses }',
  },
  {
    name: 'profile-change',
    detail: '{ distance, minElevation, maxElevation, reliefDelta, sampleCount, corridorWidth }',
  },
  {
    name: 'lidar-error',
    detail: '{ message }',
  },
];

const SHORTCUTS = [
  { key: 'W A S D / Arrows', action: 'Pan / nudge camera target across the landscape' },
  { key: '1 – 5', action: 'Switch colour modes (Elevation, Intensity, Classification, RGB, Hillshade)' },
  { key: 'G', action: 'Toggle Bare Earth / Ground-Only filter (strips overhanging tree canopy)' },
  { key: 'P', action: 'Toggle cross-section elevation profile drawer' },
  { key: 'B', action: 'Toggle MapLibre context map & Historic England Scheduled Monuments' },
  { key: 'M', action: 'Toggle CRS & heritage paradata drawer' },
  { key: 'R', action: 'Reset camera view, zoom, and 3D clipping bounds' },
];

export function ApiReference() {
  return (
    <section id="api-reference" className="space-y-8 scroll-mt-24">
      <div>
        <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
          <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
          <span>API REFERENCE</span>
          <span className="text-[#475569] dark:text-[#a7b5ca]">/ 04</span>
        </div>
        <h2 className="mt-3 font-display text-3xl font-bold tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9]">
          Attributes, Events, Colour Modes &amp; Shortcuts<span className="text-[#c1995d]">.</span>
        </h2>
      </div>

      {/* Attributes Table */}
      <div className="overflow-x-auto border border-[#e2e8f0] bg-white dark:border-[#1e293b] dark:bg-[#0f172a]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#0f172a] dark:border-[#1e293b] dark:bg-[#020617]/60 dark:text-[#f1f5f9]">
            <tr>
              <th className="px-4 py-2.5 font-semibold">HTML Attribute</th>
              <th className="px-4 py-2.5 font-semibold">JS Property</th>
              <th className="px-4 py-2.5 font-semibold">Values</th>
              <th className="px-4 py-2.5 font-semibold">Default</th>
              <th className="px-4 py-2.5 font-semibold">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e2e8f0] dark:divide-[#1e293b]">
            {ATTRIBUTES.map((row) => (
              <tr key={row.attr}>
                <td className="px-4 py-2.5 font-mono text-[#7c4d12] dark:text-[#f0c77e]">{row.attr}</td>
                <td className="px-4 py-2.5 font-mono text-[#4338ca] dark:text-[#a5b4fc]">{row.prop}</td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-[#475569] dark:text-[#cbd5e1]">{row.values}</td>
                <td className="px-4 py-2.5 font-mono text-[11px] text-[#475569] dark:text-[#94a3b8]">{row.def}</td>
                <td className="px-4 py-2.5 text-[#475569] dark:text-[#cbd5e1]">{row.desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Events + Colour Modes + Keyboard Shortcuts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="border border-[#e2e8f0] bg-white p-6 dark:border-[#1e293b] dark:bg-[#0f172a]">
          <h3 className="font-display text-sm font-bold text-[#0f172a] dark:text-[#f1f5f9]">
            Custom DOM Events (bubbles &amp; composed)
          </h3>
          <div className="mt-3 space-y-2.5 text-xs">
            {EVENTS.map((ev) => (
              <div key={ev.name} className="border-b border-[#e2e8f0] pb-2 last:border-b-0 last:pb-0 dark:border-[#1e293b]">
                <div className="font-mono font-semibold text-[#7c4d12] dark:text-[#f0c77e]">{ev.name}</div>
                <div className="mt-0.5 font-mono text-[11px] text-[#475569] dark:text-[#94a3b8]">{ev.detail}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="border border-[#e2e8f0] bg-white p-6 dark:border-[#1e293b] dark:bg-[#0f172a]">
            <h3 className="font-display text-sm font-bold text-[#0f172a] dark:text-[#f1f5f9]">
              Colour Modes
            </h3>
            <div className="mt-3 space-y-1.5 text-xs">
              {COLOUR_MODES.map((m) => (
                <div key={m.id} className="flex items-start justify-between gap-3">
                  <span className="font-mono font-semibold text-[#4338ca] dark:text-[#a5b4fc]">
                    [{m.key}] {m.id}
                  </span>
                  <span className="text-right text-[#475569] dark:text-[#cbd5e1]">{m.description}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-[#e2e8f0] bg-white p-6 dark:border-[#1e293b] dark:bg-[#0f172a]">
            <h3 className="font-display text-sm font-bold text-[#0f172a] dark:text-[#f1f5f9]">
              Keyboard Shortcuts
            </h3>
            <div className="mt-3 space-y-1.5 text-xs">
              {SHORTCUTS.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-3">
                  <kbd className="shrink-0 rounded border border-[#e2e8f0] bg-[#f8fafc] px-2 py-0.5 font-mono text-[11px] text-[#0f172a] dark:border-[#334155] dark:bg-[#020617] dark:text-[#f1f5f9]">
                    {s.key}
                  </kbd>
                  <span className="text-right text-[#475569] dark:text-[#cbd5e1]">{s.action}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
