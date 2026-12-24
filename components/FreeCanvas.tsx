import React, { useRef } from 'react';
import { RotateCw } from 'lucide-react';
import type { CollageDoc, FreePose, MediaMap } from '../types';
import { DEFAULT_EDIT, getFreeLayout, visibleItems } from '../utils/collageGeometry';
import { PhotoView } from './PhotoView';

interface FreeCanvasProps {
  doc: CollageDoc;
  media: MediaMap;
  /** Screen pixels per output pixel. */
  scale: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPose: (id: string, pose: FreePose) => void;
  onRatio: (url: string, ratio: number) => void;
}

const MIN_W = 0.08;
const MAX_W = 3;
/** Photos may hang over the edge but never leave the canvas entirely. */
const keepReachable = (v: number) => Math.min(1.05, Math.max(-0.05, v));
const snapAngle = (angle: number) => {
  const normal = ((((angle + 180) % 360) + 360) % 360) - 180;
  const right = Math.round(normal / 90) * 90;
  return Math.abs(normal - right) < 3 ? right : Math.round(normal * 10) / 10;
};

/** Free mode: drag to move, corner handle (or two fingers) to scale and rotate. */
export const FreeCanvas: React.FC<FreeCanvasProps> = ({ doc, media, scale, selectedId, onSelect, onPose, onRatio }) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ id: string; pose: FreePose; points: Array<{ x: number; y: number }>; handle: boolean } | null>(null);
  const items = visibleItems(doc);
  const W = doc.canvas.w * scale;
  const H = doc.canvas.h * scale;

  const begin = (id: string, handle: boolean) => {
    const pose = items.find((item) => item.id === id)?.free;
    gesture.current = pose ? { id, pose, points: [...pointers.current.values()], handle } : null;
  };

  const down = (event: React.PointerEvent<HTMLElement>, id: string, handle = false) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (gesture.current && gesture.current.id !== id) pointers.current.clear();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    onSelect(id);
    begin(id, handle);
  };

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = [...pointers.current.values()];
    const { pose } = g;

    if (g.handle || (g.points.length >= 2 && now.length >= 2)) {
      // Handle: around the photo's centre. Two fingers: around each other.
      const rect = layerRef.current!.getBoundingClientRect();
      const centre = { x: rect.left + pose.cx * W, y: rect.top + pose.cy * H };
      const vector = (points: typeof now) => {
        const a = g.handle ? centre : points[0];
        const b = g.handle ? points[0] : points[1];
        return { x: b.x - a.x, y: b.y - a.y };
      };
      const from = vector(g.points);
      const to = vector(now);
      const grow = Math.hypot(to.x, to.y) / Math.max(1, Math.hypot(from.x, from.y));
      const turn = ((Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x)) * 180) / Math.PI;
      onPose(g.id, { ...pose, w: Math.min(MAX_W, Math.max(MIN_W, pose.w * grow)), angle: snapAngle(pose.angle + turn) });
      return;
    }
    onPose(g.id, {
      ...pose,
      cx: keepReachable(pose.cx + (now[0].x - g.points[0].x) / W),
      cy: keepReachable(pose.cy + (now[0].y - g.points[0].y) / H),
    });
  };

  const end = (event: React.PointerEvent<HTMLElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size && gesture.current) begin(gesture.current.id, false);
    else gesture.current = null;
  };

  const layout = getFreeLayout(doc, media);
  const selected = layout.find((photo) => photo.id === selectedId);
  const box = (photo: (typeof layout)[number]): React.CSSProperties => {
    const w = (photo.w + 2 * photo.frame) * scale;
    const h = (photo.h + 2 * photo.frame) * scale;
    return { left: photo.cx * scale - w / 2, top: photo.cy * scale - h / 2, width: w, height: h, transform: `rotate(${photo.angle}deg)` };
  };
  const unit = (Math.min(doc.canvas.w, doc.canvas.h) / 800) * scale;

  return (
    <>
      <div ref={layerRef} className="absolute inset-0 overflow-hidden" onPointerDown={() => onSelect(null)}>
        {layout.map((photo) => {
          const index = items.findIndex((item) => item.id === photo.id);
          const item = items[index];
          const { rotate, flipH, flipV } = item.edit ?? DEFAULT_EDIT;
          return (
            <div
              key={photo.id}
              data-testid="free-photo"
              data-photo-id={photo.id}
              role="button"
              tabIndex={0}
              aria-label={`第 ${index + 1} 张图片，拖动可移动`}
              aria-pressed={photo.id === selectedId}
              onFocus={() => onSelect(photo.id)}
              onPointerDown={(event) => down(event, photo.id)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              className="absolute cursor-move select-none outline-none"
              style={{
                ...box(photo),
                touchAction: 'none',
                borderRadius: photo.radius * scale,
                background: photo.frame > 0 || doc.shadow ? '#ffffff' : undefined,
                boxShadow: doc.shadow ? `0 ${8 * unit}px ${24 * unit}px rgba(15, 23, 42, 0.35)` : undefined,
              }}
            >
              <div
                className="absolute overflow-hidden"
                style={{ inset: photo.frame * scale, borderRadius: Math.max(0, photo.radius - photo.frame) * scale }}
              >
                <PhotoView
                  url={item.url}
                  media={media[item.url]}
                  edit={{ ...DEFAULT_EDIT, rotate, flipH, flipV }}
                  boxW={photo.w * scale}
                  boxH={photo.h * scale}
                  alt={`第 ${index + 1} 张拼图图片`}
                  onRatio={onRatio}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Outside the clipped layer so the handle stays reachable at the canvas edge. */}
      {selected && (
        <div className="pointer-events-none absolute z-20 ring-2 ring-indigo-500" style={box(selected)}>
          <button
            type="button"
            data-testid="free-handle"
            aria-label="拖动缩放和旋转"
            title="拖动缩放和旋转"
            onPointerDown={(event) => down(event, selected.id, true)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            className="pointer-events-auto absolute -bottom-4 -right-4 flex h-8 w-8 cursor-nwse-resize items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg"
            style={{ touchAction: 'none' }}
          >
            <RotateCw size={14} />
          </button>
        </div>
      )}
    </>
  );
};
