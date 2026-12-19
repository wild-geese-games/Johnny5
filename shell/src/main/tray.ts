import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import type { ServiceStatus } from './supervisor';

export interface TrayActions {
  avatarVisible: () => boolean;
  toggleAvatar: () => void;
  openStudio: () => void;
  openSettings: () => void;
  restartHelpers: () => void;
  copyClaudeSetup: () => void;
  quit: () => void;
}

const STATE_TEXT: Record<ServiceStatus['state'], string> = {
  stopped: 'stopped',
  starting: 'starting…',
  running: 'ready',
  external: 'ready',
  failed: 'not working',
  missing: 'not installed',
};

export function statusLine(s: ServiceStatus): string {
  const base = `${s.label}: ${STATE_TEXT[s.state]}`;
  return s.state === 'failed' && s.detail ? `${base} (${s.detail})` : base;
}

export class AppTray {
  private tray: Tray;
  private statuses: ServiceStatus[] = [];

  constructor(assetsDir: string, private readonly actions: TrayActions) {
    const icon = nativeImage.createFromPath(join(assetsDir, 'tray.png'));
    this.tray = new Tray(icon);
    this.tray.setToolTip('Johnny 5');
    this.tray.on('click', () => actions.toggleAvatar());
    this.tray.on('double-click', () => actions.openStudio());
    this.render();
  }

  setStatuses(statuses: ServiceStatus[]) {
    this.statuses = statuses;
    this.render();
  }

  render() {
    const a = this.actions;
    const items: MenuItemConstructorOptions[] = [
      { label: a.avatarVisible() ? 'Hide Johnny 5' : 'Show Johnny 5', click: () => a.toggleAvatar() },
      { label: 'Open Studio…', click: () => a.openStudio() },
      { label: 'Settings…', click: () => a.openSettings() },
      { type: 'separator' },
      ...this.statuses.map((s): MenuItemConstructorOptions => ({ label: statusLine(s), enabled: false })),
      { label: 'Restart helpers', click: () => a.restartHelpers() },
      { type: 'separator' },
      { label: 'Copy Claude setup', click: () => a.copyClaudeSetup() },
      { type: 'separator' },
      { label: 'Quit Johnny 5', click: () => a.quit() },
    ];
    this.tray.setContextMenu(Menu.buildFromTemplate(items));
    const bad = this.statuses.find((s) => s.state === 'failed');
    this.tray.setToolTip(bad ? `Johnny 5: ${statusLine(bad)}` : 'Johnny 5');
  }

  destroy() {
    this.tray.destroy();
  }
}
