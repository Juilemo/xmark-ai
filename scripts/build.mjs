import { build } from 'vite';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

async function buildSingleScript({ name, entry, fileName, format }) {
  await build({
    configFile: false,
    root: rootDir,
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      sourcemap: false,
      minify: true,
      target: 'es2022',
      lib: {
        entry: resolve(rootDir, entry),
        name,
        formats: [format],
        fileName: () => fileName,
      },
      rollupOptions: {
        output: {
          extend: false,
        },
      },
    },
  });
}

async function run() {
  if (!existsSync(resolve(rootDir, 'public/icons/icon128.png'))) {
    console.log('→ Generating extension PNG icons...');
    execFileSync(process.execPath, [resolve(__dirname, 'generate-icons.mjs')], {
      stdio: 'inherit',
    });
  }

  console.log('→ Building Vite HTML pages (dashboard, popup, sidepanel)...');
  await build({ root: rootDir });

  console.log('→ Bundling MV3 background worker & content scripts...');
  await buildSingleScript({
    name: 'XMarkBackground',
    entry: 'src/background/index.ts',
    fileName: 'background.js',
    format: 'es',
  });
  await buildSingleScript({
    name: 'XMarkInterceptor',
    entry: 'src/content/interceptor.ts',
    fileName: 'content-interceptor.js',
    format: 'iife',
  });
  await buildSingleScript({
    name: 'XMarkBridge',
    entry: 'src/content/bridge.ts',
    fileName: 'content-bridge.js',
    format: 'iife',
  });

  console.log('✓ XMark AI MV3 build complete → dist/');
}

run().catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
