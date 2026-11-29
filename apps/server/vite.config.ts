import { defineConfig } from 'vite-plus';

// `vp pack`: the Node server and the operator CLI with their dependencies,
// so the Docker image needs no node_modules.
export default defineConfig({
  pack: {
    entry: { index: 'src/node.ts', cli: 'src/cli.ts' },
    outDir: 'dist',
    platform: 'node',
    format: 'esm',
    target: 'node26',
    tsconfig: '../../tsconfig.json',
    sourcemap: true,
    dts: false,
    fixedExtension: false,
    // Rolldown gives the bundled CommonJS dependencies their require().
    deps: { alwaysBundle: [/./], onlyBundle: false },
  },
});
