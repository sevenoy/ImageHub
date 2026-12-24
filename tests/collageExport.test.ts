// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollageDoc, MediaMap } from '../types';
import { addPhotos, createDoc } from '../utils/collageDoc';
import { renderCollage } from '../utils/collageExport';

const calls: Array<[string, ...unknown[]]> = [];
const ctx = new Proxy({} as Record<string, unknown>, {
  get: (target, key: string) => target[key] ?? ((...args: unknown[]) => {
    calls.push([key, ...args]);
    return { addColorStop: () => {} };
  }),
  set: (target, key: string, value) => { target[key] = value; return true; },
});

let open = 0;
let maxOpen = 0;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  calls.length = open = maxOpen = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(new Blob(['x'])));
  fetchMock = vi.fn(async (_url: string) => new Response(new Blob(['img'])));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => {
    open += 1;
    maxOpen = Math.max(maxOpen, open);
    return { width: 40, height: 30, close: () => { open -= 1; } };
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const urls = ['blob:full-a', 'blob:full-b', 'blob:full-c'];
const media: MediaMap = Object.fromEntries(urls.map((u) => [u, { previewUrl: `${u}-small`, ratio: 4 / 3 }]));
const doc = (patch: Partial<CollageDoc> = {}) => ({ ...addPhotos(createDoc(), urls, { fitGrid: true }).doc, ...patch });
const drawn = () => calls.filter(([name]) => name === 'drawImage');

describe('collage export', () => {
  it.each(['grid', 'splice', 'free'] as const)('%s: reads originals (not previews) and holds one decoded photo at a time', async (mode) => {
    await renderCollage(doc({ mode }), media, 'png', 1);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(urls);
    expect(drawn()).toHaveLength(3);
    expect([maxOpen, open]).toEqual([1, 0]);
  });

  it('leaves empty cells to the background', async () => {
    const d = doc();
    await renderCollage({ ...d, items: d.items.map((i, n) => (n === 1 ? { ...i, url: '' } : i)) }, media, 'png', 1);
    expect(drawn()).toHaveLength(2);
  });

  it('applies turn and mirror', async () => {
    const d = doc();
    const items = d.items.map((i, n) => (n === 0 ? { ...i, edit: { zoom: 1, x: 0, y: 0, rotate: 90, flipH: true, flipV: false } } : i));
    await renderCollage({ ...d, items }, media, 'png', 1);
    expect(calls).toContainEqual(['scale', -1, 1]);
    expect(calls).toContainEqual(['rotate', Math.PI / 2]);
  });

  it('names the photo that cannot be read instead of exporting a hole', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === urls[1]) throw new Error('offline');
      return new Response(new Blob(['img']));
    });
    await expect(renderCollage(doc(), media, 'png', 1)).rejects.toThrow('第 2 张图片无法读取');
    expect(open).toBe(0);
  });
});
