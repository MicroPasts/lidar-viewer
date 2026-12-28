import React from 'react';

export function FullScreenViewerPage({ siteDark = true }) {
  return (
    <main className="h-[calc(100vh-77px)] w-full p-2 sm:p-3">
      <micropasts-lidar-viewer
        src="synthetic://chalk-downland"
        theme={siteDark ? 'dark' : 'light'}
        colour-mode="elevation"
        point-budget="2000000"
        show-metadata="true"
        show-profile="true"
        className="block h-full w-full"
      />
    </main>
  );
}
