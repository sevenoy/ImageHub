export type CollageMode = 'grid' | 'splice' | 'free';

/** Per-photo adjustment inside its cell. `x` / `y` are -1..1 of the available slack, so they stay valid in any cell. */
export interface PhotoEdit {
  zoom: number;
  x: number;
  y: number;
  /** Clockwise, 0 / 90 / 180 / 270. */
  rotate: number;
  flipH: boolean;
  flipV: boolean;
}

/** Placement in free mode, relative to the canvas so it survives size changes. */
export interface FreePose {
  cx: number;
  cy: number;
  /** Photo width as a fraction of the canvas's short side. */
  w: number;
  /** Degrees, any angle. */
  angle: number;
  z: number;
}

export interface CollageItem {
  id: string;
  /** Full-resolution source (local blob URL). Always used for export. Empty string = empty cell. */
  url: string;
  edit?: PhotoEdit;
  free?: FreePose;
}

/** Derived data about a source, keyed by its url. Not part of undo history. */
export interface Media {
  /** Lightweight local preview used by the editor so big photos are not re-decoded on every change. */
  previewUrl?: string;
  /** True while the preview is being generated (editor shows a placeholder). */
  loading?: boolean;
  /** width / height */
  ratio?: number;
}
export type MediaMap = Record<string, Media>;

/** Fractions of the canvas, 0..1. */
export interface CellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Background =
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; from: string; to: string }
  | { kind: 'image'; url: string; flip: boolean };

export interface CollageDoc {
  mode: CollageMode;
  items: CollageItem[];
  /** Grid mode: one rect per visible photo. */
  cells: CellRect[];
  /** Output size in pixels (grid and free mode). */
  canvas: { w: number; h: number };
  spliceDirection: 'vertical' | 'horizontal';
  /** padding / gap / radius / frame are in 1/800 of the canvas's short side. */
  padding: number;
  gap: number;
  radius: number;
  /** Free mode: white frame around each photo. */
  frame: number;
  shadow: boolean;
  background: Background;
}
