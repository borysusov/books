// Playground host around the page-curl viewer: phone-shaped stage, tuning panel, keyboard,
// record/replay and reference media. The viewer itself lives in @books/page-curl.
import { DEFAULTS, sanitize, Viewer, type Params, type PointerKind } from '@books/page-curl';
import { isImage, listFiles } from './files';
import { buildPanel } from './panel';

const STORE = 'poc.params.v1';
function loadParams(): Params {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return sanitize(JSON.parse(raw));
  } catch {
    /* private mode or bad JSON: defaults */
  }
  return { ...DEFAULTS };
}
function saveParams(p: Params): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

const params = loadParams();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stageEl = $<HTMLDivElement>('stage');
const wrap = $<HTMLDivElement>('stage-wrap');
const endcard = $<HTMLDivElement>('endcard');

// ---------- record / replay ----------
type Rec = { t: number; type: PointerKind; x: number; y: number };
let recording: Rec[] | null = null;
let recT0 = 0;
let replay: { events: Rec[]; i: number; t0: number; acc: number; last: number } | null = null;

function rec(type: PointerKind, e: PointerEvent) {
  if (!recording) return;
  const r = stageEl.getBoundingClientRect();
  if (type === 'down' && recording.length === 0) recT0 = e.timeStamp;
  recording.push({ t: e.timeStamp - recT0, type, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
}

function replayStep(now: number) {
  if (!replay) return;
  replay.acc += (now - replay.last) * params.timeScale;
  replay.last = now;
  const r = stageEl.getBoundingClientRect();
  const ctrl = viewer.ctrl;
  while (replay && replay.i < replay.events.length && replay.events[replay.i]!.t <= replay.acc) {
    const ev = replay.events[replay.i++]!;
    const cx = r.left + ev.x * r.width;
    const cy = r.top + ev.y * r.height;
    const t = replay.t0 + ev.t;
    if (ev.type === 'down') ctrl.down(-7, cx, cy, t);
    else if (ev.type === 'move') ctrl.move(-7, cx, cy, t);
    else if (ev.type === 'up') ctrl.up(-7, cx, cy, t);
    else ctrl.cancel(-7);
  }
  if (replay && replay.i >= replay.events.length) {
    replay = null;
    viewer.inputEnabled = true;
  }
}

// ---------- viewer ----------
const viewer = new Viewer({
  container: stageEl,
  params,
  onLayout(r) {
    Object.assign(endcard.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  },
  onFrame() {
    panel.onFrame(viewer.ctrl);
    $('fps').textContent = viewer.stats.fps ? `${viewer.stats.fps.toFixed(0)} fps` : '';
  },
  beforeTick: replayStep,
  keepAlive: () => replay !== null,
  onPointer: rec,
});

// ---------- stage box: a real phone fills the screen, desktop shows phone proportions ----------
function sizeStage() {
  const phone = window.innerWidth < 900; // panel is a drawer (CSS)
  const fill = phone && matchMedia('(pointer: coarse)').matches;
  const avail = wrap.getBoundingClientRect();
  const m = fill ? 0 : 24;
  const aw = Math.floor(avail.width) - 2 * m;
  const ah = Math.floor(avail.height) - 2 * m;
  const aspect = params.layout === 'spread' ? 2 * viewer.textures.aspect : fill ? aw / ah : 390 / 844;
  const h = Math.floor(Math.min(ah, aw / aspect));
  stageEl.style.width = `${Math.floor(h * aspect)}px`;
  stageEl.style.height = `${h}px`;
}

// ---------- pages ----------
let allPages: string[] = [];
let source: 'placeholders' | 'images' = 'placeholders';
async function loadBook() {
  const real = allPages.filter((u) => isImage(u) && !u.includes('placeholder-'));
  const ph = allPages.filter((u) => u.includes('placeholder-'));
  await viewer.setPages(source === 'images' && real.length ? real : ph);
  sizeStage(); // spread proportions follow the Page shape
}

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') viewer.next();
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') viewer.prev();
  else return;
  e.preventDefault();
});

// ---------- panel ----------
const panel = buildPanel({
  params,
  onChange(key) {
    saveParams(params);
    if (key === 'layout') sizeStage();
    viewer.update(key);
  },
  scrub: (u) => viewer.scrub(u),
  next: () => viewer.next(),
  prev: () => viewer.prev(),
  record(on) {
    if (on) {
      recording = [];
      return null;
    }
    const r = recording;
    recording = null;
    return r && r.length ? r : null;
  },
  replay(events) {
    if (!events.length) return;
    viewer.goTo(viewer.ctrl.index);
    const now = performance.now();
    replay = { events, i: 0, t0: now, acc: 0, last: now };
    viewer.inputEnabled = false;
    viewer.wake();
  },
  setSource(s) {
    source = s;
    void loadBook();
  },
  stats: () => viewer.stats.text,
  debug: () => ({
    canvas: viewer.debug(),
    page: `index ${viewer.ctrl.index}/${viewer.sheetCount} · turns ${viewer.ctrl.turns.length} · ${
      viewer.ctrl.pointer ? viewer.ctrl.pointer.state : viewer.ctrl.animating ? 'settling' : 'idle'
    }`,
  }),
});

// ---------- boot ----------
$('toggle').addEventListener('click', () => $('panel').classList.toggle('open'));
new ResizeObserver(sizeStage).observe(wrap);
(async () => {
  allPages = await listFiles('pages');
  const real = allPages.filter((u) => isImage(u) && !u.includes('placeholder-'));
  source = real.length ? 'images' : 'placeholders';
  panel.setSources(real.length > 0, source);
  sizeStage();
  await loadBook();
  panel.setReference(await listFiles('reference'));
})();

// test hook for headless checks
declare global {
  interface Window {
    __poc: unknown;
  }
}
window.__poc = { viewer, ctrl: viewer.ctrl, params, draw: () => viewer.draw(), renderer: viewer.renderer, tex: (i: number) => viewer.tex(i) };
