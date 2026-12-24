/**
 * Editor previews.
 *
 * Camera photos (~30 MP) decode to >100 MB each. Nine of them exceed the
 * browser's image-decode cache, so every re-layout re-decoded all of them
 * (hundreds of ms of main-thread stall per click). The editor therefore shows a
 * ~2000px local preview; the original file (`item.url`) is still what gets
 * exported. Previews never leave the machine (blob: URLs only).
 */
export const PREVIEW_MAX_EDGE = 2000;
const PREVIEW_QUALITY = 0.92;
const CONCURRENCY = 2;

export const fitWithin = (w: number, h: number, maxEdge: number) => {
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return { width: w, height: h, scaled: false };
  const k = maxEdge / longest;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)), scaled: true };
};

export interface PreviewResult {
  url: string | null;
  /** width / height, when the browser could decode the file. */
  ratio?: number;
}

/**
 * `url` is a blob: URL of a downscaled copy, or null when no preview is needed
 * (already small) or the browser cannot decode the file (caller falls back to
 * the original).
 */
const createPreview = async (file: File, maxEdge = PREVIEW_MAX_EDGE): Promise<PreviewResult> => {
  if (typeof createImageBitmap !== 'function') return { url: null };
  let bitmap: ImageBitmap | null = null;
  let ratio: number | undefined;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    ratio = bitmap.width / bitmap.height;
    const size = fitWithin(bitmap.width, bitmap.height, maxEdge);
    if (!size.scaled) return { url: null, ratio };
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { url: null, ratio };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    // Only JPEG is certain to be opaque; PNG / WebP previews must keep transparency.
    const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, PREVIEW_QUALITY));
    canvas.width = canvas.height = 1; // release the backing store right away
    return { url: blob ? URL.createObjectURL(blob) : null, ratio };
  } catch {
    return { url: null, ratio };
  } finally {
    bitmap?.close();
  }
};

let running = 0;
const queue: Array<() => void> = [];
const pump = () => {
  while (running < CONCURRENCY && queue.length) {
    running++;
    queue.shift()!();
  }
};
const schedule = <T>(task: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    queue.push(() => {
      task().then(resolve, reject).finally(() => {
        running--;
        pump();
      });
    });
    pump();
  });

export const isBlobUrl = (url?: string) => !!url && url.startsWith('blob:');

/** Revoke after the next paint cycle so an <img> still showing it is not broken mid-commit. */
export const revokeLater = (...urls: Array<string | undefined>) => {
  const blobs = urls.filter(isBlobUrl) as string[];
  if (blobs.length === 0) return;
  window.setTimeout(() => blobs.forEach((u) => URL.revokeObjectURL(u)), 1500);
};

/** Preview (null = show the original) and proportions; at most two are generated at a time. */
export const queuePreview = (file: File): Promise<PreviewResult> => schedule(() => createPreview(file));
