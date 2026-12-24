import { describe, expect, it } from 'vitest';
import type { CollageDoc, MediaMap } from '../types';
import { addPhotos, createDoc, hiddenPhotoCount, moveLayer, photoCount, replacePhoto, setCells, setEdit, withPoses } from '../utils/collageDoc';
import { canvasForRatio, DEFAULT_EDIT, getFreeLayout, getGeometry, panEdit, placePhoto, zoomEdit } from '../utils/collageGeometry';
import { defaultCells, getDividers, getTemplates, MAX_PHOTOS, moveDivider, sameCells, uniformGrid } from '../utils/collageTemplates';

const urls = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);
const shown = (doc: CollageDoc) => doc.items.slice(0, doc.cells.length).map((i) => i.url);
const limits = { side: 32000, area: 80_000_000 };

/** Every point of the canvas belongs to exactly one cell. */
const expectTiling = (cells: ReturnType<typeof uniformGrid>) => {
  expect(cells.reduce((sum, c) => sum + c.w * c.h, 0)).toBeCloseTo(1, 3);
  cells.forEach((a, i) => cells.slice(i + 1).forEach((b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    expect(w > 1e-4 && h > 1e-4).toBe(false);
  }));
};

describe('templates', () => {
  it('offers valid, distinct layouts for 1 to 16 photos', () => {
    for (let n = 1; n <= MAX_PHOTOS; n += 1) {
      const list = getTemplates(n);
      expect(list.length, `${n} photos`).toBeGreaterThanOrEqual(n === 1 ? 1 : 6);
      list.forEach((t, i) => {
        expect(t.cells).toHaveLength(n);
        expectTiling(t.cells);
        expect(list.findIndex((o) => sameCells(o.cells, t.cells))).toBe(i);
      });
    }
  });

  it.each([[1, 2], [2, 1], [1, 3], [3, 1], [2, 2], [1, 4], [4, 1], [2, 3], [3, 2], [2, 4], [4, 2], [3, 3], [3, 4], [4, 3], [4, 4]])(
    'includes the even %i×%i grid', (cols, rows) => {
      expect(getTemplates(cols * rows).some((t) => sameCells(t.cells, uniformGrid(cols, rows)))).toBe(true);
    });

  it.each([[2, 1, 2], [4, 2, 2], [6, 2, 3], [8, 2, 4], [9, 3, 3], [12, 3, 4], [15, 3, 5], [16, 4, 4]])(
    '%i photos start as an even %i×%i grid', (n, cols, rows) => {
      expect(sameCells(defaultCells(n), uniformGrid(cols, rows))).toBe(true);
    });

  it('dragging a line resizes both sides and never closes a cell', () => {
    const cells = uniformGrid(2, 2);
    const line = getDividers(cells).find((d) => d.axis === 'x')!;
    const moved = moveDivider(cells, line, 0.7);
    expectTiling(moved);
    expect(moved.map((c) => c.w)).toEqual([0.7, expect.closeTo(0.3), 0.7, expect.closeTo(0.3)]);
    const far = moveDivider(cells, line, 5);
    expectTiling(far);
    expect(Math.min(...far.map((c) => c.w))).toBeGreaterThan(0.05);
  });

  it('every line of every template can be dragged without tearing the layout', () => {
    for (let n = 2; n <= MAX_PHOTOS; n += 1) {
      getTemplates(n).forEach((t) => getDividers(t.cells).forEach((d) => {
        expectTiling(moveDivider(t.cells, d, d.pos + 0.03));
      }));
    }
  });
});

describe('photos and layouts', () => {
  it('picks a layout for the first import, fills a layout that was chosen by hand', () => {
    expect(shown(addPhotos(createDoc(), urls(6), { fitGrid: true }).doc)).toEqual(urls(6));
    const chosen = setCells(createDoc(), uniformGrid(2, 3));
    const filled = addPhotos(chosen, urls(4)).doc;
    expect(sameCells(filled.cells, uniformGrid(2, 3))).toBe(true);
    expect(shown(filled)).toEqual([...urls(4), '', '']);
  });

  it('grows when more photos arrive than there are cells and stops at the maximum', () => {
    const { doc } = addPhotos(setCells(createDoc(), uniformGrid(2, 2)), urls(7));
    expect(doc.cells).toHaveLength(7);
    expect(hiddenPhotoCount(doc)).toBe(0);
    const full = addPhotos(doc, urls(20));
    expect(full.added).toHaveLength(MAX_PHOTOS - 7);
    expect(photoCount(full.doc)).toBe(MAX_PHOTOS);
  });

  it('puts photos into the clicked cell first', () => {
    const doc = createDoc();
    expect(shown(addPhotos(doc, urls(2), { targetId: doc.items[4].id }).doc)).toEqual(['u2', '', '', '', 'u1', '', '', '', '']);
  });

  it('a smaller layout hides photos and a bigger one brings them back in order', () => {
    const nine = addPhotos(createDoc(), urls(9)).doc;
    const four = setCells(nine, uniformGrid(2, 2));
    expect(shown(four)).toEqual(urls(4));
    expect(hiddenPhotoCount(four)).toBe(5);
    expect(shown(setCells(four, uniformGrid(3, 3)))).toEqual(urls(9));
  });

  it('never leaves a cell empty while a photo is hidden', () => {
    const doc = createDoc();
    const last = addPhotos(doc, ['x'], { targetId: doc.items[8].id }).doc;
    expect(shown(setCells(last, uniformGrid(1, 2)))).toEqual(['x', '']);
  });

  it('a replaced photo starts without the old crop', () => {
    let doc = addPhotos(createDoc(), urls(1)).doc;
    const { id } = doc.items[0];
    doc = replacePhoto(setEdit(doc, id, { ...DEFAULT_EDIT, zoom: 3 }), id, 'new');
    expect(doc.items[0]).toEqual({ id, url: 'new' });
  });
});

describe('geometry', () => {
  const doc = (patch: Partial<CollageDoc>, n = 4): CollageDoc =>
    ({ ...addPhotos(createDoc(), urls(n), { fitGrid: true }).doc, padding: 0, gap: 0, radius: 0, ...patch });

  it.each([[1, 1], [2, 3], [3, 2], [3, 4], [9, 16], [16, 9]])('%i:%i canvas has that ratio', (w, h) => {
    const c = canvasForRatio(w, h);
    expect(c.w / c.h).toBeCloseTo(w / h, 3);
    expect(Math.min(c.w, c.h)).toBe(2448);
  });

  it('keeps the same border and gap on every side', () => {
    const { cells } = getGeometry(doc({ canvas: { w: 800, h: 1200 }, padding: 20, gap: 10 }), {}, limits);
    expect(cells.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([
      [20, 20, 375, 575], [405, 20, 375, 575], [20, 605, 375, 575], [405, 605, 375, 575],
    ]);
  });

  it('seamless cells touch without a hairline or overlap', () => {
    const { cells, width } = getGeometry(doc({ canvas: { w: 1000, h: 1000 }, cells: uniformGrid(3, 3) }, 9), {}, limits);
    expect(cells[1].x).toBe(cells[0].x + cells[0].w);
    expect(cells[2].x + cells[2].w).toBe(width);
  });

  it('long image keeps every photo uncropped, in both directions', () => {
    const media: MediaMap = { u1: { ratio: 2 }, u2: { ratio: 0.5 } };
    (['vertical', 'horizontal'] as const).forEach((spliceDirection) => {
      const g = getGeometry(doc({ mode: 'splice', spliceDirection }, 2), media, limits);
      expect(g.cells.map((c) => c.w / c.h)).toEqual([expect.closeTo(2, 2), expect.closeTo(0.5, 2)]);
      const last = g.cells[1];
      expect([last.x + last.w, last.y + last.h]).toEqual([g.width, g.height]);
    });
  });

  it('shrinks a long image that the browser could not create', () => {
    const media: MediaMap = Object.fromEntries(urls(16).map((u) => [u, { ratio: 0.5 }]));
    const g = getGeometry(doc({ mode: 'splice' }, 16), media, { side: 16384, area: 16_000_000 });
    expect(g.height).toBeLessThanOrEqual(16384);
    expect(g.width * g.height).toBeLessThanOrEqual(16_000_000);
    expect(g.cells).toHaveLength(16);
  });

  it('a photo always covers its cell, however it is zoomed, panned or turned', () => {
    for (const ratio of [0.4, 1, 2.5]) for (const rotate of [0, 90, 180, 270]) for (const zoom of [1, 2.3]) for (const x of [-1, 0, 1]) {
      const p = placePhoto(300, 200, ratio, { ...DEFAULT_EDIT, zoom, rotate, x, y: -x });
      const [w, h] = rotate % 180 ? [p.h, p.w] : [p.w, p.h];
      expect(p.w / p.h).toBeCloseTo(ratio);
      expect(Math.abs(p.dx) + 150).toBeLessThanOrEqual(w / 2 + 1e-6);
      expect(Math.abs(p.dy) + 100).toBeLessThanOrEqual(h / 2 + 1e-6);
    }
  });

  it('pan follows the pointer and stops at the edge; zoom stays in range', () => {
    const edit = panEdit(DEFAULT_EDIT, 100, 100, 2, 25, 40);
    expect(placePhoto(100, 100, 2, edit)).toMatchObject({ dx: 25, dy: 0 });
    expect(panEdit(edit, 100, 100, 2, 999, 0).x).toBe(1);
    expect([zoomEdit(edit, 0.2).zoom, zoomEdit(edit, 99).zoom]).toEqual([1, 5]);
  });

  it('free mode: adding a photo leaves the others in place, layers can be reordered', () => {
    const two = withPoses(doc({ mode: 'free' }, 2));
    const three = withPoses(addPhotos(two, ['new']).doc);
    expect(three.items.filter((i) => i.url).slice(0, 2)).toEqual(two.items.filter((i) => i.url));
    const media: MediaMap = {};
    expect(getFreeLayout(three, media).map((p) => p.id)[2]).toBe(three.items[2].id);
    const back = moveLayer(three, three.items[2].id, 'back');
    expect(getFreeLayout(back, media)[0].id).toBe(three.items[2].id);
  });
});
