import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudAlert,
  Download,
  Hourglass,
  Images,
  Image as ImageIcon,
  Landmark,
  Layers,
  Loader2,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  ShieldCheck,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { AutoSaveStatus } from '../types';
import type { ThemeMode } from '../types/archive';
import { PWAInstallButton } from './PWAInstallButton';

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface HeaderProps {
  seriesTitle: string;
  onChangeSeriesTitle: (title: string) => void;
  currentPageName: string;
  currentPageIndex: number;
  totalPages: number;
  autoSaveStatus: AutoSaveStatus;
  cloudSyncStatus: CloudSyncStatus;
  onManualCloudSync: () => void;
  completedCount: number;
  canSaveCompletePage: boolean;
  isSavingPage: boolean;
  onPrevPage: () => void;
  onNextPage: () => void;
  onAddPage: () => void;
  onSmartJumpCurrentPage: (rawInput: string) => void;
  onSaveCompleteAndNext: () => void;
  onOpenCompletedGallery: () => void;
  onDeleteCurrentPage: () => void;
  hasWatermarkLogo: boolean;
  onOpenWatermarkModal: () => void;
  canExportCurrentPage: boolean;
  exportablePagesCount: number;
  onDownloadCurrentNoLogo: () => void;
  onDownloadCurrentWithLogo: () => void;
  onDownloadZipNoLogo: () => void;
  onDownloadZipWithLogo: () => void;
  isExporting: boolean;
  exportProgressText: string | null;
  // Unified Admin Dual-Tab & Direct Publish Bridge props
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSwitchToArchiveTab: () => void;
  onPublishCurrentPage: () => void;
  onPublishAllCompletedPages: () => void;
  onPublishAllPages: () => void;
  onOpenPublishPagePicker: () => void;
  selectedPagesCount: number;
  onPublishSelectedPages: () => void;
}

export function Header({
  seriesTitle,
  onChangeSeriesTitle,
  currentPageName,
  currentPageIndex,
  totalPages,
  autoSaveStatus,
  cloudSyncStatus,
  onManualCloudSync,
  completedCount,
  canSaveCompletePage,
  isSavingPage,
  onPrevPage,
  onNextPage,
  onAddPage,
  onSmartJumpCurrentPage,
  onSaveCompleteAndNext,
  onOpenCompletedGallery,
  onDeleteCurrentPage,
  hasWatermarkLogo,
  onOpenWatermarkModal,
  canExportCurrentPage,
  exportablePagesCount,
  onDownloadCurrentNoLogo,
  onDownloadCurrentWithLogo,
  onDownloadZipNoLogo,
  onDownloadZipWithLogo,
  isExporting,
  exportProgressText,
  theme,
  onToggleTheme,
  onSwitchToArchiveTab,
  onPublishCurrentPage,
  onPublishAllCompletedPages,
  onPublishAllPages,
  onOpenPublishPagePicker,
  selectedPagesCount,
  onPublishSelectedPages,
}: HeaderProps) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(seriesTitle);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [isEditingPageName, setIsEditingPageName] = useState(false);
  const [draftPageName, setDraftPageName] = useState(currentPageName);
  const pageNameInputRef = useRef<HTMLInputElement>(null);

  const [publishMenuOpen, setPublishMenuOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const desktopPublishBtnRef = useRef<HTMLButtonElement>(null);
  const mobilePublishBtnRef = useRef<HTMLButtonElement>(null);
  const [publishMenuPos, setPublishMenuPos] = useState<{ top: number; left: number }>({
    top: 64,
    left: 12,
  });

  useEffect(() => {
    if (!publishMenuOpen) return;
    const updatePosition = () => {
      const desktopBtn = desktopPublishBtnRef.current;
      const mobileBtn = mobilePublishBtnRef.current;
      const btn =
        desktopBtn && desktopBtn.getBoundingClientRect().width > 0
          ? desktopBtn
          : mobileBtn;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuWidth = Math.min(304, window.innerWidth - 24);
      const left = Math.min(
        Math.max(12, rect.right - menuWidth),
        window.innerWidth - menuWidth - 12
      );
      setPublishMenuPos({
        top: rect.bottom + 6,
        left,
      });
    };
    updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPublishMenuOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [publishMenuOpen]);

  useEffect(() => {
    setDraftTitle(seriesTitle);
  }, [seriesTitle]);

  useEffect(() => {
    setDraftPageName(currentPageName);
    setIsEditingPageName(false);
  }, [currentPageName]);

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [isEditingTitle]);

  useEffect(() => {
    if (isEditingPageName) {
      pageNameInputRef.current?.focus();
      pageNameInputRef.current?.select();
    }
  }, [isEditingPageName]);

  const commitTitle = () => {
    const trimmed = draftTitle.trim();
    onChangeSeriesTitle(trimmed || 'Bộ Truyện Mới');
    setIsEditingTitle(false);
  };

  const commitPageNameJump = () => {
    const trimmed = draftPageName.trim();
    setIsEditingPageName(false);
    if (trimmed && trimmed !== currentPageName) {
      onSmartJumpCurrentPage(trimmed);
    } else {
      setDraftPageName(currentPageName);
    }
  };

  const syncTooltip =
    cloudSyncStatus === 'syncing'
      ? 'Đang đồng bộ ảnh & dữ liệu giữa Máy tính và Điện thoại...'
      : cloudSyncStatus === 'synced'
        ? 'Đã đồng bộ dữ liệu lên máy chủ (nhấn để đồng bộ mới nhất)'
        : cloudSyncStatus === 'error'
          ? 'Lỗi đồng bộ — nhấn để thử lại'
          : 'Đồng bộ dữ liệu Xưởng Dàn Chữ giữa Máy tính và Điện thoại';

  const publishMenuPortal =
    publishMenuOpen &&
    createPortal(
      <>
        <div
          className="fixed inset-0 z-[190]"
          onClick={() => setPublishMenuOpen(false)}
        />
        <div
          style={{
            top: `${publishMenuPos.top}px`,
            left: `${publishMenuPos.left}px`,
          }}
          className="fixed z-[200] w-[min(304px,calc(100vw-24px))] rounded-xl bg-[#1E2025] border border-[#3B82F6]/60 shadow-2xl p-1.5 space-y-1 text-[#F3F4F6]"
        >
          <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#93C5FD] border-b border-[#2E323B]">
            Xuất bản trực tiếp lên Tủ Sách
          </div>

          {selectedPagesCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setPublishMenuOpen(false);
                onPublishSelectedPages();
              }}
              className="w-full px-2.5 py-2.5 rounded-lg text-left text-xs bg-[#2563EB]/20 hover:bg-[#2563EB]/30 border border-[#3B82F6]/45 text-white flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="font-bold text-[#93C5FD]">
                  Đẩy {selectedPagesCount} trang đang chọn ở Sidebar
                </div>
                <div className="text-[10px] text-[#CBD5E1]">
                  Đẩy ngay các trang bạn đã tick sẵn
                </div>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-[#2563EB] text-white font-mono-tabular text-[10px] font-bold shrink-0">
                {selectedPagesCount}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={!canExportCurrentPage}
            onClick={() => {
              setPublishMenuOpen(false);
              onPublishCurrentPage();
            }}
            className="w-full px-2.5 py-2.5 rounded-lg text-left text-xs text-[#F3F4F6] hover:bg-[#2A2F3D] disabled:opacity-40 disabled:pointer-events-none flex items-center justify-between gap-2 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="font-semibold">Đẩy trang hiện tại</div>
              <div className="text-[10px] text-[#9CA3AF] truncate">{currentPageName}</div>
            </div>
            <Rocket className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
          </button>

          <button
            type="button"
            disabled={exportablePagesCount === 0}
            onClick={() => {
              setPublishMenuOpen(false);
              onOpenPublishPagePicker();
            }}
            className="w-full px-2.5 py-2.5 rounded-lg text-left text-xs text-[#F3F4F6] hover:bg-[#2A2F3D] disabled:opacity-40 disabled:pointer-events-none flex items-center justify-between gap-2 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="font-semibold text-[#FDE68A]">Chọn 1 hoặc nhiều trang...</div>
              <div className="text-[10px] text-[#9CA3AF]">
                Mở bảng chọn từng trang cần đẩy lên
              </div>
            </div>
            <CheckSquare className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
          </button>

          <button
            type="button"
            disabled={completedCount === 0}
            onClick={() => {
              setPublishMenuOpen(false);
              onPublishAllCompletedPages();
            }}
            className="w-full px-2.5 py-2.5 rounded-lg text-left text-xs text-[#F3F4F6] hover:bg-[#2A2F3D] disabled:opacity-40 disabled:pointer-events-none flex items-center justify-between gap-2 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="font-semibold">Đẩy tất cả trang đã hoàn thành</div>
              <div className="text-[10px] text-[#6EE7B7]">
                {completedCount > 0
                  ? `${completedCount} trang Đã xong (đúng thứ tự)`
                  : 'Chưa có trang nào đánh dấu Đã xong'}
              </div>
            </div>
            <span className="px-1.5 py-0.5 rounded bg-[#10B981]/20 text-[#6EE7B7] font-mono-tabular text-[10px] font-bold shrink-0">
              {completedCount}
            </span>
          </button>

          <button
            type="button"
            disabled={exportablePagesCount === 0}
            onClick={() => {
              setPublishMenuOpen(false);
              onPublishAllPages();
            }}
            className="w-full px-2.5 py-2.5 rounded-lg text-left text-xs text-[#F3F4F6] hover:bg-[#2A2F3D] disabled:opacity-40 disabled:pointer-events-none flex items-center justify-between gap-2 border-t border-[#2E323B] pt-2 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="font-bold text-white">Đẩy toàn bộ tất cả các trang</div>
              <div className="text-[10px] text-[#93C5FD]">
                Gồm tất cả {exportablePagesCount} trang có ảnh màu
              </div>
            </div>
            <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/25 text-[#93C5FD] font-mono-tabular text-[10px] font-bold shrink-0">
              {exportablePagesCount}
            </span>
          </button>
        </div>
      </>,
      document.body
    );

  return (
    <>
      {/* ===== MOBILE & TABLET COMPACT HEADER (< 1024px): Zero Horizontal Overflow ===== */}
      <header className="flex lg:hidden h-[52px] shrink-0 bg-[#1E2025] border-b border-[#2E323B] px-2 items-center justify-between gap-1.5 select-none z-20 w-full max-w-full overflow-hidden">
        {/* Left: Compact Page Switcher */}
        <div className="flex items-center gap-0.5 bg-[#15171C] border border-[#2E323B] rounded-lg p-0.5 min-w-0 flex-1 max-w-[195px]">
          <button
            type="button"
            onClick={onPrevPage}
            disabled={currentPageIndex <= 0}
            aria-label="Trang trước"
            className="w-8 h-8 rounded-md text-[#D1D5DB] hover:bg-[#272B35] disabled:opacity-30 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {isEditingPageName ? (
            <input
              ref={pageNameInputRef}
              type="text"
              value={draftPageName}
              onChange={(e) => setDraftPageName(e.target.value)}
              onBlur={commitPageNameJump}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPageNameJump();
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraftPageName(currentPageName);
                  setIsEditingPageName(false);
                }
              }}
              className="w-full min-w-0 h-7 px-1.5 rounded bg-[#121316] border border-[#F59E0B] text-[11px] font-semibold font-mono-tabular text-[#FBBF24] focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftPageName(currentPageName);
                setIsEditingPageName(true);
              }}
              className="flex-1 min-w-0 h-8 px-1 rounded-md hover:bg-[#272B35] text-[11px] font-semibold font-mono-tabular text-[#F3F4F6] flex items-center justify-center gap-1 truncate cursor-pointer"
            >
              <span className="truncate">{currentPageName}</span>
              <span className="text-[10px] text-[#9CA3AF] shrink-0">
                {currentPageIndex + 1}/{totalPages}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onNextPage}
            disabled={currentPageIndex >= totalPages - 1}
            aria-label="Trang sau"
            className="w-8 h-8 rounded-md text-[#D1D5DB] hover:bg-[#272B35] disabled:opacity-30 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Sync + Save + Publish + More Sheet */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onManualCloudSync}
            disabled={cloudSyncStatus === 'syncing'}
            title={syncTooltip}
            aria-label="Đồng bộ dữ liệu"
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              cloudSyncStatus === 'syncing'
                ? 'bg-[#2563EB]/20 border-[#3B82F6]/50 text-[#93C5FD]'
                : cloudSyncStatus === 'error'
                  ? 'bg-red-500/15 border-red-500/45 text-red-300'
                  : 'bg-[#262932] border-[#3C4252] text-[#6EE7B7]'
            }`}
          >
            {cloudSyncStatus === 'syncing' ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : cloudSyncStatus === 'error' ? (
              <CloudAlert className="w-4 h-4" />
            ) : (
              <Cloud className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            disabled={!canSaveCompletePage || isSavingPage}
            onClick={onSaveCompleteAndNext}
            title="Lưu hoàn thành & sang trang mới"
            className={`h-9 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors ${
              canSaveCompletePage && !isSavingPage
                ? 'bg-[#10B981] hover:bg-[#059669] text-[#052E16] cursor-pointer'
                : 'bg-[#182822] text-[#6B7280] border border-[#2E323B] cursor-not-allowed'
            }`}
          >
            {isSavingPage ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>Lưu</span>
          </button>

          <button
            ref={mobilePublishBtnRef}
            type="button"
            disabled={exportablePagesCount === 0}
            onClick={() => setPublishMenuOpen((v) => !v)}
            title="Đẩy sang Tủ Sách"
            className={`h-9 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors ${
              exportablePagesCount > 0
                ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white cursor-pointer'
                : 'bg-[#1D2433] text-[#64748B] border border-[#2E323B] cursor-not-allowed'
            }`}
          >
            <Rocket className="w-4 h-4" />
            <span>Đẩy</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileToolsOpen(true)}
            aria-label="Mở thêm công cụ"
            className="w-9 h-9 rounded-lg bg-[#262932] hover:bg-[#313643] border border-[#3C4252] text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Action Bottom Sheet */}
      {mobileToolsOpen &&
        createPortal(
          <div
            className="lg:hidden fixed inset-0 z-[180] bg-black/60 backdrop-blur-xs flex items-end"
            onClick={() => setMobileToolsOpen(false)}
          >
            <div
              className="w-full max-h-[82vh] overflow-y-auto rounded-t-2xl bg-[#1E2025] border-t border-[#343A47] p-4 pb-7 space-y-3 text-[#F3F4F6] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 rounded-full bg-[#475569] mx-auto mb-1" />
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2E323B]">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{seriesTitle}</p>
                  <p className="text-[11px] text-[#9CA3AF]">
                    {autoSaveStatus === 'saving'
                      ? 'Đang tự động lưu...'
                      : cloudSyncStatus === 'syncing'
                        ? 'Đang đồng bộ giữa Máy tính & Điện thoại...'
                        : 'Đã đồng bộ dữ liệu · ' + completedCount + '/' + totalPages + ' trang xong'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileToolsOpen(false)}
                  className="w-9 h-9 rounded-lg bg-[#262932] text-[#D1D5DB] flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Editable Series Name on Mobile */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitTitle}
                  placeholder="Tên bộ truyện..."
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#121419] border border-[#2E323B] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                />
                <button
                  type="button"
                  onClick={() => {
                    commitTitle();
                    setMobileToolsOpen(false);
                  }}
                  className="h-10 px-3 rounded-xl bg-[#2563EB] text-white text-xs font-semibold shrink-0"
                >
                  Đổi tên
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onManualCloudSync();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#2563EB]/15 border border-[#3B82F6]/45 text-[#93C5FD] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <RefreshCw className={`w-4 h-4 ${cloudSyncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                  <span>Đồng bộ ngay</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onOpenCompletedGallery();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#10B981]/15 border border-[#10B981]/45 text-[#6EE7B7] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Images className="w-4 h-4" />
                  <span>Xem Trước ({completedCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onAddPage();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#252934] border border-[#383E4C] text-[#F3F4F6] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4 text-[#60A5FA]" />
                  <span>Thêm trang mới</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onOpenWatermarkModal();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/45 text-[#FBBF24] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Logo Watermark</span>
                </button>

                <button
                  type="button"
                  disabled={!canExportCurrentPage || isExporting}
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onDownloadCurrentNoLogo();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#252934] border border-[#383E4C] text-[#F3F4F6] disabled:opacity-40 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Tải trang (Sạch)</span>
                </button>

                <button
                  type="button"
                  disabled={!canExportCurrentPage || isExporting}
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onDownloadCurrentWithLogo();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#F59E0B] text-[#111317] disabled:opacity-40 text-xs font-bold flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Tải trang (+Logo)</span>
                </button>

                <button
                  type="button"
                  disabled={exportablePagesCount === 0 || isExporting}
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onDownloadZipNoLogo();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#3B82F6] text-white disabled:opacity-40 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Archive className="w-4 h-4" />
                  <span>Tải ZIP (Sạch)</span>
                </button>

                <button
                  type="button"
                  disabled={exportablePagesCount === 0 || isExporting}
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onDownloadZipWithLogo();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#0D9488] text-white disabled:opacity-40 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Archive className="w-4 h-4" />
                  <span>Tải ZIP (+Logo)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onToggleTheme();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#252934] border border-[#383E4C] text-[#E5E7EB] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  {theme === 'light' ? (
                    <Moon className="w-4 h-4 text-[#93C5FD]" />
                  ) : (
                    <Sun className="w-4 h-4 text-amber-300" />
                  )}
                  <span>{theme === 'light' ? 'Giao diện Tối' : 'Giao diện Sáng'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    onDeleteCurrentPage();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Xóa trang này</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ===== DESKTOP FULL HEADER (>= 1024px) ===== */}
      <header className="hidden lg:flex h-[60px] shrink-0 bg-[#1E2025] border-b border-[#2E323B] px-3 items-center justify-between gap-2 select-none z-20 overflow-x-auto no-scrollbar">
        {/* Left: Admin 2-Tab Switcher + Studio Brand & Editable Series Name */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Compact Unified 2-Tab Switcher */}
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#121419] border border-[#2E323B] shrink-0"
            role="tablist"
            aria-label="Chuyển tab Quản trị"
          >
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={onSwitchToArchiveTab}
              title="Chuyển sang Tab 1: Tủ Sách & Quản Trị (không mất dữ liệu đang làm dở)"
              className="h-7 px-2 rounded-md text-[11px] font-semibold text-[#CBD5E1] hover:text-white hover:bg-[#252934] inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Landmark className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span>Tủ Sách &amp; Quản Trị</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="h-7 px-2 rounded-md text-[11px] font-bold bg-[#2563EB] text-white inline-flex items-center gap-1 whitespace-nowrap shadow-xs cursor-default"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Xưởng Dàn Chữ</span>
            </button>
          </div>

          <div className="w-px h-5 bg-[#2E323B] hidden sm:block" />

          <div className="hidden xl:flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-md bg-[#3B82F6] flex items-center justify-center text-white shrink-0">
              <Layers className="w-3.5 h-3.5 stroke-[2.2]" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-bold tracking-tight text-[#F3F4F6] whitespace-nowrap leading-tight">
                Comic Typesetter Pro
              </span>
              {isEditingTitle ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTitle();
                    if (e.key === 'Escape') {
                      setDraftTitle(seriesTitle);
                      setIsEditingTitle(false);
                    }
                  }}
                  className="mt-0.5 w-32 px-1.5 py-0.5 rounded bg-[#121316] border border-[#F59E0B] text-[10px] font-medium text-[#F3F4F6] focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingTitle(true)}
                  title="Nhấp để đổi tên bộ truyện"
                  className="group flex items-center gap-1 text-[10px] text-[#9CA3AF] hover:text-[#F3F4F6] text-left truncate max-w-[130px] cursor-pointer"
                >
                  <span className="truncate">{seriesTitle}</span>
                  <Pencil className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100 shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Center: Quick Page Navigation + Cloud Sync + Save & Next + Direct Publish Bridge + Completed Gallery */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 bg-[#15171C] border border-[#2E323B] rounded-md p-1 shrink-0">
            <button
              type="button"
              onClick={onPrevPage}
              disabled={currentPageIndex <= 0}
              title="Trang trước"
              className="h-7 px-1.5 rounded text-[11px] font-medium text-[#D1D5DB] hover:bg-[#272B35] hover:text-white disabled:opacity-30 disabled:pointer-events-none inline-flex items-center gap-0.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            {isEditingPageName ? (
              <input
                ref={pageNameInputRef}
                type="text"
                value={draftPageName}
                onChange={(e) => setDraftPageName(e.target.value)}
                onBlur={commitPageNameJump}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitPageNameJump();
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setDraftPageName(currentPageName);
                    setIsEditingPageName(false);
                  }
                }}
                title="Nhập số trang mới rồi nhấn Enter để tự nhảy vị trí"
                className="w-24 h-6 px-1.5 rounded bg-[#121316] border border-[#F59E0B] text-[11px] font-semibold font-mono-tabular text-[#FBBF24] focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraftPageName(currentPageName);
                  setIsEditingPageName(true);
                }}
                title={`Nhấp để sửa số trang "${currentPageName}" & tự động nhảy vị trí`}
                className="group/pg h-7 px-1.5 rounded hover:bg-[#272B35] text-[11px] font-semibold font-mono-tabular text-[#F3F4F6] inline-flex items-center gap-1 whitespace-nowrap max-w-[138px] transition-colors cursor-text"
              >
                <span className="truncate">{currentPageName}</span>
                <span className="text-[#9CA3AF] font-normal shrink-0">
                  ({currentPageIndex + 1}/{totalPages})
                </span>
                <Pencil className="w-2.5 h-2.5 text-[#F59E0B] opacity-50 group-hover/pg:opacity-100 shrink-0" />
              </button>
            )}

            <button
              type="button"
              onClick={onNextPage}
              disabled={currentPageIndex >= totalPages - 1}
              title="Trang sau"
              className="h-7 px-1.5 rounded text-[11px] font-medium text-[#D1D5DB] hover:bg-[#272B35] hover:text-white disabled:opacity-30 disabled:pointer-events-none inline-flex items-center gap-0.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 bg-[#2E323B] mx-0.5" />

            <button
              type="button"
              onClick={onAddPage}
              title="Thêm một trang mới nối tiếp số thứ tự"
              className="h-7 px-2 rounded bg-[#252934] hover:bg-[#313746] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>Thêm</span>
            </button>

            <button
              type="button"
              onClick={onDeleteCurrentPage}
              title={totalPages > 1 ? 'Xóa trang hiện tại' : 'Làm trống trang hiện tại'}
              className="h-7 px-1.5 rounded text-[11px] font-medium text-[#FCA5A5] hover:bg-[#EF4444] hover:text-white inline-flex items-center justify-center transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>

            {autoSaveStatus !== 'idle' && (
              <>
                <div className="w-px h-4 bg-[#2E323B] mx-0.5" />
                <button
                  type="button"
                  onClick={onManualCloudSync}
                  disabled={cloudSyncStatus === 'syncing'}
                  title={syncTooltip}
                  className={`h-7 px-2 rounded text-[10px] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                    autoSaveStatus === 'saving' || cloudSyncStatus === 'syncing'
                      ? 'bg-[#F59E0B]/12 border-[#F59E0B]/40 text-[#FCD34D]'
                      : cloudSyncStatus === 'error'
                        ? 'bg-red-500/15 border-red-500/45 text-red-300'
                        : 'bg-[#10B981]/10 border-[#10B981]/35 text-[#6EE7B7] hover:bg-[#10B981]/20'
                  }`}
                >
                  {autoSaveStatus === 'saving' || cloudSyncStatus === 'syncing' ? (
                    <>
                      <Hourglass className="w-3 h-3 text-[#F59E0B] animate-spin shrink-0" />
                      <span className="hidden 2xl:inline">Đồng bộ...</span>
                    </>
                  ) : cloudSyncStatus === 'error' ? (
                    <>
                      <CloudAlert className="w-3 h-3 text-red-400 shrink-0" />
                      <span className="hidden 2xl:inline">Thử lại</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-[#10B981] shrink-0" />
                      <span className="hidden 2xl:inline">Đã đồng bộ</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>

          {/* Prominent Emerald Save & Next Page Button */}
          <button
            type="button"
            disabled={!canSaveCompletePage || isSavingPage}
            onClick={onSaveCompleteAndNext}
            title="Chốt lưu trang hiện tại vào bộ nhớ & đồng bộ điện thoại, đánh dấu Đã xong và tự động mở trang tiếp theo"
            className={`h-8 px-2.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              canSaveCompletePage && !isSavingPage
                ? 'bg-[#10B981] hover:bg-[#059669] text-[#052E16] shadow-sm cursor-pointer'
                : 'bg-[#182822] text-[#6B7280] border border-[#2E323B] cursor-not-allowed'
            }`}
          >
            {isSavingPage ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Save className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Lưu Hoàn Thành &amp; Sang Trang Mới</span>
          </button>

          {/* Direct Publish Bridge Dropdown: Đẩy sang Tủ Sách */}
          <div className="relative shrink-0">
            <button
              ref={desktopPublishBtnRef}
              type="button"
              disabled={exportablePagesCount === 0}
              onClick={() => setPublishMenuOpen((v) => !v)}
              title="Đẩy trực tiếp 1 trang, nhiều trang hoặc toàn bộ trang sang Tủ Sách Hoàng Gia"
              className={`h-8 px-2.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                exportablePagesCount > 0
                  ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-sm cursor-pointer'
                  : 'bg-[#1D2433] text-[#64748B] border border-[#2E323B] cursor-not-allowed'
              }`}
            >
              <Rocket className="w-3.5 h-3.5 shrink-0" />
              <span>Đẩy sang Tủ Sách</span>
              <ChevronDown
                className={`w-3 h-3 opacity-85 transition-transform ${
                  publishMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {/* Completed Gallery Preview Trigger */}
          <button
            type="button"
            onClick={onOpenCompletedGallery}
            title="Mở thư viện xem trước toàn bộ các trang đã lưu hoàn thiện"
            className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              completedCount > 0
                ? 'bg-[#10B981]/15 hover:bg-[#10B981]/25 border-[#10B981]/60 text-[#6EE7B7]'
                : 'bg-[#262932] hover:bg-[#313643] border-[#3C4252] text-[#D1D5DB]'
            }`}
          >
            <Images className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Xem Trước</span>
            <span className="px-1 py-0.5 rounded bg-[#121316]/80 text-[10px] font-mono-tabular font-bold text-[#10B981]">
              {completedCount}
            </span>
          </button>
        </div>

        {/* Right: Theme Toggle + Watermark + Export Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isExporting && exportProgressText && (
            <div className="inline-flex items-center gap-1.5 px-2 h-8 rounded-md bg-[#252832] border border-[#3B82F6]/50 text-[11px] font-medium text-[#93C5FD] whitespace-nowrap">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{exportProgressText}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'Chuyển sang giao diện Tối' : 'Chuyển sang giao diện Sáng'}
            className="h-8 w-8 rounded-md bg-[#262932] hover:bg-[#313643] border border-[#3C4252] text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer"
          >
            {theme === 'light' ? (
              <Moon className="w-3.5 h-3.5 text-[#93C5FD]" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-300" />
            )}
          </button>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onOpenWatermarkModal}
            title="Cấu hình Logo Watermark dùng chung cho cả bộ truyện"
            className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hasWatermarkLogo
                ? 'bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border-[#F59E0B]/60 text-[#FBBF24]'
                : 'bg-[#262932] hover:bg-[#313643] border-[#3C4252] text-[#E5E7EB]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Logo</span>
          </button>

          <div className="w-px h-5 bg-[#2E323B]" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!canExportCurrentPage || isExporting}
              onClick={onDownloadCurrentNoLogo}
              title={`Tải ${currentPageName} (Không gắn Logo)`}
              className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 ${
                canExportCurrentPage && !isExporting
                  ? 'bg-[#272B35] hover:bg-[#333947] border-[#525B6E] text-[#F3F4F6] cursor-pointer'
                  : 'bg-[#1B1D22] border-[#2A2E37] text-[#6B7280] cursor-not-allowed'
              }`}
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Trang</span>
            </button>

            <button
              type="button"
              disabled={!canExportCurrentPage || isExporting}
              onClick={onDownloadCurrentWithLogo}
              title={`Tải ${currentPageName} có đóng dấu Logo Watermark`}
              className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                canExportCurrentPage && !isExporting
                  ? 'bg-[#F59E0B] hover:bg-[#D97706] text-[#111317] cursor-pointer'
                  : 'bg-[#26241E] text-[#78716C] border border-[#2E323B] cursor-not-allowed'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>+Logo</span>
            </button>
          </div>

          <div className="w-px h-5 bg-[#2E323B]" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={exportablePagesCount === 0 || isExporting}
              onClick={onDownloadZipNoLogo}
              title={`Đóng gói ZIP tất cả ${exportablePagesCount} trang (Không Logo)`}
              className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                exportablePagesCount > 0 && !isExporting
                  ? 'bg-[#3B82F6] hover:bg-[#2563EB] text-white cursor-pointer'
                  : 'bg-[#1D2433] text-[#64748B] border border-[#2E323B] cursor-not-allowed'
              }`}
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span>ZIP</span>
            </button>

            <button
              type="button"
              disabled={exportablePagesCount === 0 || isExporting}
              onClick={onDownloadZipWithLogo}
              title={`Đóng gói ZIP tất cả ${exportablePagesCount} trang (Có Logo)`}
              className={`h-8 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                exportablePagesCount > 0 && !isExporting
                  ? 'bg-[#0D9488] hover:bg-[#0F766E] text-white cursor-pointer'
                  : 'bg-[#182626] text-[#64748B] border border-[#2E323B] cursor-not-allowed'
              }`}
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span>+Logo</span>
            </button>
          </div>
        </div>
      </header>

      {publishMenuPortal}
    </>
  );
}
