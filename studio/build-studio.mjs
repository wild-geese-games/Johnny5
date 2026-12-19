#!/usr/bin/env node
// Fetches the pinned Humanoit editor as a clean source snapshot (no git
// history), adds the small Johnny 5 bridge, installs its public npm
// dependencies and builds the static editor into studio/vendor/humanoit.
//
// Usage: node studio/build-studio.mjs [--force]
//
// Humanoit is MIT licensed (c) Avetis Zakharyan. Epic MetaHuman data is not
// part of it: the Studio's helper downloads that on the user's own machine,
// under Epic's terms, after the user accepts them.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  writeFileSync(pinFile, HUMANOIT_COMMIT + '\n');
  console.log(`Studio built in ${dest}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
