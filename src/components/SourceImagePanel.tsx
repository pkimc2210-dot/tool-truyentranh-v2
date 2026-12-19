import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ClipboardPaste,
  ClipboardPlus,
  Crosshair,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScanText,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DialogueItem, StitchSession } from '../types';
import { ImageStitchOverlay } from './ImageStitchOverlay';

interface SourceImagePanelProps {
  isFocused: boolean;
  onFocusPanel: () => void;
  sourceImageUrl: string | null;
  sourceFileName: string;
  rotation: number;
  onRotationChange: (deg: number) => void;
  onImageLoad: (url: string, fileName: string) => void;
  onClearImage: () => void;
  onPasteButtonClick: () => void;
  onExtractText: () => void;
  isExtracting: boolean;
  extractError: string | null;
  onDismissError: () => void;
  dialogues: DialogueItem[];
  selectedDialogueId: string | null;
  onSelectDialogue: (id: string) => void;
  isDoubleSpread?: boolean;
  doubleSpreadPreviewLabel?: string;
  stitchSession: StitchSession | null;
  isCommittingStitch: boolean;
  onUpdateStitchSession: (updater: (prev: StitchSession) => StitchSession) => void;
  onCommitStitch: () => void;
  onReplaceStitchInstead: () => void;
  onCancelStitch: () => void;
}

export function SourceImagePanel({
  isFocused,
  onFocusPanel,
  sourceImageUrl,
  sourceFileName,
  rotation,
  onRotationChange,
  onImageLoad,
  onClearImage,
  onPasteButtonClick,
  onExtractText,
  isExtracting,
  extractError,
  onDismissError,
  dialogues,
  selectedDialogueId,
  onSelectDialogue,
  isDoubleSpread,
  doubleSpreadPreviewLabel,
  stitchSession,
  isCommittingStitch,
  onUpdateStitchSession,
  onCommitStitch,
  onReplaceStitchInstead,
  onCancelStitch,
}: SourceImagePanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [showOverlayBoxes, setShowOverlayBoxes] = useState(true);
  const [imgNatural, setImgNatural] = useState<{ w: number; h: number } | null>(null);

  // Refs for buttery-smooth pointer drag + wheel zoom without stale closures
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const activePointerIdRef = useRef<number | null>(null);
  const dragOriginRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
  const dragDistanceRef = useRef(0);

  const fitToFrame = (natW?: number, natH?: number, rot = rotation) => {
    const vp = viewportRef.current;
    const w = natW ?? imgNatural?.w;
    const h = natH ?? imgNatural?.h;
    if (!vp || !w || !h) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const normRot = ((rot % 360) + 360) % 360;
    const swapped = normRot === 90 || normRot === 270;
    const effW = swapped ? h : w;
    const effH = swapped ? w : h;

    const pad = 28;
    const availW = Math.max(100, vp.clientWidth - pad);
    const availH = Math.max(100, vp.clientHeight - pad);
    const nextZoom = Math.min(availW / effW, availH / effH, 1.5);
    setZoom(Math.max(0.15, Number(nextZoom.toFixed(3))));
    setPan({ x: 0, y: 0 });
  };

  const resetCenter = () => {
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    if (!sourceImageUrl) {
      setImgNatural(null);
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [sourceImageUrl]);

  useEffect(() => {
    if (imgNatural) {
      fitToFrame(imgNatural.w, imgNatural.h, rotation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rotation, imgNatural?.w, imgNatural?.h]);

  // Non-passive wheel listener for smooth zoom toward pointer cursor
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const onWheel = (e: WheelEvent) => {
      if (!sourceImageUrl) return;
      e.preventDefault();

      const rect = vp.getBoundingClientRect();
      const cursorX = e.clientX - rect.left - rect.width / 2;
      const cursorY = e.clientY - rect.top - rect.height / 2;

      const oldZoom = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      const nextZoom = Math.max(0.15, Math.min(5, Number((oldZoom * factor).toFixed(3))));
      const ratio = nextZoom / oldZoom;

      const oldPan = panRef.current;
      const nextPanX = cursorX - (cursorX - oldPan.x) * ratio;
      const nextPanY = cursorY - (cursorY - oldPan.y) * ratio;

      setZoom(nextZoom);
      setPan({ x: Math.round(nextPanX), y: Math.round(nextPanY) });
    };

    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [sourceImageUrl]);

  const handleFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      onImageLoad(dataUrl, file.name);
      onRotationChange(0);
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsFileDragOver(false);
    onFocusPanel();
    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    onFocusPanel();
    if (!sourceImageUrl || stitchSession) return;
    // Allow left-click (0), middle-click (1), or right-click (2) drag panning
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    e.preventDefault();

    activePointerIdRef.current = e.pointerId;
    dragDistanceRef.current = 0;
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
    setIsDraggingPan(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - dragOriginRef.current.clientX;
    const dy = e.clientY - dragOriginRef.current.clientY;
    dragDistanceRef.current = Math.max(dragDistanceRef.current, Math.hypot(dx, dy));

    setPan({
      x: Math.round(dragOriginRef.current.panX + dx),
      y: Math.round(dragOriginRef.current.panY + dy),
    });
  };

  const endPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    setIsDraggingPan(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const hasBoxes = dialogues.some((d) => Boolean(d.box));

  const normRot = ((rotation % 360) + 360) % 360;
  const swapped = normRot === 90 || normRot === 270;
  const stageW = imgNatural ? (swapped ? imgNatural.h : imgNatural.w) : 0;
  const stageH = imgNatural ? (swapped ? imgNatural.w : imgNatural.h) : 0;

  return (
    <section
      onMouseDown={onFocusPanel}
      className="w-full h-full flex flex-col bg-[#1E2025] lg:border-r border-[#2E323B] overflow-hidden relative min-w-0"
    >
      {/* Active paste target indicator */}
      <div
        className={`h-[2px] w-full shrink-0 transition-colors ${
          isFocused ? 'bg-[#F59E0B]' : 'bg-transparent'
        }`}
      />

      {/* Panel Title Bar + Fast Import Actions */}
      <div className="min-h-10 shrink-0 px-2.5 py-1.5 border-b border-[#2E323B] flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-[#F3F4F6] truncate">
            Khung 1 · Ảnh gốc
          </span>
          {isFocused && (
            <span className="text-[10px] text-[#FBBF24] whitespace-nowrap hidden 2xl:inline shrink-0">
              · Ctrl+V
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusPanel();
              onPasteButtonClick();
            }}
            title={
              sourceImageUrl
                ? 'Dán thêm mảnh ảnh thứ 2 để tự động ghép nối (Ctrl+V không ghi đè ảnh cũ)'
                : 'Dán ảnh từ Clipboard vào Khung 1 (Ctrl+V)'
            }
            className={`h-6 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sourceImageUrl
                ? 'bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border-[#F59E0B]/55 text-[#FBBF24]'
                : 'bg-[#252831] hover:bg-[#313643] border-[#343A47] text-[#E5E7EB]'
            }`}
          >
            {sourceImageUrl ? (
              <>
                <ClipboardPlus className="w-3 h-3 shrink-0" />
                <span className="hidden 2xl:inline">Dán Ghép Thêm</span>
                <span className="2xl:hidden">Dán Ghép</span>
              </>
            ) : (
              <>
                <ClipboardPaste className="w-3 h-3 text-[#3B82F6] shrink-0" />
                <span className="hidden xl:inline">Dán (Ctrl+V)</span>
                <span className="xl:hidden">Dán</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
            title={sourceImageUrl ? 'Thay ảnh gốc khác' : 'Chọn tệp ảnh gốc tiếng Việt'}
            className="h-6 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {sourceImageUrl ? (
              <>
                <RefreshCw className="w-3 h-3 text-[#9CA3AF] shrink-0" />
                <span>Thay</span>
              </>
            ) : (
              <>
                <Upload className="w-3 h-3 text-[#9CA3AF] shrink-0" />
                <span className="hidden xl:inline">Chọn Ảnh</span>
                <span className="xl:hidden">Chọn</span>
              </>
            )}
          </button>

          {sourceImageUrl && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClearImage();
              }}
              title="Xóa ảnh gốc khỏi trang này"
              className="h-6 px-1.5 rounded bg-[#EF4444]/15 hover:bg-[#EF4444] border border-[#EF4444]/40 text-[#FCA5A5] hover:text-white inline-flex items-center gap-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span className="hidden 2xl:inline">Xóa</span>
            </button>
          )}
        </div>
      </div>

      {/* Mini Image Toolbar */}
      <div className="h-9 shrink-0 px-2 bg-[#191B20] border-b border-[#2E323B] flex items-center justify-between gap-1 select-none overflow-x-auto">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!sourceImageUrl}
            onClick={() => setZoom((z) => Math.max(0.15, Number((z * 0.85).toFixed(3))))}
            title="Thu nhỏ (-)"
            className="w-6 h-7 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-9 text-center text-[10px] text-[#9CA3AF] font-mono-tabular">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={!sourceImageUrl}
            onClick={() => setZoom((z) => Math.min(5, Number((z * 1.18).toFixed(3))))}
            title="Phóng to (+)"
            className="w-6 h-7 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-[#2E323B] mx-0.5" />

          <button
            type="button"
            disabled={!sourceImageUrl}
            onClick={() => onRotationChange((rotation - 90 + 360) % 360)}
            title="Xoay trái 90°"
            className="w-6 h-7 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!sourceImageUrl}
            onClick={() => onRotationChange((rotation + 90) % 360)}
            title="Xoay phải 90°"
            className="w-6 h-7 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-[#2E323B] mx-0.5" />

          <button
            type="button"
            disabled={!sourceImageUrl}
            onClick={resetCenter}
            title="Đưa ảnh về chính giữa khung nhìn"
            className="px-1.5 h-7 rounded flex items-center gap-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
          >
            <Crosshair className="w-3 h-3 text-[#F59E0B]" />
            <span>Căn giữa</span>
          </button>

          <button
            type="button"
            disabled={!sourceImageUrl}
            onClick={() => fitToFrame()}
            title="Căn vừa khung (Fit)"
            className="px-1.5 h-7 rounded flex items-center gap-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-[#2A2E37] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>

        <div className="flex items-center gap-1 min-w-0 shrink-0">
          {sourceFileName && (
            <span className="text-[10px] text-[#6B7280] truncate max-w-[70px]" title={sourceFileName}>
              {sourceFileName}
            </span>
          )}
          {hasBoxes && (
            <button
              type="button"
              onClick={() => setShowOverlayBoxes((v) => !v)}
              title={showOverlayBoxes ? 'Ẩn khung vị trí AI' : 'Hiện khung vị trí AI'}
              className={`w-6 h-7 rounded flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                showOverlayBoxes
                  ? 'text-[#F59E0B] bg-[#F59E0B]/15'
                  : 'text-[#9CA3AF] hover:bg-[#2A2E37]'
              }`}
            >
              {showOverlayBoxes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Interactive Pan/Zoom Workspace */}
      <div
        ref={viewportRef}
        onDragOver={(e) => {
          e.preventDefault();
          setIsFileDragOver(true);
        }}
        onDragLeave={() => setIsFileDragOver(false)}
        onDrop={handleDrop}
        onContextMenu={(e) => {
          if (sourceImageUrl) e.preventDefault();
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointerDrag}
        onPointerCancel={endPointerDrag}
        className={`flex-1 relative overflow-hidden studio-checkerboard flex items-center justify-center touch-none select-none ${
          sourceImageUrl ? (isDraggingPan ? 'cursor-grabbing' : 'cursor-grab') : ''
        } ${isFileDragOver ? 'ring-2 ring-inset ring-[#3B82F6]' : ''}`}
      >
        {!sourceImageUrl ? (
          <div className="mx-5 max-w-xs w-full p-6 rounded-lg border border-dashed border-[#383E4A] hover:border-[#3B82F6] bg-[#16181D]/92 transition-colors flex flex-col items-center text-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#232730] border border-[#2E323B] flex items-center justify-center text-[#9CA3AF]">
              <Upload className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#F3F4F6]">
                Nhập ảnh bản scan / chụp tiếng Việt
              </p>
              <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                Kéo thả ảnh, nhấn <strong className="text-[#E5E7EB]">Ctrl + V</strong> để dán trực tiếp, hoặc chọn tệp từ máy.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[11px] font-semibold text-white transition-colors cursor-pointer"
              >
                + Chọn Ảnh
              </button>
              <button
                type="button"
                onClick={onPasteButtonClick}
                className="px-3 py-1.5 rounded-md bg-[#262B35] hover:bg-[#323846] border border-[#383F4E] text-[11px] font-medium text-[#E5E7EB] transition-colors cursor-pointer"
              >
                Dán (Ctrl+V)
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
              width: stageW || undefined,
              height: stageH || undefined,
            }}
            className="relative flex items-center justify-center shrink-0 will-change-transform"
          >
            <img
              src={sourceImageUrl}
              alt="Trang truyện nguồn tiếng Việt"
              draggable={false}
              onLoad={(e) => {
                const target = e.currentTarget;
                setImgNatural({ w: target.naturalWidth, h: target.naturalHeight });
              }}
              style={{
                transform: `rotate(${rotation}deg)`,
                width: imgNatural ? imgNatural.w : 'auto',
                height: imgNatural ? imgNatural.h : 'auto',
                maxWidth: 'none',
              }}
              className="select-none pointer-events-none block shadow-2xl"
            />

            {/* Synced AI Bounding Box Overlays (clicks select; dragging still pans smoothly) */}
            {showOverlayBoxes && stageW > 0 && stageH > 0 && (
              <div className="absolute inset-0 pointer-events-none">
                {dialogues.map((item, idx) => {
                  if (!item.box) return null;
                  const [ymin, xmin, ymax, xmax] = item.box;
                  const isSelected = item.id === selectedDialogueId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragDistanceRef.current < 5) {
                          onSelectDialogue(item.id);
                        }
                      }}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        width: `${Math.max(2, (xmax - xmin) / 10)}%`,
                        height: `${Math.max(2, (ymax - ymin) / 10)}%`,
                      }}
                      className={`absolute pointer-events-auto rounded-sm transition-colors ${
                        isDraggingPan ? 'cursor-grabbing' : 'cursor-grab'
                      } ${
                        isSelected
                          ? 'border-2 border-[#F59E0B] bg-[#F59E0B]/20 z-20'
                          : 'border border-[#3B82F6]/80 bg-[#3B82F6]/10 hover:bg-[#3B82F6]/20 z-10'
                      }`}
                    >
                      <span
                        style={{
                          transform: `scale(${Math.min(2.2, Math.max(0.75, 1 / zoom))})`,
                          transformOrigin: 'top left',
                        }}
                        className={`absolute -top-2.5 -left-2.5 w-5 h-5 rounded-full text-[10px] font-bold font-mono-tabular flex items-center justify-center shadow ${
                          isSelected
                            ? 'bg-[#F59E0B] text-[#111317]'
                            : 'bg-[#3B82F6] text-white'
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Compact pan hint at bottom */}
        {sourceImageUrl && !stitchSession && (
          <div className="absolute bottom-2 left-2.5 pointer-events-none text-[10px] text-[#9CA3AF]">
            <span className="bg-[#121316]/85 border border-[#2E323B] rounded px-2 py-0.5">
              Giữ chuột trái để kéo ảnh · Ctrl+V để dán ghép thêm mảnh thứ 2
            </span>
          </div>
        )}

        {isFileDragOver && !stitchSession && (
          <div className="absolute inset-0 bg-[#3B82F6]/12 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <div className="px-4 py-2 rounded-md bg-[#1E2025] border border-[#3B82F6] text-xs font-semibold text-[#F3F4F6]">
              Thả ảnh nguồn tiếng Việt vào Khung 1
            </div>
          </div>
        )}

        {/* Interactive Multi-Paste Stitch Composer Overlay */}
        {stitchSession && (
          <ImageStitchOverlay
            panelLabel="Khung 1"
            session={stitchSession}
            isFocused={isFocused}
            isCommitting={isCommittingStitch}
            doubleSpreadPreviewLabel={doubleSpreadPreviewLabel}
            alreadyDoubleSpread={isDoubleSpread}
            onUpdateSession={onUpdateStitchSession}
            onCommit={onCommitStitch}
            onReplaceInstead={onReplaceStitchInstead}
            onCancel={onCancelStitch}
          />
        )}
      </div>

      {/* Error banner + Primary Gemini AI Action */}
      <div className="shrink-0 p-2.5 bg-[#1E2025] border-t border-[#2E323B] space-y-2">
        {extractError && (
          <div className="p-2 rounded-md bg-[#7F1D1D]/30 border border-[#EF4444]/60 flex items-start gap-2 text-[11px] text-[#FCA5A5]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#F87171] mt-0.5" />
            <p className="flex-1 leading-relaxed">{extractError}</p>
            <button
              type="button"
              onClick={onDismissError}
              className="text-[#FCA5A5] hover:text-white cursor-pointer"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onExtractText}
          disabled={!sourceImageUrl || isExtracting || Boolean(stitchSession)}
          className={`w-full h-9 px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
            !sourceImageUrl || Boolean(stitchSession)
              ? 'bg-[#262932] text-[#6B7280] border border-[#2E323B] cursor-not-allowed'
              : isExtracting
                ? 'bg-[#2563EB] text-white/90 cursor-wait'
                : 'bg-[#3B82F6] hover:bg-[#2563EB] text-white cursor-pointer'
          }`}
        >
          {isExtracting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>
                {isDoubleSpread || (stageW > 0 && stageH > 0 && stageW / stageH >= 1.25)
                  ? 'Đang quét AI chia đôi trang...'
                  : 'Đang quét chữ bằng Gemini AI...'}
              </span>
            </>
          ) : (
            <>
              <ScanText className="w-3.5 h-3.5" />
              <span>
                {isDoubleSpread || (stageW > 0 && stageH > 0 && stageW / stageH >= 1.25)
                  ? 'Quét AI Chia Đôi Trang (Gemini)'
                  : 'Quét & Bóc Tách Chữ Bằng Gemini AI'}
              </span>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
