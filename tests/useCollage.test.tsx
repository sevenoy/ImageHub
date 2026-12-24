// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addPhotos, photoCount, replacePhoto } from '../utils/collageDoc';
import { createHistory, historyReducer, useCollage } from '../utils/useCollage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('undo history', () => {
  const change = (key: string | undefined, at: number, gap: number) =>
    ({ type: 'change', key, at, recipe: (d: any) => ({ ...d, gap }) }) as const;

  it('merges one slider drag into one step and separates different ones', () => {
    let h = createHistory();
    const start = h.present.gap;
    h = historyReducer(h, change('gap', 1000, 10));
    h = historyReducer(h, change('gap', 1100, 11));
    h = historyReducer(h, change('gap', 1200, 12));
    h = historyReducer(h, change('gap', 9000, 20)); // later drag of the same slider
    expect(h.past).toHaveLength(2);
    h = historyReducer(h, { type: 'undo' });
    expect(h.present.gap).toBe(12);
    h = historyReducer(h, { type: 'undo' });
    expect(h.present.gap).toBe(start);
    expect(historyReducer(h, { type: 'undo' })).toBe(h);
    h = historyReducer(h, { type: 'redo' });
    expect(h.present.gap).toBe(12);
    h = historyReducer(h, change(undefined, 9999, 5)); // a new change ends the redo line
    expect(h.future).toHaveLength(0);
  });

  it('ignores changes that change nothing', () => {
    const h = createHistory();
    expect(historyReducer(h, { type: 'change', at: 1, recipe: (d) => d })).toBe(h);
  });
});

describe('photo files', () => {
  let host: HTMLDivElement;
  let root: Root;
  let api: ReturnType<typeof useCollage>;
  const pending: Array<(bitmap: unknown) => void> = [];
  const revoked: string[] = [];
  const Probe: React.FC = () => { api = useCollage(); return null; };
  const file = (name: string) => new File([name], name, { type: 'image/jpeg' });
  const settle = () => act(async () => { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); });

  beforeEach(() => {
    let n = 0;
    (URL as any).createObjectURL = vi.fn(() => `blob:${(n += 1)}`);
    (URL as any).revokeObjectURL = vi.fn((u: string) => revoked.push(u));
    vi.stubGlobal('createImageBitmap', vi.fn(() => new Promise((resolve) => pending.push(resolve))));
    revoked.length = pending.length = 0;
    host = document.createElement('div');
    root = createRoot(host);
    act(() => root.render(<Probe />));
  });
  afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('keeps preview data by file, so a replaced photo never shows the old preview', async () => {
    let first = '';
    let second = '';
    act(() => { [first] = api.register([file('a')]); api.change((d) => addPhotos(d, [first]).doc); });
    const id = api.doc.items[0].id;
    act(() => { [second] = api.register([file('b')]); api.change((d) => replacePhoto(d, id, second)); });
    expect(api.doc.items[0]).toMatchObject({ id, url: second });
    expect(api.media[second].loading).toBe(true);
    // The first file finishes late: it only fills in its own entry.
    pending[0]({ width: 100, height: 50, close() {} });
    await settle();
    expect(api.media[first]).toEqual({ ratio: 2 });
    expect(api.media[second].loading).toBe(true);
    // Undo still has the original.
    act(() => api.undo());
    expect(api.doc.items[0].url).toBe(first);
    expect(revoked).toEqual([]);
    pending[1]({ width: 10, height: 10, close() {} });
    await settle();
  });

  it('releases a file once neither the collage nor its history can show it', async () => {
    let url = '';
    act(() => { [url] = api.register([file('a')]); api.change((d) => addPhotos(d, [url]).doc); });
    pending[0]({ width: 10, height: 10, close() {} });
    await settle();
    vi.useFakeTimers();
    act(() => api.undo());
    expect(photoCount(api.doc)).toBe(0);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(revoked).toEqual([]); // redo could still bring it back
    act(() => api.change((d) => ({ ...d, gap: 9 })));
    act(() => { vi.advanceTimersByTime(3000); });
    expect(revoked).toEqual([url]);
    expect(api.media[url]).toBeUndefined();
  });
});
