import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import shadowDomExample from '../../examples/basic-shadow-dom.html?raw';
import reactExample from '../../examples/react-integration.jsx?raw';

function ExampleBlock({ title, lang, code }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="overflow-hidden border border-[#e2e8f0] bg-white dark:border-[#1e293b] dark:bg-[#0f172a]">
      <div className="flex items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-2 dark:border-[#1e293b] dark:bg-[#020617]/60">
        <div>
          <span className="text-xs font-semibold text-[#0f172a] dark:text-[#f1f5f9]">{title}</span>
          <span className="ml-2 font-mono text-[10px] uppercase text-[#64748b] dark:text-[#94a3b8]">
            {lang}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#475569] hover:bg-[#e2e8f0] dark:text-[#cbd5e1] dark:hover:bg-[#1e293b]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="max-h-96 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-[#0f172a] dark:text-[#cbd5e1]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function CodeExamples() {
  return (
    <section id="code-examples" className="space-y-6 scroll-mt-24">
      <div>
        <div className="flex items-center gap-2.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#4338ca] dark:text-[#a5b4fc]">
          <span className="inline-block h-px w-[26px] bg-[#4338ca] dark:bg-[#a5b4fc]" aria-hidden="true" />
          <span>INTEGRATION EXAMPLES</span>
          <span className="text-[#64748b] dark:text-[#a7b5ca]">/ 05</span>
        </div>
        <h2 className="mt-3 font-display text-3xl font-bold tracking-[-0.05em] text-[#0f172a] dark:text-[#f1f5f9]">
          Copy-paste Shadow DOM &amp; React JSX<span className="text-[#c1995d]">.</span>
        </h2>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ExampleBlock
          title="examples/basic-shadow-dom.html"
          lang="html"
          code={shadowDomExample}
        />
        <ExampleBlock
          title="examples/react-integration.jsx"
          lang="jsx"
          code={reactExample}
        />
      </div>
    </section>
  );
}
