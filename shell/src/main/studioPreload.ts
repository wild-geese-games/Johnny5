/**
 * Preload for the Studio window. It only exposes the bridge to the bundled
 * editor served on loopback by this app, never to any other page.
 */
import { contextBridge, ipcRenderer } from 'electron';

export interface StudioRequest {
  id: number;
  op: 'use-character' | 'command' | 'state';
  args?: unknown;
}

const STUDIO_ORIGIN = 'http://127.0.0.1:5850';

if (location.origin === STUDIO_ORIGIN) {
  contextBridge.exposeInMainWorld('johnny5Studio', {
    ready: () => ipcRenderer.send('j5s:ready'),
    onRequest: (cb: (req: StudioRequest) => void) => {
      ipcRenderer.on('j5s:request', (_e, req: StudioRequest) => cb(req));
    },
    reply: (id: number, res: { result?: unknown; error?: string }) => ipcRenderer.send('j5s:reply', id, res),
    saveCharacter: (bytes: Uint8Array, name: string) => ipcRenderer.invoke('j5s:save-character', bytes, String(name || 'character')),
  });
}
