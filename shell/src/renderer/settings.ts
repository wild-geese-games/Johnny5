import type { SettingsApi } from '../main/settingsPreload';
import type { SettingsPage, SettingsSnapshot } from '../main/settingsWindow';
import type { ServiceStatus } from '../main/supervisor';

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

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function toast(text: string, error = false) {
  const t = $('toast');
  t.textContent = text;
  t.className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 4000);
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
  for (const s of document.querySelectorAll('main section')) (s as HTMLElement).hidden = s.id !== 'page-' + page;
}

function pill(s: ServiceStatus) {
  const map: Record<ServiceStatus['state'], [string, string]> = {
    running: ['ok', 'Ready'], external: ['ok', 'Ready'], starting: ['wait', 'Starting'], stopped: ['', 'Off'],
    failed: ['bad', 'Not working'], missing: ['bad', 'Not installed'],
  };
  const [cls, text] = map[s.state];
  return el('span', 'pill ' + cls, text);
}

function renderHelpers(statuses: ServiceStatus[]) {
  const box = $('helpers');
  box.replaceChildren();
  for (const s of statuses) {
    const card = el('div', 'card');
    const row = el('div', 'row');
    const text = el('div', 'grow');
    text.append(el('div', 'name', s.label), el('div', 'sub', s.detail && s.state !== 'running' ? s.detail : HELP[s.name] ?? ''));
    row.append(text, pill(s));
    card.append(row);
    if (s.state === 'failed' || s.state === 'missing') {
      const details = el('button', 'btn', 'Show details') as HTMLButtonElement;
      const pre = el('pre');
      pre.hidden = true;
      details.onclick = () =>
        run(details, async () => {
          const log = String(await api.action('helperLog', s.name)).trim();
          pre.textContent = log || (s.state === 'missing' ? missingHelp(s.name) : 'No output yet.');
          pre.hidden = false;
        });
      const actions = el('div', 'actions');
      actions.append(details);
      card.append(actions, pre);
    }
    box.append(card);
  }
}

function missingHelp(name: string) {
  if (name === 'voice') return 'Preview builds use the voice from the repository. In the voice folder run:\n  python -m venv .venv\n  .venv\\Scripts\\pip install -e .[kokoro]';
  return 'Preview builds use the Studio from the repository. In the repository folder run:\n  node studio/build-studio.mjs';
}

function renderCharacters(s: SettingsSnapshot) {
  const active = s.characters.find((c) => c.active);
  $('current-name').textContent = active ? active.name : s.settings.character ? s.settings.character.split(/[\\/]/).pop()! : 'Simple face (no character yet)';
  const box = $('saved');
  box.replaceChildren();
  if (!s.characters.length) {
    box.append(el('div', 'sub', 'Characters you use from the Studio or import appear here.'));
    return;
  }
  for (const c of s.characters) {
    const row = el('div', 'row');
    const text = el('div', 'grow');
    text.append(el('div', 'name', c.name), el('div', 'sub', `${(c.bytes / 1048576).toFixed(1)} MB · ${new Date(c.modified).toLocaleString()}`));
    row.append(text);
    if (c.active) row.append(el('span', 'pill ok', 'In use'));
    else {
      const b = el('button', 'btn', 'Use') as HTMLButtonElement;
      b.onclick = () => run(b, () => api.action('useCharacter', c.file), 'Switched character.');
      row.append(b);
    }
    box.append(row);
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
}

function render(s: SettingsSnapshot) {
  renderHelpers(s.statuses);
  renderCharacters(s);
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
      if (r?.cancelled) toast('Export was cancelled in the Studio.');
      else toast('Johnny 5 is using the character from the Studio.');
    });
  btn('import').onclick = () =>
    run(btn('import'), async () => {
      const r = await api.action('importCharacter');
      if (r) toast('Character imported.');
    });
  btn('use-default').onclick = () => run(btn('use-default'), () => api.action('useDefaultFace'), 'Using the simple face.');
  btn('copy-claude').onclick = () => run(btn('copy-claude'), () => api.action('copyClaudeSetup'), 'Copied. Paste it into Claude’s config.');
  btn('restart').onclick = () => run(btn('restart'), () => api.action('restartHelpers'));
  btn('finish').onclick = () => run(btn('finish'), async () => {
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
