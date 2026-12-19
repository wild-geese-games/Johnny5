import { COMPANION_PORT, STUDIO_PORT } from './runtime';

export const STUDIO_ORIGIN = `http://127.0.0.1:${STUDIO_PORT}`;
const COMPANION_ORIGINS = [`http://127.0.0.1:${COMPANION_PORT}`, `http://localhost:${COMPANION_PORT}`];

/**
 * Classifies a URL the editor tries to open in a new window. The editor opens
 * its helper's approval page as about:blank first, then points it at the
 * helper's /connect page; that pop-up may go nowhere else.
 */
export function popupAction(url: string): 'companion' | 'external' | 'deny' {
  if (url === 'about:blank') return 'companion';
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'deny';
  }
  if (COMPANION_ORIGINS.includes(u.origin) && u.pathname === '/connect') return 'companion';
  if (u.protocol === 'https:') return 'external';
  return 'deny';
}


/** Where the approval pop-up itself may navigate. */
export function companionPopupMayNavigate(url: string): boolean {
  try {
    const u = new URL(url);
    return COMPANION_ORIGINS.includes(u.origin) && u.pathname === '/connect';
  } catch {
    return false;
  }
}
