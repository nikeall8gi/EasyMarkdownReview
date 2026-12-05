import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';

const readJson = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const mermaidPkg = readJson('./node_modules/mermaid/package.json');
const appPkg = readJson('./package.json');

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: 'localhost',
    watch: { ignored: ['**/src-tauri/**'] },
  },
  define: {
    __MERMAID_VERSION__: JSON.stringify(mermaidPkg.version),
    __APP_VERSION__: JSON.stringify(appPkg.version),
  },
  build: {
    // WebView2 (Chromium) 専用なので最新構文のまま出力し、ポリフィルを入れない
    target: 'es2024',
    sourcemap: false,
    chunkSizeWarningLimit: 4096,
    // modulepreload ポリフィルは fetch を使うため無効化（外部通信コードを含めない）
    modulePreload: { polyfill: false },
  },
});
