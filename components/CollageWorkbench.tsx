import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine, ArrowUpToLine, Check, ChevronDown, ChevronUp, CloudUpload, Columns3, Download, FlipHorizontal2,
  FlipVertical2, Grid3X3, ImagePlus, Layers, Link2, Link2Off, Redo2, RotateCcw, RotateCw, Rows3, Shuffle, Trash2,
  Undo2, X, ZoomIn,
} from 'lucide-react';
import type { Background, CollageDoc, CollageMode, FreePose, PhotoEdit } from '../types';
import { CollageGrid } from './CollageGrid';
import { FreeCanvas } from './FreeCanvas';
import {
  addPhotos, arrangeNeatly, clearPhotos, hiddenPhotoCount, moveLayer, photoCount, removePhoto, replacePhoto, setCells,
  setEdit, shufflePhotos, updateItem,
} from '../utils/collageDoc';
import { renderCollage } from '../utils/collageExport';
import { canvasForRatio, canvasLimits, DEFAULT_EDIT, getGeometry, MAX_ZOOM, visibleItems, zoomEdit } from '../utils/collageGeometry';
import { swapItemsById } from '../utils/collageSwap';
import { defaultCells, getTemplates, MAX_PHOTOS, sameCells, uniformGrid } from '../utils/collageTemplates';
import { useCollage } from '../utils/useCollage';

const MODES: Array<{ id: CollageMode; label: string; icon: typeof Grid3X3; hint: string }> = [
  { id: 'grid', label: '网格', icon: Grid3X3, hint: '选好版式，照片自动填满格子' },
  { id: 'splice', label: '长图', icon: Rows3, hint: '保持原比例，首尾相接拼成一条' },
  { id: 'free', label: '自由', icon: Layers, hint: '随意移动、缩放、旋转、叠放' },
];

const RATIOS: Array<[number, number]> = [
  [1, 1], [4, 5], [3, 4], [2, 3], [5, 7], [9, 16], [1, 2],
  [5, 4], [4, 3], [3, 2], [7, 5], [16, 9], [2, 1],
];

const COLORS = ['#ffffff', '#f5f5f4', '#e7e5e4', '#fff7ed', '#fde8e8', '#fce7f3', '#faf5ff', '#e0f2fe', '#dcfce7', '#fef9c3', '#94a3b8', '#0f172a', '#000000'];
const GRADIENTS: Array<{ name: string; from: string; to: string }> = [
  { name: '极光', from: '#34d399', to: '#22d3ee' },
  { name: '落日', from: '#fb923c', to: '#fb7185' },
  { name: '深海', from: '#1e40af', to: '#312e81' },
  { name: '樱花', from: '#fbcfe8', to: '#ddd6fe' },
  { name: '奶油', from: '#fef3c7', to: '#fed7aa' },
];

const isImage = (file: File) => file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name);
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.matches('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select');

const Section: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3 hover:bg-slate-50">
        <h3 className="text-xs font-bold text-slate-600">{title}</h3>
        {open ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
      </button>
      {open && <div className="space-y-4 border-t border-slate-50 px-4 pb-4 pt-3">{children}</div>}
    </section>
  );
};

const Slider: React.FC<{ label: string; value: number; max: number; onChange: (value: number) => void }> = ({ label, value, max, onChange }) => (
  <label className="block">
    <span className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-700">
      {label}
      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{value}</span>
    </span>
    <input
      type="range" min={0} max={max} value={value} aria-label={label}
      onChange={(event) => onChange(Number(event.target.value))}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600"
    />
  </label>
);

const chip = (active: boolean) =>
  `rounded-lg border px-2 py-1.5 text-xs font-bold transition-colors ${active ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`;
const plainButton = 'flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';

/** Number field that only commits a finished value, so typing "1200" does not pass through 1, 12, 120. */
const SizeField: React.FC<{ label: string; value: number; onCommit: (value: number) => void }> = ({ label, value, onCommit }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const next = Math.round(Number(text));
    if (next > 0 && next !== value) onCommit(next);
    setText(String(value));
  };
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-500 focus-within:ring-2 focus-within:ring-indigo-500">
      {label}
      <input
        inputMode="numeric" value={text} aria-label={`画布${label}，像素`}
        onChange={(event) => setText(event.target.value.replace(/\D/g, ''))}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === 'Enter') commit(); }}
        className="w-full min-w-0 bg-transparent text-right font-mono font-bold text-slate-700 outline-none"
      />
    </label>
  );
};

const backgroundStyle = (background: Background): React.CSSProperties =>
  background.kind === 'color'
    ? { background: background.color }
    : background.kind === 'gradient'
      ? { background: `linear-gradient(135deg, ${background.from}, ${background.to})` }
      : { background: '#ffffff' };

export const CollageWorkbench: React.FC<{ active: boolean }> = ({ active }) => {
  const { doc, media, change, undo, redo, canUndo, canRedo, register, reportRatio } = useCollage();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [lockRatio, setLockRatio] = useState(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg'>('png');
  const [exportQuality, setExportQuality] = useState(0.92);
  const [isExporting, setIsExporting] = useState(false);
  const [customGrid, setCustomGrid] = useState({ cols: 2, rows: 3 });
  /** True once a layout was picked by hand: importing then fills it instead of choosing one. */
  const layoutPicked = useRef(false);
  const docRef = useRef(doc);
  docRef.current = doc;

  const addInputRef = useRef<HTMLInputElement>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const addTarget = useRef<string | undefined>(undefined);

  const photos = photoCount(doc);
  const shown = visibleItems(doc);
  const hidden = hiddenPhotoCount(doc);
  const geometry = useMemo(() => getGeometry(doc, media), [doc, media]);
  const editing = shown.find((item) => item.id === editingId && item.url);

  // Undo, a smaller grid or another mode can take away the photo being adjusted.
  useEffect(() => {
    if (editingId && !editing) setEditingId(null);
  }, [editingId, editing]);

  // ---- photos ----

  const addFiles = useCallback((files: File[], targetId?: string) => {
    const images = files.filter(isImage);
    if (!images.length) {
      if (files.length) setNotice('没有可用的图片，请选择 JPG、PNG 或 WebP');
      return;
    }
    const room = MAX_PHOTOS - photoCount(docRef.current);
    const accepted = images.slice(0, Math.max(0, room));
    setNotice(accepted.length < images.length ? `最多 ${MAX_PHOTOS} 张，有 ${images.length - accepted.length} 张没有添加` : '');
    if (!accepted.length) return;
    const urls = register(accepted);
    change((prev) => addPhotos(prev, urls, { targetId, fitGrid: !layoutPicked.current }).doc);
  }, [change, register]);

  const pickFiles = useCallback((targetId?: string) => {
    addTarget.current = targetId;
    addInputRef.current?.click();
  }, []);

  const replaceFile = useCallback((id: string, file: File) => {
    const [url] = register([file]);
    change((prev) => replacePhoto(prev, id, url));
  }, [change, register]);

  const swap = useCallback((a: string, b: string) => {
    change((prev) => {
      const items = swapItemsById(prev.items, a, b);
      return items === prev.items ? prev : { ...prev, items };
    });
  }, [change]);

  const editPhoto = useCallback((id: string, edit: PhotoEdit) => change((prev) => setEdit(prev, id, edit), `edit-${id}`), [change]);
  const posePhoto = useCallback(
    (id: string, free: FreePose) => change((prev) => updateItem(prev, id, (item) => ({ ...item, free })), `pose-${id}`),
    [change],
  );
  const deletePhoto = useCallback((id: string) => change((prev) => removePhoto(prev, id)), [change]);

  // ---- drag & drop, keyboard (only while this tool is on screen) ----

  useEffect(() => {
    if (!active) return;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setIsDragOver(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (!event.relatedTarget) setIsDragOver(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setIsDragOver(false);
      addFiles(Array.from(event.dataTransfer!.files));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      setIsDragOver(false);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [active, addFiles]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (event.key === 'Escape') {
        setEditingId(null);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && editingId) {
        event.preventDefault();
        deletePhoto(editingId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, deletePhoto, editingId, redo, undo]);

  // ---- layout ----

  const pickCells = (cells: CollageDoc['cells']) => {
    layoutPicked.current = true;
    setEditingId(null);
    change((prev) => setCells(prev, cells));
  };
  const setMode = (mode: CollageMode) => {
    setEditingId(null);
    change((prev) => ({ ...prev, mode }));
  };
  const set = (patch: Partial<CollageDoc>, key?: string) => change((prev) => ({ ...prev, ...patch }), key);

  const cellCount = doc.cells.length;
  const templates = getTemplates(cellCount);
  const activeTemplate = templates.find((template) => sameCells(template.cells, doc.cells));
  const randomTemplate = () => {
    const others = templates.filter((template) => template !== activeTemplate);
    if (others.length) pickCells(others[Math.floor(Math.random() * others.length)].cells);
  };

  const resizeCanvas = (side: 'w' | 'h', value: number) => {
    const limits = canvasLimits();
    let { w, h } = doc.canvas;
    const ratio = w / h;
    const wanted = Math.min(8000, Math.max(100, value));
    if (side === 'w') {
      w = wanted;
      if (lockRatio) h = Math.round(w / ratio);
    } else {
      h = wanted;
      if (lockRatio) w = Math.round(h * ratio);
    }
    const shrink = Math.min(1, 8000 / Math.max(w, h), Math.sqrt(limits.area / (w * h)));
    w = Math.max(100, Math.floor(w * shrink));
    h = Math.max(100, Math.floor(h * shrink));
    setNotice(shrink < 1 || wanted !== value ? '尺寸超出浏览器能稳定导出的范围，已自动调整' : '');
    set({ canvas: { w, h } });
  };

  // ---- preview size ----

  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ width: 800, height: 640 });
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth) setStage({ width: element.clientWidth, height: Math.max(360, window.innerHeight - 330) });
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  const isSplice = doc.mode === 'splice';
  const vertical = doc.spliceDirection === 'vertical';
  // Long strips keep a readable thickness and scroll; everything else fits the window.
  const scale = isSplice
    ? vertical
      ? Math.min(stage.width, 420) / geometry.width
      : Math.min(300, stage.height) / geometry.height
    : Math.min(stage.width / geometry.width, stage.height / geometry.height);
  const spliceEmpty = isSplice && !shown.length;

  // ---- export ----

  const loadingPhotos = shown.some((item) => media[item.url]?.loading);
  const exportSize = `${geometry.width} × ${geometry.height}`;
  const handleDownload = async () => {
    setIsExporting(true);
    setNotice('');
    try {
      // Let "正在渲染..." paint before the work starts.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const blob = await renderCollage(doc, media, exportFormat, exportQuality);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `拼图-${geometry.width}x${geometry.height}-${Date.now()}.${exportFormat === 'jpeg' ? 'jpg' : 'png'}`;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error('Collage export failed', error);
      setNotice(`生成图片失败：${error instanceof Error ? error.message : '未知错误'}`);
    } finally {
      setIsExporting(false);
    }
  };

  const edit = editing?.edit ?? DEFAULT_EDIT;
  const rotate = (direction: 1 | -1) => {
    if (!editing) return;
    // A mirrored photo turns the other way on screen, so compensate.
    const turn = direction * (edit.flipH !== edit.flipV ? -1 : 1) * 90;
    editPhoto(editing.id, {
      ...edit,
      rotate: (((edit.rotate + turn) % 360) + 360) % 360,
      x: direction === 1 ? -edit.y : edit.y,
      y: direction === 1 ? edit.x : -edit.x,
    });
  };
  const toolButton = 'flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-700 hover:bg-slate-100';

  return (
    <main className="container mx-auto flex flex-1 flex-col items-start justify-center gap-6 px-4 py-6 lg:flex-row">
      {isDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-indigo-500/10 p-8 backdrop-blur-sm">
          <div className="flex h-full w-full flex-col items-center justify-center rounded-3xl border-4 border-dashed border-indigo-500 bg-white/50">
            <CloudUpload size={64} className="mb-4 text-indigo-600" />
            <h2 className="text-3xl font-bold text-slate-800">释放图片</h2>
            <p className="mt-2 text-lg text-slate-600">一次最多 {MAX_PHOTOS} 张，自动选择版式</p>
          </div>
        </div>
      )}

      <input
        ref={addInputRef} type="file" multiple accept="image/*" className="hidden" data-testid="collage-add-input"
        onChange={(event) => {
          addFiles(Array.from(event.currentTarget.files ?? []), addTarget.current);
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={replaceInputRef} type="file" accept="image/*" className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file && editing) replaceFile(editing.id, file);
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={backgroundInputRef} type="file" accept="image/*" className="hidden" data-testid="collage-background-input"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file && isImage(file)) {
            const [url] = register([file]);
            set({ background: { kind: 'image', url, flip: false } });
          }
          event.currentTarget.value = '';
        }}
      />

      {/* Canvas */}
      <div className="w-full min-w-0 space-y-3 lg:sticky lg:top-20 lg:flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => pickFiles()} className="flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-indigo-700">
            <ImagePlus size={16} /> 添加图片
          </button>
          <span className="text-xs text-slate-500">{photos} / {MAX_PHOTOS} 张</span>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" onClick={undo} disabled={!canUndo} aria-label="撤销" title="撤销" className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200 disabled:opacity-30"><Undo2 size={18} /></button>
            <button type="button" onClick={redo} disabled={!canRedo} aria-label="重做" title="重做" className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200 disabled:opacity-30"><Redo2 size={18} /></button>
          </div>
        </div>

        {notice && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
            <span className="flex-1">{notice}</span>
            <button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><X size={14} /></button>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-slate-100 p-3 md:p-6">
          <div
            ref={stageRef}
            className={isSplice ? 'overflow-auto' : 'flex justify-center'}
            style={isSplice ? { maxHeight: stage.height } : undefined}
          >
            {spliceEmpty ? (
              <button type="button" onClick={() => pickFiles()} className="flex h-72 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white text-slate-500 hover:border-indigo-400 hover:text-indigo-600">
                <ImagePlus size={28} />
                <span className="text-sm font-bold">选择要拼接的图片</span>
              </button>
            ) : (
              <div
                data-testid="collage-canvas"
                className="relative mx-auto shrink-0 shadow-xl"
                style={{ width: geometry.width * scale, height: geometry.height * scale, ...backgroundStyle(doc.background) }}
              >
                {doc.background.kind === 'image' && (
                  <img
                    src={media[doc.background.url]?.previewUrl ?? doc.background.url} alt="" draggable={false}
                    className="absolute inset-0 h-full w-full object-cover"
                    style={{ transform: doc.background.flip ? 'scaleX(-1)' : undefined }}
                  />
                )}
                {doc.mode === 'free' ? (
                  shown.length ? (
                    <FreeCanvas doc={doc} media={media} scale={scale} selectedId={editingId} onSelect={setEditingId} onPose={posePhoto} onRatio={reportRatio} />
                  ) : (
                    <button type="button" onClick={() => pickFiles()} className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-500 hover:text-indigo-600">
                      <ImagePlus size={28} />
                      <span className="text-sm font-bold">选择图片，随意摆放</span>
                    </button>
                  )
                ) : (
                  <CollageGrid
                    items={shown}
                    media={media}
                    cells={geometry.cells}
                    scale={scale}
                    onSwap={swap}
                    onReplaceFile={replaceFile}
                    onAdd={pickFiles}
                    onEdit={editPhoto}
                    onRatio={reportRatio}
                    editingId={editingId}
                    onEditingChange={setEditingId}
                    borderRadius={doc.radius * geometry.unit}
                    resize={doc.mode === 'grid' && !editingId ? {
                      cells: doc.cells,
                      padding: doc.padding * geometry.unit,
                      gap: doc.gap * geometry.unit,
                      width: geometry.width,
                      height: geometry.height,
                      onChange: (cells) => change((prev) => ({ ...prev, cells }), 'resize-cells'),
                    } : undefined}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {editing ? (
          <div data-testid="photo-toolbar" className="sticky bottom-2 z-30 flex flex-wrap items-center gap-1 rounded-xl border border-indigo-200 bg-white p-2 shadow-lg">
            <button type="button" onClick={() => replaceInputRef.current?.click()} className={toolButton}><ImagePlus size={15} />替换</button>
            <button type="button" onClick={() => rotate(-1)} className={toolButton}><RotateCcw size={15} />左转</button>
            <button type="button" onClick={() => rotate(1)} className={toolButton}><RotateCw size={15} />右转</button>
            <button type="button" onClick={() => editPhoto(editing.id, { ...edit, flipH: !edit.flipH, x: -edit.x })} className={toolButton}><FlipHorizontal2 size={15} />左右翻转</button>
            <button type="button" onClick={() => editPhoto(editing.id, { ...edit, flipV: !edit.flipV, y: -edit.y })} className={toolButton}><FlipVertical2 size={15} />上下翻转</button>
            {doc.mode === 'free' ? (
              <>
                <button type="button" onClick={() => change((prev) => moveLayer(prev, editing.id, 'front'))} className={toolButton}><ArrowUpToLine size={15} />置顶</button>
                <button type="button" onClick={() => change((prev) => moveLayer(prev, editing.id, 'back'))} className={toolButton}><ArrowDownToLine size={15} />置底</button>
              </>
            ) : (
              <label className="flex h-9 min-w-[150px] flex-1 items-center gap-2 px-2 text-xs font-medium text-slate-700">
                <ZoomIn size={15} className="shrink-0" />
                <input
                  type="range" min={1} max={MAX_ZOOM} step={0.01} value={edit.zoom} aria-label="缩放照片"
                  onChange={(event) => editPhoto(editing.id, zoomEdit(edit, Number(event.target.value)))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600"
                />
              </label>
            )}
            <button type="button" onClick={() => editPhoto(editing.id, DEFAULT_EDIT)} className={toolButton}>复原</button>
            <button type="button" onClick={() => deletePhoto(editing.id)} className={`${toolButton} text-rose-600 hover:bg-rose-50`}><Trash2 size={15} />移除</button>
            <button type="button" onClick={() => setEditingId(null)} className="ml-auto flex h-9 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700"><Check size={15} />完成</button>
          </div>
        ) : (
          <p className="text-center text-xs text-slate-500">
            {doc.mode === 'free'
              ? '拖动照片移动，拖右下角圆点缩放和旋转'
              : `点两张照片交换位置；选中后点“调整这张”（或双击）可缩放、旋转${doc.mode === 'grid' ? '；拖动格子之间的线可改大小' : ''}`}
          </p>
        )}
      </div>

      {/* Settings */}
      <aside className="w-full flex-shrink-0 space-y-3 pb-10 lg:w-80">
        <div className="space-y-2 rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
          <button
            type="button" onClick={handleDownload} disabled={isExporting || !photos || loadingPhotos}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 p-3.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isExporting ? '正在渲染...' : loadingPhotos ? '照片处理中…' : '下载高清大图'}
            {!isExporting && !loadingPhotos && <Download size={16} />}
          </button>
          <div className="flex items-center gap-2">
            <div className="flex flex-1 gap-1" role="group" aria-label="图片格式">
              <button type="button" aria-pressed={exportFormat === 'png'} onClick={() => setExportFormat('png')} className={`${chip(exportFormat === 'png')} flex-1`}>PNG 无损</button>
              <button type="button" aria-pressed={exportFormat === 'jpeg'} onClick={() => setExportFormat('jpeg')} className={`${chip(exportFormat === 'jpeg')} flex-1`}>JPG</button>
            </div>
          </div>
          {exportFormat === 'jpeg' && (
            <Slider label="JPG 质量" value={Math.round(exportQuality * 100)} max={100} onChange={(value) => setExportQuality(Math.max(10, value) / 100)} />
          )}
          <p className="text-center text-[11px] text-slate-500" data-testid="export-size">导出尺寸 {exportSize} 像素</p>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl border border-gray-100 bg-white p-1 shadow-sm" role="group" aria-label="拼图方式">
          {MODES.map(({ id, label, icon: Icon, hint }) => (
            <button
              key={id} type="button" title={hint} aria-pressed={doc.mode === id} onClick={() => setMode(id)}
              className={`flex flex-col items-center gap-1 rounded-lg py-2 text-xs font-bold ${doc.mode === id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>

        {doc.mode === 'grid' && (
          <Section title="版式">
            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-700">照片张数</p>
              <div className="grid grid-cols-8 gap-1">
                {Array.from({ length: MAX_PHOTOS }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" aria-label={`${n} 张`} aria-pressed={cellCount === n} onClick={() => pickCells(defaultCells(n))} className={`${chip(cellCount === n)} !px-0`}>{n}</button>
                ))}
              </div>
            </div>
            <div className="grid max-h-52 grid-cols-4 gap-2 overflow-y-auto p-0.5" data-testid="template-list">
              {templates.map((template) => (
                <button
                  key={template.id} type="button" title={template.label} aria-label={template.label} aria-pressed={template === activeTemplate}
                  onClick={() => pickCells(template.cells)}
                  className={`relative aspect-square rounded-lg border p-1.5 ${template === activeTemplate ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-slate-200 hover:border-indigo-300'}`}
                >
                  <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
                    {template.cells.map((cell, i) => (
                      <rect
                        key={i} x={cell.x * 100 + 1.5} y={cell.y * 100 + 1.5} width={cell.w * 100 - 3} height={cell.h * 100 - 3} rx={2}
                        className={template === activeTemplate ? 'fill-indigo-400' : 'fill-slate-300'}
                      />
                    ))}
                  </svg>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-700">自定义</span>
              {(['cols', 'rows'] as const).map((side) => (
                <select
                  key={side} value={customGrid[side]} aria-label={side === 'cols' ? '列数' : '行数'}
                  onChange={(event) => setCustomGrid((prev) => {
                    const next = { ...prev, [side]: Number(event.target.value) };
                    const other = side === 'cols' ? 'rows' : 'cols';
                    next[other] = Math.min(next[other], Math.floor(MAX_PHOTOS / next[side]));
                    return next;
                  })}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-1 py-1.5 text-xs font-bold text-slate-700"
                >
                  {Array.from({ length: MAX_PHOTOS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {side === 'cols' ? '列' : '行'}</option>)}
                </select>
              ))}
              <button type="button" onClick={() => pickCells(uniformGrid(customGrid.cols, customGrid.rows))} className={chip(false)}>使用</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={randomTemplate} className={plainButton}><Shuffle size={14} />随机版式</button>
              <button type="button" onClick={() => change(shufflePhotos)} disabled={photos < 2} className={plainButton}><Shuffle size={14} />打乱照片</button>
            </div>
            {hidden > 0 && (
              <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <span>还有 {hidden} 张没有显示</span>
                <button type="button" onClick={() => pickCells(defaultCells(photos))} className="font-bold underline">全部显示</button>
              </div>
            )}
          </Section>
        )}

        {isSplice && (
          <Section title="拼接方向">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={vertical} onClick={() => set({ spliceDirection: 'vertical' })} className={`${chip(vertical)} flex items-center justify-center gap-1.5 py-2.5`}><Rows3 size={15} />竖向长图</button>
              <button type="button" aria-pressed={!vertical} onClick={() => set({ spliceDirection: 'horizontal' })} className={`${chip(!vertical)} flex items-center justify-center gap-1.5 py-2.5`}><Columns3 size={15} />横向长图</button>
            </div>
            <button type="button" onClick={() => change(shufflePhotos)} disabled={photos < 2} className={`${plainButton} w-full`}><Shuffle size={14} />打乱照片</button>
          </Section>
        )}

        {doc.mode === 'free' && (
          <Section title="摆放">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => change(arrangeNeatly)} disabled={!photos} className={plainButton}><Grid3X3 size={14} />整齐排列</button>
              <button type="button" onClick={() => change(shufflePhotos)} disabled={!photos} className={plainButton}><Shuffle size={14} />随机散落</button>
            </div>
          </Section>
        )}

        {!isSplice && (
          <Section title="画布比例">
            <div className="grid grid-cols-4 gap-1.5" data-testid="ratio-list">
              {RATIOS.map(([w, h]) => {
                const size = canvasForRatio(w, h);
                // Compare proportions, so a custom size with the same ratio still lights up.
                const on = Math.abs(doc.canvas.w / doc.canvas.h - w / h) < 0.002;
                const k = 18 / Math.max(w, h);
                return (
                  <button key={`${w}:${h}`} type="button" aria-pressed={on} onClick={() => set({ canvas: size })} className={`${chip(on)} flex flex-col items-center gap-1`}>
                    <span className="flex h-[18px] items-center"><span className="block rounded-[2px] border-[1.5px] border-current" style={{ width: w * k, height: h * k }} /></span>
                    {w}:{h}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              <SizeField label="宽" value={doc.canvas.w} onCommit={(value) => resizeCanvas('w', value)} />
              <button
                type="button" aria-pressed={lockRatio} aria-label="锁定比例" title={lockRatio ? '已锁定比例' : '未锁定比例'} onClick={() => setLockRatio(!lockRatio)}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${lockRatio ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:bg-slate-100'}`}
              >
                {lockRatio ? <Link2 size={15} /> : <Link2Off size={15} />}
              </button>
              <SizeField label="高" value={doc.canvas.h} onCommit={(value) => resizeCanvas('h', value)} />
            </div>
          </Section>
        )}

        <Section title="边框">
          {doc.mode === 'free' ? (
            <>
              <Slider label="照片白边" value={doc.frame} max={60} onChange={(frame) => set({ frame }, 'frame')} />
              <Slider label="圆角" value={doc.radius} max={100} onChange={(radius) => set({ radius }, 'radius')} />
              <label className="flex items-center justify-between text-xs font-medium text-slate-700">
                阴影
                <input type="checkbox" checked={doc.shadow} onChange={(event) => set({ shadow: event.target.checked })} className="h-4 w-4 accent-indigo-600" />
              </label>
            </>
          ) : (
            <>
              <Slider label="外边框" value={doc.padding} max={100} onChange={(padding) => set({ padding }, 'padding')} />
              <Slider label="间距" value={doc.gap} max={60} onChange={(gap) => set({ gap }, 'gap')} />
              <Slider label="圆角" value={doc.radius} max={100} onChange={(radius) => set({ radius }, 'radius')} />
              <button type="button" onClick={() => set({ padding: 0, gap: 0, radius: 0 })} className={`${plainButton} w-full`}>一键无缝</button>
            </>
          )}
        </Section>

        <Section title="背景">
          <div className="grid grid-cols-8 gap-1.5">
            {COLORS.map((color) => (
              <button
                key={color} type="button" aria-label={`背景颜色 ${color}`} aria-pressed={doc.background.kind === 'color' && doc.background.color === color}
                onClick={() => set({ background: { kind: 'color', color } })}
                className={`aspect-square rounded-lg border ${doc.background.kind === 'color' && doc.background.color === color ? 'border-indigo-500 ring-2 ring-indigo-400' : 'border-slate-300'}`}
                style={{ background: color }}
              />
            ))}
            {GRADIENTS.map(({ name, from, to }) => (
              <button
                key={name} type="button" title={name} aria-label={`渐变背景 ${name}`} aria-pressed={doc.background.kind === 'gradient' && doc.background.from === from}
                onClick={() => set({ background: { kind: 'gradient', from, to } })}
                className={`aspect-square rounded-lg border ${doc.background.kind === 'gradient' && doc.background.from === from ? 'border-indigo-500 ring-2 ring-indigo-400' : 'border-slate-300'}`}
                style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
              />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className={`${plainButton} cursor-pointer`}>
              <input
                type="color" value={doc.background.kind === 'color' ? doc.background.color : '#ffffff'}
                onChange={(event) => set({ background: { kind: 'color', color: event.target.value } }, 'background')}
                className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
              />
              自选颜色
            </label>
            <button type="button" onClick={() => backgroundInputRef.current?.click()} className={plainButton}><ImagePlus size={14} />图片背景</button>
          </div>
          {doc.background.kind === 'image' && (
            <button
              type="button" className={`${plainButton} w-full`}
              onClick={() => change((prev) => (prev.background.kind === 'image' ? { ...prev, background: { ...prev.background, flip: !prev.background.flip } } : prev))}
            >
              <FlipHorizontal2 size={14} />翻转背景
            </button>
          )}
        </Section>

        <button
          type="button" disabled={!photos} className={`${plainButton} w-full`}
          onClick={() => { setEditingId(null); layoutPicked.current = false; change(clearPhotos); }}
        >
          <Trash2 size={14} />清空照片
        </button>
      </aside>
    </main>
  );
};
