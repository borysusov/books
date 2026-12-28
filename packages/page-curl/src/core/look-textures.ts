// The look's two pictures (look.ts) as the GPU's textures: the Board's raised edge and the spine band's linen.

import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGFormat,
  RepeatWrapping,
  type WebGLRenderer,
} from 'three';
import { edgeImage, linenTile, toneBytes } from './look';
import type { Uniforms } from './sheet-meshes';

/** The look's pictures as texture bytes, by density. */
const lookBytes = new Map<number, Record<'edge' | 'linen', { size: number; bytes: Uint8Array }>>();
/** The screen's density, 1 to 3 as the CSS images' (globals.css). */
const lookScale = () => Math.min(Math.max(Math.ceil(globalThis.devicePixelRatio || 1), 1), 3);
function drawLook(scale: number) {
  const known = lookBytes.get(scale);
  if (known) return known;
  const packed = ({ size, tones }: { size: number; tones: Float32Array }) => {
    const bytes = new Uint8Array(2 * tones.length);
    tones.forEach((tone, i) => bytes.set(toneBytes(tone), 2 * i));
    return { size, bytes };
  };
  const made = { edge: packed(edgeImage(scale)), linen: packed(linenTile(scale)) };
  lookBytes.set(scale, made);
  return made;
}
// as this code comes in, not in `prime`: a first visit's tap may be waiting for that, and goes on in the middle of it
// when it takes long (the Shelf's `HOLD`), where the Opening then stops (#423)
if (typeof window !== 'undefined') drawLook(lookScale());

type LookTextures = { scale: number; edge: DataTexture; linen: DataTexture };
/** Each renderer's pictures of the look (`lookTextures`): made as its shaders are, not at a Book's first draw. */
const looks = new WeakMap<WebGLRenderer, LookTextures>();
function toneTexture({ size, bytes }: { size: number; bytes: Uint8Array }): DataTexture {
  const t = new DataTexture(bytes, size, size, RGFormat);
  t.magFilter = t.minFilter = LinearFilter; // no mip levels: the edge is only ever drawn at about its own size
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
/** The Board's raised edge and the spine band's linen at the screen's density, so they land as the CSS's do. */
function lookTextures(r: WebGLRenderer): LookTextures {
  const scale = lookScale();
  const known = looks.get(r);
  if (known?.scale === scale) return known;
  known?.edge.dispose(); // the page was zoomed, or moved to another screen
  known?.linen.dispose();
  const drawn = drawLook(scale);
  const linen = toneTexture(drawn.linen);
  linen.wrapS = linen.wrapT = RepeatWrapping;
  // the Cover Turns on edge: its threads get closer than the screen's px, and would flicker
  linen.minFilter = LinearMipmapLinearFilter;
  linen.generateMipmaps = true;
  linen.anisotropy = 8;
  const made = { scale, edge: toneTexture(drawn.edge), linen };
  looks.set(r, made);
  return made;
}
/** Gives both to a mesh drawn by `r`. */
export function setLook(u: Uniforms, r: WebGLRenderer): void {
  const { edge, linen } = lookTextures(r);
  u.uEdge.value = edge;
  u.uLinen.value = linen;
}
