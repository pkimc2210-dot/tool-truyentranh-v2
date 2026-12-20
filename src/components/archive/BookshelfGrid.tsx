import React from 'react';
import { BookOpen, Eye, Loader2, Lock, Plus, Search, Unlock } from 'lucide-react';
import type { ArchiveUser, ComicSeries, HomeFilter } from '../../types/archive';
import { formatViews, getUnlockedCountForComic } from '../../services/archiveRepository';
import { RoyalEmblem } from './RoyalEmblem';
import { RoyalImage } from './RoyalImage';

interface BookshelfGridProps {
  comics: ComicSeries[];
  isLoading?: boolean;
  currentUser: ArchiveUser | null;
  searchQuery: string;
  activeFilter: HomeFilter;
  onFilterChange: (filter: HomeFilter) => void;
  onClearSearch: () => void;
  onSelectComic: (comicId: string) => void;
  onAdminCreateFirstComic: () => void;
}

const FILTER_TABS: { id: HomeFilter; label: string }[] = [
  { id: 'latest', label: 'Mới cập nhật' },
  { id: 'hot', label: 'Truyện Hot' },
  { id: 'completed', label: 'Truyện Full' },
];

export const BookshelfGrid: React.FC<BookshelfGridProps> = ({
  comics,
  isLoading = false,
  currentUser,
  searchQuery,
  activeFilter,
  onFilterChange,
  onClearSearch,
  onSelectComic,
  onAdminCreateFirstComic,
}) => {
  const isAdmin = Boolean(currentUser && currentUser.role === 'admin');

  const publishedComics = comics.filter((comic) => !comic.isHidden);

  const visibleComics = publishedComics
    .filter((comic) => {
      if (activeFilter === 'hot') return comic.isHot;
      if (activeFilter === 'completed') return comic.status === 'completed';
      return true;
    })
    .filter((comic) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        comic.title.toLowerCase().includes(q) ||
        comic.author.toLowerCase().includes(q) ||
        comic.genres.some((g) => g.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (activeFilter === 'hot') {
        return b.views - a.views;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-16">
      {/* Section Heading & Mobile/Tablet Filter Bar */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-white/10">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F8FAFC] text-balance">
            Tủ Sách Truyện Tranh
          </h1>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] mt-1">
            Tuyển tập truyện tranh được lưu trữ và cập nhật trực tiếp tại Ngàn Năm Sông Nile Vẫn Chảy.
          </p>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3">
          <div
            className="flex xl:hidden items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-xs overflow-x-auto no-scrollbar"
            role="group"
            aria-label="Lọc danh sách bộ truyện"
          >
            {FILTER_TABS.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onFilterChange(tab.id)}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white'
                      : 'text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="hidden sm:inline-block text-xs font-medium text-[#475569] dark:text-[#CBD5E1] tabular-nums whitespace-nowrap">
            {visibleComics.length} bộ truyện
          </span>
        </div>
      </section>

      {/* Active Search Indicator */}
      {searchQuery.trim() !== '' && (
        <div className="mt-4 flex items-center justify-between gap-3 text-sm text-[#475569] dark:text-[#CBD5E1]">
          <p>
            Kết quả cho{' '}
            <span className="text-[#0F172A] dark:text-[#F8FAFC] font-semibold">
              "{searchQuery}"
            </span>{' '}
            ({visibleComics.length} bộ truyện)
          </p>
          <button
            type="button"
            onClick={onClearSearch}
            className="text-xs font-semibold text-[#2563EB] dark:text-[#3B82F6] hover:underline whitespace-nowrap cursor-pointer"
          >
            Xóa bộ lọc
          </button>
        </div>
      )}

      {/* Loading state while fetching live catalog from Supabase */}
      {isLoading && publishedComics.length === 0 ? (
        <section className="mt-10 bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-10 text-center max-w-md mx-auto">
          <Loader2 className="w-9 h-9 text-[#2563EB] dark:text-[#3B82F6] animate-spin mx-auto mb-3" />
          <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            Đang tải Tủ Sách từ Supabase...
          </h2>
          <p className="text-xs sm:text-sm text-[#475569] dark:text-[#CBD5E1] mt-1.5">
            Đang đồng bộ danh sách truyện và các tập mới nhất từ máy chủ.
          </p>
        </section>
      ) : publishedComics.length === 0 ? (
        <section className="mt-10 bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-8 sm:p-12 text-center max-w-xl mx-auto">
          <RoyalEmblem className="w-20 h-20 mx-auto mb-5" />
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            Tủ sách đang chờ bộ truyện đầu tiên
          </h2>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] mt-2 leading-relaxed">
            {isAdmin
              ? 'Thư viện hiện đang trống. Bạn có thể bắt đầu đăng bộ truyện mới, ảnh bìa và tải lên các tập truyện ngay trong khu vực Quản Trị hoặc đẩy trực tiếp từ Xưởng Dàn Chữ.'
              : 'Các bộ truyện tranh sẽ sớm được đăng tải tại đây. Vui lòng quay lại sau.'}
          </p>

          {isAdmin && (
            <button
              type="button"
              onClick={onAdminCreateFirstComic}
              className="mt-6 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Đăng Bộ Truyện Đầu Tiên</span>
            </button>
          )}
        </section>
      ) : visibleComics.length === 0 ? (
        <div className="mt-10 bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-10 text-center max-w-lg mx-auto">
          <Search className="w-10 h-10 text-[#2563EB]/60 dark:text-[#3B82F6]/70 mx-auto mb-3" />
          <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            Không tìm thấy bộ truyện phù hợp
          </h2>
          <p className="text-sm text-[#475569] dark:text-[#CBD5E1] mt-1.5">
            Thử đổi từ khóa tìm kiếm hoặc chọn bộ lọc khác trên tủ sách.
          </p>
          <button
            type="button"
            onClick={() => {
              onClearSearch();
              onFilterChange('latest');
            }}
            className="mt-5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
          >
            Xem tất cả bộ truyện
          </button>
        </div>
      ) : (
        <section
          aria-label="Danh sách bộ truyện"
          className="mt-6 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-5"
        >
          {visibleComics.map((comic) => {
            const totalChapters = comic.chapters.length;
            const unlockedCount = getUnlockedCountForComic(currentUser, comic);

            return (
              <button
                key={comic.id}
                type="button"
                onClick={() => onSelectComic(comic.id)}
                className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm hover:shadow-md hover:border-[#2563EB] dark:hover:border-[#3B82F6] hover:-translate-y-0.5 rounded-2xl overflow-hidden flex flex-col text-left group transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                {/* 2:3 Vertical Cover Frame */}
                <div className="relative w-full aspect-[2/3] overflow-hidden bg-slate-100 dark:bg-[#0B1120]">
                  <RoyalImage
                    src={comic.coverUrl}
                    alt={comic.title}
                    fallbackTitle={comic.title}
                    className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                  />

                  {/* Top Corner Markers */}
                  <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1.5 pointer-events-none">
                    {comic.isPrivateVip ? (
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/75 text-amber-300 text-[10px] font-semibold tracking-wide backdrop-blur-xs whitespace-nowrap">
                        VIP · Riêng tư
                      </span>
                    ) : (
                      <span />
                    )}

                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide whitespace-nowrap shadow-xs ${
                        comic.status === 'completed'
                          ? 'bg-[#0D9488] text-white'
                          : 'bg-[#2563EB] text-white'
                      }`}
                    >
                      {comic.status === 'completed' ? 'FULL' : 'ĐANG RA'}
                    </span>
                  </div>

                  {/* Bottom Scrim Metadata Strip */}
                  <div className="absolute inset-x-0 bottom-0 pt-10 pb-2.5 px-2.5 sm:px-3 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent flex items-center justify-between text-[11px] sm:text-xs text-white tabular-nums">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <BookOpen className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                      {totalChapters} Tập
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-200">
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      {formatViews(comic.views)}
                    </span>
                  </div>
                </div>

                {/* Below Cover Details */}
                <div className="p-3 sm:p-3.5 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm sm:text-[15px] font-bold text-[#0F172A] dark:text-[#F8FAFC] leading-snug line-clamp-2 group-hover:text-[#2563EB] dark:group-hover:text-[#3B82F6] transition-colors">
                      {comic.title}
                    </h2>
                    <p className="mt-1 text-[11px] sm:text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                      {comic.genres.join(' · ')}
                    </p>
                  </div>

                  {/* Access Status Row */}
                  <div className="pt-2 border-t border-[#E2E8F0] dark:border-white/10 flex items-center justify-between text-[11px] tabular-nums">
                    {isAdmin ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#2563EB] dark:text-[#3B82F6]">
                        <Unlock className="w-3 h-3" />
                        Toàn quyền Admin
                      </span>
                    ) : currentUser ? (
                      unlockedCount > 0 ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#0D9488] dark:text-teal-300">
                          <Unlock className="w-3 h-3" />
                          Đã mở {unlockedCount}/{totalChapters} tập
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                          <Lock className="w-3 h-3" />
                          Chưa cấp quyền
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#475569] dark:text-[#CBD5E1]">
                        <Lock className="w-3 h-3" />
                        Nội dung riêng tư
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </section>
      )}
    </main>
  );
};
