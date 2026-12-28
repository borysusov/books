import { ExternalTexture, type Texture, type WebGLRenderer } from 'three';

/**
 * A Page's picture on the GPU, with its mip levels; `dispose` frees it. Made without three.js, which would take storage
 * first and then an ImageBitmap to fill it: in Safari that costs a large Page 15 ms on the page's thread and 18 ms on the
 * GPU's, the pixels handed over at once 1 ms and 8 (WebKit on a Mac, 1206 × 2622 px, 2026-12-28).
 */
export function pageTexture(renderer: WebGLRenderer, { width, height, data }: ImageData): Texture {
  const { state, capabilities } = renderer;
  const gl = renderer.getContext() as WebGL2RenderingContext; // three.js makes no other
  const source = gl.createTexture();
  state.bindTexture(gl.TEXTURE_2D, source);
  state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); // drawn upside down already
  state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharpAside = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharpAside)
    gl.texParameterf(gl.TEXTURE_2D, sharpAside.TEXTURE_MAX_ANISOTROPY_EXT, capabilities.getMaxAnisotropy());
  const texture = new ExternalTexture(source);
  texture.addEventListener('dispose', () => gl.deleteTexture(source));
  return texture;
}
