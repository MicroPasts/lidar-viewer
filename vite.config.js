import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig(({ command, mode }) => {
  const isDocs = mode === 'docs' || (command === 'serve' && mode !== 'test');

  if (isDocs) {
    return {
      plugins: [react()],
      root: resolve(__dirname, 'site'),
      base: './',
      build: {
        outDir: resolve(__dirname, 'docs'),
        emptyOutDir: true,
        sourcemap: false,
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (id.includes('node_modules/maplibre-gl')) return 'vendor-maplibre';
              if (id.includes('node_modules/geotiff')) return 'vendor-geotiff';
              if (id.includes('node_modules/laz-perf')) return 'vendor-lazperf';
              if (id.includes('node_modules/react')) return 'vendor-react';
              if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
            },
          },
        },
      },
      preview: {
        port: 4173,
      },
      resolve: {
        alias: {
          '@micropasts/lidar-viewer': resolve(__dirname, 'src/index.js'),
        },
      },
    };
  }

  return {
    plugins: [react({ jsxRuntime: 'classic' })],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      assetsInlineLimit: 300000,
      lib: {
        entry: resolve(__dirname, 'src/index.js'),
        name: 'MicroPastsLidarViewer',
        formats: ['es', 'umd'],
        fileName: (format) => (format === 'es' ? 'lidar-viewer.js' : 'lidar-viewer.umd.cjs'),
      },
      rollupOptions: {
        external: [
          'react',
          'react-dom',
          'react-dom/client',
        ],
        output: {
          exports: 'named',
          globals: {
            react: 'React',
            'react-dom': 'ReactDOM',
            'react-dom/client': 'ReactDOM',
          },
        },
      },
      sourcemap: true,
      emptyOutDir: true,
    },
  };
});
