import { copyFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { safeName } from './characters';

export const ANIMATION_EXTS = ['glb', 'fbx'] as const;
export const MAX_ANIMATION_BYTES = 200 * 1024 * 1024;

export interface SavedAnimation {
  /** File name inside the animations folder; also the id used everywhere else. */
  id: string;
  name: string;
  ext: 'glb' | 'fbx';
  bytes: number;
}

/** Imported animations live in the app's data folder, so they are there on every launch. */
export class AnimationStore {
  constructor(readonly dir: string) {}

  list(): SavedAnimation[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    return names
      .map((id) => ({ id, ext: extname(id).slice(1).toLowerCase() }))
      .filter((a): a is { id: string; ext: 'glb' | 'fbx' } => (ANIMATION_EXTS as readonly string[]).includes(a.ext))
      .map(({ id, ext }) => ({ id, ext, name: basename(id, '.' + ext).replace(/[-_]+/g, ' '), bytes: statSync(join(this.dir, id)).size }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Copies a file in. A clash with an existing name gets a number. */
  import(source: string): SavedAnimation {
    const ext = extname(source).slice(1).toLowerCase();
    if (!(ANIMATION_EXTS as readonly string[]).includes(ext)) throw new Error('Animations must be .glb or .fbx files.');
    if (statSync(source).size > MAX_ANIMATION_BYTES) throw new Error('That animation file is too large.');
    mkdirSync(this.dir, { recursive: true });
    const stem = safeName(basename(source, extname(source)));
    let id = `${stem}.${ext}`;
    for (let i = 2; this.has(id); i++) id = `${stem}-${i}.${ext}`;
    copyFileSync(source, join(this.dir, id));
    return this.list().find((a) => a.id === id)!;
  }

  has(id: string) {
    return this.list().some((a) => a.id === id);
  }

  /** Full path for an id, or null if it is not one of ours. */
  path(id: string): string | null {
    return this.has(id) ? join(this.dir, id) : null;
  }

  remove(id: string) {
    const p = this.path(id);
    if (p) unlinkSync(p);
  }
}
