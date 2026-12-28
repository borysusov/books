// Draws a Page's texture in a Worker, off the main thread, where it would cost a motion frames (#254).

/** A part of a texture. */
export type Area = [x: number, y: number, w: number, h: number];
/** One colour over a part of a Page's texture, fading along `line`: its stops as a canvas gradient takes them. */
export type Fade = { r: Area; line: [x0: number, y0: number, x1: number, y1: number]; stops: [number, string][] };

/** Draws `strips`; the Worker below runs it from its source, so it may use nothing from outside. */
export function drawStrips(ctx: CanvasRenderingContext2D, strips: Fade[] = []) {
  for (const { r, line, stops } of strips) {
    const fade = ctx.createLinearGradient(...line);
    for (const [at, colour] of stops) fade.addColorStop(at, colour);
    ctx.fillStyle = fade;
    ctx.fillRect(...r);
  }
}

// The Worker's whole code, as text, so no bundler has to find a worker file. It fetches a Page's copy (from the HTTP
// cache: it is in already) and draws it upside down, as WebGL wants it: an ImageBitmap ignores `flipY`.
const RASTER = `onmessage = async ({ data: { id, url, w, h, r, strips } }) => {
  try {
    const img = await createImageBitmap(await (await fetch(url)).blob());
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(0, h);
    ctx.scale(1, -1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, r[0], r[1], r[2], r[3]);
    (${drawStrips})(ctx, strips);
    img.close();
    const bm = c.transferToImageBitmap();
    postMessage({ id, bm }, [bm]);
  } catch {
    postMessage({ id });
  }
};`;
let worker: Worker | null | undefined;
/** Who waits for which drawing, by its id. */
const waiting = new Map<number, (bm: ImageBitmap | null) => void>();
let lastId = 0;
/** The Worker broke: whoever waits for it, or asks later, gets null. */
const stop = () => {
  worker = null;
  for (const done of waiting.values()) done(null);
  waiting.clear();
};

/** Page `url` drawn on a `w`×`h` texture at `r`, `strips` over it, made in the Worker; null where there is none, or it failed. */
export function raster(url: string, w: number, h: number, r: Area, strips?: Fade[]): Promise<ImageBitmap | null> {
  if (worker === undefined) {
    try {
      worker =
        typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'
          ? null
          : new Worker(URL.createObjectURL(new Blob([RASTER], { type: 'text/javascript' })));
    } catch {
      worker = null; // a Content Security Policy without blob: workers
    }
    worker?.addEventListener('message', ({ data }: MessageEvent<{ id: number; bm?: ImageBitmap }>) => {
      waiting.get(data.id)?.(data.bm ?? null);
      waiting.delete(data.id);
    });
    worker?.addEventListener('error', stop);
  }
  if (!worker) return Promise.resolve(null);
  const id = ++lastId;
  const w0 = worker;
  return new Promise((done) => {
    waiting.set(id, done);
    w0.postMessage({ id, url, w, h, r, strips });
  });
}
