import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  MoveHorizontal,
  Share2,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import type {
  ArchiveUser,
  ComicPage as ArchiveComicPage,
  ComicSeries,
  ReaderWidthMode,
  ThemeMode,
} from '../../types/archive';
import { canUserReadChapter } from '../../services/archiveRepository';
import { fetchWatermarkFromFirestore } from '../../services/firestoreArchive';
import { resolveMediaSrc } from '../../services/mediaStore';
import { loadWatermarkConfig } from '../../utils/storage';
import { RoyalImage } from './RoyalImage';

const DEFAULT_READER_LOGO_SRC =
  '/assets/aistudio/1785545059064_2304848079219154616_1385541070725715070_608f1ee9c8a8444fda8cce1ef026b683_c90c378b.jpg';

interface ReaderWatermarkOverlayConfig {
  src: string;
  isCircularFallback: boolean;
  scalePercent: number;
  opacity: number;
  posXPercent: number;
  posYPercent: number;
}

interface WebtoonReaderProps {
  comic: ComicSeries;
  chapterNumber: number;
  currentUser: ArchiveUser | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onExitToSeries: () => void;
  onSelectChapter: (chapterNumber: number) => void;
  onLockedChapterAttempt: (chapterNumber: number) => void;
  onAdminShareChapter?: (comicId: string, chapterNumber: number) => void;
}

const PageWatermarkOverlay: React.FC<{
  watermark: ReaderWatermarkOverlayConfig;
}> = ({ watermark }) => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 overflow-hidden z-[5]"
    >
      <div
        style={{
          left: `${watermark.posXPercent}%`,
          top: `${watermark.posYPercent}%`,
          width: `${watermark.scalePercent}%`,
          opacity: watermark.opacity,
          transform: 'translate(-50%, -50%)',
        }}
        className={`absolute ${
          watermark.isCircularFallback
            ? 'aspect-square rounded-full overflow-hidden'
            : ''
        }`}
      >
        <img
          src={watermark.src}
          alt=""
          draggable={false}
          className={`w-full h-auto block select-none pointer-events-none ${
            watermark.isCircularFallback
              ? 'h-full object-cover object-center scale-[1.03]'
              : 'object-contain'
          }`}
        />
      </div>
    </div>
  );
};

const SpreadPageRenderer: React.FC<{
  page: ArchiveComicPage;
  index: number;
  widthMode: ReaderWidthMode;
  showWatermark: boolean;
  watermark: ReaderWatermarkOverlayConfig;
  onProtectedContextMenu: () => void;
}> = ({ page, index, widthMode, showWatermark, watermark, onProtectedContextMenu }) => {
  const [mobileZoomed, setMobileZoomed] = useState(false);

  if (page.orientation === 'horizontal') {
    const desktopMaxWidth = widthMode === 'full' ? 'md:max-w-none' : 'md:max-w-[1320px]';

    return (
      <div className={`w-full ${desktopMaxWidth} mx-auto my-0 relative bg-slate-900 dark:bg-[#070B14]`}>
        <div
          className={`w-full overflow-x-auto ${mobileZoomed ? 'touch-pan-x touch-pinch-zoom' : 'touch-pinch-zoom'}`}
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div
            className={`relative ${
              mobileZoomed ? 'w-[175vw] md:w-full transition-all duration-200' : 'w-full'
            }`}
          >
            <RoyalImage
              src={page.src}
              alt={page.caption || `Trang đôi ${index + 1}`}
              fallbackTitle={page.caption || `Trang đôi ${index + 1}`}
              protectedMode
              onProtectedContextMenu={onProtectedContextMenu}
              className="block w-full h-auto object-contain"
            />
            {showWatermark && <PageWatermarkOverlay watermark={watermark} />}
          </div>
        </div>

        <div
          className="md:hidden absolute bottom-3 right-3 z-10"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setMobileZoomed((z) => !z)}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/95 dark:bg-[#131C31]/95 border border-[#E2E8F0] dark:border-white/15 text-[#0F172A] dark:text-[#F8FAFC] text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md shadow-md"
          >
            {mobileZoomed ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
                <span>Thu vừa màn hình</span>
              </>
            ) : (
              <>
                <MoveHorizontal className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
                <span>Phóng to trang đôi</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  const desktopWidthClass =
    widthMode === '800'
      ? 'md:max-w-[800px]'
      : widthMode === '1000'
        ? 'md:max-w-[1000px]'
        : 'md:max-w-none';

  return (
    <div className={`relative w-full ${desktopWidthClass} mx-auto`}>
      <RoyalImage
        src={page.src}
        alt={page.caption || `Trang ${index + 1}`}
        fallbackTitle={page.caption || `Trang ${index + 1}`}
        protectedMode
        onProtectedContextMenu={onProtectedContextMenu}
        className="block w-full h-auto object-contain"
      />
      {showWatermark && <PageWatermarkOverlay watermark={watermark} />}
    </div>
  );
};

export const WebtoonReader: React.FC<WebtoonReaderProps> = ({
  comic,
  chapterNumber,
  currentUser,
  theme,
  onToggleTheme,
  onExitToSeries,
  onSelectChapter,
  onLockedChapterAttempt,
  onAdminShareChapter,
}) => {
  const [widthMode, setWidthMode] = useState<ReaderWidthMode>('800');
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [readProgress, setReadProgress] = useState(0);
  const [protectionToast, setProtectionToast] = useState(false);

  const lastScrollY = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  // Admin sees clean pages without center logo; all non-admin readers see the watermark logo
  const isAdminViewer = Boolean(currentUser && currentUser.role === 'admin');
  const [serverWatermark, setServerWatermark] = useState<ReaderWatermarkOverlayConfig | null>(null);

  useEffect(() => {
    if (isAdminViewer) return;
    let active = true;
    let resolvedObjectUrl: string | null = null;

    const loadWatermark = async () => {
      try {
        const fsWm = await fetchWatermarkFromFirestore();
        if (active && fsWm?.src) {
          const resolvedSrc = await resolveMediaSrc(fsWm.src);
          if (active && resolvedSrc) {
            if (resolvedSrc.startsWith('blob:')) resolvedObjectUrl = resolvedSrc;
            setServerWatermark({
              src: resolvedSrc,
              isCircularFallback: false,
              scalePercent: Math.min(70, Math.max(15, Number(fsWm.scalePercent) || 35)),
              opacity: Math.min(1, Math.max(0.1, (Number(fsWm.opacityPercent) || 35) / 100)),
              posXPercent: Math.min(95, Math.max(5, fsWm.posXPercent ?? 50)),
              posYPercent: Math.min(95, Math.max(5, fsWm.posYPercent ?? 50)),
            });
            return;
          }
        }
      } catch {
        // Fall through to legacy server endpoint / local fallback
      }

      try {
        const res = await fetch('/api/archive/watermark');
        const data = (res.ok ? await res.json() : null) as {
          watermark?: {
            src?: string;
            scalePercent?: number;
            opacityPercent?: number;
            posXPercent?: number;
            posYPercent?: number;
          } | null;
        } | null;
        if (!active || !data?.watermark?.src) return;
        const wm = data.watermark;
        setServerWatermark({
          src: wm.src!,
          isCircularFallback: false,
          scalePercent: Math.min(70, Math.max(15, Number(wm.scalePercent) || 35)),
          opacity: Math.min(1, Math.max(0.1, (Number(wm.opacityPercent) || 35) / 100)),
          posXPercent: Math.min(95, Math.max(5, wm.posXPercent ?? 50)),
          posYPercent: Math.min(95, Math.max(5, wm.posYPercent ?? 50)),
        });
      } catch {
        // Fallback to local or default emblem
      }
    };

    void loadWatermark();
    return () => {
      active = false;
      if (resolvedObjectUrl) {
        URL.revokeObjectURL(resolvedObjectUrl);
      }
    };
  }, [isAdminViewer, comic.id, chapterNumber]);

  const readerWatermark = useMemo<ReaderWatermarkOverlayConfig>(() => {
    if (serverWatermark) return serverWatermark;
    const saved = loadWatermarkConfig();
    const customLogo = saved.processedDataUrl || saved.rawDataUrl;
    if (customLogo) {
      return {
        src: customLogo,
        isCircularFallback: false,
        scalePercent: Math.min(70, Math.max(15, saved.scalePercent || 35)),
        opacity: Math.min(1, Math.max(0.1, (saved.opacityPercent || 35) / 100)),
        posXPercent: Math.min(95, Math.max(5, saved.posXPercent ?? 50)),
        posYPercent: Math.min(95, Math.max(5, saved.posYPercent ?? 50)),
      };
    }
    return {
      src: DEFAULT_READER_LOGO_SRC,
      isCircularFallback: true,
      scalePercent: 34,
      opacity: 0.32,
      posXPercent: 50,
      posYPercent: 50,
    };
  }, [serverWatermark, comic.id, chapterNumber]);

  const sortedChapters = useMemo(
    () => [...comic.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber),
    [comic.chapters]
  );

  const currentIdx = sortedChapters.findIndex((c) => c.chapterNumber === chapterNumber);
  const chapter = currentIdx >= 0 ? sortedChapters[currentIdx] : sortedChapters[0];
  const prevChapter = currentIdx > 0 ? sortedChapters[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx < sortedChapters.length - 1 ? sortedChapters[currentIdx + 1] : null;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    setToolbarVisible(true);
    setReadProgress(0);
    lastScrollY.current = 0;
  }, [comic.id, chapterNumber]);

  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(100, Math.max(0, (currentY / docHeight) * 100)) : 0;
      setReadProgress(progress);

      if (currentY < 60 || progress > 96) {
        setToolbarVisible(true);
      } else if (currentY > lastScrollY.current + 18) {
        setToolbarVisible(false);
      } else if (currentY < lastScrollY.current - 18) {
        setToolbarVisible(true);
      }
      lastScrollY.current = currentY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const triggerProtectionToast = () => {
    setProtectionToast(true);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setProtectionToast(false), 2400);
  };

  const navigateToChapter = (targetChapterNum: number) => {
    if (canUserReadChapter(currentUser, comic.id, targetChapterNum)) {
      onSelectChapter(targetChapterNum);
    } else {
      onLockedChapterAttempt(targetChapterNum);
    }
  };

  if (!chapter) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] flex flex-col items-center justify-center p-6 text-center">
        <p className="text-[#0F172A] dark:text-[#F8FAFC] font-display text-xl font-bold">
          Không tìm thấy tập truyện này.
        </p>
        <button
          type="button"
          onClick={onExitToSeries}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[#2563EB] dark:bg-[#3B82F6] text-white text-sm font-semibold cursor-pointer"
        >
          Quay lại chi tiết bộ truyện
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F1F5F9] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC] relative">
      {/* Thin Blue Reading Progress Bar */}
      <div className="fixed top-0 left-0 right-0 h-[3px] z-50 bg-slate-200 dark:bg-slate-800">
        <div
          className="h-full bg-[#2563EB] dark:bg-[#3B82F6] transition-[width] duration-150"
          style={{ width: `${readProgress}%` }}
        />
      </div>

      {/* Auto-hide Top Reader Bar */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#131C31]/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-white/10 shadow-sm transition-transform duration-200 ${
          toolbarVisible ? 'translate-y-0' : '-translate-y-full'
        }`}
      >
        <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitToSeries}
              className="min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] dark:hover:border-[#3B82F6] inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer"
              aria-label="Quay lại trang bộ truyện"
            >
              <ArrowLeft className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
              <span className="hidden sm:inline">Danh sách tập</span>
            </button>

            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                {comic.title}
              </p>
              <p className="text-[11px] text-[#475569] dark:text-[#CBD5E1] truncate tabular-nums">
                Tập {chapter.chapterNumber} · {chapter.title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10">
              {(['800', '1000', 'full'] as ReaderWidthMode[]).map((mode) => {
                const active = widthMode === mode;
                const label = mode === '800' ? '800px' : mode === '1000' ? '1000px' : 'Toàn màn hình';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setWidthMode(mode)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white'
                        : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {isAdminViewer && onAdminShareChapter && (
              <button
                type="button"
                onClick={() => onAdminShareChapter(comic.id, chapter.chapterNumber)}
                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
                title="Chia sẻ link tập truyện này cho Gmail được phép"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Chia sẻ</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              className="w-9 h-9 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
              aria-label="Đổi chế độ Sáng/Tối"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4 text-amber-300" />
              )}
            </button>

            <div className="md:hidden text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] tabular-nums inline-flex items-center gap-1">
              <Maximize2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
              <span>{chapter.pages.length}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Seamless Vertical Canvas */}
      <div
        onClick={() => setToolbarVisible((v) => !v)}
        className="pt-14 pb-28 min-h-screen w-full cursor-pointer md:cursor-default"
      >
        {chapter.pages.length === 0 && (chapter.pageCount || 0) > 0 ? (
          <div className="max-w-lg mx-auto my-20 p-8 bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl text-center space-y-3">
            <Loader2 className="w-7 h-7 text-[#2563EB] dark:text-[#3B82F6] animate-spin mx-auto" />
            <p className="font-display text-base font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              Đang tải {chapter.pageCount} trang Tập {chapter.chapterNumber} từ đám mây...
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Lần mở đầu tiên sẽ lưu đệm vào máy để lần sau đọc tức thì.
            </p>
          </div>
        ) : chapter.pages.length === 0 ? (
          <div className="max-w-lg mx-auto my-20 p-8 bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl text-center">
            <p className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              Tập {chapter.chapterNumber} chưa có trang ảnh nào.
            </p>
            <p className="text-sm text-[#475569] dark:text-[#CBD5E1] mt-2">
              {isAdminViewer
                ? 'Bạn có thể tải ảnh dọc và ảnh trang đôi trong mục Quản Trị hoặc đẩy trực tiếp từ Xưởng Dàn Chữ.'
                : 'Nội dung tập truyện này đang được cập nhật, vui lòng quay lại sau.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center w-full gap-0">
            {chapter.pages.map((page, index) => (
              <SpreadPageRenderer
                key={page.id}
                page={page}
                index={index}
                widthMode={widthMode}
                showWatermark={!isAdminViewer}
                watermark={readerWatermark}
                onProtectedContextMenu={triggerProtectionToast}
              />
            ))}
          </div>
        )}

        {/* End of Chapter Transition Panel */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="max-w-xl mx-auto px-4 mt-10 mb-6 text-center"
        >
          <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-6 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#2563EB] dark:text-[#3B82F6]">
              Kết thúc Tập {chapter.chapterNumber}
            </p>
            <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              {chapter.title}
            </h2>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {prevChapter && (
                <button
                  type="button"
                  onClick={() => navigateToChapter(prevChapter.chapterNumber)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] dark:hover:border-[#3B82F6] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Tập {prevChapter.chapterNumber}</span>
                </button>
              )}

              {nextChapter ? (
                <button
                  type="button"
                  onClick={() => navigateToChapter(nextChapter.chapterNumber)}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <span>Đọc tiếp Tập {nextChapter.chapterNumber}</span>
                  {canUserReadChapter(currentUser, comic.id, nextChapter.chapterNumber) ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onExitToSeries}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white font-semibold text-sm cursor-pointer"
                >
                  Quay lại trang bộ truyện
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Auto-hide Floating Bottom Navigation Bar */}
      <div
        className={`fixed bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.25rem)] max-w-xl transition-all duration-200 ${
          toolbarVisible ? 'translate-y-0 opacity-100' : 'translate-y-24 opacity-0 pointer-events-none'
        }`}
      >
        <div className="rounded-2xl bg-white/95 dark:bg-[#131C31]/95 backdrop-blur-md border border-[#E2E8F0] dark:border-white/15 shadow-xl px-2 sm:px-3 py-2 flex items-center justify-between gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={!prevChapter}
            onClick={() => prevChapter && navigateToChapter(prevChapter.chapterNumber)}
            className="min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] dark:hover:border-[#3B82F6] disabled:opacity-35 disabled:pointer-events-none inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
            <span className="hidden sm:inline">Tập trước</span>
          </button>

          <select
            aria-label="Chọn nhanh tập truyện"
            value={chapter.chapterNumber}
            onChange={(e) => navigateToChapter(Number(e.target.value))}
            className="flex-1 min-w-0 h-[42px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6] tabular-nums cursor-pointer"
          >
            {sortedChapters.map((ch) => {
              const allowed = canUserReadChapter(currentUser, comic.id, ch.chapterNumber);
              return (
                <option
                  key={ch.id}
                  value={ch.chapterNumber}
                  className="bg-white dark:bg-[#131C31] text-[#0F172A] dark:text-[#F8FAFC]"
                >
                  {allowed ? `Tập ${ch.chapterNumber}` : `🔒 Tập ${ch.chapterNumber} (Đã khóa)`}
                </option>
              );
            })}
          </select>

          <button
            type="button"
            disabled={!nextChapter}
            onClick={() => nextChapter && navigateToChapter(nextChapter.chapterNumber)}
            className="min-h-[42px] px-2.5 sm:px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-xs sm:text-sm font-semibold text-white disabled:opacity-35 disabled:pointer-events-none inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="hidden sm:inline">Tập sau</span>
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="min-w-[42px] min-h-[42px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-[#2563EB] dark:text-[#3B82F6] hover:border-[#2563EB] flex items-center justify-center shrink-0 cursor-pointer"
            title="Lên đầu trang"
            aria-label="Lên đầu trang"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Right-click protection toast */}
      {protectionToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] shadow-lg flex items-center gap-2 whitespace-nowrap">
          <ShieldAlert className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6] shrink-0" />
          <span>Nội dung riêng tư Ngàn Năm Sông Nile Vẫn Chảy — Hạn chế sao chép hình ảnh.</span>
        </div>
      )}
    </div>
  );
};
