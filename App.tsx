import React, { useRef, useState } from 'react';
import { Github, LayoutGrid, Zap } from 'lucide-react';
import { BatchWatermarkPanel } from './components/BatchWatermarkPanel';
import { CollageWorkbench } from './components/CollageWorkbench';
import { ToolModeSwitcher } from './components/ToolModeSwitcher';
import { FILE_IMPORT_DEBUG_VERSION, SHOW_FILE_IMPORT_DEBUG } from './utils/nativeFolderInputDebug';

/** A file dropped outside a drop zone must never make the browser leave the page. */
const ignoreDrop = (event: React.DragEvent) => {
  event.preventDefault();
};

const App: React.FC = () => {
  const [activeView, setActiveView] = useState<'collage' | 'watermark'>('collage');
  // Both tools stay mounted (hidden) once opened, so switching neither aborts a
  // running batch nor drops imported photos.
  const watermarkOpened = useRef(false);
  if (activeView === 'watermark') watermarkOpened.current = true;

  return (
    <div className="relative flex min-h-screen flex-col bg-slate-50 font-sans text-slate-800" onDragOver={ignoreDrop} onDrop={ignoreDrop}>
      {/* Header */}
      <header className={`sticky top-0 z-30 flex w-full items-center justify-between border-b border-slate-200 bg-white px-4 ${activeView === 'watermark' ? 'h-16 sm:h-[72px] sm:px-6' : 'py-3 px-6 shadow-sm'}`}>
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 p-2 rounded-lg text-white">
            <LayoutGrid size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              ImageHub
            </h1>
            <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">{activeView === 'watermark' ? '批量水印工作站' : '图片综合工具'}</p>
            {SHOW_FILE_IMPORT_DEBUG && <p className="text-[9px] text-indigo-600 font-black">{FILE_IMPORT_DEBUG_VERSION}</p>}
          </div>
        </div>

        {activeView === 'collage' && <div className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-500">
          <span className="flex items-center gap-1"><Zap size={12} className="text-amber-500" /> 拖拽图片可直接添加</span>
          <span className="w-px h-3 bg-slate-200"></span>
          <span className="flex items-center gap-1"><Zap size={12} className="text-amber-500" /> 点两张图片交换位置</span>
        </div>}

        {activeView === 'watermark' ? (
          <button
            type="button"
            onClick={() => setActiveView('collage')}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            title="切换到多图合成"
            aria-label="切换到多图合成"
          >
            <LayoutGrid size={18} />
          </button>
        ) : (
          <a href="#" className="text-slate-400 hover:text-slate-800 transition-colors" title="Github">
            <Github size={20} />
          </a>
        )}
      </header>

      <ToolModeSwitcher activeView={activeView} onChange={setActiveView} />

      <div className={activeView === 'collage' ? 'flex flex-1 flex-col' : 'hidden'}>
        <CollageWorkbench active={activeView === 'collage'} />
      </div>
      {watermarkOpened.current && (
        <main className={activeView === 'watermark' ? 'w-full lg:flex lg:min-h-0 lg:flex-1' : 'hidden'}>
          <BatchWatermarkPanel />
        </main>
      )}
    </div>
  );
};

export default App;
