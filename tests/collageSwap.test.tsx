import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CollageGrid } from '../components/CollageGrid';
import type { CollageItem, MediaMap } from '../types';
import { swapItemsById } from '../utils/collageSwap';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const make = (): CollageItem[] =>
  ['a', 'b', 'c', 'd'].map((k) => ({ id: `id-${k}`, url: `https://img.test/${k}.png` }));

const replaceUrl = (items: CollageItem[], id: string, url: string) => items.map((i) => (i.id === id ? { ...i, url } : i));
const place = (items: CollageItem[]) => items.map((i, n) => ({ id: i.id, x: (n % 2) * 100, y: Math.floor(n / 2) * 100, w: 100, h: 100 }));
const base = { media: {} as MediaMap, scale: 1, onSwap: () => {}, onReplaceFile: () => {}, onAdd: () => {}, onEdit: () => {}, onRatio: () => {}, editingId: null, onEditingChange: () => {}, borderRadius: 0 };

describe('swapItemsById', () => {
  it('swaps exactly two items and leaves the rest untouched', () => {
    const items = make();
    const next = swapItemsById(items, 'id-a', 'id-c');
    expect(next.map((i) => i.id)).toEqual(['id-c', 'id-b', 'id-a', 'id-d']);
    expect(next[1]).toBe(items[1]);
    expect(next[3]).toBe(items[3]);
    expect(items.map((i) => i.id)).toEqual(['id-a', 'id-b', 'id-c', 'id-d']); // input not mutated
  });

  it('is a no-op for same / unknown ids', () => {
    const items = make();
    expect(swapItemsById(items, 'id-a', 'id-a')).toBe(items);
    expect(swapItemsById(items, 'id-a', 'nope')).toBe(items);
  });
});

describe('CollageGrid click-to-swap', () => {
  let host: HTMLDivElement;
  let root: Root;
  let initial: CollageItem[];
  const onAdd = vi.fn();

  const Harness: React.FC = () => {
    const [items, setItems] = useState<CollageItem[]>(initial);
    const [editingId, setEditingId] = useState<string | null>(null);
    return (
      <CollageGrid
        {...base}
        items={items}
        cells={place(items)}
        onSwap={(a, b) => setItems((prev) => swapItemsById(prev, a, b))}
        onReplaceFile={(id, file) => setItems((prev) => replaceUrl(prev, id, URL.createObjectURL(file)))}
        onAdd={onAdd}
        onEdit={(id, edit) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, edit } : i)))}
        editingId={editingId}
        onEditingChange={setEditingId}
      />
    );
  };

  const render = () => act(() => root.render(<Harness />));
  const cards = () => Array.from(host.querySelectorAll<HTMLElement>('[data-testid="photo-card"]'));
  const click = (el: Element) => act(() => (el as HTMLElement).click());
  const order = () => Array.from(host.querySelectorAll('img')).map((i) => i.getAttribute('src')!.slice(-5, -4));
  const hint = () => host.querySelector('[data-testid="swap-hint"]');

  beforeEach(() => {
    initial = make();
    onAdd.mockClear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('click 1st then 3rd swaps them; the other two stay put', () => {
    render();
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    click(cards()[0]);
    expect(cards()[0].dataset.selected).toBe('true');
    expect(hint()?.textContent).toContain('请选择要交换的另一张图片');
    click(cards()[2]);
    expect(order()).toEqual(['c', 'b', 'a', 'd']);
    expect(cards().every((c) => c.dataset.selected === 'false')).toBe(true);
    expect(hint()?.textContent).toContain('已交换');
  });

  it('survives repeated swaps without mixing up order', () => {
    render();
    const doSwap = (i: number, j: number) => {
      click(cards()[i]);
      click(cards()[j]);
    };
    doSwap(0, 3); // d b c a
    doSwap(1, 2); // d c b a
    doSwap(0, 1); // c d b a
    doSwap(3, 0); // a d b c
    expect(order()).toEqual(['a', 'd', 'b', 'c']);
  });

  it('mouse acts on press (not release) and the trailing click does not double-fire', () => {
    render();
    const press = (el: Element, pointerType: string) =>
      act(() => {
        const e = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
        Object.defineProperty(e, 'pointerType', { value: pointerType });
        el.dispatchEvent(e);
      });

    press(cards()[0], 'mouse');
    expect(cards()[0].dataset.selected).toBe('true'); // selected before release
    click(cards()[0]); // the click that follows the press is swallowed
    expect(cards()[0].dataset.selected).toBe('true');

    press(cards()[2], 'mouse');
    expect(order()).toEqual(['c', 'b', 'a', 'd']); // swapped on press
    click(cards()[2]);
    expect(order()).toEqual(['c', 'b', 'a', 'd']);
    expect(cards().every((c) => c.dataset.selected === 'false')).toBe(true);

    // touch: pointerdown alone does nothing, the click selects
    press(cards()[1], 'touch');
    expect(cards()[1].dataset.selected).toBe('false');
    click(cards()[1]);
    expect(cards()[1].dataset.selected).toBe('true');
  });

  it('two clicks in the same frame still swap the right pair', () => {
    render();
    act(() => {
      cards()[0].click();
      cards()[3].click();
    });
    expect(order()).toEqual(['d', 'b', 'c', 'a']);
  });

  it('clicking the selected card again cancels; Esc cancels too', () => {
    render();
    click(cards()[1]);
    click(cards()[1]);
    expect(cards()[1].dataset.selected).toBe('false');
    expect(hint()).toBeNull();
    expect(order()).toEqual(['a', 'b', 'c', 'd']);

    click(cards()[2]);
    expect(cards()[2].dataset.selected).toBe('true');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(cards()[2].dataset.selected).toBe('false');
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('undo restores the previous order', () => {
    render();
    click(cards()[0]);
    click(cards()[3]);
    expect(order()).toEqual(['d', 'b', 'c', 'a']);
    click(host.querySelector('[data-testid="swap-undo"]')!);
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    expect(hint()).toBeNull();
  });

  it('replace button never selects or swaps, even with another card selected', () => {
    render();
    const replaceButtons = () => Array.from(host.querySelectorAll<HTMLElement>('[data-testid="replace-image"]'));
    const input = host.querySelectorAll<HTMLInputElement>('[data-testid="replace-input"]')[2];
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});

    // no selection: pressing replace opens the picker only
    click(replaceButtons()[2]);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(cards().every((c) => c.dataset.selected === 'false')).toBe(true);
    expect(order()).toEqual(['a', 'b', 'c', 'd']);

    // with card 0 selected: pressing replace on card 2 must not swap
    click(cards()[0]);
    click(replaceButtons()[2]);
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    expect(cards()[0].dataset.selected).toBe('true');
  });

  it('replacing an image keeps position and ids, and swapping still works afterwards', () => {
    (URL as any).createObjectURL = vi.fn(() => 'blob:replaced/x.png');
    render();
    const input = host.querySelectorAll<HTMLInputElement>('[data-testid="replace-input"]')[0];
    const file = new File(['x'], 'x.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const srcs = () => Array.from(host.querySelectorAll('img')).map((i) => i.getAttribute('src'));
    expect(srcs()).toEqual(['blob:replaced/x.png', 'https://img.test/b.png', 'https://img.test/c.png', 'https://img.test/d.png']);

    click(cards()[0]);
    click(cards()[1]);
    expect(srcs()).toEqual(['https://img.test/b.png', 'blob:replaced/x.png', 'https://img.test/c.png', 'https://img.test/d.png']);
  });

  it('rejects non-image files on replace', () => {
    (URL as any).createObjectURL = vi.fn(() => 'blob:bad');
    render();
    const input = host.querySelectorAll<HTMLInputElement>('[data-testid="replace-input"]')[0];
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'x.txt', { type: 'text/plain' })], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    expect(host.querySelector('img')!.getAttribute('src')).toBe('https://img.test/a.png');
  });

  it('an empty cell asks for photos, and accepts a photo moved into it', () => {
    initial = [...make().slice(0, 3), { id: 'id-d', url: '' }];
    render();
    click(cards()[3]);
    expect(onAdd).toHaveBeenCalledWith('id-d');
    expect(cards()[3].dataset.selected).toBe('false');

    click(cards()[0]);
    click(cards()[3]);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(cards().map((c) => c.querySelector('img')?.getAttribute('src')?.slice(-5, -4) ?? '-')).toEqual(['-', 'b', 'c', 'a']);
  });

  it('while adjusting a photo, clicking another one adjusts that instead of swapping', () => {
    render();
    act(() => { cards()[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(cards()[1].getAttribute('aria-label')).toContain('正在调整');
    click(cards()[2]);
    expect(cards()[2].getAttribute('aria-label')).toContain('正在调整');
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('shows the light preview, a placeholder while loading, and a clear message when a file cannot be shown', () => {
    const items: CollageItem[] = [
      { id: 'p', url: 'blob:original-p' },
      { id: 'q', url: 'blob:original-q' },
      { id: 'r', url: 'https://img.test/r.png' }, // no preview: falls back to url
    ];
    const media: MediaMap = { 'blob:original-p': { previewUrl: 'blob:preview-p' }, 'blob:original-q': { loading: true } };
    const View: React.FC<{ list: CollageItem[] }> = ({ list }) => (
      <CollageGrid {...base} items={list} media={media} cells={place(list)} />
    );
    const srcs = () => Array.from(host.querySelectorAll('img')).map((i) => i.getAttribute('src'));
    act(() => root.render(<View list={items} />));
    expect(srcs()).toEqual(['blob:preview-p', 'https://img.test/r.png']);
    expect(host.textContent).toContain('处理中');

    act(() => { host.querySelectorAll('img')[1].dispatchEvent(new Event('error')); });
    expect(srcs()).toEqual(['blob:preview-p']);
    expect(host.textContent).toContain('无法显示');

    // Replacing the file clears the message.
    act(() => root.render(<View list={[items[0], items[1], { id: 'r', url: 'blob:new-r' }]} />));
    expect(srcs()).toEqual(['blob:preview-p', 'blob:new-r']);
    expect(host.textContent).not.toContain('无法显示');
  });
});
