import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync } from 'node:fs';

const watch = process.argv.includes('--watch');
mkdirSync('dist/renderer', { recursive: true });
cpSync('src/renderer/index.html', 'dist/renderer/index.html');
cpSync('src/renderer/settings.html', 'dist/renderer/settings.html');
cpSync('studio-runner/serve.mjs', 'dist/studio-serve.mjs');
cpSync('studio-runner/companion-run.mjs', 'dist/companion-run.mjs');

const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2022' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/studioPreload.ts'], outfile: 'dist/studioPreload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/settingsPreload.ts'], outfile: 'dist/settingsPreload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer/main.ts'], outfile: 'dist/renderer/renderer.js', platform: 'browser', format: 'iife' }),
  build({ ...common, entryPoints: ['src/renderer/settings.ts'], outfile: 'dist/renderer/settings.js', platform: 'browser', format: 'iife' }),
]);
// The MCP server Claude starts is bundled into the app, so users need no separate Node install.
if (existsSync('../mcp/node_modules')) {
  await build({ ...common, entryPoints: ['../mcp/src/index.ts'], outfile: 'dist/mcp.mjs', platform: 'node', format: 'esm',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
} else {
  console.warn('mcp/node_modules missing: run npm ci in ../mcp to bundle the MCP server');
}
if (watch) console.log('watch mode is not implemented; re-run npm run build');
