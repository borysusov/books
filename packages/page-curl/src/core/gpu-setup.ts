// The WebGL renderer, made and warmed up ahead of the Book (`warmUp`): what a first draw would wait for is done before the
// Opening, which it would stop.

import { NoToneMapping, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from 'three';
import { DEFAULTS } from './config';
import { fadeOf } from './crop';
import { setLook } from './look-textures';
import { sheetMesh, underMesh, uniformsOf } from './sheet-meshes';
import { raster } from './raster-worker';

/** Drawing pixels per CSS px. */
export const pixelRatio = () => Math.min(window.devicePixelRatio || 1, DEFAULTS.dprCap);

// MSAA only below 2× pixels: there its resolve over the screen-sized canvas (#70) cost a drag ~30 % of its frame
// rate, while from 2× up the silhouette's steps are too fine to see (#159)
const antialias = () => pixelRatio() < 2;

function makeRenderer(aa: boolean): WebGLRenderer {
  const r = new WebGLRenderer({ alpha: true, antialias: aa, powerPreference: 'high-performance' });
  r.toneMapping = NoToneMapping;
  r.setClearColor(0x000000, 0);
  r.autoClear = false;
  return r;
}

/** Each renderer's shader programs, compiled and drawn with once (`prime`). */
const primed = new WeakMap<WebGLRenderer, Promise<void>>();

/**
 * Makes one texture as a phone's Page is made, of a picture that has to be enlarged with a strip over it (crop.ts), and
 * hands it to the GPU: the browser's own drawing needs GPU programs for those too, built only once the texture is used.
 */
async function primeTexture(gl: WebGL2RenderingContext): Promise<void> {
  const from = document.createElement('canvas');
  from.width = from.height = 300; // a small canvas is not drawn on the GPU
  from.getContext('2d')?.fillRect(0, 0, 300, 300);
  const picture = await new Promise<Blob | null>((done) => from.toBlob(done, 'image/jpeg'));
  if (!picture) return;
  const url = URL.createObjectURL(picture);
  const stops = fadeOf({ colour: '#ffffff', solid: 0.5 });
  const bm = await raster(url, 400, 400, [0, 0, 400, 400], [{ r: [0, 0, 400, 80], line: [0, 0, 0, 80], stops }]);
  URL.revokeObjectURL(url);
  if (!bm || gl.isContextLost()) return;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bm);
  gl.deleteTexture(tex);
  bm.close();
}

/**
 * Compiles the viewer's two shader programs on `r` and draws with them once. In a new browser nothing is compiled yet, and
 * the first draw with a program stops the page until it is (#384). Compiling runs in parallel where the GPU driver can
 * (KHR_parallel_shader_compile); the draw builds what the driver leaves until a program is used. The viewer draws nothing
 * before this resolves: the host's still image stays.
 */
export function prime(r: WebGLRenderer): Promise<void> {
  let done = primed.get(r);
  if (!done) primed.set(r, (done = compileAndDraw(r).catch(() => {})));
  return done;
}
async function compileAndDraw(r: WebGLRenderer): Promise<void> {
  const meshes = [underMesh(), sheetMesh(new PlaneGeometry(1, 1))];
  for (const m of meshes) setLook(uniformsOf(m), r);
  const scene = new Scene().add(...meshes);
  const camera = new PerspectiveCamera();
  camera.position.z = 1;
  await r.compileAsync(scene, camera);
  const gl = r.getContext() as WebGL2RenderingContext; // three.js makes no other
  if (gl.isContextLost()) return;
  // one pixel, cleared at once: the canvas stays see-through
  r.setScissorTest(true);
  r.setScissor(0, 0, 1, 1);
  r.render(scene, camera);
  r.clear();
  r.setScissorTest(false);
  if (!(globalThis.devicePixelRatio > 2)) return; // a phone's Pages are enlarged, a laptop's are not
  await primeTexture(gl).catch(() => {});
  r.resetState(); // three.js did not see the texture bound
}

/** A renderer made ahead (`warmUp`), its shaders compiled; the next viewer takes it. */
let spare: { renderer: WebGLRenderer; aa: boolean } | undefined;
const release = (r: WebGLRenderer | undefined) => {
  r?.dispose();
  r?.forceContextLoss(); // the context now, not when collected: a page has only a few
};
const usable = (aa: boolean) => spare?.aa === aa && !spare.renderer.getContext().isContextLost();

/**
 * Makes the next viewer's WebGL renderer now and compiles its shaders, off the critical path: setting them up is a
 * long task (~35 ms on a laptop) that would otherwise come between a host's animation and the viewer's first frame
 * (the Opening's grow and the Cover Turn, #239). Call it while the page is idle; it keeps one. Resolves once its
 * programs are ready (`prime`). `height`: the canvas's, where a phone's Page reaches past the window.
 */
export function warmUp(height = window.innerHeight): Promise<void> {
  const aa = antialias();
  if (usable(aa)) return prime(spare!.renderer);
  release(spare?.renderer);
  const r = makeRenderer(aa);
  spare = { renderer: r, aa };
  // and what the first Page texture and layout would do inside that animation: a GPU query that waits for the GPU
  // (~20 ms while a View Transition runs, #254), and the drawing buffer, as large as the screen (`layout`)
  r.capabilities.getMaxAnisotropy();
  r.setPixelRatio(pixelRatio());
  r.setSize(window.innerWidth + 1, height + 1, false);
  return prime(r);
}

export function takeRenderer(): WebGLRenderer {
  const aa = antialias();
  const r = usable(aa) ? spare!.renderer : makeRenderer(aa);
  if (r !== spare?.renderer) release(spare?.renderer);
  spare = undefined;
  return r;
}
