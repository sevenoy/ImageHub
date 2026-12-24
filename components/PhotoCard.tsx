import React, { memo, useEffect, useRef } from 'react';
import { Check, ImagePlus, Plus, Repeat2 } from 'lucide-react';
import { CollageItem, Media, PhotoEdit } from '../types';
import { DEFAULT_EDIT, panEdit, zoomEdit } from '../utils/collageGeometry';
import { PhotoView } from './PhotoView';

interface PhotoCardProps {
  item: CollageItem;
  media?: Media;
  index: number;
  /** Position inside the canvas, in screen pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  onReplace: (id: string, file: File) => void;
  /** Empty cell clicked: pick photos for it. */
  onAdd: (id: string) => void;
  onSwapClick: (id: string) => void;
  /** Mouse press: acts immediately; the grid swallows the click that follows. */
  onSwapPress: (id: string) => void;
  /** Double click, or a click on another photo while adjusting one. */
  onStartEdit: (id: string) => void;
  onEdit: (id: string, edit: PhotoEdit) => void;
  onRatio: (url: string, ratio: number) => void;
  borderRadius: number;
  canSwap: boolean;
  isSelected: boolean;
  /** Another card is selected and this one is a possible swap partner. */
  isSwapTarget: boolean;
  /** The grid is in adjust mode: clicks choose the photo to adjust instead of swapping. */
  adjusting: boolean;
  isEditing: boolean;
}

/**
 * Independent actions per cell:
 *  - clicking the image selects / swaps (the `card` element)
 *  - in adjust mode the same element drags and zooms the photo inside its cell
 *  - the corner button replaces the image (a SIBLING of the card, so its
 *    clicks can never reach the swap handler).
 */
const PhotoCardImpl: React.FC<PhotoCardProps> = ({
  item, media, index, x, y, w, h,
  onReplace, onAdd, onSwapClick, onSwapPress, onStartEdit, onEdit, onRatio,
  borderRadius, canSwap, isSelected, isSwapTarget, adjusting, isEditing,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const isEmpty = !item.url;
  const swappable = canSwap && !adjusting && (!isEmpty || isSwapTarget);

  // Latest values for the handlers below; several moves can arrive before the next render.
  const live = useRef({ edit: item.edit ?? DEFAULT_EDIT, w, h, ratio: media?.ratio ?? 1 });
  live.current = { edit: item.edit ?? DEFAULT_EDIT, w, h, ratio: media?.ratio ?? 1 };
  const applyEdit = (edit: PhotoEdit) => {
    live.current.edit = edit;
    onEdit(item.id, edit);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && file.type.startsWith('image/')) onReplace(item.id, file);
    event.target.value = '';
  };

  // Mouse acts on press (like a native editor) instead of waiting for release.
  // Touch / pen clicks still go through onClick.
  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isEditing) {
      event.currentTarget.setPointerCapture(event.pointerId);
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      return;
    }
    if (swappable && event.pointerType === 'mouse' && event.button === 0) onSwapPress(item.id);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const from = pointers.current.get(event.pointerId);
    if (!isEditing || !from) return;
    const spread = () => {
      const [a, b] = [...pointers.current.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const before = spread();
    const count = pointers.current.size;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const { edit, w: boxW, h: boxH, ratio } = live.current;
    const zoomed = before > 0 ? zoomEdit(edit, edit.zoom * (spread() / before)) : edit;
    applyEdit(panEdit(zoomed, boxW, boxH, ratio, (event.clientX - from.x) / count, (event.clientY - from.y) / count));
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };

  // React attaches wheel listeners as passive, which could not stop the page from scrolling.
  useEffect(() => {
    const card = cardRef.current;
    if (!isEditing || !card) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      applyEdit(zoomEdit(live.current.edit, live.current.edit.zoom * Math.exp(-event.deltaY * 0.002)));
    };
    card.addEventListener('wheel', onWheel, { passive: false });
    return () => card.removeEventListener('wheel', onWheel);
  });

  const act = () => {
    if (adjusting) {
      if (!isEmpty && !isEditing) onStartEdit(item.id);
    } else if (swappable) onSwapClick(item.id);
    else if (isEmpty) onAdd(item.id);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      act();
    }
  };

  const name = `第 ${index + 1} 张图片`;
  const label = isEmpty
    ? isSwapTarget ? `第 ${index + 1} 格，点击把已选图片移到这里` : `第 ${index + 1} 格，点击添加图片`
    : isEditing
      ? `${name}，正在调整，可拖动和缩放`
      : adjusting
        ? `${name}，点击调整`
        : !canSwap
          ? name
          : isSelected
            ? `${name}，已选中，点击取消`
            : isSwapTarget
              ? `${name}，点击与已选图片交换`
              : `${name}，点击选择以交换位置`;
  const interactive = isEmpty || canSwap || adjusting;
  const small = Math.min(w, h) < 90;

  return (
    <div
      data-photo-id={item.id}
      style={{ left: x, top: y, width: w, height: h, borderRadius }}
      className={`group absolute overflow-hidden ${isEditing ? 'z-10' : ''}`}
    >
      <div
        ref={cardRef}
        data-testid="photo-card"
        data-selected={isSelected ? 'true' : 'false'}
        role={interactive ? 'button' : undefined}
        aria-pressed={interactive && !isEmpty ? isSelected || isEditing : undefined}
        aria-label={label}
        tabIndex={interactive ? 0 : -1}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onClick={interactive ? act : undefined}
        onDoubleClick={isEmpty || adjusting ? undefined : () => onStartEdit(item.id)}
        onKeyDown={handleKeyDown}
        className={`absolute inset-0 outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-indigo-300 ${isEditing ? 'cursor-move' : interactive ? 'cursor-pointer' : ''}`}
        style={isEditing ? { touchAction: 'none' } : undefined}
      >
        {isEmpty ? (
          <div className="flex h-full w-full items-center justify-center bg-slate-100 text-slate-400 ring-1 ring-inset ring-slate-300 hover:bg-indigo-50 hover:text-indigo-500">
            <Plus size={small ? 18 : 28} strokeWidth={1.5} />
          </div>
        ) : (
          <PhotoView url={item.url} media={media} edit={item.edit} boxW={w} boxH={h} alt={`第 ${index + 1} 张拼图图片`} onRatio={onRatio} />
        )}
      </div>

      <div className="pointer-events-none absolute inset-0">
        {/* outline only (no transition: state changes must show on the very next frame) */}
        <div
          className={`absolute inset-0 ${
            isSelected || isEditing
              ? 'border-4 border-indigo-500 shadow-[inset_0_0_0_2px_rgba(255,255,255,0.9)]'
              : 'border-0 border-transparent'
          }`}
          style={{ borderRadius }}
        />
        {isSelected && (
          <div className="absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-white shadow-md">
            <Check size={14} strokeWidth={3} />
          </div>
        )}
        {isSwapTarget && !isEmpty && (
          <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-indigo-600 shadow-md ring-1 ring-indigo-200">
            <Repeat2 size={18} />
          </div>
        )}
      </div>

      {!isEmpty && !adjusting && (
        <button
          type="button"
          data-testid="replace-image"
          aria-label={`替换第 ${index + 1} 张图片`}
          title="替换图片"
          onClick={() => fileInputRef.current?.click()}
          className={`absolute z-10 flex items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-md ring-1 ring-black/5 hover:bg-white active:scale-95 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
            small ? 'bottom-1 right-1 h-7 w-7' : 'bottom-2 right-2 h-9 w-9'
          } ${isSelected ? 'opacity-100' : 'opacity-80 group-hover:opacity-100'}`}
        >
          <ImagePlus size={small ? 13 : 16} />
        </button>
      )}

      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept="image/*"
        data-testid="replace-input"
        onChange={handleFileChange}
      />
    </div>
  );
};

export const PhotoCard = memo(PhotoCardImpl);
