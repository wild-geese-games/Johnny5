import type { Johnny5Api } from '../main/preload';
import { Avatar } from './avatar';
import type { AnimationClip } from 'three';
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
    if (renderer instanceof GlbRenderer) {
      renderer.setFraming(s.framing, 1);
      if (s.idleAnimation !== idleId) void setIdle(renderer, s.idleAnimation);
    }
  });

  const renderer = await pickRenderer();
  let idleId = '';
  const clips = new Map<string, Promise<AnimationClip | null>>();
  const clip = (r: GlbRenderer, id: string) => {
    if (!clips.has(id)) {
      clips.set(
        id,
        api.loadAnimation(id).then((a) => (a ? r.loadAnimation(a.data, a.ext) : null)).catch((e) => {
          console.error('[johnny5] could not load animation', id, e);
          return null;
        }),
      );
    }
    return clips.get(id)!;
  };
  const setIdle = async (r: GlbRenderer, id: string) => {
    idleId = id;
    const c = id ? await clip(r, id) : null;
    if (idleId !== id) return;
    if (id && !c) note.textContent = 'That animation does not fit this character';
    r.setIdle(c);
  };
  if (renderer instanceof GlbRenderer) {
    renderer.setFraming(cfg.framing, 1);
    if (cfg.idleAnimation) void setIdle(renderer, cfg.idleAnimation);
    api.onPlayAnimation(async (id) => {
      const c = await clip(renderer, id);
      if (c) renderer.playOnce(c);
      else note.textContent = 'That animation does not fit this character';
    });
  }
  wireInteractions(renderer, avatar);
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

/**
 * Drag to move the window, click to poke, right-click for the menu, wheel
 * to zoom. (The window is no longer one big drag area, so clicks reach us.)
 */
function wireInteractions(renderer: FaceRenderer, avatar: Avatar) {
  let down: { sx: number; sy: number; lx: number; ly: number; moved: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = { sx: e.screenX, sy: e.screenY, lx: e.screenX, ly: e.screenY, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!down) return;
    if (!down.moved && Math.hypot(e.screenX - down.sx, e.screenY - down.sy) > 4) {
      down.moved = true;
      canvas.style.cursor = 'grabbing';
    }
    if (down.moved) api.drag(e.screenX - down.lx, e.screenY - down.ly);
    down.lx = e.screenX;
    down.ly = e.screenY;
  });
  const end = (e: PointerEvent) => {
    const d = down;
    down = null;
    canvas.style.cursor = '';
    if (!d || d.moved || e.type !== 'pointerup') return;
    react(renderer, avatar, e.offsetX / canvas.clientWidth, e.offsetY / canvas.clientHeight);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    api.contextMenu();
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!(renderer instanceof GlbRenderer)) return;
      e.preventDefault();
      renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    },
    { passive: false },
  );
}

/** A click on the character: blink at an eye, nod at the head, swing a limb. */
function react(renderer: FaceRenderer, avatar: Avatar, u: number, v: number) {
  if (!(renderer instanceof GlbRenderer)) {
    avatar.blinkNow();
    return;
  }
  const hit = renderer.pick(u * 2 - 1, 1 - v * 2);
  console.debug('[johnny5] click', u.toFixed(2), v.toFixed(2), hit);
  if (!hit) return;
  switch (hit.part) {
    case 'eye':
      avatar.blinkNow();
      break;
    case 'head':
    case 'neck':
      avatar.look({ target: 'user', duration: 2 });
      avatar.gesture('nod');
      avatar.setEmotion('happy', 0.5, 1.6);
      break;
    case 'arm':
    case 'hand':
      avatar.setEmotion('happy', 0.35, 1.2);
      break;
    default:
      avatar.look({ target: 'user', duration: 1.5 });
      avatar.setEmotion('surprised', 0.45, 1);
  }
}

start().catch((e) => {
  console.error(e);
  note.textContent = 'Johnny 5 failed to start: ' + (e instanceof Error ? e.message : String(e));
});
