import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Loader2,
  Lock,
  Maximize2,
  Replace,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { StitchDirection, StitchSession } from '../types';
import { computeStitchLayout } from '../utils/imageStitcher';

interface ImageStitchOverlayProps {
  panelLabel: string;
  session: StitchSession;
  isFocused: boolean;
  isCommitting: boolean;
  doubleSpreadPreviewLabel?: string;
  alreadyDoubleSpread?: boolean;
  onUpdateSession: (updater: (prev: StitchSession) => StitchSession) => void;
  onCommit: () => void;
  onReplaceInstead: () => void;
  onCancel: () => void;
}

export function ImageStitchOverlay({
  panelLabel,
  session,
  isFocused,
  isCommitting,
  doubleSpreadPreviewLabel,
  alreadyDoubleSpread,
  onUpdateSession,
  onCommit,
  onReplaceInstead,
  onCancel,
}: ImageStitchOverlayProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 480, h: 480 });
  const [userZoom, setUserZoom] = useState(1);
  const [stagePan, setStagePan] = useState({ x: 0, y: 0 });
  const [isDraggingPiece, setIsDraggingPiece] = useState(false);
  const [isPanningStage, setIsPanningStage] = useState(false);

  const layout = useMemo(
    () =>
      computeStitchLayout(
        session.baseWidth,
        session.baseHeight,
        session.addedWidth,
        session.addedHeight,
        session.direction,
        session.offsetX,
        session.offsetY
      ),
    [
      session.baseWidth,
      session.baseHeight,
      session.addedWidth,
      session.addedHeight,
      session.direction,
      session.offsetX,
      session.offsetY,
    ]
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      setStageSize({
        w: Math.max(200, el.clientWidth),
        h: Math.max(200, el.clientHeight),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute crisp fit scale inside preview stage (leaving room for floating top/bottom toolbars)
  const fitScale = useMemo(() => {
    const availW = Math.max(120, stageSize.w - 36);
    const availH = Math.max(120, stageSize.h - 132);
    return Math.min(availW / layout.totalWidth, availH / layout.totalHeight, 1.5);
  }, [stageSize.w, stageSize.h, layout.totalWidth, layout.totalHeight]);

  const effectiveScale = Math.max(0.05, fitScale * userZoom);
  const effectiveScaleRef = useRef(effectiveScale);
  effectiveScaleRef.current = effectiveScale;

  // Reset zoom/pan cleanly when direction changes
  const handleSelectDirection = (dir: StitchDirection) => {
    onUpdateSession((prev) => ({
      ...prev,
      direction: dir,
      offsetX: 0,
      offsetY: 0,
      applyDoubleSpreadNumbering: dir === 'left' || dir === 'right',
    }));
    setUserZoom(1);
    setStagePan({ x: 0, y: 0 });
  };

  // Dragging Piece 2 directly to fine-tune seam alignment
  const pieceDragRef = useRef<{
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  // Panning preview stage when zoomed in
  const panDragRef = useRef<{
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  }>({
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    origPanX: 0,
    origPanY: 0,
  });

  const handlePiecePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    pieceDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origOffsetX: session.offsetX,
      origOffsetY: session.offsetY,
    };
    setIsDraggingPiece(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handlePiecePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pieceDragRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const scale = effectiveScaleRef.current;
    const dx = Math.round((e.clientX - pieceDragRef.current.startClientX) / scale);
    const dy = Math.round((e.clientY - pieceDragRef.current.startClientY) / scale);

    onUpdateSession((prev) => ({
      ...prev,
      offsetX: pieceDragRef.current.origOffsetX + dx,
      offsetY: pieceDragRef.current.origOffsetY + dy,
    }));
  };

  const handlePiecePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pieceDragRef.current.pointerId !== e.pointerId) return;
    pieceDragRef.current.pointerId = null;
    setIsDraggingPiece(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl && (targetEl.closest('button') || targetEl.closest('input') || targetEl.closest('label'))) {
      return;
    }
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    e.preventDefault();
    e.stopPropagation();
    panDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: stagePan.x,
      origPanY: stagePan.y,
    };
    setIsPanningStage(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panDragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - panDragRef.current.startClientX;
    const dy = e.clientY - panDragRef.current.startClientY;
    setStagePan({
      x: Math.round(panDragRef.current.origPanX + dx),
      y: Math.round(panDragRef.current.origPanY + dy),
    });
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panDragRef.current.pointerId !== e.pointerId) return;
    panDragRef.current.pointerId = null;
    setIsPanningStage(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  // Wheel zoom inside Stitch preview
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      setUserZoom((z) => Math.max(0.5, Math.min(5, Number((z * factor).toFixed(3)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Keyboard arrow keys nudge Piece 2 (1px, Shift = 10px), Enter locks stitch, Escape cancels
  useEffect(() => {
    if (!isFocused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;

      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onUpdateSession((prev) => ({ ...prev, offsetX: prev.offsetX - step }));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onUpdateSession((prev) => ({ ...prev, offsetX: prev.offsetX + step }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onUpdateSession((prev) => ({ ...prev, offsetY: prev.offsetY - step }));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onUpdateSession((prev) => ({ ...prev, offsetY: prev.offsetY + step }));
      } else if (e.key === 'Enter' && !isCommitting) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCommit();
      } else if (e.key === 'Escape' && !isCommitting) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCancel();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isCommitting, isFocused, onCancel, onCommit, onUpdateSession]);

  const nudge = (dx: number, dy: number) => {
    onUpdateSession((prev) => ({
      ...prev,
      offsetX: prev.offsetX + dx,
      offsetY: prev.offsetY + dy,
    }));
  };

  const isHorizontalSpread = session.direction === 'left' || session.direction === 'right';

  return (
    <div
      ref={stageRef}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
      onContextMenu={(e) => e.preventDefault()}
      className={`absolute inset-0 z-30 studio-checkerboard bg-[#0B0C0E]/96 flex items-center justify-center overflow-hidden select-none touch-none ${
        isPanningStage ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      {/* Top Floating Quick Direction Bar */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-40 flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1E2025]/96 border border-[#F59E0B]/65 shadow-2xl">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[11px] font-semibold text-[#FBBF24] mr-1 whitespace-nowrap">
            Ghép 2 ảnh ({panelLabel}):
          </span>

          <button
            type="button"
            onClick={() => handleSelectDirection('left')}
            title="Ghép mảnh thứ 2 sang bên Trái (Chuẩn Manga đọc từ Phải sang Trái)"
            className={`h-7 px-2 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              session.direction === 'left'
                ? 'bg-[#3B82F6] text-white'
                : 'bg-[#262932] hover:bg-[#313643] text-[#D1D5DB] border border-[#343A47]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Ghép sang Trái</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectDirection('right')}
            title="Ghép mảnh thứ 2 sang bên Phải (Chuẩn đọc từ Trái sang Phải)"
            className={`h-7 px-2 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              session.direction === 'right'
                ? 'bg-[#3B82F6] text-white'
                : 'bg-[#262932] hover:bg-[#313643] text-[#D1D5DB] border border-[#343A47]'
            }`}
          >
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            <span>Ghép sang Phải</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectDirection('bottom')}
            title="Ghép mảnh thứ 2 xuống bên Dưới (khi ảnh bị cắt ngang trên/dưới)"
            className={`h-7 px-2 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              session.direction === 'bottom'
                ? 'bg-[#3B82F6] text-white'
                : 'bg-[#262932] hover:bg-[#313643] text-[#D1D5DB] border border-[#343A47]'
            }`}
          >
            <ArrowDown className="w-3.5 h-3.5 shrink-0" />
            <span>Ghép xuống Dưới</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setUserZoom((z) => Math.max(0.5, Number((z * 0.85).toFixed(3))))}
            title="Thu nhỏ xem trước ghép"
            className="w-6 h-7 rounded bg-[#262932] hover:bg-[#313643] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setUserZoom((z) => Math.min(5, Number((z * 1.18).toFixed(3))))}
            title="Phóng to soi sát mép ghép"
            className="w-6 h-7 rounded bg-[#262932] hover:bg-[#313643] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setUserZoom(1);
              setStagePan({ x: 0, y: 0 });
            }}
            title="Căn vừa xem trước"
            className="w-6 h-7 rounded bg-[#262932] hover:bg-[#313643] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
          </button>

          <div className="w-px h-4 bg-[#2E323B] mx-0.5" />

          <button
            type="button"
            disabled={isCommitting}
            onClick={onReplaceInstead}
            title="Không ghép — dùng ảnh vừa dán thay thế hoàn toàn ảnh cũ"
            className="h-7 px-2 rounded bg-[#262932] hover:bg-[#313643] border border-[#383E4C] text-[11px] font-medium text-[#D1D5DB] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Replace className="w-3 h-3 text-[#9CA3AF]" />
            <span>Thay ảnh cũ</span>
          </button>

          <button
            type="button"
            disabled={isCommitting}
            onClick={onCancel}
            title="Hủy ghép, giữ lại ảnh cũ (Esc)"
            className="h-7 px-2 rounded bg-[#EF4444]/15 hover:bg-[#EF4444] border border-[#EF4444]/40 text-[11px] font-medium text-[#FCA5A5] hover:text-white inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Hủy</span>
          </button>
        </div>
      </div>

      {/* Live Scaled Stitched Composition */}
      <div
        style={{
          transform: `translate3d(${stagePan.x}px, ${stagePan.y}px, 0)`,
          width: Math.max(1, Math.round(layout.totalWidth * effectiveScale)),
          height: Math.max(1, Math.round(layout.totalHeight * effectiveScale)),
        }}
        className="relative bg-white/95 shadow-2xl shrink-0"
      >
        {/* Piece 1 (Fixed Base Image) */}
        <div
          style={{
            left: layout.baseX * effectiveScale,
            top: layout.baseY * effectiveScale,
            width: layout.baseWidth * effectiveScale,
            height: layout.baseHeight * effectiveScale,
          }}
          className="absolute pointer-events-none"
        >
          <img
            src={session.baseImageUrl}
            alt="Ảnh mảnh 1"
            draggable={false}
            className="w-full h-full object-fill block select-none"
          />
          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#121316]/80 border border-[#3B82F6]/60 text-[10px] font-semibold text-[#93C5FD]">
            Mảnh 1
          </span>
        </div>

        {/* Piece 2 (Draggable & Arrow-Key Nudgeable Auto-Scaled Image) */}
        <div
          onPointerDown={handlePiecePointerDown}
          onPointerMove={handlePiecePointerMove}
          onPointerUp={handlePiecePointerUp}
          onPointerCancel={handlePiecePointerUp}
          title="Kéo chuột hoặc nhấn phím mũi tên để nhích mép ghép cho khít hoàn hảo"
          style={{
            left: layout.addedX * effectiveScale,
            top: layout.addedY * effectiveScale,
            width: layout.addedScaledWidth * effectiveScale,
            height: layout.addedScaledHeight * effectiveScale,
          }}
          className={`absolute outline-2 outline-dashed outline-[#F59E0B] ${
            isDraggingPiece ? 'cursor-grabbing opacity-90' : 'cursor-move'
          }`}
        >
          <img
            src={session.addedImageUrl}
            alt="Ảnh mảnh 2 đang căn chỉnh"
            draggable={false}
            className="w-full h-full object-fill block select-none pointer-events-none"
          />
          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#F59E0B] text-[10px] font-bold text-[#111317] shadow pointer-events-none">
            Mảnh 2 (Kéo để căn mép)
          </span>
        </div>
      </div>

      {/* Bottom Floating Seam Fine-Tune & Lock Commit Bar */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-40 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#1E2025]/96 border border-[#2E323B] shadow-2xl">
        {/* Left: Pixel Offset Readout + Fine Nudge Controls */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-mono-tabular text-[#D1D5DB]">
            {layout.totalWidth}×{layout.totalHeight}px
          </span>
          <span className="text-[#4B5563]">·</span>
          <span className="text-[11px] font-mono-tabular text-[#FBBF24]">
            Lệch X:{session.offsetX}px Y:{session.offsetY}px
          </span>

          <div className="flex items-center gap-0.5 ml-1">
            <button
              type="button"
              onClick={() => nudge(-1, 0)}
              title="Nhích mảnh 2 sang trái 1px (hoặc nhấn ←)"
              className="w-6 h-6 rounded bg-[#262932] hover:bg-[#343A47] text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => nudge(1, 0)}
              title="Nhích mảnh 2 sang phải 1px (hoặc nhấn →)"
              className="w-6 h-6 rounded bg-[#262932] hover:bg-[#343A47] text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => nudge(0, -1)}
              title="Nhích mảnh 2 lên 1px (hoặc nhấn ↑)"
              className="w-6 h-6 rounded bg-[#262932] hover:bg-[#343A47] text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => nudge(0, 1)}
              title="Nhích mảnh 2 xuống 1px (hoặc nhấn ↓)"
              className="w-6 h-6 rounded bg-[#262932] hover:bg-[#343A47] text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <ArrowDown className="w-3 h-3" />
            </button>
            {(session.offsetX !== 0 || session.offsetY !== 0) && (
              <button
                type="button"
                onClick={() =>
                  onUpdateSession((prev) => ({ ...prev, offsetX: 0, offsetY: 0 }))
                }
                title="Đưa mép ghép về khít mặc định (0, 0)"
                className="h-6 px-1.5 rounded bg-[#262932] hover:bg-[#343A47] text-[10px] text-[#9CA3AF] hover:text-white inline-flex items-center gap-0.5 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>0,0</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Double-Spread Numbering Toggle + Lock Stitch CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isHorizontalSpread && !alreadyDoubleSpread && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={session.applyDoubleSpreadNumbering}
                onChange={(e) =>
                  onUpdateSession((prev) => ({
                    ...prev,
                    applyDoubleSpreadNumbering: e.target.checked,
                  }))
                }
                className="w-3.5 h-3.5 accent-[#10B981]"
              />
              <span>
                Đánh số trang đôi
                {doubleSpreadPreviewLabel ? (
                  <span className="ml-1 font-mono-tabular text-[#6EE7B7]">
                    ({doubleSpreadPreviewLabel})
                  </span>
                ) : null}
              </span>
            </label>
          )}

          <button
            type="button"
            disabled={isCommitting}
            onClick={onCommit}
            title="Khóa ghép 2 mảnh thành 1 bức ảnh trang đôi hoàn chỉnh độ phân giải gốc (Enter)"
            className="h-8 px-3.5 rounded-md bg-[#10B981] hover:bg-[#059669] disabled:opacity-60 text-[#052E16] text-xs font-bold inline-flex items-center gap-1.5 shadow-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {isCommitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Lock className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {isCommitting ? 'Đang khóa ghép...' : 'Khóa Ghép Thành 1 Ảnh'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
