import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Move, Repeat2, RotateCcw, X } from 'lucide-react';
import { PhotoCard } from './PhotoCard';
import type { CellRect, CollageItem, MediaMap, PhotoEdit } from '../types';
import type { PlacedCell } from '../utils/collageGeometry';
import { getDividers, moveDivider } from '../utils/collageTemplates';

interface CollageGridProps {
  /** Photos (or empty cells) in order; one per placed cell. */
  items: CollageItem[];
  media: MediaMap;
  /** Cell positions in output pixels. */
  cells: PlacedCell[];
  /** Screen pixels per output pixel. */
  scale: number;
  onSwap: (firstId: string, secondId: string) => void;
  /** Replace one cell's image (owner creates the original + preview). */
  onReplaceFile: (id: string, file: File) => void;
  onAdd: (id: string) => void;
  onEdit: (id: string, edit: PhotoEdit) => void;
  onRatio: (url: string, ratio: number) => void;
  /** Photo being adjusted (dragged / zoomed inside its cell); null = swap mode. */
  editingId: string | null;
  onEditingChange: (id: string | null) => void;
  borderRadius: number;
  /** Grid mode only: lets the lines between cells be dragged. */
  resize?: {
    cells: CellRect[];
    padding: number;
    width: number;
    height: number;
    gap: number;
    onChange: (cells: CellRect[]) => void;
  };
}

const UNDO_WINDOW_MS = 5000;

/** Invisible handles on the lines between cells; dragging one resizes the cells on both sides. */
const CellDividers: React.FC<NonNullable<CollageGridProps['resize']> & { scale: number }> = ({
  cells, padding, gap, width, height, scale, onChange,
}) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const toScreen = (v: number, size: number) => (padding + v * (size - 2 * padding + gap)) * scale;

  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0">
      {getDividers(cells).map((divider, index) => {
        const horizontal = divider.axis === 'y';
        const [size, cross] = horizontal ? [height, width] : [width, height];
        const thickness = Math.max(12, gap * scale);
        const at = toScreen(divider.pos, size) - (gap * scale) / 2 - thickness / 2;
        const from = toScreen(divider.from, cross);
        const length = toScreen(divider.to, cross) - gap * scale - from;
        return (
          <div
            key={index}
            data-testid="cell-divider"
            title="拖动调整格子大小"
            onPointerDown={(event) => {
              if (event.pointerType === 'mouse' && event.button !== 0) return;
              event.preventDefault();
              event.stopPropagation();
              // Work from the layout at drag start: lines may merge or split on the way,
              // which can remove this very element, so listen on the window instead.
              const { pointerId } = event;
              const move = (e: PointerEvent) => {
                if (e.pointerId !== pointerId) return;
                const rect = layerRef.current!.getBoundingClientRect();
                const pointer = horizontal ? e.clientY - rect.top : e.clientX - rect.left;
                const target = ((pointer + (gap * scale) / 2) / scale - padding) / (size - 2 * padding + gap);
                onChange(moveDivider(cells, divider, target));
              };
              const stop = (e: PointerEvent) => {
                if (e.pointerId !== pointerId) return;
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', stop);
                window.removeEventListener('pointercancel', stop);
              };
              window.addEventListener('pointermove', move);
              window.addEventListener('pointerup', stop);
              window.addEventListener('pointercancel', stop);
            }}
            className="group/line pointer-events-auto absolute flex items-center justify-center"
            style={horizontal
              ? { top: at, left: from, width: length, height: thickness, cursor: 'row-resize', touchAction: 'none' }
              : { left: at, top: from, height: length, width: thickness, cursor: 'col-resize', touchAction: 'none' }}
          >
            <span className={`rounded-full bg-indigo-500 opacity-0 group-hover/line:opacity-100 group-active/line:opacity-100 ${horizontal ? 'h-1 w-10' : 'h-10 w-1'}`} />
          </div>
        );
      })}
    </div>
  );
};

export const CollageGrid: React.FC<CollageGridProps> = ({
  items,
  media,
  cells,
  scale,
  onSwap,
  onReplaceFile,
  onAdd,
  onEdit,
  onRatio,
  editingId,
  onEditingChange,
  borderRadius,
  resize,
}) => {
  // Selection and undo are tracked by item id, never by index, so they stay
  // attached to the right image even if the list changes in between.
  // The ref mirrors the state so click handlers stay referentially stable
  // (PhotoCard is memoized) and always see the latest selection, even for two
  // clicks that land within the same frame.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const [lastSwap, setLastSwap] = useState<{ a: string; b: string } | null>(null);
  const swallowNextClick = useRef(false);
  const undoTimer = useRef<number | undefined>(undefined);
  const canSwap = items.length > 1 && items.some((item) => item.url);
  const canSwapRef = useRef(canSwap);
  canSwapRef.current = canSwap;

  const select = useCallback((id: string | null) => {
    selectedRef.current = id;
    setSelectedId(id);
  }, []);

  const startUndoWindow = useCallback((pair: { a: string; b: string } | null) => {
    window.clearTimeout(undoTimer.current);
    setLastSwap(pair);
    if (pair) {
      undoTimer.current = window.setTimeout(() => setLastSwap(null), UNDO_WINDOW_MS);
    }
  }, []);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  // Drop stale selection / undo if an item disappeared (e.g. layout shrank).
  useEffect(() => {
    if (selectedId !== null && !items.some((i) => i.id === selectedId)) select(null);
    if (lastSwap && !(items.some((i) => i.id === lastSwap.a) && items.some((i) => i.id === lastSwap.b))) {
      startUndoWindow(null);
    }
  }, [items, selectedId, lastSwap, select, startUndoWindow]);

  const cancelSelection = useCallback(() => select(null), [select]);

  // Esc cancels the current selection from anywhere on the page.
  useEffect(() => {
    if (selectedId === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelSelection();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, cancelSelection]);

  const handleSwapSelect = useCallback(
    (id: string) => {
      if (!canSwapRef.current) return;
      const current = selectedRef.current;

      if (current === null) {
        startUndoWindow(null);
        select(id);
        return;
      }
      if (current === id) {
        select(null);
        return;
      }

      const pair = { a: current, b: id };
      onSwap(pair.a, pair.b);
      select(null);
      startUndoWindow(pair);
    },
    [select, onSwap, startUndoWindow],
  );

  // A mouse press already did the work; drop the click that follows it, wherever
  // the browser delivers it (the card under the cursor may have moved).
  const handlePress = useCallback(
    (id: string) => {
      swallowNextClick.current = true;
      handleSwapSelect(id);
      if (selectedRef.current !== id) return;
      // Dragging a photo onto another one swaps them as well.
      window.addEventListener('pointerup', (event) => {
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-photo-id]');
        const targetId = target?.dataset.photoId;
        if (targetId && targetId !== id && selectedRef.current === id) handleSwapSelect(targetId);
      }, { once: true });
    },
    [handleSwapSelect],
  );

  const undoSwap = () => {
    if (!lastSwap) return;
    const pair = lastSwap;
    onSwap(pair.a, pair.b);
    startUndoWindow(null);
  };

  // Replacing an image is independent from swapping: it only changes that
  // item's image and clears any pending selection / undo.
  const handleReplace = useCallback(
    (id: string, file: File) => {
      onReplaceFile(id, file);
      select(null);
      startUndoWindow(null);
    },
    [onReplaceFile, select, startUndoWindow],
  );

  const startEdit = useCallback((id: string) => {
    select(null);
    startUndoWindow(null);
    onEditingChange(id);
  }, [onEditingChange, select, startUndoWindow]);

  const showHint = editingId === null && canSwap && (selectedId !== null || lastSwap !== null);

  return (
    <div className="absolute inset-0">
      <div
        className="absolute inset-0"
        onPointerDownCapture={() => {
          swallowNextClick.current = false;
        }}
        onClickCapture={(event) => {
          if (!swallowNextClick.current) return;
          swallowNextClick.current = false;
          event.stopPropagation();
        }}
      >
        {items.map((item, index) => {
          const cell = cells[index];
          if (!cell) return null;
          return (
            <PhotoCard
              key={item.id}
              item={item}
              media={media[item.url]}
              index={index}
              x={cell.x * scale}
              y={cell.y * scale}
              w={cell.w * scale}
              h={cell.h * scale}
              onReplace={handleReplace}
              onAdd={onAdd}
              onSwapClick={handleSwapSelect}
              onSwapPress={handlePress}
              onStartEdit={startEdit}
              onEdit={onEdit}
              onRatio={onRatio}
              borderRadius={borderRadius * scale}
              canSwap={canSwap}
              isSelected={selectedId === item.id}
              isSwapTarget={selectedId !== null && selectedId !== item.id}
              adjusting={editingId !== null}
              isEditing={editingId === item.id}
            />
          );
        })}
        {resize && <CellDividers {...resize} scale={scale} />}
      </div>

      {showHint && (
        <div
          data-testid="swap-hint"
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3"
        >
          <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full bg-slate-900 py-1 pl-3 pr-1 text-xs font-medium text-white shadow-lg">
            {selectedId !== null ? (
              <>
                <Repeat2 size={14} className="shrink-0 text-indigo-300" />
                <span className="truncate">请选择要交换的另一张图片</span>
                {items.some((item) => item.id === selectedId && item.url) && (
                  <button
                    type="button"
                    data-testid="swap-edit"
                    onClick={() => startEdit(selectedId)}
                    className="ml-1 flex h-8 shrink-0 items-center gap-1 rounded-full px-3 font-bold text-indigo-200 hover:bg-white/15"
                  >
                    <Move size={12} />
                    调整这张
                  </button>
                )}
                <button
                  type="button"
                  data-testid="swap-cancel"
                  aria-label="取消选择"
                  onClick={cancelSelection}
                  className="ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-white/15"
                >
                  <X size={14} />
                </button>
              </>
            ) : (
              <>
                <span>已交换位置</span>
                <button
                  type="button"
                  data-testid="swap-undo"
                  onClick={undoSwap}
                  className="ml-1 flex h-8 shrink-0 items-center gap-1 rounded-full px-3 font-bold text-indigo-200 hover:bg-white/15"
                >
                  <RotateCcw size={12} />
                  撤销
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
