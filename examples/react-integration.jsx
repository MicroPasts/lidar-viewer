import React, { useState } from 'react';
import { LidarViewer, COLOUR_MODES } from '@micropasts/lidar-viewer';

export default function ReactIntegrationExample() {
  const [colourMode, setColourMode] = useState('elevation');
  const [pointBudget, setPointBudget] = useState(2000000);
  const [showMetadata, setShowMetadata] = useState(true);
  const [showProfile, setShowProfile] = useState(false);

  return (
    <div style={{ padding: '1.5rem', background: '#020617', minHeight: '100vh', color: '#f8fafc' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem', alignItems: 'center' }}>
        <h1 style={{ margin: 0, fontSize: '1.125rem' }}>React LiDAR Viewer Integration</h1>

        <select value={colourMode} onChange={(e) => setColourMode(e.target.value)}>
          {COLOUR_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>

        <select value={pointBudget} onChange={(e) => setPointBudget(Number(e.target.value))}>
          <option value={250000}>250k points</option>
          <option value={1000000}>1M points</option>
          <option value={2000000}>2M points</option>
        </select>

        <button type="button" onClick={() => setShowProfile((v) => !v)}>
          {showProfile ? 'Hide Profile' : 'Show Profile'}
        </button>

        <button type="button" onClick={() => setShowMetadata((v) => !v)}>
          {showMetadata ? 'Hide Metadata' : 'Show Metadata'}
        </button>
      </div>

      <div style={{ height: '640px', width: '100%' }}>
        <LidarViewer
          src="synthetic://chalk-downland"
          theme="dark"
          colourMode={colourMode}
          pointBudget={pointBudget}
          showMetadata={showMetadata}
          showProfile={showProfile}
          onLidarLoaded={(detail) => console.log('Loaded:', detail)}
          onCameraChange={(detail) => console.log('Camera:', detail)}
          onFilterChange={(detail) => console.log('Filter:', detail)}
          onProfileChange={(detail) => console.log('Profile:', detail)}
          onLidarError={(detail) => console.error('Error:', detail)}
        />
      </div>
    </div>
  );
}
