import React, { useState } from 'react';
import { X, Info, Landmark, ChevronDown, ChevronUp, MapPin } from 'lucide-react';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function CollapsibleDescription({ text }) {
  const [expanded, setExpanded] = useState(false);
  if (!text) return null;
  const isLong = text.length > 300;
  const shown = !isLong || expanded ? text : `${text.slice(0, 300)}…`;

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-100/70 p-2.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
      <p>{shown}</p>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium text-amber-600 hover:text-amber-500 dark:text-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          {expanded ? (
            <>
              <span>Show less</span>
              <ChevronUp className="h-3 w-3" aria-hidden="true" />
            </>
          ) : (
            <>
              <span>Show more</span>
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            </>
          )}
        </button>
      )}
    </div>
  );
}

function MetaRow({ label, value }) {
  if (value === undefined || value === null || value === '') return null;
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-200/70 py-1.5 text-xs last:border-b-0 dark:border-slate-800/70">
      <span className="shrink-0 text-slate-500 dark:text-slate-400">{label}</span>
      <span className="break-all text-right font-mono text-slate-800 dark:text-slate-200">
        {String(value)}
      </span>
    </div>
  );
}

export const MetadataPanel = React.memo(function MetadataPanel({ dataset, onClose }) {
  const meta = dataset?.metadata || {};
  const wb = dataset?.worldBounds;
  const lb = dataset?.localBounds;

  const returnSummary = dataset?.returnCounts
    ? Object.entries(dataset.returnCounts)
        .filter(([, count]) => count > 0)
        .map(([ret, count]) => `R${ret}: ${count.toLocaleString()}`)
        .join(' · ')
    : null;

  return (
    <aside
      aria-label="LiDAR Metadata and Heritage Paradata"
      className="lidar-scroll flex h-full w-72 shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 sm:w-80"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
          <Info className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
          <span>Survey Metadata</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close metadata panel"
          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5 p-3.5">
        {/* Technical Point-Cloud Header & Spatial Bounds */}
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <MapPin className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span>CRS &amp; Point-Cloud Geometry</span>
          </h3>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1 dark:border-slate-800 dark:bg-slate-950/50">
            <MetaRow label="File" value={meta.fileName} />
            <MetaRow
              label="Stitched Tiles"
              value={dataset?.tiles?.length > 1 ? `${dataset.tiles.length} tiles` : null}
            />
            <MetaRow label="Format" value={meta.format} />
            <MetaRow label="EPSG" value={meta.epsg} />
            <MetaRow label="CRS" value={meta.crs} />
            <MetaRow label="Points Loaded" value={dataset?.pointCount?.toLocaleString()} />
            <MetaRow
              label="Source Points"
              value={
                meta.sourcePointCount && meta.sourcePointCount !== dataset?.pointCount
                  ? meta.sourcePointCount.toLocaleString()
                  : null
              }
            />
            <MetaRow label="Point Density" value={meta.pointDensity} />
            <MetaRow label="Spatial Tiles" value={dataset?.chunks?.length} />
            <MetaRow label="Returns" value={returnSummary} />
            <MetaRow
              label="Extent (m)"
              value={
                lb
                  ? `${lb.size[0].toFixed(1)} × ${lb.size[1].toFixed(1)} × ${lb.size[2].toFixed(1)}`
                  : null
              }
            />
            <MetaRow
              label="Easting (X)"
              value={wb ? `${wb.min[0].toFixed(1)} – ${wb.max[0].toFixed(1)}` : null}
            />
            <MetaRow
              label="Northing (Y)"
              value={wb ? `${wb.min[1].toFixed(1)} – ${wb.max[1].toFixed(1)}` : null}
            />
            <MetaRow
              label="Elevation (Z)"
              value={wb ? `${wb.min[2].toFixed(2)} – ${wb.max[2].toFixed(2)} m` : null}
            />
            <MetaRow label="File Size" value={formatBytes(meta.fileSize)} />
            <MetaRow label="Sensor / SW" value={meta.sensor} />
          </div>
        </section>

        {/* Heritage & Survey Paradata */}
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Landmark className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span>Heritage Paradata</span>
          </h3>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1 dark:border-slate-800 dark:bg-slate-950/50">
            <MetaRow label="HER Ref" value={meta.herRef} />
            <MetaRow label="NHLE List" value={meta.nhleRef} />
            <MetaRow label="Accession ID" value={meta.accessionId || 'Unassigned'} />
            <MetaRow label="Survey Date" value={meta.captureDate} />
            <MetaRow label="Licence" value={meta.licence} />
          </div>
          <CollapsibleDescription text={meta.description || meta.surveyNotes} />
        </section>
      </div>
    </aside>
  );
});
