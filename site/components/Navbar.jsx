import React from 'react';
import { ArrowUpRight, Github, Moon, Sun } from 'lucide-react';

export function Navbar({ currentRoute, onNavigate, onJump, dark, onToggleDark }) {
  return (
    <header className="sticky top-0 z-50 border-b border-[#cbd5e1] bg-white/95 backdrop-blur transition-colors dark:border-[#1e293b] dark:bg-[#0f172a]/95">
      <div className="mx-auto flex min-h-[76px] max-w-[1440px] flex-wrap items-center gap-4 px-5 py-3 sm:px-10">
        {/* MicroPasts Brand Lockup (linked-art-toolkit style) */}
        <a
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('#/');
          }}
          aria-label="MicroPasts LiDAR Viewer home"
          className="inline-flex shrink-0 items-center gap-2.5 text-[#0f172a] dark:text-[#f1f5f9]"
        >
          <img
            src={`${import.meta.env.BASE_URL}logos/micropasts-logo.jpg`}
            alt="MicroPasts logo"
            className="h-[42px] w-[42px] shrink-0 rounded-[6px] object-cover shadow-sm"
          />
          <span className="flex flex-col">
            <span className="font-display text-[21px] font-extrabold leading-[0.85] tracking-[-1.1px]">
              micro<span className="font-medium">pasts</span>
            </span>
            <small className="mt-2 block font-mono text-[8px] font-bold uppercase leading-none tracking-[1px] text-[#475569] dark:text-[#a7b5ca]">
              LIDAR VIEWER
            </small>
          </span>
        </a>

        {/* Open Cultural Heritage Tooling Badge */}
        <span className="hidden xl:inline-flex items-center whitespace-nowrap rounded-[4px] border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-2 font-mono text-[9px] font-semibold uppercase tracking-[0.03em] text-[#334155] dark:border-[#1e293b] dark:bg-transparent dark:text-[#cbd5e1]">
          <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-[#818cf8]" aria-hidden="true" />
          OPEN CULTURAL HERITAGE TOOLING
        </span>

        {/* Primary Navigation Links */}
        <nav
          aria-label="Main navigation"
          className="ml-auto flex items-center gap-5 text-[13px] font-semibold text-[#0f172a] dark:text-[#f1f5f9] sm:gap-7"
        >
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('#/');
            }}
            className={`transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e] ${
              currentRoute === '#/' ? 'text-[#4338ca] dark:text-[#a5b4fc]' : ''
            }`}
          >
            Demo
          </a>
          <button
            type="button"
            onClick={() => onJump('workflow')}
            className="hidden transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e] md:inline"
          >
            Workflow
          </button>
          <button
            type="button"
            onClick={() => onJump('api-reference')}
            className="transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e]"
          >
            API
          </button>
          <a
            href="#/defra"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('#/defra');
            }}
            className={`transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e] ${
              currentRoute === '#/defra' ? 'text-[#4338ca] dark:text-[#a5b4fc]' : ''
            }`}
          >
            DEFRA Data
          </a>
          <a
            href="#/docs"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('#/docs');
            }}
            className={`transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e] ${
              currentRoute === '#/docs' ? 'text-[#4338ca] dark:text-[#a5b4fc]' : ''
            }`}
          >
            Docs
          </a>
          <a
            href="#/viewer"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('#/viewer');
            }}
            className={`transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e] ${
              currentRoute === '#/viewer' ? 'text-[#4338ca] dark:text-[#a5b4fc]' : ''
            }`}
          >
            Full Screen
          </a>
        </nav>

        {/* External Actions & Theme Toggle */}
        <div className="flex items-center gap-4 text-xs font-bold text-[#0f172a] dark:text-[#f1f5f9]">
          <a
            href="https://github.com/MicroPasts/lidar-viewer"
            target="_blank"
            rel="noreferrer"
            aria-label="MicroPasts LiDAR Viewer on GitHub"
            className="inline-flex items-center transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e]"
          >
            <Github size={19} aria-hidden="true" />
          </a>
          <a
            href="https://www.npmjs.com/package/@micropasts/lidar-viewer"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-0.5 font-mono text-[14px] font-bold transition-colors hover:text-[#94621e] dark:hover:text-[#f0c77e] sm:inline-flex"
          >
            npm <ArrowUpRight size={12} aria-hidden="true" />
          </a>
          <span className="hidden h-6 w-px bg-[#e2e8f0] dark:bg-[#1e293b] sm:inline-block" aria-hidden="true" />
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center p-1 text-[#0f172a] transition-colors hover:text-[#94621e] dark:text-[#f1f5f9] dark:hover:text-[#f0c77e]"
          >
            {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}
