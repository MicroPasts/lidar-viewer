import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clipboard,
  ShieldCheck,
  Trees,
  Activity,
  Compass,
  Landmark,
  Layers,
} from 'lucide-react';
import { COLOUR_MODES } from '@micropasts/lidar-viewer';
import { ApiReference } from './ApiReference';
import { CodeExamples } from './CodeExamples';

const QUICK_HTML = `<script type="module">
  import '@micropasts/lidar-viewer';
</script>

<micropasts-lidar-viewer
  src="synthetic://chalk-downland"
  theme="dark"
  colour-mode="elevation"
  point-budget="2000000"
  show-map="false"
  show-profile="false"
  style="display: block; height: 640px;"
></micropasts-lidar-viewer>`;

const CAPABILITIES = [
  {
    num: '01',
    category: 'ENCAPSULATION',
    icon: ShieldCheck,
    title: 'Shadow DOM Web Component',
    role: 'Zero host CSS bleed, zero backend',
    description:
      'Compiled Tailwind CSS and MapLibre styles are injected directly into an open ShadowRoot via adoptedStyleSheets so host stylesheets never collide.',
    tags: ['Shadow DOM', 'ES + UMD', 'React 18/19'],
  },
  {
    num: '02',
    category: 'DECOMPRESSION',
    icon: Layers,
    title: 'Multi-Tile LAZ & LAS Mosaics',
    role: 'Built-in laz-perf WASM + Float64 RTC',
    description:
      'Drop one or multiple compressed .laz, .copc.laz, .las, .ply, or .xyz files at once—stitched edge-to-edge into a single jitter-free coordinate frame.',
    tags: ['LAZ / COPC', 'EPSG:27700', 'Multi-Tile'],
  },
  {
    num: '03',
    category: 'LANDSCAPE',
    icon: Trees,
    title: 'Canopy Stripping (ASPRS)',
    role: 'Bare-earth micro-topography in one click',
    description:
      'Toggle individual ASPRS point classes or press G for instant Ground-Only bare-earth filtering to uncover barrows and ramparts beneath woodland.',
    tags: ['ASPRS Classes', 'Hillshade', 'LRM Ramp'],
  },
  {
    num: '04',
    category: 'HERITAGE GIS',
    icon: Landmark,
    title: 'MapLibre & Historic England',
    role: 'Live NHLE Scheduled Monuments in 2D & 3D',
    description:
      'Sync a free MapLibre GL context map (Carto / OpenTopoMap / OSM) with live Historic England Scheduled Monument polygons draped directly over the 3D terrain.',
    tags: ['MapLibre GL', 'NHLE WFS/REST', '3D Drape'],
  },
  {
    num: '05',
    category: 'ANALYSIS',
    icon: Activity,
    title: 'Elevation Profile Transects',
    role: 'Linked 2D cross-sections & 3D cursor',
    description:
      'Draw interactive A → B transects across ditches, banks, and ridge-and-furrow strips with hover elevation readouts and 3D point-to-point distance measurement.',
    tags: ['Transect', '3D Measure', 'Clip Slab'],
  },
  {
    num: '06',
    category: 'PARADATA',
    icon: Compass,
    title: 'CRS & Heritage Paradata',
    role: 'Built for museum & HER archives',
    description:
      'Inspect EPSG/CRS headers, world bounds, pulse return counts, HER/NHLE references, accession IDs, and auto-collapsing survey notes (> 300 chars).',
    tags: ['CRS / WKT', 'HER / NHLE', 'Accessible'],
  },
];

export function HomePage({ siteDark = false, onNavigate, onJump }) {
  const [copiedInstall, setCopiedInstall] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);

  const [viewerTheme, setViewerTheme] = useState(siteDark ? 'dark' : 'light');
  const [colourMode, setColourMode] = useState('elevation');
  const [pointBudget, setPointBudget] = useState(2000000);
  const [showMetadata, setShowMetadata] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [lastEvent, setLastEvent] = useState('Waiting for lidar-loaded…');

  const viewerRef = useRef(null);

  useEffect(() => {
    setViewerTheme(siteDark ? 'dark' : 'light');
  }, [siteDark]);

  useEffect(() => {
    const el = viewerRef.current;
    if (!el) return;

    const onLoaded = (e) => {
      const d = e.detail || {};
      setLastEvent(
        `lidar-loaded: ${(d.pointCount || 0).toLocaleString()} pts (${d.metadata?.epsg || 'local'}${d.isSynthetic ? ', procedural' : ''})`
      );
    };
    const onCamera = (e) => {
      const d = e.detail || {};
      setLastEvent(`camera-change: yaw ${d.yawDeg}° · pitch ${d.pitchDeg}° · dist ${d.distance}m`);
    };
    const onFilter = (e) => {
      const d = e.detail || {};
      setLastEvent(
        `filter-change: mode=${d.colourMode} · ramp=${d.elevationRamp} · groundOnly=${d.groundOnly}`
      );
    };
    const onProfile = (e) => {
      const d = e.detail || {};
      setLastEvent(
        `profile-change: length ${d.distance}m · ΔZ ${d.reliefDelta}m (${d.sampleCount} pts)`
      );
    };
    const onError = (e) => {
      setLastEvent(`lidar-error: ${e.detail?.message}`);
    };

    el.addEventListener('lidar-loaded', onLoaded);
    el.addEventListener('camera-change', onCamera);
    el.addEventListener('filter-change', onFilter);
    el.addEventListener('profile-change', onProfile);
    el.addEventListener('lidar-error', onError);

    return () => {
      el.removeEventListener('lidar-loaded', onLoaded);
      el.removeEventListener('camera-change', onCamera);
      el.removeEventListener('filter-change', onFilter);
      el.removeEventListener('profile-change', onProfile);
      el.removeEventListener('lidar-error', onError);
    };
  }, []);

  const copyText = async (text, setter) => {
    await navigator.clipboard.writeText(text);
    setter(true);
    setTimeout(() => setter(false), 1800);
  };

  return (
    <div id="top" className="bg-[#f8fafc] text-[#0f172a] dark:bg-[#020617] dark:text-[#f1f5f9]">
      {/* Editorial Hero (linked-art-toolkit rhythm & palette) */}
      <section className="mx-auto max-w-[1360px] px-5 pt-16 pb-20 sm:px-14 lg:pt-20 lg:pb-24">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
              <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
              <span>OPEN TOOLS FOR LANDSCAPE ARCHAEOLOGY</span>
              <span className="ml-2 text-[9px] text-[#475569] dark:text-[#a7b5ca]">
                MIT · ZERO BACKEND
              </span>
            </div>

            <h1 className="mt-6 font-display text-4xl font-bold leading-[1.12] tracking-[-0.055em] text-[#0f172a] dark:text-[#f1f5f9] sm:text-6xl">
              See beneath the <em className="not-italic text-[#4338ca] dark:text-[#a5b4fc]">canopy</em>
              <br />
              in your browser<span className="text-[#c1995d]">.</span>
            </h1>

            <p className="mt-6 text-base font-bold text-[#0f172a] dark:text-[#f1f5f9]">
              Good landscape stories start with bare-earth relief.
            </p>
            <p className="mt-2.5 max-w-[540px] text-[14px] leading-[1.85] text-[#475569] dark:text-[#cbd5e1]">
              Built for MicroPasts projects and shared openly with archaeologists and museum teams,{' '}
              <code className="font-mono text-[13px] text-[#7c4d12] dark:text-[#f0c77e]">
                @micropasts/lidar-viewer
              </code>{' '}
              renders multi-tile <code className="font-mono text-[13px]">.laz</code> /{' '}
              <code className="font-mono text-[13px]">.las</code> point clouds, strips tree canopy,
              and drapes live Historic England Scheduled Monuments—all client-side inside an isolated
              Shadow DOM web component.
            </p>

            {/* Primary & Secondary Actions */}
            <div className="mt-8 flex flex-wrap items-center gap-6">
              <button
                type="button"
                onClick={() => onNavigate('#/viewer')}
                className="inline-flex items-center justify-center gap-5 rounded-[3px] bg-[#4338ca] px-5 py-3.5 text-xs font-bold text-white transition-colors hover:bg-[#312e81]"
              >
                Launch full-screen viewer <ArrowDownRight size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onJump('live-demo')}
                className="inline-flex items-center gap-2.5 text-xs font-bold text-[#0f172a] transition-colors hover:text-[#94621e] dark:text-[#f1f5f9] dark:hover:text-[#f0c77e]"
              >
                Try interactive demo <ArrowDown size={15} aria-hidden="true" />
              </button>
            </div>

            {/* Install command bar */}
            <div className="mt-8 flex max-w-md items-center justify-between gap-3 border border-[#e2e8f0] bg-[#f1f5f9] px-3.5 py-2.5 dark:border-[#1e293b] dark:bg-[#0f172a]">
              <code className="font-mono text-[11px] font-medium text-[#7c4d12] dark:text-[#f0c77e]">
                npm install @micropasts/lidar-viewer
              </code>
              <button
                type="button"
                onClick={() => copyText('npm install @micropasts/lidar-viewer', setCopiedInstall)}
                aria-label="Copy npm install command"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#475569] hover:text-[#0f172a] dark:text-[#cbd5e1] dark:hover:text-white"
              >
                {copiedInstall ? <Check size={14} className="text-emerald-600 dark:text-emerald-400" /> : <Clipboard size={14} />}
              </button>
            </div>
          </div>

          {/* Right Column: Framed Quick-Start HTML Card (linked-art-toolkit hero-visual style) */}
          <div className="relative lg:col-span-5">
            <div className="relative border border-[#c7d2fe] bg-[#eef2ff] p-6 dark:border-[#1e293b] dark:bg-[#11172e]">
              <div className="mp-grid-backdrop pointer-events-none absolute inset-0 opacity-30" aria-hidden="true" />
              <div className="relative mb-3 flex items-center justify-between font-mono text-[9px] font-semibold uppercase tracking-[0.06em] text-[#312e81] dark:text-[#a5b4fc]">
                <span>DROP-IN WEB COMPONENT</span>
                <span>SHADOW DOM · ZERO LEAK</span>
              </div>

              <div className="relative border border-[#cbd5e1] bg-white shadow-lg shadow-indigo-950/10 dark:border-[#1e293b] dark:bg-[#0f172a]">
                <div className="flex h-8 items-center justify-between border-b border-[#cbd5e1] bg-[#f1f5f9] px-3 font-mono text-[10px] text-[#475569] dark:border-[#1e293b] dark:bg-[#020617]/60 dark:text-[#a7b5ca]">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d7ac91]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-[#e2c99f]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-[#cad3cc]" />
                  </div>
                  <span>micropasts-lidar-viewer / html</span>
                  <button
                    type="button"
                    onClick={() => copyText(QUICK_HTML, setCopiedHtml)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#4338ca] hover:text-[#94621e] dark:text-[#a5b4fc] dark:hover:text-[#f0c77e]"
                  >
                    {copiedHtml ? <Check size={12} /> : <Clipboard size={12} />}
                    {copiedHtml ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-[1.65] text-[#0f172a] dark:text-[#cbd5e1]">
                  <code>{QUICK_HTML}</code>
                </pre>
              </div>

              <div className="relative mt-3.5 flex items-center justify-between font-mono text-[9px] font-semibold uppercase tracking-[0.06em] text-[#312e81] dark:text-[#a7b5ca]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#818cf8]" aria-hidden="true" />
                  ES · UMD · REACT JSX
                </span>
                <span>WORKS OFFLINE</span>
              </div>

              {/* Archival Stamp (linked-art-toolkit signature detail) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-4 -bottom-5 hidden h-[74px] w-[74px] rotate-12 flex-col items-center justify-center rounded-full border border-[#bd975d] bg-[#f6f1e4] text-center font-mono text-[7px] font-bold leading-[1.1] text-[#80643d] shadow-sm sm:flex"
              >
                <span>OPEN</span>
                <strong className="text-[10px]">
                  BY
                  <br />
                  DESIGN
                </strong>
                <span className="text-[11px]">✳</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Connected Pipeline Strip (linked-art-toolkit .pipeline-wrap) */}
      <div className="border-y border-[#e2e8f0] bg-white dark:border-[#1e293b] dark:bg-[#0f172a]">
        <div className="mx-auto flex min-h-[72px] max-w-[1360px] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-14">
          <span className="hidden items-center gap-2.5 font-mono text-[9px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#a7b5ca] xl:inline-flex">
            ONE CONNECTED WORKFLOW <ArrowRight size={14} aria-hidden="true" />
          </span>
          <span className="font-mono text-[10px] font-semibold text-[#7c4d12] dark:text-[#f0c77e]">
            01 <b className="ml-1 font-sans text-[11px] font-semibold text-[#0f172a] dark:text-[#f1f5f9]">Drop LAZ / LAS Mosaic</b>
          </span>
          <span className="hidden text-[#a7b3aa] sm:inline" aria-hidden="true">→</span>
          <span className="font-mono text-[10px] font-semibold text-[#7c4d12] dark:text-[#f0c77e]">
            02 <b className="ml-1 font-sans text-[11px] font-semibold text-[#0f172a] dark:text-[#f1f5f9]">Strip Canopy (Bare Earth)</b>
          </span>
          <span className="hidden text-[#a7b3aa] sm:inline" aria-hidden="true">→</span>
          <span className="font-mono text-[10px] font-semibold text-[#7c4d12] dark:text-[#f0c77e]">
            03 <b className="ml-1 font-sans text-[11px] font-semibold text-[#0f172a] dark:text-[#f1f5f9]">Overlay Historic England NHLE</b>
          </span>
          <span className="hidden text-[#a7b3aa] sm:inline" aria-hidden="true">→</span>
          <span className="font-mono text-[10px] font-semibold text-[#7c4d12] dark:text-[#f0c77e]">
            04 <b className="ml-1 font-sans text-[11px] font-semibold text-[#0f172a] dark:text-[#f1f5f9]">Slice Transects &amp; Measure</b>
          </span>
        </div>
      </div>

      {/* Live Interactive Viewer Showcase (framed in linked-art-toolkit hero-visual style) */}
      <section id="live-demo" className="mx-auto max-w-[1360px] scroll-mt-24 px-5 pt-20 pb-16 sm:px-14">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
              <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
              <span>LIVE PLAYGROUND</span>
              <span className="text-[#475569] dark:text-[#a7b5ca]">/ 01</span>
            </div>
            <h2 className="mt-4 font-display text-3xl font-bold leading-[1.15] tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9] sm:text-4xl">
              Wessex Chalk Downland<span className="text-[#c1995d]">.</span>
            </h2>
            <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#475569] dark:text-[#cbd5e1]">
              Press <kbd className="border border-[#e2e8f0] bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-[#1e293b] dark:bg-[#0f172a]">G</kbd>{' '}
              to strip the woodland canopy, click <strong>Map</strong> (<kbd className="border border-[#e2e8f0] bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-[#1e293b] dark:bg-[#0f172a]">B</kbd>)
              for MapLibre + live Historic England Scheduled Monuments, or drag-and-drop one or multiple local{' '}
              <code className="font-mono text-[#7c4d12] dark:text-[#f0c77e]">.laz</code> /{' '}
              <code className="font-mono text-[#7c4d12] dark:text-[#f0c77e]">.las</code> tiles straight onto the viewport.
            </p>
          </div>

          {/* External Host Attribute Controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Viewer Theme"
              value={viewerTheme}
              onChange={(e) => setViewerTheme(e.target.value)}
              className="rounded-[3px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[#0f172a] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9]"
            >
              <option value="dark">Theme: Dark</option>
              <option value="light">Theme: Light</option>
              <option value="auto">Theme: Auto</option>
            </select>

            <select
              aria-label="Viewer Colour Mode"
              value={colourMode}
              onChange={(e) => setColourMode(e.target.value)}
              className="rounded-[3px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[#0f172a] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9]"
            >
              {COLOUR_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  Colour: {m.shortLabel}
                </option>
              ))}
            </select>

            <select
              aria-label="Point Budget"
              value={pointBudget}
              onChange={(e) => setPointBudget(Number(e.target.value))}
              className="rounded-[3px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[#0f172a] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9]"
            >
              <option value={150000}>Budget: 150k pts</option>
              <option value={500000}>Budget: 500k pts</option>
              <option value={2000000}>Budget: 2M pts</option>
              <option value={5000000}>Budget: 5M pts (Full)</option>
            </select>

            <button
              type="button"
              onClick={() => setShowProfile((v) => !v)}
              className="rounded-[3px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 font-semibold text-[#0f172a] transition-colors hover:border-[#4338ca]/50 hover:text-[#94621e] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9] dark:hover:text-[#f0c77e]"
            >
              {showProfile ? 'Hide Profile' : 'Show Profile'}
            </button>

            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className="rounded-[3px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 font-semibold text-[#0f172a] transition-colors hover:border-[#4338ca]/50 hover:text-[#94621e] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9] dark:hover:text-[#f0c77e]"
            >
              {showMap ? 'Hide Map & NHLE' : 'Show Map & NHLE'}
            </button>

            <button
              type="button"
              onClick={() => setShowMetadata((v) => !v)}
              className="rounded-[3px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 font-semibold text-[#0f172a] transition-colors hover:border-[#4338ca]/50 hover:text-[#94621e] dark:border-[#1e293b] dark:bg-[#0f172a] dark:text-[#f1f5f9] dark:hover:text-[#f0c77e]"
            >
              {showMetadata ? 'Hide Metadata' : 'Show Metadata'}
            </button>
          </div>
        </div>

        {/* Linked Art Toolkit Indigo Framed Showcase */}
        <figure className="relative overflow-hidden border border-[#c7d2fe] bg-[#eef2ff] p-4 sm:p-6 dark:border-[#1e293b] dark:bg-[#11172e]">
          <div className="mp-grid-backdrop pointer-events-none absolute inset-0 opacity-30" aria-hidden="true" />
          <div className="relative mb-3 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#312e81] dark:text-[#a5b4fc]">
            <span>THE LANDSCAPE, REVEALED</span>
            <span>FIG. 01 — INTERACTIVE POINT CLOUD</span>
          </div>

          <div className="relative border border-[#cbd5e1] bg-white shadow-xl shadow-indigo-950/10 dark:border-[#1e293b] dark:bg-[#0f172a]">
            <div className="flex h-8 items-center justify-between border-b border-[#cbd5e1] bg-[#f1f5f9] px-3 font-mono text-[10px] text-[#475569] dark:border-[#1e293b] dark:bg-[#020617]/60 dark:text-[#a7b5ca]">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2 w-2 rounded-full bg-[#d7ac91]" />
                <span className="h-2 w-2 rounded-full bg-[#e2c99f]" />
                <span className="h-2 w-2 rounded-full bg-[#cad3cc]" />
              </div>
              <span>micropasts-lidar-viewer / {colourMode}</span>
              <button
                type="button"
                onClick={() => onNavigate('#/viewer')}
                title="Open full-screen viewer"
                className="text-xs hover:text-[#4338ca] dark:hover:text-[#a5b4fc]"
              >
                ↗
              </button>
            </div>

            <div className="h-[640px] w-full">
              <micropasts-lidar-viewer
                ref={viewerRef}
                src="synthetic://chalk-downland"
                theme={viewerTheme}
                colour-mode={colourMode}
                point-budget={String(pointBudget)}
                show-metadata={String(showMetadata)}
                show-profile={String(showProfile)}
                show-map={String(showMap)}
                className="block h-full w-full"
              />
            </div>
          </div>

          <figcaption className="relative mt-3.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-[#312e81] dark:text-[#a7b5ca]">
            <span className="inline-flex items-center gap-2 truncate">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#818cf8]" aria-hidden="true" />
              <span className="truncate normal-case">{lastEvent}</span>
            </span>
            <span>SHADOWROOT: OPEN · EPSG:27700 RTC</span>
          </figcaption>
        </figure>
      </section>

      {/* Capabilities Grid (linked-art-toolkit .tool-card style) */}
      <section className="mx-auto max-w-[1360px] px-5 pt-8 pb-24 sm:px-14">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-8">
          <div>
            <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
              <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
              <span>CAPABILITIES</span>
              <span className="text-[#475569] dark:text-[#a7b5ca]">/ 02</span>
            </div>
            <h2 className="mt-4 font-display text-3xl font-bold leading-[1.15] tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9] sm:text-5xl">
              Built for heritage
              <br />
              <em className="not-italic text-[#4338ca] dark:text-[#a5b4fc]">researchers</em>
              <span className="text-[#c1995d]">.</span>
            </h2>
          </div>
          <p className="max-w-[300px] text-[13px] leading-[1.8] text-[#475569] dark:text-[#cbd5e1]">
            Six focused capabilities, one lightweight web component. Drop into static pages, React
            apps, or museum portals with no backend server.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c) => {
            const Icon = c.icon;
            return (
              <article
                key={c.num}
                className="flex flex-col border border-[#e2e8f0] bg-white p-6 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-indigo-950/5 dark:border-[#1e293b] dark:bg-[#0f172a]"
              >
                <div className="flex items-center justify-between font-mono text-[8px] font-semibold uppercase tracking-[0.05em] text-[#475569] dark:text-[#a7b5ca]">
                  <span className="inline-flex items-center gap-1.5 text-[#4338ca] dark:text-[#a5b4fc]">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#818cf8]" aria-hidden="true" />
                    {c.category}
                  </span>
                  <span>{c.num} / 06</span>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-bold tracking-[-0.04em] text-[#0f172a] dark:text-[#f1f5f9]">
                    {c.title}
                  </h3>
                  <Icon className="h-4 w-4 shrink-0 text-[#475569] dark:text-[#a7b5ca]" aria-hidden="true" />
                </div>

                <p className="mt-2 text-[11px] font-bold text-[#7c4d12] dark:text-[#f0c77e]">{c.role}</p>
                <p className="mt-2 flex-1 text-xs leading-[1.75] text-[#475569] dark:text-[#cbd5e1]">
                  {c.description}
                </p>

                <div className="mt-5 flex flex-wrap gap-1.5 border-t border-[#e2e8f0] pt-4 dark:border-[#1e293b]">
                  {c.tags.map((tag) => (
                    <span
                      key={tag}
                      className="bg-[#f1f5f9] px-2 py-1 text-[9px] font-semibold text-[#475569] dark:bg-[#1e293b] dark:text-[#cbd5e1]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Indigo-Tinted 4-Column Workflow Band (linked-art-toolkit .workflow) */}
      <section
        id="workflow"
        className="scroll-mt-20 border-y border-[#e0e7ff] bg-[#eef2ff] py-20 dark:border-[#1e293b] dark:bg-[#11172e]"
      >
        <div className="mx-auto max-w-[1360px] px-5 sm:px-14">
          <div className="flex flex-wrap items-end justify-between gap-8">
            <div>
              <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
                <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
                <span>THE WORKFLOW</span>
                <span className="text-[#475569] dark:text-[#a7b5ca]">/ 03</span>
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold leading-[1.15] tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9] sm:text-5xl">
                From raw LiDAR tiles
                <br />
                <em className="not-italic text-[#4338ca] dark:text-[#a5b4fc]">to archaeological insight</em>
                <span className="text-[#c1995d]">.</span>
              </h2>
            </div>
            <p className="max-w-[290px] text-[13px] leading-[1.8] text-[#475569] dark:text-[#cbd5e1]">
              Start with UK Environment Agency DEFRA tiles, museum scans, or open COPC/EPT archives—all
              processed locally with zero upload.
            </p>
          </div>

          <div className="mt-12 flex items-center justify-between border-b border-[#c7d2fe] pb-4 font-mono text-[10px] font-bold uppercase tracking-[0.07em] text-[#4338ca] dark:border-[#1e293b] dark:text-[#a5b4fc]">
            <span>HOW A TYPICAL SURVEY SESSION FLOWS</span>
            <ArrowDownRight size={16} aria-hidden="true" />
          </div>

          <div className="grid gap-6 pt-7 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0">
            {[
              {
                step: '01 / BRING TILES',
                title: 'Drop one or many files',
                body: 'Drag adjacent .laz, .las, .ply, or .xyz files directly onto the canvas or stitch extra tiles with + Tiles.',
                code: 'LAZ · LAS · COPC · EPT · PLY · XYZ',
              },
              {
                step: '02 / REVEAL RELIEF',
                title: 'Strip the tree canopy',
                body: 'Press G for Ground-Only bare earth, then switch to Hillshade or Local Relief (LRM) to sharpen faint earthworks.',
                code: 'GROUND ONLY (G) → HILLSHADE (5)',
              },
              {
                step: '03 / CONTEXTUALISE',
                title: 'Overlay Historic England',
                body: 'Open the MapLibre context map (B) to fetch live NHLE Scheduled Monument polygons and drape them directly in 3D.',
                code: 'MAPLIBRE GL · NHLE FEATURESERVER',
              },
              {
                step: '04 / MEASURE & SHARE',
                title: 'Slice & embed anywhere',
                body: 'Extract cross-section elevation profiles (P), take 3D measurements, save PNG snapshots, or embed via Shadow DOM.',
                code: '<MICROPASTS-LIDAR-VIEWER>',
              },
            ].map((item, idx) => (
              <div
                key={item.step}
                className={`${
                  idx > 0 ? 'lg:border-l lg:border-[#dbe2f4] lg:pl-6 dark:lg:border-[#1e293b]' : ''
                } ${idx < 3 ? 'lg:pr-6' : ''}`}
              >
                <span className="font-mono text-[9px] font-semibold uppercase text-[#4338ca] dark:text-[#a5b4fc]">
                  {item.step}
                </span>
                <h3 className="mt-4 font-display text-base font-bold tracking-[-0.03em] text-[#0f172a] dark:text-[#f1f5f9]">
                  {item.title}
                </h3>
                <p className="mt-2.5 text-xs leading-[1.75] text-[#475569] dark:text-[#cbd5e1]">
                  {item.body}
                </p>
                <code className="mt-4 block font-mono text-[9px] font-semibold text-[#7c4d12] dark:text-[#f0c77e]">
                  {item.code}
                </code>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* API Reference & Code Examples */}
      <main className="mx-auto max-w-[1360px] space-y-20 px-5 py-20 sm:px-14">
        <ApiReference />
        <CodeExamples />

        {/* Open By Design About Row (linked-art-toolkit .about) */}
        <section className="grid items-center gap-8 border-t border-[#e2e8f0] pt-16 dark:border-[#1e293b] md:grid-cols-[80px_1.3fr_1fr]">
          <div
            aria-hidden="true"
            className="grid h-[62px] w-[62px] place-items-center rounded-full bg-[#eef2ff] text-3xl text-[#4f46e5] dark:bg-[#11172e] dark:text-[#a5b4fc]"
          >
            ✳
          </div>
          <div>
            <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
              <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
              <span>OPEN BY DESIGN</span>
              <span className="text-[#475569] dark:text-[#a7b5ca]">/ 06</span>
            </div>
            <h2 className="mt-3 font-display text-3xl font-bold leading-[1.15] tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9]">
              For the landscapes.
              <br />
              <em className="not-italic text-[#4338ca] dark:text-[#a5b4fc]">And the people studying them.</em>
            </h2>
          </div>
          <div className="text-[13px] leading-[1.9] text-[#475569] dark:text-[#cbd5e1]">
            <p>
              We believe archaeological LiDAR should be effortless to inspect without desktop GIS
              installs or cloud lock-in. Made by MicroPasts for our projects and the wider cultural
              heritage community.
            </p>
            <a
              href="https://github.com/micropasts"
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 font-bold text-[#0f172a] transition-colors hover:text-[#94621e] dark:text-[#f1f5f9] dark:hover:text-[#f0c77e]"
            >
              Get to know MicroPasts <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
