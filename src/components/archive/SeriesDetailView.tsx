import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Crown,
  Edit3,
  Eye,
  Lock,
  Play,
  Search,
  Share2,
  Unlock,
} from 'lucide-react';
import type { ArchiveUser, ComicSeries } from '../../types/archive';
import {
  canUserReadChapter,
  formatViews,
  getUnlockedCountForComic,
} from '../../services/archiveRepository';
import { RoyalImage } from './RoyalImage';

interface SeriesDetailViewProps {
  comic: ComicSeries;
  currentUser: ArchiveUser | null;
  onBackHome: () => void;
  onOpenChapter: (comicId: string, chapterNumber: number) => void;
  onLockedChapterClick: (chapterNumber: number) => void;
  onAdminEditChapter: (comicId: string, chapterNumber: number) => void;
  onAdminShareChapter: (comicId: string, chapterNumber: number) => void;
  onAdminEditComic: (comicId: string) => void;
}

const RANGE_CHUNK = 25;

const GENRE_PILL_STYLES = [
  'bg-blue-50 text-blue-700 border-blue-200/70 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  'bg-pink-50 text-pink-700 border-pink-200/70 dark:bg-pink-500/15 dark:text-pink-300 dark:border-pink-500/30',
  'bg-teal-50 text-teal-700 border-teal-200/70 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30',
];

export const SeriesDetailView: React.FC<SeriesDetailViewProps> = ({
  comic,
  currentUser,
  onBackHome,
  onOpenChapter,
  onLockedChapterClick,
  onAdminEditChapter,
  onAdminShareChapter,
  onAdminEditComic,
}) => {
  const [chapterSearch, setChapterSearch] = useState('');
  const [selectedRangeIndex, setSelectedRangeIndex] = useState<number>(0);

  const isAdmin = Boolean(currentUser && currentUser.role === 'admin');

  const sortedChapters = useMemo(
    () => [...comic.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber),
    [comic.chapters]
  );

  const totalChapters = sortedChapters.length;
  const unlockedCount = getUnlockedCountForComic(currentUser, comic);

  const rangeTabs = useMemo(() => {
    if (totalChapters <= RANGE_CHUNK) return [];
    const tabs: { label: string; start: number; end: number }[] = [];
    for (let i = 0; i < totalChapters; i += RANGE_CHUNK) {
      const startCh = sortedChapters[i].chapterNumber;
      const endCh = sortedChapters[Math.min(i + RANGE_CHUNK - 1, totalChapters - 1)].chapterNumber;
      tabs.push({
        label: `Tập ${startCh}–${endCh}`,
        start: i,
        end: Math.min(i + RANGE_CHUNK, totalChapters),
      });
    }
    return tabs;
  }, [sortedChapters, totalChapters]);

  const displayedChapters = useMemo(() => {
    const q = chapterSearch.trim().toLowerCase();
    if (q) {
      return sortedChapters.filter(
        (ch) =>
          String(ch.chapterNumber).includes(q) ||
          `tập ${ch.chapterNumber}`.includes(q) ||
          ch.title.toLowerCase().includes(q)
      );
    }
    if (rangeTabs.length === 0 || selectedRangeIndex === -1) {
      return sortedChapters;
    }
    const currentTab = rangeTabs[selectedRangeIndex] || rangeTabs[0];
    return sortedChapters.slice(currentTab.start, currentTab.end);
  }, [chapterSearch, rangeTabs, selectedRangeIndex, sortedChapters]);

  const handleStartReading = () => {
    if (sortedChapters.length === 0) return;
    const firstChapter = sortedChapters[0];
    if (canUserReadChapter(currentUser, comic.id, firstChapter.chapterNumber)) {
      onOpenChapter(comic.id, firstChapter.chapterNumber);
    } else {
      onLockedChapterClick(firstChapter.chapterNumber);
    }
  };

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-16">
      {/* Back navigation */}
      <button
        type="button"
        onClick={onBackHome}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#2563EB] dark:hover:text-[#3B82F6] transition-colors mb-4 min-h-[40px] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Quay lại Tủ Sách</span>
      </button>

      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-[#E2E8F0] dark:border-white/10 shadow-sm bg-gradient-to-br from-sky-50 via-white to-blue-50/75 dark:from-[#131C31] dark:via-[#131C31] dark:to-[#1B2B4B] p-5 sm:p-7 lg:p-8">
        {comic.coverUrl && (
          <div
            aria-hidden="true"
            className="hidden md:block absolute -top-8 -right-8 w-80 h-80 rounded-full overflow-hidden opacity-[0.11] dark:opacity-[0.16] blur-xs pointer-events-none select-none"
          >
            <RoyalImage
              src={comic.coverUrl}
              alt=""
              className="w-full h-full object-cover scale-110"
            />
          </div>
        )}

        <div className="relative z-10 flex flex-col md:flex-row gap-6 lg:gap-8 items-center md:items-start">
          <div className="w-44 sm:w-52 md:w-56 shrink-0 rounded-2xl overflow-hidden border border-[#E2E8F0] dark:border-white/15 shadow-lg shadow-slate-900/10 dark:shadow-black/40 aspect-[2/3] bg-white dark:bg-[#0B1120]">
            <RoyalImage
              src={comic.coverUrl}
              alt={comic.title}
              fallbackTitle={comic.title}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0 text-center md:text-left">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#475569] dark:text-[#CBD5E1] mb-2">
              <span
                className={`px-2.5 py-0.5 rounded-full font-semibold ${
                  comic.status === 'completed'
                    ? 'bg-[#CCFBF1] text-[#0D9488] dark:bg-teal-500/20 dark:text-teal-300'
                    : 'bg-blue-100 text-[#2563EB] dark:bg-blue-500/20 dark:text-blue-300'
                }`}
              >
                {comic.status === 'completed' ? 'Full' : 'Đang ra'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{comic.author}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{totalChapters} Tập</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Eye className="w-3.5 h-3.5" />
                {formatViews(comic.views)} lượt xem
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#0F172A] dark:text-[#F8FAFC] leading-tight text-balance">
              {comic.title}
            </h1>

            <div className="mt-3 flex flex-wrap items-center justify-center md:justify-start gap-2">
              {comic.genres.map((genre, idx) => (
                <span
                  key={`${genre}-${idx}`}
                  className={`px-3 py-1 rounded-full text-xs font-medium border ${
                    GENRE_PILL_STYLES[idx % GENRE_PILL_STYLES.length]
                  }`}
                >
                  {genre}
                </span>
              ))}
            </div>

            <p className="mt-4 text-sm sm:text-[15px] text-[#475569] dark:text-[#CBD5E1] leading-relaxed max-w-2xl mx-auto md:mx-0">
              {comic.description}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center md:justify-start gap-3">
              <button
                type="button"
                onClick={handleStartReading}
                disabled={totalChapters === 0}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Đọc ngay Tập {sortedChapters[0]?.chapterNumber ?? 1}</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onAdminEditComic(comic.id)}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] dark:hover:border-[#3B82F6] font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Crown className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                  <span>Quản lý bộ truyện</span>
                </button>
              )}
            </div>

            <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-white/10 flex flex-wrap items-center justify-center md:justify-start gap-x-4 gap-y-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
              {isAdmin ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#2563EB] dark:text-[#3B82F6]">
                  <Unlock className="w-3.5 h-3.5" />
                  Chế độ Quản trị viên: Mở khóa toàn bộ {totalChapters} tập và hỗ trợ chỉnh sửa trực tiếp.
                </span>
              ) : currentUser ? (
                <span className="inline-flex items-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5 text-[#0D9488] dark:text-teal-300" />
                  Tài khoản của bạn hiện được cấp quyền đọc{' '}
                  <strong className="text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                    {unlockedCount}/{totalChapters} tập
                  </strong>
                  .
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                  Đăng nhập tài khoản đã được Admin cấp quyền để mở khóa các tập truyện.
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Episode List Container */}
      <section className="mt-6 bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-4 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0] dark:border-white/10">
          <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#2563EB] dark:text-[#3B82F6]" />
            <span>Danh Sách Tập Truyện</span>
            <span className="text-sm font-sans font-medium text-[#475569] dark:text-[#CBD5E1] tabular-nums">
              ({totalChapters} Tập)
            </span>
          </h2>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-[#475569] dark:text-[#CBD5E1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={chapterSearch}
              onChange={(e) => setChapterSearch(e.target.value)}
              placeholder="Tìm nhanh số tập (VD: 42)..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]"
            />
          </div>
        </div>

        {rangeTabs.length > 0 && !chapterSearch.trim() && (
          <div className="mt-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedRangeIndex(-1)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedRangeIndex === -1
                  ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-xs'
                  : 'bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10 text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Tất cả ({totalChapters})
            </button>
            {rangeTabs.map((tab, idx) => {
              const active = selectedRangeIndex === idx;
              return (
                <button
                  key={tab.label}
                  type="button"
                  onClick={() => setSelectedRangeIndex(idx)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white shadow-xs'
                      : 'bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10 text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {totalChapters === 0 ? (
          <div className="py-12 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
            Bộ truyện này chưa có tập nào được đăng tải.
          </div>
        ) : displayedChapters.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
            Không tìm thấy tập truyện nào khớp với "{chapterSearch}".
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {displayedChapters.map((chapter) => {
              const hasAccess = canUserReadChapter(currentUser, comic.id, chapter.chapterNumber);
              const thumbSrc = chapter.thumbnailUrl || chapter.pages[0]?.src || comic.coverUrl;

              return (
                <div
                  key={chapter.id}
                  className={`rounded-2xl border transition-all overflow-hidden flex flex-col justify-between ${
                    hasAccess
                      ? 'bg-white dark:bg-[#0B1120]/70 border-[#E2E8F0] dark:border-white/10 hover:border-[#2563EB] dark:hover:border-[#3B82F6] hover:shadow-sm'
                      : 'bg-slate-50/90 dark:bg-[#0B1120]/50 border-[#E2E8F0] dark:border-white/10 hover:border-amber-300 dark:hover:border-amber-400/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      hasAccess
                        ? onOpenChapter(comic.id, chapter.chapterNumber)
                        : onLockedChapterClick(chapter.chapterNumber)
                    }
                    className="w-full p-2.5 text-left flex items-center gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-2xl"
                  >
                    <div className="relative w-[68px] sm:w-[74px] aspect-[2/3] rounded-xl overflow-hidden shrink-0 bg-slate-100 dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-xs">
                      <RoyalImage
                        src={thumbSrc}
                        alt={`Ảnh đại diện Tập ${chapter.chapterNumber}`}
                        fallbackTitle={`Tập ${chapter.chapterNumber}`}
                        className={`w-full h-full object-cover object-top transition-transform duration-200 ${
                          hasAccess ? '' : 'opacity-65 blur-[0.6px]'
                        }`}
                      />
                      {!hasAccess && (
                        <div className="absolute inset-0 bg-slate-950/35 flex items-center justify-center">
                          <span className="w-7 h-7 rounded-full bg-white/90 dark:bg-slate-900/90 text-amber-600 dark:text-amber-300 flex items-center justify-center shadow-xs">
                            <Lock className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums truncate">
                          Tập {chapter.chapterNumber}
                        </span>
                        <span className="text-[11px] text-[#475569] dark:text-[#CBD5E1] tabular-nums shrink-0">
                          {chapter.pages.length || chapter.pageCount || 0} trang
                        </span>
                      </div>

                      {chapter.title && (
                        <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                          {chapter.title}
                        </p>
                      )}

                      <div className="pt-0.5">
                        {hasAccess ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#CCFBF1] dark:bg-teal-500/20 text-[#0D9488] dark:text-teal-300 text-[11px] font-semibold">
                            <Unlock className="w-3 h-3" />
                            <span>Đã mở khóa</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] font-medium">
                            <Lock className="w-3 h-3 shrink-0" />
                            <span className="truncate">Đã khóa • Yêu cầu quyền</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {isAdmin && (
                    <div className="grid grid-cols-2 border-t border-[#E2E8F0] dark:border-white/10 bg-slate-50/70 dark:bg-[#131C31]/70 divide-x divide-[#E2E8F0] dark:divide-white/10">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdminEditChapter(comic.id, chapter.chapterNumber);
                        }}
                        className="py-1.5 px-2.5 text-xs font-semibold text-[#2563EB] dark:text-[#3B82F6] hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Sửa tập</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAdminShareChapter(comic.id, chapter.chapterNumber);
                        }}
                        className="py-1.5 px-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Chia sẻ</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};
