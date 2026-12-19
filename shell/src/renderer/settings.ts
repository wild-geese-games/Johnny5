import type { SettingsApi } from '../main/settingsPreload';
import type { SettingsPage, SettingsSnapshot } from '../main/settingsWindow';
import type { ServiceStatus } from '../main/supervisor';
import { FRAMING_LABELS, FRAMINGS, type Framing } from './renderers/body';

declare global {
  interface Window { johnny5Settings: SettingsApi }
}

const api = window.johnny5Settings;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Small icons, built with DOM calls (no HTML strings). */
function icon(paths: string[], opts: { fill?: boolean; viewBox?: string } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', opts.viewBox ?? '0 0 24 24');
  svg.setAttribute('fill', opts.fill ? 'currentColor' : 'none');
  svg.setAttribute('stroke', opts.fill ? 'none' : 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
const ICONS = {
  person: ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'],
  motion: ['M13 4a2 2 0 1 0 0 .01', 'M7 21l3-7 3 3v5M10 14l1-5 4 3 3-1M6 11l3-2'],
  play: ['M8 5v14l11-7z'],
  trash: ['M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'],
  voice: ['M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z', 'M5 11a7 7 0 0 0 14 0M12 18v3'],
  studio: ['M4 7h16v10H4z', 'M8 21h8M12 17v4'],
  cog: ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M12 3v3M12 18v3M3 12h3M18 12h3'],
};
/** Silhouettes showing how much of the body each framing shows. */
function framingIcon(f: Framing) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 34 44');
  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', 'M17 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM9 16h16l2 12h-4l-1 13h-4l-1-9-1 9h-4l-1-13H7z');
  body.setAttribute('fill', 'currentColor');
  body.setAttribute('opacity', '.35');
  const frame = document.createElementNS(SVG_NS, 'rect');
  const box = { face: [10, 1, 14, 14], bust: [6, 1, 22, 21], half: [4, 1, 26, 30], full: [2, 1, 30, 42] }[f];
  frame.setAttribute('x', String(box[0]));
  frame.setAttribute('y', String(box[1]));
  frame.setAttribute('width', String(box[2]));
  frame.setAttribute('height', String(box[3]));
  frame.setAttribute('rx', '3');
  frame.setAttribute('fill', 'none');
  frame.setAttribute('stroke', 'currentColor');
  frame.setAttribute('stroke-width', '1.6');
  svg.append(body, frame);
  return svg;
}

const VOICES: [string, string][] = [
  ['am_michael', 'Michael (American, male)'], ['am_adam', 'Adam (American, male)'], ['am_eric', 'Eric (American, male)'],
  ['am_liam', 'Liam (American, male)'], ['am_onyx', 'Onyx (American, male)'], ['am_echo', 'Echo (American, male)'],
  ['am_fenrir', 'Fenrir (American, male)'], ['am_puck', 'Puck (American, male)'],
  ['af_heart', 'Heart (American, female)'], ['af_bella', 'Bella (American, female)'], ['af_nicole', 'Nicole (American, female)'],
  ['af_sarah', 'Sarah (American, female)'], ['af_sky', 'Sky (American, female)'], ['af_nova', 'Nova (American, female)'],
  ['af_alloy', 'Alloy (American, female)'], ['af_aoede', 'Aoede (American, female)'], ['af_jessica', 'Jessica (American, female)'],
  ['af_kore', 'Kore (American, female)'], ['af_river', 'River (American, female)'],
  ['bm_george', 'George (British, male)'], ['bm_lewis', 'Lewis (British, male)'], ['bm_daniel', 'Daniel (British, male)'],
  ['bm_fable', 'Fable (British, male)'], ['bf_emma', 'Emma (British, female)'], ['bf_alice', 'Alice (British, female)'],
  ['bf_isabella', 'Isabella (British, female)'], ['bf_lily', 'Lily (British, female)'],
];

const HELP: Record<string, string> = {
  voice: 'Turns Claude’s words into speech and lip movements, on this computer.',
  studio: 'The character editor used by the Studio window.',
  companion: 'Downloads and prepares character parts for the Studio, on this computer.',
};
const HELPER_ICON: Record<string, string[]> = { voice: ICONS.voice, studio: ICONS.studio, companion: ICONS.cog };

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, error = false) {
  const t = $('toast');
  t.textContent = text;
  t.className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 3500);
}

async function run(button: HTMLButtonElement | null, fn: () => Promise<unknown>, done?: string) {
  if (button) button.disabled = true;
  try {
    const r = await fn();
    if (done) toast(done);
    return r;
  } catch (e) {
    toast(String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
  } finally {
    if (button) button.disabled = false;
  }
}

function showPage(page: SettingsPage) {
  for (const b of document.querySelectorAll<HTMLButtonElement>('nav button')) {
    if (b.dataset.page === page) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  for (const s of document.querySelectorAll<HTMLElement>('main section')) s.hidden = s.id !== 'page-' + page;
}

const STATE: Record<ServiceStatus['state'], [string, string]> = {
  running: ['ok', 'Ready'], external: ['ok', 'Ready'], starting: ['wait', 'Starting'], stopped: ['', 'Off'],
  failed: ['bad', 'Not working'], missing: ['bad', 'Not installed'],
};

function item(iconPaths: string[], title: string, sub: string, ...right: HTMLElement[]) {
  const row = el('div', 'item');
  const ic = el('div', 'icon');
  ic.append(icon(iconPaths));
  const text = el('div', 'grow');
  text.append(el('div', 'name', title), el('div', 'sub', sub));
  row.append(ic, text, ...right);
  return row;
}

function button(label: string, cls: string, onClick: (b: HTMLButtonElement) => void, iconPaths?: string[], fill = false) {
  const b = el('button', 'btn ' + cls) as HTMLButtonElement;
  if (iconPaths) b.append(icon(iconPaths, { fill }));
  if (label) b.append(label);
  b.onclick = () => onClick(b);
  return b;
}

function renderHelpers(statuses: ServiceStatus[]) {
  const box = $('helpers');
  box.replaceChildren();
  for (const s of statuses) {
    const [cls, text] = STATE[s.state];
    const wrap = el('div');
    const pre = el('pre');
    pre.hidden = true;
    const right: HTMLElement[] = [el('span', 'pill ' + cls, text)];
    if (s.state === 'failed' || s.state === 'missing') {
      right.unshift(
        button('Details', 'small ghost', (b) =>
          run(b, async () => {
            const log = String(await api.action('helperLog', s.name)).trim();
            pre.textContent = log || (s.state === 'missing' ? missingHelp(s.name) : 'No output yet.');
            pre.hidden = !pre.hidden;
          }),
        ),
      );
    }
    const sub =
      s.state === 'stopped' && s.name !== 'voice'
        ? 'Starts when you open the Studio'
        : s.detail && s.state !== 'running' && s.state !== 'external'
          ? s.detail
          : HELP[s.name] ?? '';
    wrap.append(item(HELPER_ICON[s.name] ?? ICONS.cog, s.label, sub, ...right), pre);
    box.append(wrap);
  }
  // Overall status in the sidebar.
  const bad = statuses.some((s) => s.state === 'failed' || (s.state === 'missing' && s.name === 'voice'));
  const wait = statuses.some((s) => s.state === 'starting');
  $('all-dot').className = 'dot ' + (bad ? 'bad' : wait ? 'wait' : 'ok');
  $('all-text').textContent = bad ? 'A helper needs attention' : wait ? 'Starting up…' : 'All set';
}

function missingHelp(name: string) {
  if (name === 'voice') return 'Preview builds use the voice from the repository. In the voice folder run:\n  python -m venv .venv\n  .venv\\Scripts\\pip install -e .[kokoro]';
  return 'Preview builds use the Studio from the repository. In the repository folder run:\n  node studio/build-studio.mjs';
}

function renderCharacters(s: SettingsSnapshot) {
  const active = s.characters.find((c) => c.active);
  $('current-name').textContent = active ? active.name : s.settings.character ? s.settings.character.split(/[\\/]/).pop()! : 'Simple face';
  const box = $('saved');
  box.replaceChildren();
  if (!s.characters.length) {
    box.append(el('div', 'empty', 'Characters you use from the Studio or import appear here.'));
    return;
  }
  for (const c of s.characters) {
    const sub = `${(c.bytes / 1048576).toFixed(1)} MB · ${new Date(c.modified).toLocaleString()}`;
    const right = c.active
      ? el('span', 'pill ok', 'In use')
      : button('Use', 'small', (b) => run(b, () => api.action('useCharacter', c.file), 'Switched character.'));
    box.append(item(ICONS.person, c.name, sub, right));
  }
}

function renderFraming(current: Framing) {
  const box = $('framing');
  if (!box.childElementCount) {
    for (const f of FRAMINGS) {
      const b = el('button') as HTMLButtonElement;
      b.dataset.framing = f;
      b.append(framingIcon(f), FRAMING_LABELS[f]);
      b.onclick = () => run(null, () => api.update({ framing: f }));
      box.append(b);
    }
  }
  for (const b of box.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.framing === current));
}

function renderAnimations(s: SettingsSnapshot) {
  const box = $('anims');
  box.replaceChildren();
  if (!s.animations.length) {
    box.append(el('div', 'empty', 'No animations yet. Import Mixamo animations (FBX or GLB) to bring Johnny 5 to life.'));
    return;
  }
  for (const a of s.animations) {
    const isIdle = s.settings.idleAnimation === a.id;
    const idle = button(isIdle ? 'Idle' : 'Set as idle', 'small ' + (isIdle ? 'primary' : 'ghost'), (b) =>
      run(b, () => api.update({ idleAnimation: isIdle ? '' : a.id }), isIdle ? 'Idle animation off.' : `${a.name} is now the idle animation.`),
    );
    const play = button('Play', 'small', (b) => run(b, () => api.action('playAnimation', a.id)), ICONS.play, true);
    const del = button('', 'small ghost', (b) => run(b, () => api.action('removeAnimation', a.id), 'Animation removed.'), ICONS.trash);
    del.title = 'Remove';
    box.append(item(ICONS.motion, a.name, `${a.ext.toUpperCase()} · ${(a.bytes / 1048576).toFixed(1)} MB`, idle, play, del));
  }
}

function renderSettings(s: SettingsSnapshot) {
  const st = s.settings;
  const voice = $<HTMLSelectElement>('voice');
  if (document.activeElement !== voice) voice.value = st.voice;
  $<HTMLInputElement>('speed').value = String(st.speed);
  $('speed-val').textContent = `${st.speed.toFixed(2)}×`;
  $<HTMLInputElement>('gain').value = String(st.lipSyncGain);
  $('gain-val').textContent = `${Math.round(st.lipSyncGain * 100)}%`;
  $<HTMLInputElement>('follow').checked = st.followCursor;
  renderFraming(st.framing);
}

function render(s: SettingsSnapshot) {
  renderHelpers(s.statuses);
  renderCharacters(s);
  renderAnimations(s);
  renderSettings(s);
}

async function start() {
  const voice = $<HTMLSelectElement>('voice');
  for (const [id, label] of VOICES) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = label;
    voice.append(o);
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('nav button')) b.onclick = () => showPage(b.dataset.page as SettingsPage);

  voice.onchange = () => run(null, () => api.update({ voice: voice.value }));
  $<HTMLInputElement>('speed').oninput = (e) => run(null, () => api.update({ speed: Number((e.target as HTMLInputElement).value) }));
  $<HTMLInputElement>('gain').oninput = (e) => run(null, () => api.update({ lipSyncGain: Number((e.target as HTMLInputElement).value) }));
  $<HTMLInputElement>('follow').onchange = (e) => run(null, () => api.update({ followCursor: (e.target as HTMLInputElement).checked }));

  const btn = (id: string) => $<HTMLButtonElement>(id);
  btn('test-voice').onclick = () => run(btn('test-voice'), () => api.action('testVoice', voice.value));
  btn('open-studio').onclick = () => run(btn('open-studio'), () => api.action('openStudio'));
  btn('use-studio').onclick = () =>
    run(btn('use-studio'), async () => {
      const r = (await api.action('useCharacterFromStudio')) as { cancelled?: boolean } | undefined;
      toast(r?.cancelled ? 'Export was cancelled in the Studio.' : 'Johnny 5 is using the character from the Studio.');
    });
  btn('import').onclick = () =>
    run(btn('import'), async () => {
      if (await api.action('importCharacter')) toast('Character imported.');
    });
  btn('import-anim').onclick = () =>
    run(btn('import-anim'), async () => {
      const added = (await api.action('importAnimations')) as unknown[];
      if (added?.length) toast(added.length === 1 ? 'Animation imported.' : `${added.length} animations imported.`);
    });
  btn('use-default').onclick = () => run(btn('use-default'), () => api.action('useDefaultFace'), 'Using the simple face.');
  btn('copy-claude').onclick = () => run(btn('copy-claude'), () => api.action('copyClaudeSetup'), 'Copied. Paste it into Claude’s config.');
  btn('restart').onclick = () => run(btn('restart'), () => api.action('restartHelpers'));
  btn('finish').onclick = () =>
    run(btn('finish'), async () => {
      await api.update({ setupDone: true });
      showPage('character');
    });

  api.onChanged(render);
  api.onPage(showPage);
  const first = await api.get();
  render(first);
  showPage(first.page);
}

start().catch((e) => toast(String(e), true));
