// Draws a Page's texture in a Worker, off the main thread, where it would cost a motion frames.

/** A part of a texture. */
export type Area = [x: number, y: number, w: number, h: number];
/** One colour over a part of a Page's texture, fading along `line`: its stops as a canvas gradient takes them. */
export type Fade = { r: Area; line: [x0: number, y0: number, x1: number, y1: number]; stops: [number, string][] };

type Drawing = { w: number; h: number; r: Area; strips: Fade[] };

/**
 * Draws `picture` on white, `strips` over it, upside down as WebGL wants it, and gives its pixels. The Worker below runs it
 * from its source, so it may use nothing from outside.
 */
function draw(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  picture: ImageBitmap,
  { w, h, r, strips }: Drawing,
): ImageData {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(0, h);
  ctx.scale(1, -1);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, ...r);
  for (const { r, line, stops } of strips) {
    const fade = ctx.createLinearGradient(...line);
    for (const [at, colour] of stops) fade.addColorStop(at, colour);
    ctx.fillStyle = fade;
    ctx.fillRect(...r);
  }
  picture.close();
  return ctx.getImageData(0, 0, w, h);
}

// the Worker's whole code, as text, so no bundler has to find a worker file
const WORKER = `const canvas = new OffscreenCanvas(1, 1);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
onmessage = async ({ data: { id, blob, drawing } }) => {
  try {
    const picture = await createImageBitmap(blob);
    Object.assign(canvas, { width: drawing.w, height: drawing.h });
    const pixels = (${draw})(ctx, picture, drawing);
    postMessage({ id, pixels }, [pixels.data.buffer]);
  } catch {
    postMessage({ id });
  }
};`;

/** Who waits for which drawing, by its id. */
const waiting = new Map<number, (pixels: ImageData | null) => void>();
let lastId = 0;
/** Made for the first drawing; null: this browser has none. */
let worker: Worker | null | undefined;

function startWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null; // Safari before 16.4
  const started = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })));
  started.addEventListener('message', ({ data }: MessageEvent<{ id: number; pixels?: ImageData }>) => {
    waiting.get(data.id)?.(data.pixels ?? null);
    waiting.delete(data.id);
  });
  started.addEventListener('error', () => {
    worker = null;
    for (const done of waiting.values()) done(null);
    waiting.clear();
  });
  return started;
}

function drawInWorker(blob: Blob, drawing: Drawing): Promise<ImageData | null> {
  if (worker === undefined) worker = startWorker();
  if (!worker) return Promise.resolve(null);
  const id = ++lastId;
  worker.postMessage({ id, blob, drawing });
  return new Promise((done) => waiting.set(id, done));
}

async function drawHere(blob: Blob, drawing: Drawing): Promise<ImageData> {
  const picture = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = drawing.w;
  canvas.height = drawing.h;
  return draw(canvas.getContext('2d')!, picture, drawing);
}

/**
 * The picture `blob` drawn at `r` on a `w`×`h` texture, `strips` over it: in the Worker, or on the page where that cannot.
 * Rejects for a picture the browser cannot read.
 */
export async function raster(blob: Blob, w: number, h: number, r: Area, strips: Fade[] = []): Promise<ImageData> {
  const drawing = { w, h, r, strips };
  return (await drawInWorker(blob, drawing)) ?? drawHere(blob, drawing);
}
