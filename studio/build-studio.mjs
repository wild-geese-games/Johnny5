#!/usr/bin/env node
// Fetches the pinned Humanoit editor as a clean source snapshot (no git
// history), adds the small Johnny 5 bridge, installs its public npm
// dependencies and builds the static editor into studio/vendor/humanoit.
//
// Usage: node studio/build-studio.mjs [--force | --theme-only]
//
// Humanoit is MIT licensed (c) Avetis Zakharyan. Epic MetaHuman data is not
// part of it: the Studio's helper downloads that on the user's own machine,
// under Epic's terms, after the user accepts them.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createWriteStream } from 'node:fs';

export const HUMANOIT_REPO = 'azakhary/humanoit';
export const HUMANOIT_COMMIT = '29ef3b4d429ff6211194d36fe369158e784d0e1c';

const here = dirname(fileURLToPath(import.meta.url));
const dest = join(here, 'vendor', 'humanoit');
const pinFile = join(dest, '.johnny5-pin');
const force = process.argv.includes('--force');
const win = process.platform === 'win32';

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  // On Windows npm is a .cmd script and needs a shell. Pass one command string
  // (the arguments here are fixed, never user input) to avoid Node's DEP0190.
  const useShell = opts.shell ?? win;
  const r = useShell
    ? spawnSync([cmd, ...args].join(' '), { stdio: 'inherit', ...opts, shell: true })
    : spawnSync(cmd, args, { stdio: 'inherit', ...opts, shell: false });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed with exit code ${r.status}`);
}

/** Inserts the bridge. Fails loudly if Humanoit's code moved, rather than patching the wrong place. */
export function patchEditor(source) {
  const anchor = 'ctx.assistant=editorSession(ctx)\n';
  if (!source.includes(anchor)) throw new Error('Humanoit editor.js changed: bridge anchor not found');
  if (source.includes('installJohnny5')) return source;
  return "import {installJohnny5} from '../automation/johnny5.js'\n" + source.replace(anchor, anchor + 'installJohnny5(ctx)\n');
}

/**
 * Johnny 5 palette: Humanoit's interface uses warm greys and an orange
 * accent. Swapping red and blue turns exactly those into cool greys and a
 * blue accent. Reds, greens and yellows (errors, success, warnings) keep
 * their colour. Only the editor's CSS is changed; the 3D view is not.
 */
export function coolColor(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max ? (max - min) / max : 0;
  let hue = 0;
  if (max !== min) {
    if (max === r) hue = (60 * ((g - b) / (max - min)) + 360) % 360;
    else if (max === g) hue = 60 * ((b - r) / (max - min)) + 120;
    else hue = 60 * ((r - g) / (max - min)) + 240;
  }
  const warmGrey = r > b && sat < 0.3;
  const orange = hue >= 12 && hue <= 32 && sat >= 0.3;
  return warmGrey || orange ? [b, g, r] : [r, g, b];
}

export function coolCss(css) {
  const hex = (n) => n.toString(16).padStart(2, '0');
  return css
    .replace(/#([0-9a-fA-F]{6})\b/g, (m, h) => {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      const [R, G, B] = coolColor(r, g, b);
      return '#' + hex(R) + hex(G) + hex(B);
    })
    .replace(/rgb(a?)\((\d+)([ ,]+)(\d+)([ ,]+)(\d+)/g, (m, a, r, s1, g, s2, b) => {
      const [R, G, B] = coolColor(+r, +g, +b);
      return `rgb${a}(${R}${s1}${G}${s2}${B}`;
    });
}

function themeBuiltCss(dir) {
  const assets = join(dir, 'output', 'web', 'assets');
  for (const name of readdirSync(assets)) {
    if (!name.endsWith('.css')) continue;
    const file = join(assets, name);
    const css = readFileSync(file, 'utf8');
    if (css.startsWith('/*j5*/')) continue;
    writeFileSync(file, '/*j5*/' + coolCss(css));
  }
}

async function download() {
  const url = `https://codeload.github.com/${HUMANOIT_REPO}/tar.gz/${HUMANOIT_COMMIT}`;
  const tmp = join(here, 'vendor', 'humanoit.tar.gz');
  mkdirSync(dirname(tmp), { recursive: true });
  console.log(`Downloading Humanoit ${HUMANOIT_COMMIT.slice(0, 7)}…`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  // tar ships with Windows 10 and later, macOS and Linux.
  run('tar', ['-xzf', tmp, '--strip-components=1', '-C', dest], { shell: false });
  rmSync(tmp, { force: true });
}

async function main() {
  if (process.argv.includes('--theme-only')) {
    themeBuiltCss(dest);
    console.log('Studio colours updated.');
    return;
  }
  if (!force && existsSync(pinFile) && readFileSync(pinFile, 'utf8').trim() === HUMANOIT_COMMIT && existsSync(join(dest, 'output', 'web', 'editor.html'))) {
    console.log('Studio is already built for the pinned Humanoit version. Use --force to rebuild.');
    return;
  }
  await download();

  copyFileSync(join(here, 'patch', 'johnny5.js'), join(dest, 'src', 'automation', 'johnny5.js'));
  const editor = join(dest, 'src', 'app', 'editor.js');
  writeFileSync(editor, patchEditor(readFileSync(editor, 'utf8')));
  writeFileSync(
    join(dest, 'johnny5-build.mjs'),
    [
      "import {build} from 'vite'",
      "process.env.HUMANOIT_EDITOR_ORIGIN=''",
      "await build({mode:'web',build:{outDir:'output/web',emptyOutDir:true,copyPublicDir:false}})",
      '',
    ].join('\n'),
  );

  run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dest });
  run('node', ['johnny5-build.mjs'], { cwd: dest });
  themeBuiltCss(dest);
  writeFileSync(pinFile, HUMANOIT_COMMIT + '\n');
  console.log(`Studio built in ${dest}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
