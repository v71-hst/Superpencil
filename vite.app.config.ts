import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/**
 * Runs before the page is painted, so that the loading screen has the user's theme and knows a first run. A file of its
 * own because the app's page allows no scripts written into it. Keys: src/app/state.ts and src/app/stage.ts.
 */
const THEME = `try{var d=document.documentElement;if(localStorage.getItem('pen.uiTheme')==='light')d.className='light';if(!localStorage.getItem('pen.intro'))d.classList.add('first');var l=JSON.parse(localStorage.getItem('pen.looks')||'{}')[d.classList.contains('light')?'light':'dark'];if(l)d.dataset.look=l}catch(e){}`;
function themeFirst(): Plugin {
  return {
    name: 'theme-first',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'theme.js', source: THEME });
    },
    transformIndexHtml: () => [{ tag: 'script', attrs: { src: './theme.js' }, injectTo: 'head-prepend' }],
  };
}

/** The fonts as woff2 only: every engine the app runs on reads it, and the older files would double their size. */
function oneFontFormat(): Plugin {
  return {
    name: 'one-font-format',
    enforce: 'pre',
    transform(code, id) {
      return /@fontsource.*\.css$/.test(id.split('?')[0]) ? { code: code.replace(/,\s*url\([^)]*\.woff\)\s*format\('woff'\)/g, ''), map: null } : null;
    },
  };
}

// The page of the app (app/desktop loads dist/app/app.html). The extension's is vite.config.ts.
export default defineConfig({
  root: __dirname,
  plugins: [react(), themeFirst(), oneFontFormat()],
  base: './',
  build: { outDir: path.resolve(__dirname, 'dist/app'), emptyOutDir: true, chunkSizeWarningLimit: 4000,
    // The library's pictures stay files, however small: written into the page they would all be read at the start.
    assetsInlineLimit: file => (/[\\/]src[\\/]textures[\\/]/.test(file) ? false : undefined), rollupOptions: { input: path.resolve(__dirname, 'app.html') } },
  server: { port: 5179, strictPort: true, host: '127.0.0.1' },
});
