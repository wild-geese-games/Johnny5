import { contextBridge, ipcRenderer } from 'electron';
import type { UserSettings } from './settings';
import type { SettingsAction, SettingsPage, SettingsSnapshot } from './settingsWindow';

const api = {
  get: (): Promise<SettingsSnapshot & { page: SettingsPage }> => ipcRenderer.invoke('j5u:get'),
  update: (patch: Partial<UserSettings>): Promise<UserSettings> => ipcRenderer.invoke('j5u:update', patch),
  action: (name: SettingsAction, arg?: string): Promise<unknown> => ipcRenderer.invoke('j5u:action', name, arg),
  onChanged: (cb: (s: SettingsSnapshot) => void) => {
    ipcRenderer.on('j5u:changed', (_e, s: SettingsSnapshot) => cb(s));
  },
  onPage: (cb: (p: SettingsPage) => void) => {
    ipcRenderer.on('j5u:page', (_e, p: SettingsPage) => cb(p));
  },
};

export type SettingsApi = typeof api;
contextBridge.exposeInMainWorld('johnny5Settings', api);
