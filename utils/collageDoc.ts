import type { CellRect, CollageDoc, CollageItem, PhotoEdit } from '../types';
import { canvasForRatio, defaultPose, randomPose, visibleItems } from './collageGeometry';
import { defaultCells, MAX_PHOTOS } from './collageTemplates';
import { ensurePoolSize, shuffleVisible } from './collagePool';

/** Pure edits of a collage document. Every function returns a new document. */

let nextId = 0;
const emptyItem = (): CollageItem => ({ id: `photo-${(nextId += 1)}`, url: '' });

export const createDoc = (): CollageDoc => {
  const cells = defaultCells(9);
  return {
    mode: 'grid',
    items: ensurePoolSize([], cells.length, emptyItem),
    cells,
    canvas: canvasForRatio(3, 4),
    spliceDirection: 'vertical',
    padding: 3,
    gap: 3,
    radius: 6,
    frame: 12,
    shadow: true,
    background: { kind: 'color', color: '#ffffff' },
  };
};

export const photoCount = (doc: CollageDoc) => doc.items.filter((item) => item.url).length;

/** Photos kept in the pool but outside the current grid. */
export const hiddenPhotoCount = (doc: CollageDoc) =>
  doc.mode === 'grid' ? doc.items.slice(doc.cells.length).filter((item) => item.url).length : 0;

/** Change the grid. Photos are never dropped: those that no longer fit stay in the pool, hidden. */
export const setCells = (doc: CollageDoc, cells: CellRect[]): CollageDoc => {
  let items = ensurePoolSize(doc.items, cells.length, emptyItem);
  const emptyInside = items.slice(0, cells.length).some((item) => !item.url);
  const photoOutside = items.slice(cells.length).some((item) => item.url);
  // Never show an empty cell while a photo is hidden behind the edge of the grid.
  if (emptyInside && photoOutside) items = [...items.filter((i) => i.url), ...items.filter((i) => !i.url)];
  return { ...doc, cells, items };
};

/**
 * Put new photos into the target cell first, then into empty cells, then extend
 * the pool. The grid grows when it runs out of cells. On an untouched, empty
 * collage it takes the size of the import (4 photos -> 4 cells).
 */
export const addPhotos = (
  doc: CollageDoc,
  urls: string[],
  { targetId, fitGrid = false }: { targetId?: string; fitGrid?: boolean } = {},
): { doc: CollageDoc; added: string[] } => {
  const room = MAX_PHOTOS - photoCount(doc);
  const added = urls.slice(0, Math.max(0, room));
  if (!added.length) return { doc, added };

  const queue = [...added];
  let next = fitGrid && photoCount(doc) === 0 && !targetId ? setCells(doc, defaultCells(added.length)) : doc;
  const fill = (item: CollageItem): CollageItem => {
    const { edit: _edit, ...rest } = item;
    return { ...rest, url: queue.shift()! };
  };
  let items = next.items.map((item) => (item.id === targetId && !item.url && queue.length ? fill(item) : item));
  items = items.map((item) => (!item.url && queue.length ? fill(item) : item));
  while (queue.length) items.push(fill(emptyItem()));
  next = { ...next, items };

  if (next.mode === 'grid' && hiddenPhotoCount(next) > hiddenPhotoCount(doc)) {
    next = setCells(next, defaultCells(photoCount(next)));
  }
  return { doc: next, added };
};

export const updateItem = (doc: CollageDoc, id: string, change: (item: CollageItem) => CollageItem): CollageDoc => ({
  ...doc,
  items: doc.items.map((item) => (item.id === id ? change(item) : item)),
});

/** New image in the same place: position (id, free pose) stays, adjustments made for the old image do not. */
export const replacePhoto = (doc: CollageDoc, id: string, url: string) =>
  updateItem(doc, id, ({ edit: _edit, ...rest }) => ({ ...rest, url }));

export const removePhoto = (doc: CollageDoc, id: string) =>
  updateItem(doc, id, (item) => ({ id: item.id, url: '' }));

export const setEdit = (doc: CollageDoc, id: string, edit: PhotoEdit) =>
  updateItem(doc, id, (item) => ({ ...item, edit }));

export const clearPhotos = (doc: CollageDoc): CollageDoc => ({
  ...doc,
  items: ensurePoolSize([], doc.cells.length, emptyItem),
});

export const shufflePhotos = (doc: CollageDoc): CollageDoc => {
  if (doc.mode === 'free') {
    const shown = visibleItems(doc);
    const poses = new Map(shown.map((item, i) => [item.id, randomPose(i, shown.length)]));
    return { ...doc, items: doc.items.map((item) => (poses.has(item.id) ? { ...item, free: poses.get(item.id) } : item)) };
  }
  return { ...doc, items: shuffleVisible(doc.items, doc.mode === 'grid' ? doc.cells.length : doc.items.length) };
};

/** Free mode needs a stored pose for every photo, otherwise adding one would move the others. */
export const withPoses = (doc: CollageDoc): CollageDoc => {
  const shown = doc.items.filter((item) => item.url);
  if (shown.every((item) => item.free)) return doc;
  const topZ = Math.max(-1, ...shown.map((item) => item.free?.z ?? -1));
  let added = 0;
  const poses = new Map(shown.map((item, i) => [item.id, item.free ?? defaultPose(i, shown.length, topZ + (added += 1))]));
  return { ...doc, items: doc.items.map((item) => (poses.has(item.id) ? { ...item, free: poses.get(item.id) } : item)) };
};

export const arrangeNeatly = (doc: CollageDoc): CollageDoc =>
  withPoses({ ...doc, items: doc.items.map(({ free: _free, ...item }) => item) });

export const moveLayer = (doc: CollageDoc, id: string, to: 'front' | 'back'): CollageDoc => {
  const zs = doc.items.filter((item) => item.url && item.free).map((item) => item.free!.z);
  const z = to === 'front' ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
  return updateItem(doc, id, (item) => (item.free ? { ...item, free: { ...item.free, z } } : item));
};

export const usedUrls = (doc: CollageDoc): string[] => [
  ...doc.items.map((item) => item.url).filter(Boolean),
  ...(doc.background.kind === 'image' ? [doc.background.url] : []),
];
