// Texture fills (render/texture.ts) as Skia shaders: the texture's pixels, repeated or stretched over the layer. They
// are made at once rather than loaded, so a frame never waits for them. One of the library's (textureFiles.ts) is read
// from a file the first time: a frame is recorded without it, and again when it is there.
import type { CanvasKit, Image, Shader } from 'canvaskit-wasm';
import { textureFill } from '../render/texture';
import { onTexture, textureLoading } from '../render/textureFiles';
import { bumpImageStamp } from './images';
import { free, own, type Scope } from './lifetime';

const images = new Map<string, { ck: CanvasKit; image: Image; bytes: number }>();
const BUDGET = 64 * 1024 * 1024;
let held = 0;

function imageOf(ck: CanvasKit, key: string, p: { w: number; h: number; data: Uint8Array }): Image | null {
  const have = images.get(key);
  if (have?.ck === ck) {
    images.delete(key);
    images.set(key, have);
    return have.image;
  }
  if (have) drop(key);
  const flat = ck.MakeImage({ width: p.w, height: p.h, alphaType: ck.AlphaType.Unpremul, colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB }, p.data, 4 * p.w);
  if (!flat) return null;
  // Smaller versions for zoomed-out frames, where a texture has to turn into an even tone rather than flicker.
  const image = own(flat.makeCopyWithDefaultMipmaps(), 'image');
  flat.delete();
  const bytes = p.data.length * 1.34;
  images.set(key, { ck, image, bytes });
  held += bytes;
  // Recordings hold on to what they use by themselves.
  for (const k of images.keys()) {
    if (held <= BUDGET || k === key) break;
    drop(k);
  }
  return image;
}

function drop(key: string) {
  const e = images.get(key);
  if (!e) return;
  images.delete(key);
  held -= e.bytes;
  free(e.image);
}

const PREFIX = 'texture:';
onTexture(kind => bumpImageStamp(PREFIX + kind));
/** Whether what a recording is waiting for is a library texture, and whether that is still being read. */
export const isTextureKey = (key: string): boolean => key.startsWith(PREFIX);
export const textureKeyLoading = (key: string): boolean => textureLoading(key.slice(PREFIX.length));

export function resetTextures() {
  for (const k of [...images.keys()]) drop(k);
}

/**
 * A texture fill over the box (x, y, w, h), and how strongly to paint with it; null when there is nothing to draw (yet:
 * then `pending` says what the recording is waiting for).
 */
export function textureShader(ck: CanvasKit, scope: Scope, f: any, x: number, y: number, w: number, h: number, below: any[] = [], pending?: Set<string>): { shader: Shader; alpha: number } | null {
  const t = textureFill(f, w, h, below);
  if (!t && textureLoading(f.kind)) pending?.add(PREFIX + f.kind);
  const image = t && t.alpha > 0 ? imageOf(ck, t.key, t.picture) : null;
  if (!t || !image) return null;
  const { picture: p } = t, at = p.at ?? { x: 0, y: 0 };
  // A picture smaller than the layer ends where it ends; one that fills it must not fade out at the layer's edge.
  const mode = (along: boolean, from: number, size: number, room: number) => (p.tile || along ? ck.TileMode.Repeat : !p.repeat || (from <= 0.01 && from + size >= room - 0.01) ? ck.TileMode.Clamp : ck.TileMode.Decal);
  return { shader: scope.own(image.makeShaderOptions(mode(p.repeat === 'x', at.x, p.size.w, w), mode(p.repeat === 'y', at.y, p.size.h, h), ck.FilterMode.Linear, ck.MipmapMode.Linear, [p.size.w / p.w, 0, x + at.x, 0, p.size.h / p.h, y + at.y, 0, 0, 1]), 'shader'), alpha: t.alpha };
}
