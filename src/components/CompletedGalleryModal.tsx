import { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Grid,
  Loader2,
  Pencil,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ComicPage, WatermarkConfig } from '../types';
import { getActiveWatermarkSrc } from '../utils/watermark';

interface CompletedGalleryModalProps {
  isOpen: boolean;
  onClose: () => void;
  completedPages: ComicPage[];
  watermarkConfig: WatermarkConfig;
  onOpenWatermarkModal: () => void;
  onEditPage: (pageId: string) => void;
  onDownloadSinglePage: (page: ComicPage, includeWatermark: boolean) => void;
  onDownloadAllCompletedZip: (includeWatermark: boolean) => void;
  isExporting: boolean;
  exportProgressText: string | null;
}

export function CompletedGalleryModal({
  isOpen,
  onClose,
  completedPages,
  watermarkConfig,
  onOpenWatermarkModal,
  onEditPage,
  onDownloadSinglePage,
  onDownloadAllCompletedZip,
  isExporting,
  exportProgressText,
}: CompletedGalleryModalProps) {
  const [viewMode, setViewMode] = useState<'clean' | 'watermark'>('clean');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const activeWatermarkSrc = getActiveWatermarkSrc(watermarkConfig);

  // Reset lightbox when modal closes or completed count shrinks
  useEffect(() => {
    if (!isOpen) {
      setLightboxIndex(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (lightboxIndex !== null && lightboxIndex >= completedPages.length) {
      setLightboxIndex(completedPages.length > 0 ? completedPages.length - 1 : null);
    }
  }, [completedPages.length, lightboxIndex]);

  // Keyboard navigation in Lightbox & Esc to close
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (lightboxIndex !== null) {
          setLightboxIndex(null);
        } else {
          onClose();
        }
        return;
      }

      if (lightboxIndex === null) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setLightboxIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setLightboxIndex((prev) =>
          prev !== null && prev < completedPages.length - 1 ? prev + 1 : prev
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completedPages.length, isOpen, lightboxIndex, onClose]);

  if (!isOpen) return null;

  const showWatermarkLayer = viewMode === 'watermark' && Boolean(activeWatermarkSrc);
  const currentLightboxPage =
    lightboxIndex !== null ? completedPages[lightboxIndex] ?? null : null;

  const handleSelectWatermarkView = () => {
    if (!activeWatermarkSrc) {
      onOpenWatermarkModal();
      return;
    }
    setViewMode('watermark');
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0C0E]/96 backdrop-blur-sm flex flex-col select-none">
      {/* Top Studio Gallery Header */}
      <div className="h-14 shrink-0 px-4 bg-[#1E2025] border-b border-[#2E323B] flex items-center justify-between gap-3">
        {/* Left: Title or Back to Grid */}
        <div className="flex items-center gap-3 min-w-0">
          {currentLightboxPage ? (
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              className="h-8 px-2.5 rounded-md bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-xs font-semibold text-[#F3F4F6] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Grid className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>Quay lại lưới ({completedPages.length})</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
              <h2 className="text-sm font-semibold text-[#F3F4F6] whitespace-nowrap">
                Thư Viện Các Trang Đã Lưu Hoàn Thiện
              </h2>
              <span className="text-xs font-mono-tabular text-[#9CA3AF]">
                · {completedPages.length} trang
              </span>
            </div>
          )}

          {currentLightboxPage && lightboxIndex !== null && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-[#FBBF24] font-mono-tabular">
                {currentLightboxPage.name}
              </span>
              <span className="text-[#9CA3AF] font-mono-tabular">
                ({lightboxIndex + 1} / {completedPages.length})
              </span>
            </div>
          )}
        </div>

        {/* Center: Clean vs Watermark Mode Segmented Switch */}
        <div className="flex items-center p-0.5 rounded-md bg-[#121316] border border-[#2E323B] shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('clean')}
            className={`h-7 px-3 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'clean'
                ? 'bg-[#2B303B] text-[#F3F4F6]'
                : 'text-[#9CA3AF] hover:text-[#D1D5DB]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Xem bản sạch (Không Logo)</span>
          </button>
          <button
            type="button"
            onClick={handleSelectWatermarkView}
            className={`h-7 px-3 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'watermark'
                ? 'bg-[#F59E0B] text-[#111317]'
                : 'text-[#9CA3AF] hover:text-[#D1D5DB]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Xem bản đóng dấu (Có Logo)</span>
          </button>
        </div>

        {/* Right: Batch Export ZIP Buttons + Close */}
        <div className="flex items-center gap-2 shrink-0">
          {isExporting && exportProgressText && (
            <span className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded bg-[#252832] border border-[#3B82F6]/50 text-xs text-[#93C5FD] whitespace-nowrap">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{exportProgressText}</span>
            </span>
          )}

          <button
            type="button"
            disabled={completedPages.length === 0 || isExporting}
            onClick={() => onDownloadAllCompletedZip(false)}
            className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              completedPages.length > 0 && !isExporting
                ? 'bg-[#3B82F6] hover:bg-[#2563EB] text-white cursor-pointer'
                : 'bg-[#1D2433] text-[#64748B] border border-[#2E323B] cursor-not-allowed'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Tải Toàn Bộ (Không Logo - ZIP)</span>
          </button>

          <button
            type="button"
            disabled={completedPages.length === 0 || isExporting}
            onClick={() => onDownloadAllCompletedZip(true)}
            className={`h-8 px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              completedPages.length > 0 && !isExporting
                ? 'bg-[#0D9488] hover:bg-[#0F766E] text-white cursor-pointer'
                : 'bg-[#182626] text-[#64748B] border border-[#2E323B] cursor-not-allowed'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Tải Toàn Bộ (Có Logo - ZIP)</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Đóng thư viện (Esc)"
            className="w-8 h-8 rounded-md bg-[#262932] hover:bg-[#343946] text-[#D1D5DB] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Content Area: Either Lightbox Reader or Grid Gallery */}
      {currentLightboxPage && lightboxIndex !== null ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Lightbox Image Stage */}
          <div className="flex-1 relative flex items-center justify-center p-6 studio-checkerboard overflow-hidden">
            {/* Previous Page Button */}
            <button
              type="button"
              disabled={lightboxIndex <= 0}
              onClick={() => setLightboxIndex((idx) => (idx !== null && idx > 0 ? idx - 1 : idx))}
              title="Trang trước (Mũi tên trái)"
              className="absolute left-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-[#1E2025]/90 hover:bg-[#3B82F6] border border-[#383E4C] text-white disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center shadow-xl transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            {/* Comic Page with optional Live Watermark Overlay */}
            <div className="relative max-h-full max-w-full flex items-center justify-center shadow-2xl">
              <div className="relative inline-block max-h-[calc(100vh-150px)]">
                <img
                  src={currentLightboxPage.renderedCleanDataUrl || currentLightboxPage.colorImageUrl || ''}
                  alt={currentLightboxPage.name}
                  className="max-h-[calc(100vh-150px)] max-w-[calc(100vw-160px)] w-auto h-auto object-contain block rounded-sm border border-[#2E323B]"
                />
                {showWatermarkLayer && activeWatermarkSrc && (
                  <img
                    src={activeWatermarkSrc}
                    alt="Logo Watermark"
                    style={{
                      width: `${watermarkConfig.scalePercent}%`,
                      opacity: watermarkConfig.opacityPercent / 100,
                      left: `${watermarkConfig.posXPercent}%`,
                      top: `${watermarkConfig.posYPercent}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className="absolute pointer-events-none select-none object-contain"
                  />
                )}
              </div>
            </div>

            {/* Next Page Button */}
            <button
              type="button"
              disabled={lightboxIndex >= completedPages.length - 1}
              onClick={() =>
                setLightboxIndex((idx) =>
                  idx !== null && idx < completedPages.length - 1 ? idx + 1 : idx
                )
              }
              title="Trang tiếp theo (Mũi tên phải)"
              className="absolute right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-[#1E2025]/90 hover:bg-[#3B82F6] border border-[#383E4C] text-white disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center shadow-xl transition-colors cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>

          {/* Lightbox Bottom Action Bar */}
          <div className="h-14 shrink-0 px-5 bg-[#1E2025] border-t border-[#2E323B] flex items-center justify-between gap-4">
            <div className="text-xs text-[#9CA3AF]">
              Dùng phím mũi tên <span className="font-mono-tabular text-[#E5E7EB]">← / →</span> để lật trang đọc thử ·{' '}
              <span className="font-mono-tabular text-[#E5E7EB]">
                {currentLightboxPage.colorWidth} × {currentLightboxPage.colorHeight} px
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditPage(currentLightboxPage.id);
                }}
                className="h-9 px-3.5 rounded-md bg-[#F59E0B]/15 hover:bg-[#F59E0B] border border-[#F59E0B]/60 text-[#FBBF24] hover:text-[#111317] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Quay lại sửa trang này</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() =>
                  onDownloadSinglePage(currentLightboxPage, viewMode === 'watermark')
                }
                className="h-9 px-4 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  Tải riêng trang này ({viewMode === 'watermark' ? 'Có Logo' : 'Không Logo'})
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-6">
          {completedPages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto gap-3">
              <div className="w-12 h-12 rounded-xl bg-[#1E2025] border border-[#2E323B] flex items-center justify-center text-[#10B981]">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-[#F3F4F6]">
                Chưa có trang nào được lưu hoàn thiện
              </h3>
              <p className="text-xs text-[#9CA3AF] leading-relaxed">
                Sau khi dàn chữ xong một trang truyện màu ở Khung 2, hãy bấm nút xanh ngọc{' '}
                <strong className="text-[#10B981]">Lưu Hoàn Thành & Sang Trang Mới</strong> để chốt trang vào thư viện xem trước này.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 px-4 py-2 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white cursor-pointer"
              >
                Quay lại dàn chữ
              </button>
            </div>
          ) : (
            <div className="max-w-7xl mx-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {completedPages.map((page, idx) => {
                const imgSrc =
                  page.renderedThumbDataUrl || page.renderedCleanDataUrl || page.colorImageUrl || '';
                return (
                  <div
                    key={page.id}
                    onClick={() => setLightboxIndex(idx)}
                    className="group rounded-lg bg-[#1E2025] border border-[#2E323B] hover:border-[#3B82F6] overflow-hidden flex flex-col transition-colors cursor-pointer"
                  >
                    {/* Page Preview Card */}
                    <div className="relative aspect-[3/4] bg-[#0B0C0E] overflow-hidden flex items-center justify-center">
                      {imgSrc && (
                        <img
                          src={imgSrc}
                          alt={page.name}
                          className="w-full h-full object-contain"
                        />
                      )}
                      {showWatermarkLayer && activeWatermarkSrc && (
                        <img
                          src={activeWatermarkSrc}
                          alt="Logo Watermark"
                          style={{
                            width: `${watermarkConfig.scalePercent}%`,
                            opacity: watermarkConfig.opacityPercent / 100,
                            left: `${watermarkConfig.posXPercent}%`,
                            top: `${watermarkConfig.posYPercent}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                          className="absolute pointer-events-none select-none object-contain"
                        />
                      )}

                      {/* Hover Lightbox Hint */}
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="px-3 py-1.5 rounded-md bg-[#121316]/90 border border-[#3B82F6] text-[11px] font-semibold text-white">
                          Phóng to đọc thử
                        </span>
                      </div>
                    </div>

                    {/* Card Info + Quick Actions */}
                    <div className="p-2.5 border-t border-[#2E323B] space-y-2">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold font-mono-tabular text-[#F3F4F6] truncate">
                          {page.name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#10B981] shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Xong</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onEditPage(page.id);
                          }}
                          className="flex-1 h-7 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-[#F59E0B]" />
                          <span>Sửa</span>
                        </button>
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDownloadSinglePage(page, viewMode === 'watermark');
                          }}
                          className="flex-1 h-7 px-2 rounded bg-[#252831] hover:bg-[#3B82F6] border border-[#343A47] hover:border-[#3B82F6] text-[11px] font-medium text-[#E5E7EB] hover:text-white inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Download className="w-3 h-3" />
                          <span>Tải</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
