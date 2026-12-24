import type { CollageDoc, CollageItem, FreePose, MediaMap, PhotoEdit } from '../types';
import { getVisibleItems } from './collagePool';

/**
 * Single source of truth for where everything goes, in output pixels.
 * The editor draws the same numbers scaled down, so preview and export match.
 */

export const DEFAULT_EDIT: PhotoEdit = { zoom: 1, x: 0, y: 0, rotate: 0, flipH: false, flipV: false };
export const MAX_ZOOM = 5;
const FALLBACK_RATIO = 3 / 4;
/** Style sliders are in 1/800 of the short side. */
const STYLE_BASE = 800;

export interface PlacedCell {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Geometry {
  width: number;
  height: number;
  /** Output pixels per style unit. */
  unit: number;
  cells: PlacedCell[];
}

/** Short side of every ratio preset; the long side follows. */
export const SHORT_SIDE = 2448;
export const canvasForRatio = (w: number, h: number) =>
  w <= h
    ? { w: SHORT_SIDE, h: Math.round((SHORT_SIDE * h) / w) }
    : { w: Math.round((SHORT_SIDE * w) / h), h: SHORT_SIDE };

const isQuarterTurn = (rotate: number) => Math.abs(rotate % 180) === 90;

/** Ratio as displayed, after 90° turns. */
export const shownRatio = (item: CollageItem, media: MediaMap) => {
  const ratio = media[item.url]?.ratio || FALLBACK_RATIO;
  return isQuarterTurn(item.edit?.rotate ?? 0) ? 1 / ratio : ratio;
};

/** Browsers refuse canvases that are too large; Safari (above all on iPhone) much earlier. */
export const canvasLimits = () => {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return { side: 16384, area: 16_000_000 };
  if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return { side: 16384, area: 80_000_000 };
  return { side: 32000, area: 80_000_000 };
};

/** Photos that are on the canvas right now. Grid mode shows one item per cell, the other modes every photo. */
export const visibleItems = (doc: CollageDoc) =>
  doc.mode === 'grid' ? getVisibleItems(doc.items, doc.cells.length) : doc.items.filter((item) => item.url);

const gridGeometry = (doc: CollageDoc): Geometry => {
  const { w: width, h: height } = doc.canvas;
  const unit = Math.min(width, height) / STYLE_BASE;
  const pad = doc.padding * unit;
  const gap = doc.gap * unit;
  // Stretching the area by one gap lets every cell simply give up one gap on its far side.
  const areaW = width - 2 * pad + gap;
  const areaH = height - 2 * pad + gap;
  const cells = visibleItems(doc).map((item, i) => {
    const c = doc.cells[i];
    const x = Math.round(pad + c.x * areaW);
    const y = Math.round(pad + c.y * areaH);
    return {
      id: item.id,
      x,
      y,
      w: Math.max(1, Math.round(pad + (c.x + c.w) * areaW - gap) - x),
      h: Math.max(1, Math.round(pad + (c.y + c.h) * areaH - gap) - y),
    };
  });
  return { width, height, unit, cells };
};

const spliceGeometry = (doc: CollageDoc, media: MediaMap, limits: ReturnType<typeof canvasLimits>): Geometry => {
  const vertical = doc.spliceDirection === 'vertical';
  const items = visibleItems(doc);
  // Lengths along the strip when its thickness (including padding) is 1.
  const inner = 1 - (2 * doc.padding) / STYLE_BASE;
  const gaps = (2 * doc.padding + doc.gap * Math.max(0, items.length - 1)) / STYLE_BASE;
  const lengths = items.map((item) => inner * (vertical ? 1 / shownRatio(item, media) : shownRatio(item, media)));
  const total = Math.max(0.1, lengths.reduce((sum, l) => sum + l, gaps));
  const thickness = Math.max(100, Math.floor(Math.min(
    SHORT_SIDE,
    limits.side / total,
    Math.sqrt(limits.area / total),
  )));

  const unit = thickness / STYLE_BASE;
  const pad = Math.round(doc.padding * unit);
  let offset = doc.padding * unit;
  const cells = items.map((item, i) => {
    const from = Math.round(offset);
    const length = Math.max(1, Math.round(offset + lengths[i] * thickness) - from);
    offset += lengths[i] * thickness + doc.gap * unit;
    const across = thickness - 2 * pad;
    return vertical
      ? { id: item.id, x: pad, y: from, w: across, h: length }
      : { id: item.id, x: from, y: pad, w: length, h: across };
  });
  const length = items.length ? Math.round(offset - doc.gap * unit + doc.padding * unit) : thickness;
  return vertical ? { width: thickness, height: length, unit, cells } : { width: length, height: thickness, unit, cells };
};

export const getGeometry = (doc: CollageDoc, media: MediaMap, limits = canvasLimits()): Geometry => {
  if (doc.mode === 'splice') return spliceGeometry(doc, media, limits);
  if (doc.mode === 'grid') return gridGeometry(doc);
  return { width: doc.canvas.w, height: doc.canvas.h, unit: Math.min(doc.canvas.w, doc.canvas.h) / STYLE_BASE, cells: [] };
};

/**
 * Size and offset of a photo that covers its cell (object-fit: cover plus zoom,
 * pan and 90° turns). `w` / `h` are the photo's own sides before rotation;
 * `dx` / `dy` move its centre away from the cell's centre.
 */
export const placePhoto = (cellW: number, cellH: number, ratio: number, edit: PhotoEdit = DEFAULT_EDIT) => {
  const turned = isQuarterTurn(edit.rotate);
  const boxRatio = turned ? 1 / ratio : ratio;
  let boxW = cellW;
  let boxH = cellW / boxRatio;
  if (boxH < cellH) {
    boxH = cellH;
    boxW = cellH * boxRatio;
  }
  boxW *= edit.zoom;
  boxH *= edit.zoom;
  const slackX = Math.max(0, (boxW - cellW) / 2);
  const slackY = Math.max(0, (boxH - cellH) / 2);
  return {
    w: turned ? boxH : boxW,
    h: turned ? boxW : boxH,
    dx: edit.x * slackX,
    dy: edit.y * slackY,
    slackX,
    slackY,
  };
};

const clampUnit = (v: number) => Math.min(1, Math.max(-1, v));

/** Pan by a distance in the same pixels as the cell size. */
export const panEdit = (edit: PhotoEdit, cellW: number, cellH: number, ratio: number, moveX: number, moveY: number): PhotoEdit => {
  const { slackX, slackY } = placePhoto(cellW, cellH, ratio, edit);
  return {
    ...edit,
    x: slackX > 0.5 ? clampUnit(edit.x + moveX / slackX) : 0,
    y: slackY > 0.5 ? clampUnit(edit.y + moveY / slackY) : 0,
  };
};

export const zoomEdit = (edit: PhotoEdit, zoom: number): PhotoEdit => ({
  ...edit,
  zoom: Math.min(MAX_ZOOM, Math.max(1, zoom)),
});

// ---- free mode ----

/** Neat starting positions: rows of overlapping, slightly tilted photos. */
export const defaultPose = (index: number, total: number, z = index): FreePose => {
  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  const row = Math.floor(index / cols);
  const inRow = row === rows - 1 ? total - cols * (rows - 1) : cols;
  return {
    cx: (index % cols + 0.5 + (cols - inRow) / 2) / cols,
    cy: (row + 0.5) / rows,
    w: Math.min(0.75, 0.86 / cols),
    angle: total === 1 ? 0 : ((index * 7) % 5 - 2) * 3,
    z,
  };
};

export const randomPose = (index: number, total: number, random: () => number = Math.random): FreePose => {
  const base = defaultPose(index, total);
  return {
    ...base,
    cx: Math.min(0.88, Math.max(0.12, base.cx + (random() - 0.5) * 0.16)),
    cy: Math.min(0.88, Math.max(0.12, base.cy + (random() - 0.5) * 0.16)),
    w: base.w * (0.9 + random() * 0.35),
    angle: Math.round((random() - 0.5) * 30),
    z: random(),
  };
};

export interface PlacedFree {
  id: string;
  cx: number;
  cy: number;
  /** Photo sides as displayed (after 90° turns), without the frame. */
  w: number;
  h: number;
  frame: number;
  radius: number;
  angle: number;
}

/** Back to front. */
export const getFreeLayout = (doc: CollageDoc, media: MediaMap): PlacedFree[] => {
  const { w: W, h: H } = doc.canvas;
  const short = Math.min(W, H);
  const unit = short / STYLE_BASE;
  const items = visibleItems(doc);
  return items
    .map((item, i) => ({ item, pose: item.free ?? defaultPose(i, items.length) }))
    .sort((a, b) => a.pose.z - b.pose.z)
    .map(({ item, pose }) => {
      const w = pose.w * short;
      return {
        id: item.id,
        cx: pose.cx * W,
        cy: pose.cy * H,
        w,
        h: w / shownRatio(item, media),
        frame: doc.frame * unit,
        radius: doc.radius * unit,
        angle: pose.angle,
      };
    });
};
