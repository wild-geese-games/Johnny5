import { contextBridge, ipcRenderer } from 'electron';
import type { EmoteCommand, GestureCommand, LookCommand, SpeakCommand } from '../shared/protocol';

export interface AvatarSettings {
  followCursor: boolean;
  lipSyncGain: number;
  framing: 'face' | 'bust' | 'half' | 'full';
  idleAnimation: string;
}

const on = <T extends unknown[]>(channel: string, cb: (...args: T) => void) =>
  ipcRenderer.on(channel, (_e, ...args) => cb(...(args as T)));

const api = {
  onSpeak: (cb: (id: number, cmd: SpeakCommand) => void) => on('j5:speak', cb),
  onEmote: (cb: (cmd: EmoteCommand) => void) => on('j5:emote', cb),
  onGesture: (cb: (cmd: GestureCommand) => void) => on('j5:gesture', cb),
  onLook: (cb: (cmd: LookCommand) => void) => on('j5:look', cb),
  onStop: (cb: () => void) => on('j5:stop', cb),
  onCursor: (cb: (x: number, y: number) => void) => on('j5:cursor', cb),
  onSettings: (cb: (s: AvatarSettings) => void) => on('j5:settings', cb),
  onPlayAnimation: (cb: (id: string) => void) => on('j5:play-animation', cb),
  loadAnimation: (id: string): Promise<{ data: ArrayBuffer; ext: string } | null> => ipcRenderer.invoke('j5:load-animation', id),
  drag: (dx: number, dy: number) => ipcRenderer.send('j5:drag', dx, dy),
  contextMenu: () => ipcRenderer.send('j5:context-menu'),
  speechDone: (id: number) => ipcRenderer.send('j5:speech-done', id),
  followCursor: (on: boolean) => ipcRenderer.send('j5:follow-cursor', on),
  getConfig: (): Promise<AvatarSettings & { character: string; morphMap: Record<string, string> }> => ipcRenderer.invoke('j5:config'),
  loadCharacter: (): Promise<ArrayBuffer | null> => ipcRenderer.invoke('j5:load-character'),
};

export type Johnny5Api = typeof api;
contextBridge.exposeInMainWorld('johnny5', api);
