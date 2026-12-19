import type { Johnny5Api } from '../main/preload';
import { Avatar } from './avatar';
import { GlbRenderer } from './renderers/glb';
import { PlaceholderRenderer } from './renderers/placeholder';
import type { FaceRenderer } from './renderers/types';
import { SpeechPlayer } from './speech';

declare global {
  interface Window { johnny5: Johnny5Api }
}

const api = window.johnny5;
const canvas = document.getElementById('avatar') as HTMLCanvasElement;
const note = document.getElementById('note')!;

async function pickRenderer(): Promise<FaceRenderer> {
  const cfg = await api.getConfig();
  if (cfg.character) {
    try {
      const data = await api.loadCharacter();
      if (data) {
        const r = new GlbRenderer(canvas);
        await r.load(data, cfg.morphMap);
        if (!r.coverage.driven.length) note.textContent = 'Character has no ARKit face shapes';
        return r;
      }
    } catch (e) {
      console.error('[johnny5] could not load character, using placeholder', e);
      note.textContent = 'Character failed to load: using placeholder';
    }
  }
  return new PlaceholderRenderer(canvas);
}

async function start() {
  const cfg = await api.getConfig();
  const avatar = new Avatar();
  avatar.setFollowCursor(cfg.followCursor);
  avatar.lipSyncGain = cfg.lipSyncGain;
  api.followCursor(cfg.followCursor);

  const player = new SpeechPlayer(avatar, (id) => api.speechDone(id));
  api.onSpeak((id, cmd) => player.enqueue(id, cmd));
  api.onStop(() => player.stop());
  api.onEmote((c) => avatar.setEmotion(c.emotion, c.intensity ?? 0.7, c.duration ?? 0));
  api.onGesture((c) => avatar.gesture(c.gesture));
  api.onLook((c) => {
    avatar.look(c);
    if (c.target === 'cursor') api.followCursor(true);
  });
  api.onCursor((x, y) => avatar.setCursor(x, y));
  api.onSettings((s) => {
    avatar.setFollowCursor(s.followCursor);
    avatar.lipSyncGain = s.lipSyncGain;
    api.followCursor(s.followCursor);
  });

  const renderer = await pickRenderer();
  const fit = () => renderer.resize(window.innerWidth, window.innerHeight);
  window.addEventListener('resize', fit);
  fit();

  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    renderer.render(avatar.update(dt));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

start().catch((e) => {
  console.error(e);
  note.textContent = 'Johnny 5 failed to start: ' + (e instanceof Error ? e.message : String(e));
});
