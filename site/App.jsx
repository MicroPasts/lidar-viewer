import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { HomePage } from './components/HomePage';
import { DocsPage } from './components/DocsPage';
import { DefraToolsPage } from './components/DefraToolsPage';
import { FullScreenViewerPage } from './components/FullScreenViewerPage';

const VALID_ROUTES = new Set(['#/', '#/docs', '#/defra', '#/viewer']);

function normalizeHash() {
  const h = window.location.hash || '#/';
  return VALID_ROUTES.has(h) ? h : '#/';
}

export default function App() {
  const [route, setRoute] = useState(normalizeHash);
  const [dark, setDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    const meta = document.head.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#020617' : '#f8fafc');
  }, [dark]);

  useEffect(() => {
    const onHashChange = () => setRoute(normalizeHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (nextRoute) => {
    if (window.location.hash !== nextRoute) {
      window.location.hash = nextRoute;
    }
    setRoute(nextRoute);
    window.scrollTo(0, 0);
  };

  const jumpTo = (sectionId) => {
    if (route !== '#/') {
      navigate('#/');
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#0f172a] transition-colors duration-200 dark:bg-[#020617] dark:text-[#f1f5f9]">
      <Navbar
        currentRoute={route}
        onNavigate={navigate}
        onJump={jumpTo}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
      />

      {route === '#/' && <HomePage siteDark={dark} onNavigate={navigate} onJump={jumpTo} />}
      {route === '#/docs' && <DocsPage />}
      {route === '#/defra' && <DefraToolsPage siteDark={dark} onNavigate={navigate} />}
      {route === '#/viewer' && <FullScreenViewerPage siteDark={dark} />}

      {route !== '#/viewer' && (
        <footer className="bg-[#2c1f6d] text-[#e8efe8] dark:bg-[#110e2a]">
          <div className="mx-auto max-w-[1360px] px-5 pt-14 pb-14 sm:px-14">
            <div className="grid gap-8 sm:grid-cols-2 md:grid-cols-5">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-start gap-2.5 self-start text-white"
              >
                <img
                  src={`${import.meta.env.BASE_URL}logos/micropasts-logo.jpg`}
                  alt="MicroPasts logo"
                  className="h-[42px] w-[42px] shrink-0 rounded-[6px] object-cover"
                />
                <span className="flex flex-col">
                  <span className="font-display text-[21px] font-extrabold leading-[0.85] tracking-[-1.1px]">
                    micro<span className="font-medium">pasts</span>
                  </span>
                  <small className="mt-2 block font-mono text-[8px] font-bold uppercase leading-none tracking-[1px] text-[#cbc5e8]">
                    LIDAR VIEWER
                  </small>
                </span>
              </a>

              <p className="text-[11px] leading-[1.9] text-[#ddd9ef]">
                Open browser-first tools for richer, more connected archaeological and museum LiDAR.
              </p>

              <div className="flex flex-col gap-2 text-[11px]">
                <span className="mb-1 font-mono text-[9px] font-semibold uppercase tracking-[0.05em] text-[#cbc5e8]">
                  EXPLORE
                </span>
                <button
                  type="button"
                  onClick={() => jumpTo('live-demo')}
                  className="w-fit text-left transition-colors hover:text-[#f0c77e]"
                >
                  Interactive viewer
                </button>
                <button
                  type="button"
                  onClick={() => jumpTo('workflow')}
                  className="w-fit text-left transition-colors hover:text-[#f0c77e]"
                >
                  The workflow
                </button>
                <button
                  type="button"
                  onClick={() => navigate('#/defra')}
                  className="w-fit text-left transition-colors hover:text-[#f0c77e]"
                >
                  DEFRA API data fetcher
                </button>
                <button
                  type="button"
                  onClick={() => jumpTo('api-reference')}
                  className="w-fit text-left transition-colors hover:text-[#f0c77e]"
                >
                  API reference
                </button>
              </div>

              <div className="flex flex-col gap-2 text-[11px]">
                <span className="mb-1 font-mono text-[9px] font-semibold uppercase tracking-[0.05em] text-[#cbc5e8]">
                  ELSEWHERE
                </span>
                <a
                  href="https://github.com/MicroPasts/lidar-viewer"
                  target="_blank"
                  rel="noreferrer"
                  className="w-fit transition-colors hover:text-[#f0c77e]"
                >
                  GitHub ↗
                </a>
                <a
                  href="https://www.npmjs.com/package/@micropasts/lidar-viewer"
                  target="_blank"
                  rel="noreferrer"
                  className="w-fit transition-colors hover:text-[#f0c77e]"
                >
                  npm ↗
                </a>
                <a
                  href="https://historicengland.org.uk/listing/the-list/"
                  target="_blank"
                  rel="noreferrer"
                  className="w-fit transition-colors hover:text-[#f0c77e]"
                >
                  Historic England NHLE ↗
                </a>
              </div>

              <div className="flex flex-col gap-2 text-[11px]">
                <span className="mb-1 font-mono text-[9px] font-semibold uppercase tracking-[0.05em] text-[#cbc5e8]">
                  THE DETAILS
                </span>
                <p className="leading-[1.9] text-[#ddd9ef]">
                  Open source · MIT
                  <br />
                  Browser-first · Shadow DOM
                  <br />
                  Client-side LAZ + MapLibre
                </p>
              </div>
            </div>

            <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-[#554790] pt-5 font-mono text-[9px] font-semibold uppercase tracking-[0.05em] text-[#cbc5e8]">
              <span>© MICROPASTS &nbsp; / &nbsp; MADE FOR OPEN CULTURAL HERITAGE</span>
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="transition-colors hover:text-[#f0c77e]"
              >
                BACK TO TOP ↑
              </a>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
