import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { WatermarkConfig } from '../types';
import { getActiveWatermarkSrc, processWatermarkLogo } from '../utils/watermark';

interface WatermarkModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: WatermarkConfig;
  onChangeConfig: (next: WatermarkConfig) => void;
}

export function WatermarkModal({
  isOpen,
  onClose,
  config,
  onChangeConfig,
}: WatermarkModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reprocessLogo = async (
    rawUrl: string,
    removeBg: boolean,
    tolerance: number,
    baseConfig: WatermarkConfig
  ) => {
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const processed = await processWatermarkLogo(rawUrl, removeBg, tolerance);
      onChangeConfig({
        ...baseConfig,
        rawDataUrl: rawUrl,
        processedDataUrl: processed,
        removeBackground: removeBg,
        bgTolerance: tolerance,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xử lý nền ảnh Logo.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result);
      const nextBase: WatermarkConfig = {
        ...config,
        rawDataUrl: rawUrl,
        fileName: file.name,
      };
      void reprocessLogo(rawUrl, config.removeBackground, config.bgTolerance, nextBase);
    };
    reader.readAsDataURL(file);
  };

  // Support Ctrl+V pasting a logo directly when modal is open
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, config]);

  if (!isOpen) return null;

  const activeLogoSrc = getActiveWatermarkSrc(config);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl rounded-lg bg-[#1E2025] border border-[#2E323B] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="h-12 px-4 border-b border-[#2E323B] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#F59E0B]" />
            <h2 className="text-sm font-semibold text-[#F3F4F6]">
              Cài Đặt Logo Watermark (Dùng chung cho toàn bộ truyện)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-[#2A2E37] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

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

        {/* Body */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left Column: Live Previews */}
          <div className="md:col-span-6 space-y-3">
            {/* Processed Logo Transparent Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#D1D5DB]">Xem trước Logo sau khi tách nền</span>
                {config.fileName && (
                  <span className="text-[11px] text-[#9CA3AF] truncate max-w-[160px]">
                    {config.fileName}
                  </span>
                )}
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                className="h-44 rounded-md studio-checkerboard border border-[#2E323B] flex items-center justify-center p-4 relative overflow-hidden"
              >
                {isProcessing ? (
                  <div className="flex items-center gap-2 text-xs text-[#F59E0B]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tách nền trắng & ô vuông caro...</span>
                  </div>
                ) : activeLogoSrc ? (
                  <img
                    src={activeLogoSrc}
                    alt="Xem trước logo đã xử lý"
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-col items-center gap-2 text-center cursor-pointer group"
                  >
                    <div className="w-10 h-10 rounded-lg bg-[#232730] border border-[#343A47] group-hover:border-[#F59E0B] flex items-center justify-center text-[#9CA3AF] group-hover:text-[#F59E0B] transition-colors">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div className="text-xs font-medium text-[#E5E7EB]">
                      Tải file Logo (PNG/JPG) hoặc dán Ctrl+V
                    </div>
                    <div className="text-[11px] text-[#9CA3AF]">
                      Hỗ trợ tự động xóa nền trắng & nền caro giả
                    </div>
                  </button>
                )}
              </div>
            </div>

            {/* Simulated Comic Page Placement Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#D1D5DB]">Mô phỏng tỷ lệ & độ mờ trên trang truyện</span>
                <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                  Rộng {config.scalePercent}% · Mờ {config.opacityPercent}%
                </span>
              </div>
              <div className="h-44 rounded-md bg-[#121418] border border-[#2E323B] p-3 flex items-center justify-center">
                <div className="relative h-full aspect-[3/4] rounded-sm bg-gradient-to-br from-[#2E3440] via-[#1F242D] to-[#282D37] border border-[#3E4554] overflow-hidden shadow-lg">
                  {/* Mock comic panel frames for clear spatial scale reference */}
                  <div className="absolute inset-2 grid grid-rows-3 gap-1.5 opacity-45 pointer-events-none">
                    <div className="border border-[#6B7280]/50 bg-[#3B4252]/40 rounded-[1px]" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="border border-[#6B7280]/50 bg-[#434C5E]/40 rounded-[1px]" />
                      <div className="border border-[#6B7280]/50 bg-[#3B4252]/40 rounded-[1px]" />
                    </div>
                    <div className="border border-[#6B7280]/50 bg-[#4C566A]/40 rounded-[1px]" />
                  </div>

                  {activeLogoSrc ? (
                    <img
                      src={activeLogoSrc}
                      alt="Mô phỏng đóng dấu"
                      style={{
                        width: `${config.scalePercent}%`,
                        opacity: config.opacityPercent / 100,
                        left: `${config.posXPercent}%`,
                        top: `${config.posYPercent}%`,
                        transform: 'translate(-50%, -50%)',
                      }}
                      className="absolute pointer-events-none select-none object-contain"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-[10px] text-[#9CA3AF]">
                      Chưa có Logo
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Configuration Controls */}
          <div className="md:col-span-6 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              {/* Upload / Remove Logo Row */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 h-9 px-3 rounded-md bg-[#F59E0B] hover:bg-[#D97706] text-[#111317] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{config.rawDataUrl ? 'Đổi File Logo Khác' : 'Tải Lên File Logo (PNG/JPG)'}</span>
                </button>

                {config.rawDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        ...config,
                        rawDataUrl: null,
                        processedDataUrl: null,
                        fileName: '',
                      })
                    }
                    title="Xóa Logo hiện tại"
                    className="h-9 px-3 rounded-md bg-[#EF4444]/15 hover:bg-[#EF4444] text-[#FCA5A5] hover:text-white border border-[#EF4444]/50 text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa</span>
                  </button>
                )}
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded bg-[#7F1D1D]/30 border border-[#EF4444]/60 text-xs text-[#FCA5A5]">
                  {errorMsg}
                </div>
              )}

              {/* Smart Background Removal Card */}
              <div className="p-3 rounded-md bg-[#16181D] border border-[#2E323B] space-y-3">
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F4F6]">
                      <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
                      <span>Tự động xóa nền trắng / nền ô vuông caro</span>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                      Biến toàn bộ nền trắng và ô vuông xám giả PNG thành trong suốt 100%, giữ sắc nét phần chữ & biểu tượng màu.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.removeBackground}
                    onChange={(e) => {
                      const nextRemove = e.target.checked;
                      if (config.rawDataUrl) {
                        void reprocessLogo(
                          config.rawDataUrl,
                          nextRemove,
                          config.bgTolerance,
                          config
                        );
                      } else {
                        onChangeConfig({ ...config, removeBackground: nextRemove });
                      }
                    }}
                    className="mt-1 w-4 h-4 accent-[#F59E0B] cursor-pointer shrink-0"
                  />
                </label>

                {config.removeBackground && (
                  <div className="space-y-1 pt-2 border-t border-[#262A33]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Ngưỡng tách nền (độ mạnh)</span>
                      <span className="font-mono-tabular text-[#E5E7EB]">{config.bgTolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={72}
                      step={2}
                      value={config.bgTolerance}
                      onChange={(e) => {
                        const tol = Number(e.target.value);
                        if (config.rawDataUrl) {
                          void reprocessLogo(config.rawDataUrl, true, tol, config);
                        } else {
                          onChangeConfig({ ...config, bgTolerance: tol });
                        }
                      }}
                      className="w-full accent-[#F59E0B] cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Scale & Opacity Sliders */}
              <div className="p-3 rounded-md bg-[#16181D] border border-[#2E323B] space-y-3.5">
                {/* Width Scale: 15% - 60%, default 35% */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#D1D5DB]">
                      Kích thước thu nhỏ theo chiều rộng trang
                    </span>
                    <span className="font-mono-tabular text-[#F59E0B] font-semibold">
                      {config.scalePercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={60}
                    step={1}
                    value={config.scalePercent}
                    onChange={(e) =>
                      onChangeConfig({ ...config, scalePercent: Number(e.target.value) })
                    }
                    className="w-full accent-[#F59E0B] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono-tabular text-[#6B7280]">
                    <span>15% (Nhỏ)</span>
                    <span>35% (Chuẩn)</span>
                    <span>60% (Lớn)</span>
                  </div>
                </div>

                {/* Opacity: 10% - 100%, default 35% */}
                <div className="space-y-1.5 pt-2 border-t border-[#262A33]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#D1D5DB]">
                      Độ mờ thẩm mỹ (Watermark Opacity)
                    </span>
                    <span className="font-mono-tabular text-[#3B82F6] font-semibold">
                      {config.opacityPercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={1}
                    value={config.opacityPercent}
                    onChange={(e) =>
                      onChangeConfig({ ...config, opacityPercent: Number(e.target.value) })
                    }
                    className="w-full accent-[#3B82F6] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono-tabular text-[#6B7280]">
                    <span>10% (Rất mờ)</span>
                    <span>35% (Chìm đẹp)</span>
                    <span>100% (Đậm)</span>
                  </div>
                </div>
              </div>

              {/* Position Fine-Tune (Default Center 50% / 50%) */}
              <div className="p-3 rounded-md bg-[#16181D] border border-[#2E323B] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#D1D5DB]">
                    <Crosshair className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    <span>Vị trí đặt Logo trên trang</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({ ...config, posXPercent: 50, posYPercent: 50 })
                    }
                    className="text-[11px] text-[#93C5FD] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Giữa trang (50/50)</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Ngang (X)</span>
                      <span className="font-mono-tabular text-[#E5E7EB]">{config.posXPercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      step={1}
                      value={config.posXPercent}
                      onChange={(e) =>
                        onChangeConfig({ ...config, posXPercent: Number(e.target.value) })
                      }
                      className="w-full accent-[#9CA3AF] cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Dọc (Y)</span>
                      <span className="font-mono-tabular text-[#E5E7EB]">{config.posYPercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      step={1}
                      value={config.posYPercent}
                      onChange={(e) =>
                        onChangeConfig({ ...config, posYPercent: Number(e.target.value) })
                      }
                      className="w-full accent-[#9CA3AF] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-[#2E323B]">
              <span className="text-[11px] text-[#9CA3AF]">
                Cấu hình tự động lưu vĩnh viễn vào trình duyệt.
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Lưu & Đóng
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
