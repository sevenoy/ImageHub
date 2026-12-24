import type { CellRect } from '../types';

export const MAX_PHOTOS = 16;

export interface CollageTemplate {
  id: string;
  label: string;
  cells: CellRect[];
}

/** A cell, or a weighted split into rows ('R') or columns ('C'). */
type Node = 1 | { split: 'R' | 'C'; parts: Array<[weight: number, node: Node]> };

const equal = (split: 'R' | 'C', nodes: Node[]): Node =>
  nodes.length === 1 ? nodes[0] : { split, parts: nodes.map((node) => [1, node]) };
const line = (split: 'R' | 'C', n: number): Node => equal(split, Array<Node>(n).fill(1));

const EPS = 1e-4;
const round = (v: number) => Math.round(v * 1e6) / 1e6;

const toCells = (node: Node, box: CellRect = { x: 0, y: 0, w: 1, h: 1 }): CellRect[] => {
  if (node === 1) return [{ x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) }];
  const total = node.parts.reduce((sum, [weight]) => sum + weight, 0);
  let offset = 0;
  return node.parts.flatMap(([weight, child]) => {
    const from = offset / total;
    offset += weight;
    const size = weight / total;
    return toCells(child, node.split === 'R'
      ? { x: box.x, y: box.y + from * box.h, w: box.w, h: size * box.h }
      : { x: box.x + from * box.w, y: box.y, w: size * box.w, h: box.h });
  });
};

export const uniformGrid = (cols: number, rows: number): CellRect[] =>
  toCells(equal('R', Array.from({ length: rows }, () => line('C', cols))));

/** All ways to write n as `parts` numbers between 1 and max. */
const compositions = (n: number, parts: number, max: number): number[][] => {
  if (parts === 1) return n >= 1 && n <= max ? [[n]] : [];
  const out: number[][] = [];
  for (let first = 1; first <= Math.min(max, n - parts + 1); first += 1) {
    for (const rest of compositions(n - first, parts - 1, max)) out.push([first, ...rest]);
  }
  return out;
};

const signature = (cells: CellRect[]) =>
  cells.map((c) => [c.x, c.y, c.w, c.h].map((v) => v.toFixed(3)).join()).sort().join('|');

/** Worst cell proportion on a square canvas; 1 is a perfect square. */
const worstShape = (cells: CellRect[]) => Math.max(...cells.map((c) => Math.max(c.w / c.h, c.h / c.w)));

const build = (n: number): CollageTemplate[] => {
  const found: Array<{ label: string; cells: CellRect[] }> = [];
  const add = (label: string, node: Node) => found.push({ label, cells: toCells(node) });

  // 1. Even grids, squarest first: 2×3, 3×2, 1×6 …
  const grids: Array<[number, number]> = [];
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = n / cols;
    if (Number.isInteger(rows) && (n <= 5 || (cols <= 8 && rows <= 8))) grids.push([cols, rows]);
  }
  grids.sort((a, b) => Math.max(a[0] / a[1], a[1] / a[0]) - Math.max(b[0] / b[1], b[1] / b[0]));
  grids.forEach(([cols, rows]) => found.push({ label: `${cols}列×${rows}行`, cells: uniformGrid(cols, rows) }));

  if (n === 2) {
    add('上大下小', { split: 'R', parts: [[2, 1], [1, 1]] });
    add('上小下大', { split: 'R', parts: [[1, 1], [2, 1]] });
    add('左大右小', { split: 'C', parts: [[2, 1], [1, 1]] });
    add('左小右大', { split: 'C', parts: [[1, 1], [2, 1]] });
  }

  // 2. One hero photo with the others beside it.
  if (n >= 3 && n <= 7) {
    const row = line('C', n - 1);
    const col = line('R', n - 1);
    const hero = n <= 4 ? 1.5 : 2.5;
    add('上方主图', { split: 'R', parts: [[hero, 1], [1, row]] });
    add('下方主图', { split: 'R', parts: [[1, row], [hero, 1]] });
    add('左侧主图', { split: 'C', parts: [[hero, 1], [1, col]] });
    add('右侧主图', { split: 'C', parts: [[1, col], [hero, 1]] });
  }

  // 3. Hero in a corner, wrapped by the rest: k photos on the side, n-1-k along the edge.
  if (n >= 4 && n <= 12) {
    const side = Math.floor((n - 2) / 2);
    const edge = n - 1 - side;
    const w = Math.max(1.5, side);
    const h = Math.max(1.5, edge - 1);
    const heroRow = (flip: boolean): Node => {
      const parts: Array<[number, Node]> = [[h, 1], [1, line('R', side)]];
      return { split: 'C', parts: flip ? parts.reverse() : parts };
    };
    add('左上主图', { split: 'R', parts: [[w, heroRow(false)], [1, line('C', edge)]] });
    add('右上主图', { split: 'R', parts: [[w, heroRow(true)], [1, line('C', edge)]] });
    add('左下主图', { split: 'R', parts: [[1, line('C', edge)], [w, heroRow(false)]] });
    add('右下主图', { split: 'R', parts: [[1, line('C', edge)], [w, heroRow(true)]] });
  }

  // 4. Staggered rows / columns (e.g. 2-3-2), best proportioned first.
  const staggered: Array<{ label: string; cells: CellRect[] }> = [];
  for (let parts = 2; parts <= 5; parts += 1) {
    for (const combo of compositions(n, parts, 5)) {
      if (combo.every((c) => c === combo[0])) continue;
      const name = combo.join('-');
      staggered.push({ label: `横排 ${name}`, cells: toCells(equal('R', combo.map((c) => line('C', c)))) });
      staggered.push({ label: `竖排 ${name}`, cells: toCells(equal('C', combo.map((c) => line('R', c)))) });
    }
  }
  staggered.sort((a, b) => worstShape(a.cells) - worstShape(b.cells));
  found.push(...staggered);

  const seen = new Set<string>();
  return found
    .filter(({ cells }) => {
      const key = signature(cells);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20)
    .map((t, index) => ({ id: `${n}-${index}`, ...t }));
};

const cache = new Map<number, CollageTemplate[]>();
export const getTemplates = (count: number): CollageTemplate[] => {
  const n = Math.min(MAX_PHOTOS, Math.max(1, Math.round(count)));
  if (!cache.has(n)) cache.set(n, build(n));
  return cache.get(n)!;
};

/**
 * Layout used when the user has not picked one: the even grid (6 -> 2×3, 9 -> 3×3),
 * or the best proportioned layout when an even grid would be thin strips (5, 7 …).
 */
export const defaultCells = (count: number): CellRect[] => {
  const templates = getTemplates(count);
  if (worstShape(templates[0].cells) <= 2 + EPS) return templates[0].cells;
  return templates.reduce((best, t) => (worstShape(t.cells) < worstShape(best.cells) - EPS ? t : best)).cells;
};

export const sameCells = (a: CellRect[], b: CellRect[]) =>
  a.length === b.length && a.every((c, i) =>
    (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(c[k] - b[i][k]) < 1e-4));

// ---- resizing cells by dragging the line between them ----

export interface Divider {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
  /** Cells that end / start at this line. */
  before: number[];
  after: number[];
}

const MIN_CELL = 0.08;

export const getDividers = (cells: CellRect[]): Divider[] =>
  (['x', 'y'] as const).flatMap((axis) => {
    const [pos, size, cross, crossSize] = axis === 'x' ? (['x', 'w', 'y', 'h'] as const) : (['y', 'h', 'x', 'w'] as const);
    const lines: number[] = [];
    cells.forEach((c) => {
      if (c[pos] > EPS && !lines.some((l) => Math.abs(l - c[pos]) < EPS)) lines.push(c[pos]);
    });
    return lines.flatMap((at) => {
      const touching = cells
        .map((c, index) => ({
          index,
          before: Math.abs(c[pos] + c[size] - at) < EPS,
          after: Math.abs(c[pos] - at) < EPS,
          from: c[cross],
          to: c[cross] + c[crossSize],
        }))
        .filter((c) => c.before || c.after)
        .sort((a, b) => a.from - b.from);
      const groups: Divider[] = [];
      touching.forEach((c) => {
        let group = groups[groups.length - 1];
        if (!group || c.from > group.to + EPS) {
          group = { axis, pos: at, from: c.from, to: c.to, before: [], after: [] };
          groups.push(group);
        }
        group.to = Math.max(group.to, c.to);
        (c.before ? group.before : group.after).push(c.index);
      });
      return groups.filter((g) => g.before.length && g.after.length);
    });
  });

export const moveDivider = (cells: CellRect[], divider: Divider, target: number): CellRect[] => {
  const [pos, size] = divider.axis === 'x' ? (['x', 'w'] as const) : (['y', 'h'] as const);
  const min = Math.max(...divider.before.map((i) => cells[i][pos])) + MIN_CELL;
  const max = Math.min(...divider.after.map((i) => cells[i][pos] + cells[i][size])) - MIN_CELL;
  if (min > max) return cells;
  const to = Math.min(max, Math.max(min, target));
  return cells.map((c, i) => {
    if (divider.before.includes(i)) return { ...c, [size]: to - c[pos] };
    if (divider.after.includes(i)) return { ...c, [pos]: to, [size]: c[pos] + c[size] - to };
    return c;
  });
};
