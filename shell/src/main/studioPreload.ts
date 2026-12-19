/**
 * Preload for the Studio window. It only exposes the bridge to the bundled
 * editor served on loopback by this app, never to any other page.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { STUDIO_LOGO, STUDIO_NAME, STUDIO_THEME_CSS } from './studioTheme';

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

/** Our skin: theme colours, name and logo. Re-applied if the editor redraws its top bar. */
function applySkin() {
  if (!document.getElementById('j5-theme')) {
    const style = document.createElement('style');
    style.id = 'j5-theme';
    style.textContent = STUDIO_THEME_CSS;
    // Last in <head> so it wins over the editor's own sheets.
    document.head.append(style);
  }
  for (const name of document.querySelectorAll<HTMLElement>('.pg-brand-name')) {
    if (name.textContent !== STUDIO_NAME) name.textContent = STUDIO_NAME;
    const brand = name.parentElement;
    const logo = brand?.querySelector('img');
    if (logo && logo.getAttribute('src') !== STUDIO_LOGO) logo.setAttribute('src', STUDIO_LOGO);
    if (brand && !brand.querySelector('.j5-credit')) {
      const credit = document.createElement('span');
      credit.className = 'j5-credit';
      credit.textContent = 'powered by Humanoit';
      brand.append(credit);
    }
  }
  for (const v of document.querySelectorAll<HTMLElement>('.pg-brand-version')) v.hidden = true;
}

if (location.origin === STUDIO_ORIGIN) {
  window.addEventListener('DOMContentLoaded', () => {
    applySkin();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        applySkin();
      });
    }).observe(document.body, { childList: true, subtree: true });
  });
}
