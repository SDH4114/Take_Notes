// Fetching a picture of a page and making it small enough to live inside a note.
import { blobToBase64 } from '@/src/core/dom';
import { isHttpUrl, readBodyCapped } from '@/src/core/util';

const LARGEST_DOWNLOAD = 15 * 1024 * 1024;
/** The Slate app does not take larger ones either. */
export const LARGEST_PICTURE = 5 * 1024 * 1024;
/** Above this, or wider than this, a photo is made smaller: it travels inside the text of the note. */
const HEAVY = 600 * 1024;
const WIDE = 1600;

const TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/bmp', 'image/avif']);
/** Animation and vectors would be lost. */
const AS_IS = new Set(['image/gif', 'image/svg+xml']);

export class PictureError extends Error {
  constructor(readonly kind: 'load' | 'type' | 'large') { super(kind); }
}

const cleanType = (type: string) => type.split(';')[0]!.trim().toLowerCase().replace('image/jpg', 'image/jpeg');

async function shrink(blob: Blob): Promise<Blob> {
  if (AS_IS.has(blob.type) || typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, WIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && blob.size <= HEAVY) return blob;
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
    return small.size < blob.size && TYPES.has(small.type) ? small : blob;
  } finally {
    bitmap.close();
  }
}

/** A picture as a `data:` URL for addPicture(). */
export async function toDataUrl(input: Blob): Promise<string> {
  const type = cleanType(input.type);
  if (!TYPES.has(type)) throw new PictureError('type');
  const blob = input.type === type ? input : input.slice(0, input.size, type);
  // A picture that cannot be decoded here is kept as it came.
  const small = await shrink(blob).catch(() => blob);
  if (small.size > LARGEST_PICTURE) throw new PictureError('large');
  return `data:${small.type};base64,${await blobToBase64(small)}`;
}

/** Download without cookies: the session of the user never goes along. */
export async function fetchPicture(url: string, fetchFn: typeof fetch = fetch): Promise<string> {
  if (!isHttpUrl(url) && !/^data:image\//i.test(url)) throw new PictureError('load');
  let blob: Blob;
  try {
    const res = await fetchFn(url, { credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = (await readBodyCapped(res, LARGEST_DOWNLOAD)) as Uint8Array<ArrayBuffer>;
    blob = new Blob([bytes], { type: cleanType(res.headers.get('content-type') ?? '') });
  } catch (e) {
    console.warn('[take-notes] loading a picture failed', e);
    throw new PictureError('load');
  }
  return toDataUrl(blob);
}
