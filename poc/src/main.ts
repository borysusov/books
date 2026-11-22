import {
  DoubleSide,
  Mesh,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
  type Texture,
} from 'three';
import { loadParams, saveParams, type Params } from './config';
import { Book, type Stage, type Turn } from './curl/gesture';
import { sheetFragment, sheetVertex, underFragment, underVertex } from './curl/shaders';
import { buildPanel } from './panel';
import { Faces, isImage, listFiles } from './textures';

const params: Params = loadParams();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stageEl = $<HTMLDivElement>('stage');
const wrap = $<HTMLDivElement>('stage-wrap');
const canvas = $<HTMLCanvasElement>('gl');

// ---------- renderer ----------
const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = NoToneMapping;
renderer.setClearColor(0x000000, 0);
renderer.autoClear = false;
const camera = new PerspectiveCamera(params.fov, 1, 0.1, 100);
const faces = new Faces(renderer);

const view = { cssW: 0, cssH: 0, pageH: 2.16, dpr: 1, pagePx: [0, 0] };

const stage: Stage = {
  layout: params.layout,
  pageH: view.pageH,
  nSheets: 0,
  project(cx, cy, h) {
    const r = canvas.getBoundingClientRect();
    const nx = ((cx - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((cy - r.top) / r.height) * 2;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const dist = camera.position.z - h;
    return { x: camera.position.x + nx * tan * camera.aspect * dist, y: camera.position.y + ny * tan * dist };
  },
};
const book = new Book(params, stage);

// ---------- meshes ----------
const sheetUniforms = () => ({
  uP0: { value: new Vector2(1e4, 0) },
  uN: { value: new Vector2(1, 0) },
  uR: { value: 0.1 },
  uTaper: { value: 0 },
  uG: { value: new Vector2() },
  uSize: { value: new Vector2(1, view.pageH) },
  uLift: { value: 0 },
  uShadow: { value: 0 },
  uShadowSigma: { value: 0 },
  uFlapShadow: { value: 0 },
  uFlapSigma: { value: 0 },
  uFront: { value: null as Texture | null },
  uBack: { value: null as Texture | null },
  uHasBack: { value: 0 },
  uBackWhite: { value: 0 },
  uBackShade: { value: 0 },
  uSelfShadow: { value: 0 },
  uHighlight: { value: 0 },
  uHlPos: { value: 0 },
  uHlWidth: { value: 0 },
  uTex: { value: null as Texture | null },
  uHasTex: { value: 0 },
  uActive: { value: 0 },
});
type U = ReturnType<typeof sheetUniforms>;

let sheetGeo = new PlaneGeometry(1, 1);
const sheetPool: Mesh<PlaneGeometry, ShaderMaterial>[] = [];
function sheetMesh(i: number) {
  while (sheetPool.length <= i) {
    const m = new ShaderMaterial({ vertexShader: sheetVertex, fragmentShader: sheetFragment, uniforms: sheetUniforms(), side: DoubleSide });
    sheetPool.push(new Mesh(sheetGeo, m));
  }
  return sheetPool[i]!;
}
const underScene = new Scene();
const underMat = () =>
  new ShaderMaterial({ vertexShader: underVertex, fragmentShader: underFragment, uniforms: sheetUniforms(), transparent: true, depthWrite: false, depthTest: false });
const underRight = new Mesh(new PlaneGeometry(1, 1), underMat());
const underLeft = new Mesh(new PlaneGeometry(1, 1), underMat());
underScene.add(underRight, underLeft);

function rebuildGeometry() {
  const H = view.pageH;
  const sx = Math.max(1, Math.round(params.mesh));
  const sy = Math.max(1, Math.round(params.mesh * H));
  sheetGeo.dispose();
  sheetGeo = new PlaneGeometry(1, H, sx, sy).translate(0.5, H / 2, 0);
  for (const m of sheetPool) m.geometry = sheetGeo;
  for (const [m, x0] of [[underRight, 0], [underLeft, -1]] as const) {
    m.geometry.dispose();
    m.geometry = new PlaneGeometry(1, H).translate(0.5, H / 2, 0);
    m.position.x = x0;
    m.updateMatrixWorld();
  }
}

// ---------- layout ----------
function layout() {
  const phone = window.innerWidth < 900; // panel is a drawer (CSS)
  const fill = phone && matchMedia('(pointer: coarse)').matches; // a real phone: the page fills the screen
  const avail = wrap.getBoundingClientRect();
  const spread = params.layout === 'spread';
  // whole CSS px keep the page at exactly 1 texel : 1 pixel
  const fit = (aspect: number, aw: number, ah: number) => {
    const hh = Math.min(ah, aw / aspect);
    return [Math.floor(hh * aspect), Math.floor(hh)] as const;
  };
  const m = fill ? 0 : 24;
  const aw = Math.floor(avail.width) - 2 * m;
  const ah = Math.floor(avail.height) - 2 * m;
  // single: the phone screen (the real one, or a 390×844 box on desktop); the page sits inside it
  let [bw, bh] = spread ? fit(2 * faces.aspect, aw, ah) : fill ? [aw, ah] : fit(390 / 844, aw, ah);
  // the page (sheet) is centred in that box; the canvas covers the whole box so the lifted flap is
  // not clipped at the page edge. Whole-px offsets keep the page on the device-pixel grid.
  const [w, h] = !spread && params.sheet === 'page' ? fit(faces.aspect, bw, bh) : [bw, bh];
  const ox = Math.floor((bw - w) / 2);
  const oy = Math.floor((bh - h) / 2);
  bw = w + 2 * ox;
  bh = h + 2 * oy;
  stageEl.style.width = `${bw}px`;
  stageEl.style.height = `${bh}px`;
  Object.assign($('endcard').style, { left: `${ox}px`, top: `${oy}px`, width: `${w}px`, height: `${h}px` });
  view.cssW = w;
  view.cssH = h;
  view.dpr = Math.min(window.devicePixelRatio || 1, params.dprCap);
  renderer.setPixelRatio(view.dpr);
  renderer.setSize(bw, bh, false);
  const pageCssW = spread ? w / 2 : w;
  const H = h / pageCssW;
  view.pagePx = [Math.round(pageCssW * view.dpr), Math.round(h * view.dpr)];
  const changed = Math.abs(H - view.pageH) > 1e-9 || sheetGeo.parameters.widthSegments !== Math.round(params.mesh);
  view.pageH = H;
  stage.pageH = H;
  stage.layout = params.layout;
  if (changed) rebuildGeometry();
  camera.fov = params.fov;
  camera.aspect = bw / bh;
  const dist = bh / pageCssW / 2 / Math.tan((params.fov * Math.PI) / 360);
  camera.position.set(spread ? 0 : 0.5, H / 2, dist);
  camera.near = dist * 0.05;
  camera.far = dist * 3;
  camera.updateProjectionMatrix();
  draw();
}

// ---------- faces / sheets ----------
let allPages: string[] = [];
let source: 'placeholders' | 'images' = 'placeholders';
const frontFace = (j: number) => (params.layout === 'spread' ? 2 * j : j);
const backFace = (j: number) => (params.layout === 'spread' && 2 * j + 1 < faces.count ? 2 * j + 1 : -1);
const sheetCount = () => (params.layout === 'spread' ? Math.ceil(faces.count / 2) : faces.count);

function tex(face: number): Texture | null {
  if (face < 0 || face >= faces.count) return null;
  return faces.get(face, view.pagePx[0]!, view.pagePx[1]!);
}

async function loadBook(keep = true) {
  const real = allPages.filter((u) => isImage(u) && !u.includes('placeholder-'));
  const ph = allPages.filter((u) => u.includes('placeholder-'));
  const urls = source === 'images' && real.length ? real : ph;
  await faces.load(urls);
  book.reset(sheetCount(), keep ? book.index : 0);
  layout(); // the page shape comes from the files
}

// ---------- uniforms ----------
function applyShared(u: U, t: Turn | null) {
  const p = params;
  u.uSize.value.set(1, view.pageH);
  u.uTaper.value = p.taper;
  u.uShadow.value = p.shadow;
  u.uShadowSigma.value = p.shadowSigma;
  u.uFlapShadow.value = p.flapShadow;
  u.uFlapSigma.value = p.flapSigma;
  if (t?.axis) {
    u.uP0.value.set(t.axis.p0.x, t.axis.p0.y);
    u.uN.value.set(t.axis.n.x, t.axis.n.y);
    u.uR.value = t.axis.r;
    u.uG.value.set(t.g.x, t.g.y);
    u.uLift.value = t.lift;
  } else {
    u.uP0.value.set(1e4, 0);
    u.uN.value.set(1, 0);
    u.uR.value = 0.1;
    u.uLift.value = 0;
  }
}

// ---------- render ----------
const fps = { frames: [] as number[], last: 0, text: 'idle' };
function draw() {
  if (!view.cssW) return;
  const turns = [...book.turns].sort((a, b) => b.sheet - a.sheet);
  const { left, right } = book.underSheets();
  const n = sheetCount();
  const topTurn = turns[0] ?? null; // highest sheet index: directly above the right stack
  const bottomTurn = turns[turns.length - 1] ?? null;

  const ur = underRight.material.uniforms as unknown as U;
  applyShared(ur, topTurn);
  ur.uActive.value = topTurn?.axis ? 1 : 0;
  const rt = right < n ? tex(frontFace(right)) : null;
  ur.uTex.value = rt;
  ur.uHasTex.value = rt ? 1 : 0;

  const ul = underLeft.material.uniforms as unknown as U;
  applyShared(ul, bottomTurn);
  ul.uActive.value = bottomTurn?.axis ? 1 : 0;
  const lt = params.layout === 'spread' && left >= 0 ? tex(backFace(left)) : null;
  underLeft.visible = params.layout === 'spread';
  ul.uTex.value = lt;
  ul.uHasTex.value = lt ? 1 : 0;

  renderer.clear();
  renderer.render(underScene, camera);
  turns.forEach((t, i) => {
    const m = sheetMesh(i);
    const u = m.material.uniforms as unknown as U;
    applyShared(u, t);
    const p = params;
    u.uFront.value = tex(frontFace(t.sheet));
    const bf = backFace(t.sheet);
    u.uBack.value = bf >= 0 ? tex(bf) : null;
    u.uHasBack.value = bf >= 0 ? 1 : 0;
    u.uBackWhite.value = p.backWhite;
    u.uBackShade.value = p.backShade;
    u.uSelfShadow.value = p.selfShadow;
    u.uHighlight.value = p.highlight;
    u.uHlPos.value = p.hlPos;
    u.uHlWidth.value = p.hlWidth;
    m.material.wireframe = p.wireframe;
    renderer.clearDepth();
    renderer.render(m, camera);
  });
  panel.onFrame(book);
}

// ---------- loop (on demand) ----------
let raf = 0;
let lastT = 0;
function frame(now: number) {
  raf = 0;
  const dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 1 / 60;
  if (lastT) {
    fps.frames.push(now - lastT);
    if (fps.frames.length > 120) fps.frames.shift();
  }
  lastT = now;
  replayStep(now);
  book.tick(dt);
  draw();
  if (book.animating || replay) raf = requestAnimationFrame(frame);
  else lastT = 0;
  if (now - fps.last > 250) {
    fps.last = now;
    const f = fps.frames;
    if (f.length > 5) {
      const avg = f.reduce((a, b) => a + b, 0) / f.length;
      const worst = Math.max(...f);
      const slow = f.filter((x) => x > avg * 1.5).length;
      fps.text = `${(1000 / avg).toFixed(0)} fps · worst ${worst.toFixed(1)} ms · slow ${slow}/${f.length}`;
      $('fps').textContent = `${(1000 / avg).toFixed(0)} fps`;
    }
  }
}
function wake() {
  if (!raf) raf = requestAnimationFrame(frame);
}

// ---------- pointer input (+ recording) ----------
type Rec = { t: number; type: 'down' | 'move' | 'up' | 'cancel'; x: number; y: number };
let recording: Rec[] | null = null;
let recT0 = 0;
function rec(type: Rec['type'], e: PointerEvent) {
  if (!recording) return;
  const r = stageEl.getBoundingClientRect();
  if (type === 'down' && recording.length === 0) recT0 = e.timeStamp;
  recording.push({ t: e.timeStamp - recT0, type, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
}
stageEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || replay) return;
  try {
    stageEl.setPointerCapture(e.pointerId);
  } catch {
    /* synthetic or already released pointer */
  }
  rec('down', e);
  book.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  wake();
});
stageEl.addEventListener('pointermove', (e) => {
  if (!book.pointer || book.pointer.id !== e.pointerId) return;
  rec('move', e);
  book.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  wake();
});
stageEl.addEventListener('pointerup', (e) => {
  rec('up', e);
  book.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  wake();
});
stageEl.addEventListener('pointercancel', (e) => {
  rec('cancel', e);
  book.cancel(e.pointerId);
  wake();
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') book.next();
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') book.prev();
  else return;
  e.preventDefault();
  wake();
});

// ---------- replay ----------
let replay: { events: Rec[]; i: number; t0: number; acc: number; last: number } | null = null;
function replayStep(now: number) {
  if (!replay) return;
  replay.acc += (now - replay.last) * params.timeScale;
  replay.last = now;
  const r = stageEl.getBoundingClientRect();
  while (replay && replay.i < replay.events.length && replay.events[replay.i]!.t <= replay.acc) {
    const ev = replay.events[replay.i++]!;
    const cx = r.left + ev.x * r.width;
    const cy = r.top + ev.y * r.height;
    const t = replay.t0 + ev.t;
    if (ev.type === 'down') book.down(-7, cx, cy, t);
    else if (ev.type === 'move') book.move(-7, cx, cy, t);
    else if (ev.type === 'up') book.up(-7, cx, cy, t);
    else book.cancel(-7);
  }
  if (replay && replay.i >= replay.events.length) replay = null;
}

// ---------- panel ----------
const panel = buildPanel({
  params,
  onChange(key) {
    saveParams(params);
    if (key === 'layout') {
      stage.layout = params.layout;
      book.reset(sheetCount(), 0);
    }
    if (['layout', 'sheet', 'mesh', 'fov', 'dprCap'].includes(key)) {
      faces.dispose();
      layout();
    }
    if (key === 'freeze' && !params.freeze) book.unfreeze();
    wake();
  },
  scrub(u) {
    book.scrub(u);
    draw();
  },
  next: () => (book.next(), wake()),
  prev: () => (book.prev(), wake()),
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
    book.reset(sheetCount(), book.index);
    const now = performance.now();
    replay = { events, i: 0, t0: now, acc: 0, last: now };
    wake();
  },
  setSource(s) {
    source = s;
    void loadBook(false);
  },
  stats: () => fps.text,
  debug: () => ({
    canvas: `${canvas.width}×${canvas.height} px · css ${view.cssW}×${view.cssH} · dpr ${view.dpr} (device ${window.devicePixelRatio})`,
    page: `index ${book.index}/${sheetCount()} · turns ${book.turns.length} · ${book.pointer ? book.pointer.state : book.animating ? 'settling' : 'idle'}`,
  }),
});

// ---------- boot ----------
$('toggle').addEventListener('click', () => $('panel').classList.toggle('open'));
new ResizeObserver(() => layout()).observe(wrap);
window.addEventListener('resize', () => layout());
(async () => {
  allPages = await listFiles('pages');
  const real = allPages.filter((u) => isImage(u) && !u.includes('placeholder-'));
  source = real.length ? 'images' : 'placeholders';
  panel.setSources(real.length > 0, source);
  layout();
  await loadBook(false);
  panel.setReference(await listFiles('reference'));
})();

// test hook for headless checks
declare global {
  interface Window {
    __poc: unknown;
  }
}
window.__poc = { book, params, draw, wake, renderer, view, camera, stage, faces, tex };
