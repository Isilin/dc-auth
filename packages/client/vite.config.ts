import { defineConfig } from 'vite-plus';

// `vp pack`: the published library (ESM + type declarations). Its
// dependencies stay external: the app installs them.
export default defineConfig({
  pack: {
    entry: {
      index: 'src/index.ts',
      browser: 'src/browser.ts',
      pg: 'src/pg.ts',
    },
    outDir: 'dist',
    platform: 'neutral',
    format: 'esm',
    target: 'es2023',
    tsconfig: 'tsconfig.json',
    dts: true,
    fixedExtension: false,
  },
});
