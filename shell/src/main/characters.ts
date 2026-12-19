import { mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export const MAX_CHARACTER_BYTES = 512 * 1024 * 1024;

/** A binary glTF starts with the ASCII magic "glTF" and version 2. */
export function isGlb(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 20) return false;
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const version = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
  return magic === 'glTF' && version === 2;
}

export function safeName(name: string): string {
  const base = name
    .replace(/\.glb$/i, '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'character';
}

/** "My-Hero_2026-12-19_15-15-45" -> "My Hero". */
export function displayName(stem: string): string {
  return stem.replace(/_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d$/, '').replace(/[-_]+/g, ' ').trim() || 'Character';
}

export interface SavedCharacter {
  file: string;
  name: string;
  bytes: number;
  modified: number;
}

/**
 * Characters exported from the Studio live in the app's own data folder.
 * They are the user's own builds and never leave their machine.
 */
export class CharacterStore {
  constructor(readonly dir: string, private readonly keep = 10) {}

  save(bytes: Uint8Array, name: string, protect: string[] = []): SavedCharacter {
    if (!isGlb(bytes)) throw new Error('The Studio did not produce a valid GLB file.');
    if (bytes.byteLength > MAX_CHARACTER_BYTES) throw new Error('The character file is too large.');
    mkdirSync(this.dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
    const file = join(this.dir, `${safeName(name)}_${stamp}.glb`);
    const tmp = file + '.part';
    writeFileSync(tmp, bytes);
    renameSync(tmp, file);
    this.prune([file, ...protect]);
    return { file, name: displayName(basename(file, '.glb')), bytes: bytes.byteLength, modified: Date.now() };
  }

  list(): SavedCharacter[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    return names
      .filter((n) => n.toLowerCase().endsWith('.glb'))
      .map((n) => {
        const file = join(this.dir, n);
        const st = statSync(file);
        return { file, name: displayName(basename(n, '.glb')), bytes: st.size, modified: st.mtimeMs };
      })
      .sort((a, b) => b.modified - a.modified);
  }

  /** Keep the newest few exports so disk use stays bounded. Never delete the active one. */
  private prune(protect: string[]) {
    const all = this.list();
    for (const c of all.slice(this.keep)) {
      if (protect.includes(c.file)) continue;
      try {
        unlinkSync(c.file);
      } catch {
        /* in use or already gone */
      }
    }
  }
}
