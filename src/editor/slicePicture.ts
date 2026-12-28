// Reads a picture to suggest where to cut it for 9-slice (the guess itself is in src/model/slice.ts).
import { guessSlice } from '../model/slice';
import { SOFT } from '../render/pixels';
import { makeUrlResolver } from './fileio';
import { useStore } from './store';

export const pictureUrl = (url: string) => makeUrlResolver(useStore.getState().file?.path ?? null)(url);

export async function suggestSlice(url: string): Promise<[number, number, number, number]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((ok, no) => {
    img.onload = () => ok();
    img.onerror = () => no(new Error('the picture could not be loaded'));
    img.src = pictureUrl(url);
  });
  const iw = img.naturalWidth, ih = img.naturalHeight;
  if (!iw || !ih) throw new Error('the picture has no size of its own');
  // 1024 pixels show where the corners end just as well.
  const k = Math.min(1, 1024 / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(iw * k));
  c.height = Math.max(1, Math.round(ih * k));
  const g = c.getContext('2d', SOFT)!;
  g.drawImage(img, 0, 0, c.width, c.height);
  let m: number[];
  try {
    m = guessSlice(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  } catch {
    // A picture from a website that does not allow reading its pixels.
    m = [c.width / 3, c.height / 3, c.width / 3, c.height / 3];
  }
  // Rounded outwards, so a corner is never cut into.
  const [l, t, r, b] = m.map(v => (v ? Math.ceil(v / k) : 0));
  return [Math.min(l, iw - 1), Math.min(t, ih - 1), Math.min(r, Math.max(0, iw - 1 - l)), Math.min(b, Math.max(0, ih - 1 - t))];
}
