import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { api, DrawingItem } from '../lib/api';
import { t } from '../i18n';

interface Props {
  drawings: DrawingItem[];
  modelName: string;
}

export function DrawingViewer({ drawings, modelName }: Props) {
  const [idx, setIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);

  if (!drawings.length) {
    return (
      <div
        className="app-surface flex flex-col items-center justify-center p-8 text-center gap-3"
        style={{ minHeight: '320px', color: 'var(--text-secondary)' }}
      >
        <ImageOff size={36} strokeWidth={1.5} />
        <div className="font-semibold text-sm">{t.common.noDrawing}</div>
        <div className="text-xs code-ltr">{modelName}</div>
      </div>
    );
  }

  const current = drawings[idx] || drawings[0];
  const imgUrl = api.getMediaUrl(current.storage_path);

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1) return;
    setDragging(true);
    setOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    setPan({ x: e.clientX - origin.x, y: e.clientY - origin.y });
  };

  const handlePointerUp = () => setDragging(false);

  const viewerBody = (
    <div className="flex flex-col h-full">
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
        style={{ borderBottom: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
      >
        <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          الرسمة التفكيكية ({idx + 1} / {drawings.length})
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn-base btn-secondary"
            style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px' }}
            onClick={() => setZoom((z) => Math.min(z + 0.4, 4))}
            title="تكبير"
          >
            <ZoomIn size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="btn-base btn-secondary"
            style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px' }}
            onClick={() => setZoom((z) => Math.max(z - 0.4, 1))}
            title="تصغير"
          >
            <ZoomOut size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="btn-base btn-secondary"
            style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px' }}
            onClick={resetView}
            title="إعادة ضبط"
          >
            <RotateCcw size={15} strokeWidth={1.75} />
          </button>
          {drawings.length > 1 && (
            <>
              <button
                type="button"
                className="btn-base btn-secondary"
                style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px' }}
                onClick={() => {
                  setIdx((i) => (i - 1 + drawings.length) % drawings.length);
                  resetView();
                }}
                title="السابقة"
              >
                <ChevronRight size={16} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="btn-base btn-secondary"
                style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px' }}
                onClick={() => {
                  setIdx((i) => (i + 1) % drawings.length);
                  resetView();
                }}
                title="التالية"
              >
                <ChevronLeft size={16} strokeWidth={1.75} />
              </button>
            </>
          )}
          <button
            type="button"
            className="btn-base btn-secondary"
            style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px' }}
            onClick={() => setFullscreen((f) => !f)}
            title={fullscreen ? 'إغلاق ملء الشاشة' : 'ملء الشاشة'}
          >
            {fullscreen ? <X size={16} strokeWidth={1.75} /> : <Maximize2 size={15} strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-hidden flex items-center justify-center p-2 select-none"
        style={{
          minHeight: fullscreen ? 'calc(100vh - 64px)' : '420px',
          maxHeight: fullscreen ? 'calc(100vh - 64px)' : '680px',
          backgroundColor: 'var(--bg-surface)',
          cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
          touchAction: zoom > 1 ? 'none' : 'auto',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onDoubleClick={() => (zoom > 1 ? resetView() : setZoom(2))}
      >
        {imgUrl && (
          <img
            src={imgUrl}
            alt={`رسمة تفكيكية للموديل ${modelName}`}
            draggable={false}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: 'contain',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: dragging ? 'none' : 'transform 120ms ease',
            }}
          />
        )}
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <div
        className="fixed inset-0 z-50"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        {viewerBody}
      </div>
    );
  }

  return <div className="app-surface overflow-hidden">{viewerBody}</div>;
}
