import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eraser,
  Lasso,
  Loader2,
  MessageCircle,
  MousePointer2,
  Paintbrush,
  Pipette,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { SpeechBubbleVariant } from '../types';
import { type BubbleStyleState, SPEECH_BUBBLE_PRESETS } from '../utils/speechBubbles';

export type CanvasToolMode =
  | 'select'
  | 'erase-brush'
  | 'eyedropper'
  | 'inpaint-brush'
  | 'inpaint-lasso';

interface CanvasImageToolsBarProps {
  hasImage: boolean;
  toolMode: CanvasToolMode;
  onChangeToolMode: (mode: CanvasToolMode) => void;
  onAddSpeechBubble: (variant: SpeechBubbleVariant) => void;
  // Brush eraser controls
  eraseBrushSize: number;
  onChangeEraseBrushSize: (size: number) => void;
  eraseBrushColor: string;
  onChangeEraseBrushColor: (color: string) => void;
  // Inpaint controls
  inpaintBrushSize: number;
  onChangeInpaintBrushSize: (size: number) => void;
  hasInpaintMask: boolean;
  isInpainting: boolean;
  inpaintError: string | null;
  onDismissInpaintError: () => void;
  onRunInpaint: () => void;
  onClearInpaintMask: () => void;
  // Image edit undo
  imageUndoCount: number;
  onUndoImageEdit: () => void;
  // Selected speech bubble inspector
  selectedBubbleStyle: BubbleStyleState | null;
  onChangeBubbleStyle: (patch: Partial<BubbleStyleState>) => void;
  onDeleteSelectedBubble: () => void;
}

const ERASE_SWATCHES = [
  { label: 'Trắng tinh', value: '#FFFFFF' },
  { label: 'Trắng kem', value: '#FFFDF5' },
  { label: 'Xám nhạt', value: '#F3F4F6' },
  { label: 'Đen', value: '#111111' },
];

const BUBBLE_FILL_SWATCHES = [
  { label: 'Trắng', value: '#FFFFFF' },
  { label: 'Vàng nhạt', value: '#FEF9C3' },
  { label: 'Xanh nhạt', value: '#E0F2FE' },
  { label: 'Đen', value: '#111827' },
];

function BubblePresetIcon({ variant }: { variant: SpeechBubbleVariant }) {
  if (variant === 'oval') {
    return (
      <svg viewBox="0 0 28 24" className="w-6 h-5 shrink-0" fill="none">
        <path
          d="M14 2.5C7.6 2.5 2.5 6.4 2.5 11.2c0 2.7 1.6 5.1 4.2 6.7l-1.9 3.6 5.1-2.1c1.3.3 2.7.5 4.1.5 6.4 0 11.5-3.9 11.5-8.7S20.4 2.5 14 2.5Z"
          fill="#FFFFFF"
          stroke="#111827"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (variant === 'shout') {
    return (
      <svg viewBox="0 0 28 24" className="w-6 h-5 shrink-0" fill="none">
        <path
          d="M14 1.8l2.7 3.6 4.7-1.6-.6 4.4 4.7 1.8-3.6 3 2.7 4-4.7-.4-.3 4.3-4.2-2.6-4.5 3.7.7-4.7-5.1-.5 3.1-3.3-3.1-3.8 4.9-.5.3-4.6 4.4 2.3L14 1.8Z"
          fill="#FEF9C3"
          stroke="#111827"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (variant === 'thought') {
    return (
      <svg viewBox="0 0 28 24" className="w-6 h-5 shrink-0" fill="none">
        <path
          d="M8.5 16.5c-2.6 0-4.7-1.6-4.7-3.7 0-1.6 1.2-2.9 2.9-3.4.2-2.4 2.5-4.3 5.4-4.3 1.7 0 3.2.7 4.2 1.8.8-.4 1.8-.6 2.8-.6 2.8 0 5.1 1.9 5.1 4.2 0 .5-.1 1-.3 1.4 1.3.7 2.1 1.8 2.1 3.1 0 2-1.9 3.6-4.3 3.6H8.5Z"
          fill="#FFFFFF"
          stroke="#111827"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="8.5" cy="19.5" r="1.7" fill="#FFFFFF" stroke="#111827" strokeWidth="1.3" />
        <circle cx="5.2" cy="21.8" r="1.1" fill="#FFFFFF" stroke="#111827" strokeWidth="1.2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 24" className="w-6 h-5 shrink-0" fill="none">
      <rect
        x="3"
        y="4.5"
        width="22"
        height="15"
        rx="1"
        fill="#FFFFFF"
        stroke="#111827"
        strokeWidth="1.8"
      />
      <line x1="7" y1="9.5" x2="21" y2="9.5" stroke="#6B7280" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="7" y1="14" x2="17" y2="14" stroke="#6B7280" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function CanvasImageToolsBar({
  hasImage,
  toolMode,
  onChangeToolMode,
  onAddSpeechBubble,
  eraseBrushSize,
  onChangeEraseBrushSize,
  eraseBrushColor,
  onChangeEraseBrushColor,
  inpaintBrushSize,
  onChangeInpaintBrushSize,
  hasInpaintMask,
  isInpainting,
  inpaintError,
  onDismissInpaintError,
  onRunInpaint,
  onClearInpaintMask,
  imageUndoCount,
  onUndoImageEdit,
  selectedBubbleStyle,
  onChangeBubbleStyle,
  onDeleteSelectedBubble,
}: CanvasImageToolsBarProps) {
  const [showBubbleMenu, setShowBubbleMenu] = useState(false);
  const bubbleMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showBubbleMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (bubbleMenuRef.current && !bubbleMenuRef.current.contains(e.target as Node)) {
        setShowBubbleMenu(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [showBubbleMenu]);

  const isEraseActive = toolMode === 'erase-brush' || toolMode === 'eyedropper';
  const isInpaintActive = toolMode === 'inpaint-brush' || toolMode === 'inpaint-lasso';

  return (
    <div className="shrink-0 bg-[#181A1F] border-b border-[#2E323B] select-none relative z-20">
      {/* Main Interactive Tools Row */}
      <div className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Select / Layer Mode */}
          <button
            type="button"
            onClick={() => onChangeToolMode('select')}
            title="Chế độ Chọn & Di chuyển khung chữ / bong bóng thoại (Nháy đúp để sửa chữ trực tiếp)"
            className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap cursor-pointer ${
              toolMode === 'select'
                ? 'bg-[#2E3440] text-[#F9FAFB] border-[#4B5563]'
                : 'bg-[#14161A] text-[#9CA3AF] border-[#2B2F38] hover:text-[#E5E7EB] hover:bg-[#22252E]'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Chọn lớp</span>
          </button>

          {/* + Thêm bong bóng thoại dropdown */}
          <div className="relative" ref={bubbleMenuRef}>
            <button
              type="button"
              onClick={() => setShowBubbleMenu((v) => !v)}
              title="Thêm bong bóng thoại vector mới kèm đuôi kéo chỉnh hướng"
              className={`h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer ${
                showBubbleMenu
                  ? 'bg-[#0EA5E9] text-[#082F49] border-[#38BDF8]'
                  : 'bg-[#0EA5E9]/15 hover:bg-[#0EA5E9]/25 text-[#7DD3FC] border-[#0EA5E9]/50'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>+ Thêm bong bóng thoại</span>
              <ChevronDown className="w-3 h-3 shrink-0 opacity-80" />
            </button>

            {showBubbleMenu && (
              <div className="absolute left-0 top-8 w-72 rounded-lg bg-[#1E2128] border border-[#383E4C] shadow-2xl p-1.5 z-50 space-y-1">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF] border-b border-[#2B303B]">
                  Chọn kiểu bong bóng thoại
                </div>
                {SPEECH_BUBBLE_PRESETS.map((preset) => (
                  <button
                    key={preset.variant}
                    type="button"
                    onClick={() => {
                      setShowBubbleMenu(false);
                      onAddSpeechBubble(preset.variant);
                    }}
                    className="w-full px-2 py-1.5 rounded-md hover:bg-[#2A2F3B] text-left flex items-center gap-2.5 transition-colors cursor-pointer group"
                  >
                    <BubblePresetIcon variant={preset.variant} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#F3F4F6] group-hover:text-[#7DD3FC] truncate">
                        {preset.label}
                      </div>
                      <div className="text-[10px] text-[#9CA3AF] truncate">
                        {preset.description}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="w-px h-4 bg-[#2E323B] hidden sm:block" />

          {/* Tool 1: Cọ xóa chữ (Tô trắng / Hút màu nền) */}
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => onChangeToolMode(isEraseActive ? 'select' : 'erase-brush')}
            title="Cọ xóa chữ cũ bên trong bong bóng (Tô trắng hoặc Hút màu nền trực tiếp trên ảnh gốc)"
            className={`h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none cursor-pointer ${
              isEraseActive
                ? 'bg-[#F59E0B] text-[#111317] border-[#FBBF24]'
                : 'bg-[#252831] hover:bg-[#313643] text-[#E5E7EB] border-[#343A47]'
            }`}
          >
            <Eraser className="w-3.5 h-3.5 shrink-0" />
            <span>Cọ xóa chữ</span>
          </button>

          {/* Tool 2: Khoanh vùng xóa bong bóng (Inpaint) */}
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => onChangeToolMode(isInpaintActive ? 'select' : 'inpaint-brush')}
            title="Khoanh vùng hoặc tô chọn bong bóng thoại dính sẵn trong ảnh để xóa nền / Inpaint"
            className={`h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none cursor-pointer ${
              isInpaintActive
                ? 'bg-[#EC4899] text-white border-[#F472B6]'
                : 'bg-[#252831] hover:bg-[#313643] text-[#E5E7EB] border-[#343A47]'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Xóa bong bóng (Inpaint)</span>
            <span className="xl:hidden">Inpaint</span>
          </button>
        </div>

        {/* Right: Image Edit Undo */}
        <div className="flex items-center gap-1.5">
          {imageUndoCount > 0 && (
            <button
              type="button"
              onClick={onUndoImageEdit}
              title={`Hoàn tác bước sửa ảnh gốc (${imageUndoCount} bước đã lưu)`}
              className="h-7 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-[11px] font-medium text-[#FDE68A] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Hoàn tác ảnh ({imageUndoCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Contextual Sub-Bar A: Cọ xóa chữ (Tô trắng / Hút màu nền) */}
      {isEraseActive && hasImage && (
        <div className="px-2.5 py-1.5 bg-[#1C1914] border-t border-[#F59E0B]/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#FBBF24] inline-flex items-center gap-1">
              <Paintbrush className="w-3.5 h-3.5" />
              {toolMode === 'eyedropper' ? 'Bấm vào ảnh để hút màu nền:' : 'Cọ xóa chữ:'}
            </span>

            {/* Brush size */}
            <label className="flex items-center gap-1.5 px-2 h-6 rounded bg-[#14161A] border border-[#343A47]">
              <span className="text-[10px] text-[#9CA3AF]">Cỡ cọ</span>
              <input
                type="range"
                min={4}
                max={90}
                value={eraseBrushSize}
                onChange={(e) => onChangeEraseBrushSize(Number(e.target.value))}
                className="w-16 accent-[#F59E0B] cursor-pointer"
              />
              <span className="text-[10px] font-mono-tabular text-[#F3F4F6] w-6 text-right">
                {eraseBrushSize}
              </span>
            </label>

            {/* Color picker + quick swatches */}
            <div className="flex items-center gap-1">
              <label
                title="Chọn màu cọ tô đè"
                className="w-6 h-6 rounded bg-[#14161A] border border-[#343A47] p-0.5 flex items-center justify-center cursor-pointer"
              >
                <input
                  type="color"
                  value={eraseBrushColor}
                  onChange={(e) => {
                    onChangeEraseBrushColor(e.target.value);
                    if (toolMode === 'eyedropper') onChangeToolMode('erase-brush');
                  }}
                  className="w-full h-full bg-transparent border-0 cursor-pointer p-0"
                />
              </label>

              {ERASE_SWATCHES.map((sw) => (
                <button
                  key={sw.value}
                  type="button"
                  onClick={() => {
                    onChangeEraseBrushColor(sw.value);
                    onChangeToolMode('erase-brush');
                  }}
                  title={sw.label}
                  style={{ backgroundColor: sw.value }}
                  className={`w-4 h-4 rounded-sm border cursor-pointer transition-transform ${
                    eraseBrushColor.toLowerCase() === sw.value.toLowerCase()
                      ? 'border-[#F59E0B] scale-110 ring-1 ring-[#F59E0B]'
                      : 'border-[#4B5563] hover:scale-110'
                  }`}
                />
              ))}
            </div>

            {/* Eyedropper button */}
            <button
              type="button"
              onClick={() =>
                onChangeToolMode(toolMode === 'eyedropper' ? 'erase-brush' : 'eyedropper')
              }
              title="Hút màu trực tiếp từ ảnh nền để tô che chữ trùng màu bong bóng"
              className={`h-6 px-2 rounded text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors cursor-pointer ${
                toolMode === 'eyedropper'
                  ? 'bg-[#38BDF8] text-[#082F49] border-[#7DD3FC]'
                  : 'bg-[#252831] hover:bg-[#313643] text-[#E5E7EB] border-[#383E4C]'
              }`}
            >
              <Pipette className="w-3 h-3 shrink-0" />
              <span>{toolMode === 'eyedropper' ? 'Đang hút màu...' : 'Hút màu nền'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChangeToolMode('select')}
            className="h-6 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#383E4C] text-[#E5E7EB] inline-flex items-center gap-1 font-medium cursor-pointer"
          >
            <Check className="w-3 h-3 text-[#34D399]" />
            <span>Xong</span>
          </button>
        </div>
      )}

      {/* Contextual Sub-Bar B: Khoanh vùng xóa bong bóng (Inpaint) */}
      {isInpaintActive && hasImage && (
        <div className="px-2.5 py-1.5 bg-[#221520] border-t border-[#EC4899]/35 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center rounded bg-[#14161A] border border-[#383E4C] p-0.5">
              <button
                type="button"
                onClick={() => onChangeToolMode('inpaint-brush')}
                className={`h-5 px-2 rounded text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  toolMode === 'inpaint-brush'
                    ? 'bg-[#EC4899] text-white'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Paintbrush className="w-3 h-3" />
                <span>Cọ tô mặt nạ</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeToolMode('inpaint-lasso')}
                className={`h-5 px-2 rounded text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  toolMode === 'inpaint-lasso'
                    ? 'bg-[#EC4899] text-white'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Lasso className="w-3 h-3" />
                <span>Khoanh vùng</span>
              </button>
            </div>

            {toolMode === 'inpaint-brush' && (
              <label className="flex items-center gap-1.5 px-2 h-6 rounded bg-[#14161A] border border-[#343A47]">
                <span className="text-[10px] text-[#9CA3AF]">Cỡ cọ</span>
                <input
                  type="range"
                  min={12}
                  max={110}
                  value={inpaintBrushSize}
                  onChange={(e) => onChangeInpaintBrushSize(Number(e.target.value))}
                  className="w-16 accent-[#EC4899] cursor-pointer"
                />
                <span className="text-[10px] font-mono-tabular text-[#F3F4F6] w-6 text-right">
                  {inpaintBrushSize}
                </span>
              </label>
            )}

            <button
              type="button"
              disabled={!hasInpaintMask || isInpainting}
              onClick={onRunInpaint}
              className={`h-6 px-2.5 rounded text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors ${
                hasInpaintMask && !isInpainting
                  ? 'bg-[#EC4899] hover:bg-[#DB2777] text-white shadow cursor-pointer'
                  : 'bg-[#31212E] text-[#9CA3AF] border border-[#4B3147] cursor-not-allowed'
              }`}
            >
              {isInpainting ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{isInpainting ? 'Đang xóa & phục hồi nền...' : 'Xóa bong bóng ngay'}</span>
            </button>

            {hasInpaintMask && !isInpainting && (
              <button
                type="button"
                onClick={onClearInpaintMask}
                className="h-6 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#383E4C] text-[#D1D5DB] text-[10px] font-medium cursor-pointer"
              >
                Xóa vùng chọn
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onChangeToolMode('select')}
            className="h-6 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#383E4C] text-[#E5E7EB] inline-flex items-center gap-1 font-medium cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Đóng</span>
          </button>
        </div>
      )}

      {/* Contextual Sub-Bar C: Selected Speech Bubble Style Inspector */}
      {toolMode === 'select' && selectedBubbleStyle && (
        <div className="px-2.5 py-1.5 bg-[#121D27] border-t border-[#0EA5E9]/35 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#7DD3FC] font-semibold">Bong bóng:</span>

            {/* Variant switcher */}
            <div className="flex items-center rounded bg-[#14161A] border border-[#2E3645] p-0.5">
              {SPEECH_BUBBLE_PRESETS.map((p) => (
                <button
                  key={p.variant}
                  type="button"
                  onClick={() => onChangeBubbleStyle({ bubbleVariant: p.variant })}
                  className={`h-5 px-1.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                    selectedBubbleStyle.bubbleVariant === p.variant
                      ? 'bg-[#0EA5E9] text-[#082F49] font-bold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {p.variant === 'oval'
                    ? 'Oval'
                    : p.variant === 'shout'
                      ? 'Hét'
                      : p.variant === 'thought'
                        ? 'Suy nghĩ'
                        : 'Vuông'}
                </button>
              ))}
            </div>

            {/* Bubble Fill color */}
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-[#9CA3AF]">Nền</span>
              <label
                title="Màu nền bong bóng"
                className="w-5 h-5 rounded bg-[#14161A] border border-[#383E4C] p-0.5 flex items-center justify-center cursor-pointer"
              >
                <input
                  type="color"
                  value={
                    selectedBubbleStyle.bubbleFill.startsWith('#')
                      ? selectedBubbleStyle.bubbleFill
                      : '#FFFFFF'
                  }
                  onChange={(e) => onChangeBubbleStyle({ bubbleFill: e.target.value })}
                  className="w-full h-full bg-transparent border-0 cursor-pointer p-0"
                />
              </label>
              {BUBBLE_FILL_SWATCHES.map((sw) => (
                <button
                  key={sw.value}
                  type="button"
                  title={sw.label}
                  onClick={() => onChangeBubbleStyle({ bubbleFill: sw.value })}
                  style={{ backgroundColor: sw.value }}
                  className={`w-3.5 h-3.5 rounded-sm border cursor-pointer ${
                    selectedBubbleStyle.bubbleFill.toLowerCase() === sw.value.toLowerCase()
                      ? 'border-[#38BDF8] ring-1 ring-[#38BDF8]'
                      : 'border-[#4B5563]'
                  }`}
                />
              ))}
            </div>

            {/* Bubble Stroke color + width */}
            <div className="flex items-center gap-1 px-1.5 h-6 rounded bg-[#14161A] border border-[#2E3645]">
              <span className="text-[10px] text-[#9CA3AF]">Viền</span>
              <input
                type="color"
                value={selectedBubbleStyle.bubbleStroke}
                onChange={(e) => onChangeBubbleStyle({ bubbleStroke: e.target.value })}
                title="Màu viền bong bóng"
                className="w-4 h-4 bg-transparent border-0 cursor-pointer p-0"
              />
              <input
                type="range"
                min={0}
                max={8}
                step={0.5}
                value={selectedBubbleStyle.bubbleStrokeWidth}
                onChange={(e) =>
                  onChangeBubbleStyle({ bubbleStrokeWidth: Number(e.target.value) })
                }
                title={`Độ dày viền: ${selectedBubbleStyle.bubbleStrokeWidth}px`}
                className="w-12 accent-[#38BDF8] cursor-pointer"
              />
              <span className="text-[10px] font-mono-tabular text-[#D1D5DB] w-5 text-right">
                {selectedBubbleStyle.bubbleStrokeWidth}
              </span>
            </div>

            {/* Tail toggle */}
            <button
              type="button"
              onClick={() =>
                onChangeBubbleStyle({ tailEnabled: !selectedBubbleStyle.tailEnabled })
              }
              className={`h-6 px-2 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                selectedBubbleStyle.tailEnabled
                  ? 'bg-[#F59E0B]/20 text-[#FBBF24] border-[#F59E0B]/60'
                  : 'bg-[#14161A] text-[#9CA3AF] border-[#2E3645] hover:text-white'
              }`}
            >
              {selectedBubbleStyle.tailEnabled ? 'Đuôi: Bật' : 'Đuôi: Tắt'}
            </button>

            <span className="text-[10px] text-[#94A3B8] hidden 2xl:inline">
              {selectedBubbleStyle.tailEnabled
                ? '· Kéo chấm cam để chỉnh hướng đuôi · Nháy đúp để sửa chữ'
                : '· Nháy đúp để sửa chữ bên trong'}
            </span>
          </div>

          <button
            type="button"
            onClick={onDeleteSelectedBubble}
            title="Xóa bong bóng đang chọn (Delete)"
            className="h-6 px-2 rounded bg-[#EF4444]/15 hover:bg-[#EF4444] border border-[#EF4444]/40 text-[#FCA5A5] hover:text-white inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>Xóa</span>
          </button>
        </div>
      )}

      {inpaintError && (
        <div className="px-2.5 py-1.5 bg-[#7F1D1D]/35 border-t border-[#EF4444]/50 flex items-center justify-between text-[11px] text-[#FCA5A5]">
          <span>{inpaintError}</span>
          <button
            type="button"
            onClick={onDismissInpaintError}
            className="text-[#FCA5A5] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
