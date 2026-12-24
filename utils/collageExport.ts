import type { Background, CollageDoc, CollageItem, MediaMap } from '../types';
import { DEFAULT_EDIT, getFreeLayout, getGeometry, placePhoto, visibleItems } from './collageGeometry';
import { decodeImageForCanvas, type DecodedImage } from './imageDecode';

/**
 * Collage export: draws the same geometry the editor shows, at full size.
 * Photos are decoded from their original files one at a time and released before
 * the next one starts, so memory does not grow with the number of photos.
 */

/** Halve in steps before the final resize; one big reduction would alias or blur fine detail. */
const drawDownscaled = (ctx: CanvasRenderingContext2D, image: DecodedImage, w: number, h: number) => {
  let current: CanvasImageSource = image.source;
  let sw = image.width;
  let sh = image.height;
  let scratch: HTMLCanvasElement | null = null;

  while (sw >= w * 2 && sh >= h * 2) {
    const next = document.createElement('canvas');
    next.width = Math.round(sw / 2);
    next.height = Math.round(sh / 2);
    const nextCtx = next.getContext('2d');
    if (!nextCtx) break;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(current, 0, 0, sw, sh, 0, 0, next.width, next.height);
    if (scratch) scratch.width = scratch.height = 0;
    scratch = next;
    current = next;
    sw = next.width;
    sh = next.height;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(current, 0, 0, sw, sh, -w / 2, -h / 2, w, h);
  if (scratch) scratch.width = scratch.height = 0;
};

const loadPhoto = async (url: string): Promise<DecodedImage> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return decodeImageForCanvas(await response.blob());
};

const roundedPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) => {
  ctx.beginPath();
  if (radius > 0) ctx.roundRect(x, y, w, h, radius);
  else ctx.rect(x, y, w, h);
};

const orient = (ctx: CanvasRenderingContext2D, item: CollageItem) => {
  const edit = item.edit ?? DEFAULT_EDIT;
  ctx.scale(edit.flipH ? -1 : 1, edit.flipV ? -1 : 1);
  ctx.rotate((edit.rotate * Math.PI) / 180);
};

const drawBackground = async (ctx: CanvasRenderingContext2D, background: Background, width: number, height: number) => {
  ctx.fillStyle = background.kind === 'color' ? background.color : '#ffffff';
  if (background.kind === 'gradient') {
    // Same line as CSS linear-gradient(135deg).
    const half = (width + height) / 4;
    const gradient = ctx.createLinearGradient(width / 2 - half, height / 2 - half, width / 2 + half, height / 2 + half);
    gradient.addColorStop(0, background.from);
    gradient.addColorStop(1, background.to);
    ctx.fillStyle = gradient;
  }
  ctx.fillRect(0, 0, width, height);
  if (background.kind !== 'image') return;

  const image = await loadPhoto(background.url).catch(() => {
    throw new Error('背景图片无法读取，请更换背景');
  });
  try {
    const { w, h } = placePhoto(width, height, image.width / image.height);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    if (background.flip) ctx.scale(-1, 1);
    drawDownscaled(ctx, image, w, h);
    ctx.restore();
  } finally {
    image.close();
  }
};

export const renderCollage = async (
  doc: CollageDoc,
  media: MediaMap,
  format: 'png' | 'jpeg',
  quality: number,
): Promise<Blob> => {
  const geometry = getGeometry(doc, media);
  const { width, height } = geometry;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法创建画布');

  const items = visibleItems(doc);
  const withPhoto = async (item: CollageItem, draw: (image: DecodedImage) => void) => {
    const image = await loadPhoto(item.url).catch(() => {
      throw new Error(`第 ${items.indexOf(item) + 1} 张图片无法读取，可能是浏览器不支持的格式（如 HEIC）或文件已损坏。请替换这张图片后再导出`);
    });
    try {
      ctx.save();
      draw(image);
      ctx.restore();
    } finally {
      image.close();
    }
  };

  try {
    await drawBackground(ctx, doc.background, width, height);

    if (doc.mode === 'free') {
      for (const photo of getFreeLayout(doc, media)) {
        const item = items.find((i) => i.id === photo.id)!;
        await withPhoto(item, (image) => {
          const { w, h, frame, radius } = photo;
          ctx.translate(photo.cx, photo.cy);
          ctx.rotate((photo.angle * Math.PI) / 180);
          if (frame > 0 || doc.shadow) {
            if (doc.shadow) {
              ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
              ctx.shadowBlur = 24 * geometry.unit;
              ctx.shadowOffsetY = 8 * geometry.unit;
            }
            ctx.fillStyle = '#ffffff';
            roundedPath(ctx, -w / 2 - frame, -h / 2 - frame, w + 2 * frame, h + 2 * frame, radius);
            ctx.fill();
            ctx.shadowColor = 'transparent';
          }
          roundedPath(ctx, -w / 2, -h / 2, w, h, Math.max(0, radius - frame));
          ctx.clip();
          orient(ctx, item);
          const turned = Math.abs((item.edit?.rotate ?? 0) % 180) === 90;
          drawDownscaled(ctx, image, turned ? h : w, turned ? w : h);
        });
      }
    } else {
      for (const [index, item] of items.entries()) {
        if (!item.url) continue; // empty cell: background shows through
        const cell = geometry.cells[index];
        await withPhoto(item, (image) => {
          const placed = placePhoto(cell.w, cell.h, image.width / image.height, item.edit);
          roundedPath(ctx, cell.x, cell.y, cell.w, cell.h, doc.radius * geometry.unit);
          ctx.clip();
          ctx.translate(cell.x + cell.w / 2 + placed.dx, cell.y + cell.h / 2 + placed.dy);
          orient(ctx, item);
          drawDownscaled(ctx, image, placed.w, placed.h);
        });
      }
    }

    const output = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, format === 'png' ? 'image/png' : 'image/jpeg', format === 'png' ? undefined : quality),
    );
    if (!output) throw new Error(`浏览器无法生成 ${width} × ${height} 的图片，请减小尺寸或减少图片数量`);
    return output;
  } finally {
    canvas.width = canvas.height = 0;
  }
};
