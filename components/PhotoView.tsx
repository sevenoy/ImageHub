import React, { useState } from 'react';
import type { Media, PhotoEdit } from '../types';
import { DEFAULT_EDIT, placePhoto } from '../utils/collageGeometry';

interface PhotoViewProps {
  url: string;
  media?: Media;
  edit?: PhotoEdit;
  /** Size of the box the photo has to cover, in screen pixels. */
  boxW: number;
  boxH: number;
  alt: string;
  onRatio?: (url: string, ratio: number) => void;
}

/** One photo covering its box. Same maths as utils/collageExport.ts, so what you see is what you save. */
export const PhotoView: React.FC<PhotoViewProps> = ({ url, media, edit = DEFAULT_EDIT, boxW, boxH, alt, onRatio }) => {
  // Url that failed to load; compared by url so a replaced image starts clean.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const shownUrl = media?.previewUrl ?? url;

  if (media?.loading) {
    return <div className="flex h-full w-full items-center justify-center bg-gray-100 text-[11px] font-medium text-gray-400 select-none">处理中…</div>;
  }
  if (brokenUrl === shownUrl) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-rose-50 p-2 text-center text-[11px] font-medium text-rose-600 select-none">
        无法显示：浏览器不支持该格式（如 HEIC）或图片已损坏，请替换
      </div>
    );
  }

  const placed = media?.ratio ? placePhoto(boxW, boxH, media.ratio, edit) : null;
  return (
    <img
      // Light preview only; utils/collageExport.ts renders the original file.
      src={shownUrl}
      onError={() => setBrokenUrl(shownUrl)}
      onLoad={(event) => onRatio?.(url, event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
      alt={alt}
      draggable={false}
      decoding="async"
      className={`pointer-events-none select-none ${placed ? 'absolute left-1/2 top-1/2 max-w-none' : 'h-full w-full object-cover'}`}
      style={placed ? {
        width: placed.w,
        height: placed.h,
        transform: `translate(-50%, -50%) translate(${placed.dx}px, ${placed.dy}px) scale(${edit.flipH ? -1 : 1}, ${edit.flipV ? -1 : 1}) rotate(${edit.rotate}deg)`,
      } : undefined}
    />
  );
};
