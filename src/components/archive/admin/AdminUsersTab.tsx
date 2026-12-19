import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Lock,
  Search,
  Square,
  Unlock,
  User,
} from 'lucide-react';
import type { ArchiveUser, ComicSeries } from '../../../types/archive';

interface AdminUsersTabProps {
  users: ArchiveUser[];
  comics: ComicSeries[];
  onToggleChapterPermission: (userId: string, comicId: string, chapterNumber: number) => void;
  onUnlockAllForComic: (userId: string, comicId: string) => void;
  onLockAllForComic: (userId: string, comicId: string) => void;
  onNotify: (message: string) => void;
}

const CHUNK_SIZE = 25;

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({
  users,
  comics,
  onToggleChapterPermission,
  onUnlockAllForComic,
  onLockAllForComic,
  onNotify,
}) => {
  const readers = useMemo(() => users.filter((u) => u.role === 'reader'), [users]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>(readers[0]?.id || '');
  const [expandedComicIds, setExpandedComicIds] = useState<Record<string, boolean>>(() =>
    comics[0] ? { [comics[0].id]: true } : {}
  );
  const [comicRangeIndex, setComicRangeIndex] = useState<Record<string, number>>({});

  const filteredReaders = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return readers;
    return readers.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [readers, userSearch]);

  const selectedReader =
    readers.find((u) => u.id === selectedUserId) || filteredReaders[0] || null;

  const toggleComicExpand = (comicId: string) => {
    setExpandedComicIds((prev) => ({ ...prev, [comicId]: !prev[comicId] }));
  };

  const countTotalUnlocked = (user: ArchiveUser) => {
    return comics.reduce((sum, comic) => {
      const granted = new Set(user.permissions[comic.id] || []);
      return sum + comic.chapters.filter((ch) => granted.has(ch.chapterNumber)).length;
    }, 0);
  };

  const totalLibraryChapters = useMemo(
    () => comics.reduce((sum, c) => sum + c.chapters.length, 0),
    [comics]
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
          Quản Lý Người Dùng &amp; Cấp Quyền Đọc ({readers.length} Độc giả)
        </h2>
        <p className="text-xs sm:text-sm text-[#475569] dark:text-[#CBD5E1] mt-0.5">
          Chọn tài khoản độc giả để mở khóa nhanh toàn bộ một bộ truyện hoặc tick chọn riêng lẻ từng tập.
        </p>
      </div>

      {readers.length === 0 ? (
        <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-10 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
          Chưa có tài khoản độc giả nào đăng ký. Khi độc giả tạo tài khoản mới, danh sách sẽ hiển thị tại đây để bạn duyệt mở quyền.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5 items-start">
          <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#475569] dark:text-[#CBD5E1] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Tìm tên hoặc email độc giả..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]"
              />
            </div>

            <div className="space-y-2 max-h-[420px] lg:max-h-[640px] overflow-y-auto pr-1">
              {filteredReaders.map((reader) => {
                const isSelected = selectedReader?.id === reader.id;
                const unlockedTotal = countTotalUnlocked(reader);

                return (
                  <button
                    key={reader.id}
                    type="button"
                    onClick={() => setSelectedUserId(reader.id)}
                    className={`w-full min-h-[62px] p-3 rounded-xl border text-left transition-all flex items-center gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-500/15 border-[#2563EB] dark:border-[#3B82F6] shadow-xs'
                        : 'bg-[#F8FAFC] dark:bg-[#0B1120] border-[#E2E8F0] dark:border-white/10 hover:border-[#2563EB]/50'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-500/20 text-[#2563EB] dark:text-blue-300 flex items-center justify-center text-sm font-bold shrink-0">
                      {reader.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                        {reader.name}
                      </p>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                        {reader.email}
                      </p>
                      <p className="text-[11px] font-medium mt-0.5 tabular-nums">
                        {unlockedTotal > 0 ? (
                          <span className="text-[#0D9488] dark:text-teal-300">
                            Đã mở {unlockedTotal}/{totalLibraryChapters} tập
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-300">
                            Đang khóa toàn bộ tập
                          </span>
                        )}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedReader && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-blue-500/20 flex items-center justify-center text-[#2563EB] dark:text-blue-300 shrink-0">
                    <User className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                      {selectedReader.name}
                    </h3>
                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                      {selectedReader.email}
                    </p>
                  </div>
                </div>

                <div className="text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                  Tổng quyền hiện tại:{' '}
                  <strong className="text-[#0D9488] dark:text-teal-300">
                    {countTotalUnlocked(selectedReader)}/{totalLibraryChapters} tập
                  </strong>
                </div>
              </div>

              {comics.length === 0 ? (
                <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-8 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
                  Chưa có bộ truyện nào để cấp quyền.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {comics.map((comic) => {
                    const sortedChapters = [...comic.chapters].sort(
                      (a, b) => a.chapterNumber - b.chapterNumber
                    );
                    const grantedSet = new Set(selectedReader.permissions[comic.id] || []);
                    const unlockedInComic = sortedChapters.filter((ch) =>
                      grantedSet.has(ch.chapterNumber)
                    ).length;
                    const isExpanded = Boolean(expandedComicIds[comic.id]);

                    const total = sortedChapters.length;
                    const chunks: { label: string; start: number; end: number }[] = [];
                    if (total > CHUNK_SIZE) {
                      for (let i = 0; i < total; i += CHUNK_SIZE) {
                        const s = sortedChapters[i].chapterNumber;
                        const e =
                          sortedChapters[Math.min(i + CHUNK_SIZE - 1, total - 1)].chapterNumber;
                        chunks.push({
                          label: `Tập ${s}–${e}`,
                          start: i,
                          end: Math.min(i + CHUNK_SIZE, total),
                        });
                      }
                    }

                    const activeChunkIdx = comicRangeIndex[comic.id] ?? -1;
                    const displayedChapters =
                      chunks.length > 0 && activeChunkIdx >= 0 && chunks[activeChunkIdx]
                        ? sortedChapters.slice(
                            chunks[activeChunkIdx].start,
                            chunks[activeChunkIdx].end
                          )
                        : sortedChapters;

                    return (
                      <div
                        key={comic.id}
                        className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl overflow-hidden"
                      >
                        <div className="p-4 flex flex-col gap-3">
                          <div className="flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => toggleComicExpand(comic.id)}
                              className="flex-1 text-left min-w-0 cursor-pointer"
                            >
                              <div className="flex items-center gap-2">
                                <h4 className="font-display text-base font-bold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                                  {comic.title}
                                </h4>
                                {comic.isHidden && (
                                  <span className="text-[11px] font-medium text-rose-600 dark:text-rose-300 shrink-0">
                                    (Đang ẩn)
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5 tabular-nums">
                                Đang mở{' '}
                                <span
                                  className={
                                    unlockedInComic === total && total > 0
                                      ? 'text-[#0D9488] dark:text-teal-300 font-semibold'
                                      : unlockedInComic > 0
                                        ? 'text-[#2563EB] dark:text-[#3B82F6] font-semibold'
                                        : 'text-amber-700 dark:text-amber-300 font-medium'
                                  }
                                >
                                  {unlockedInComic}/{total} tập
                                </span>
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleComicExpand(comic.id)}
                              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center text-[#0F172A] dark:text-[#F8FAFC] shrink-0 cursor-pointer"
                              aria-label={
                                isExpanded ? 'Thu gọn danh sách tập' : 'Mở rộng danh sách tập'
                              }
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onUnlockAllForComic(selectedReader.id, comic.id);
                                onNotify(
                                  `Đã mở khóa tất cả ${total} tập của "${comic.title}" cho ${selectedReader.name}.`
                                );
                              }}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#CCFBF1] dark:bg-teal-500/20 border border-teal-300 dark:border-teal-500/40 text-xs font-semibold text-[#0D9488] dark:text-teal-300 hover:brightness-95 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              <span>Mở khóa tất cả các tập của bộ này</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                onLockAllForComic(selectedReader.id, comic.id);
                                onNotify(
                                  `Đã khóa toàn bộ các tập của "${comic.title}" đối với ${selectedReader.name}.`
                                );
                              }}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>Khóa tất cả</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleComicExpand(comic.id)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                            >
                              {isExpanded ? 'Ẩn bảng tick tập' : 'Chọn từng tập lẻ'}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-4 pt-3 border-t border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-[#0B1120]/60 space-y-3">
                            {chunks.length > 0 && (
                              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setComicRangeIndex((prev) => ({ ...prev, [comic.id]: -1 }))
                                  }
                                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                                    activeChunkIdx === -1
                                      ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white'
                                      : 'bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 text-[#475569] dark:text-[#CBD5E1]'
                                  }`}
                                >
                                  Tất cả ({total})
                                </button>
                                {chunks.map((chunk, idx) => (
                                  <button
                                    key={chunk.label}
                                    type="button"
                                    onClick={() =>
                                      setComicRangeIndex((prev) => ({ ...prev, [comic.id]: idx }))
                                    }
                                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                                      activeChunkIdx === idx
                                        ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white'
                                        : 'bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 text-[#475569] dark:text-[#CBD5E1]'
                                    }`}
                                  >
                                    {chunk.label}
                                  </button>
                                ))}
                              </div>
                            )}

                            {total === 0 ? (
                              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] py-3">
                                Bộ truyện này chưa có tập nào được đăng.
                              </p>
                            ) : (
                              <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-8 gap-2">
                                {displayedChapters.map((ch) => {
                                  const checked = grantedSet.has(ch.chapterNumber);
                                  return (
                                    <button
                                      key={ch.id}
                                      type="button"
                                      onClick={() =>
                                        onToggleChapterPermission(
                                          selectedReader.id,
                                          comic.id,
                                          ch.chapterNumber
                                        )
                                      }
                                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 tabular-nums transition-colors cursor-pointer ${
                                        checked
                                          ? 'bg-[#CCFBF1] dark:bg-teal-500/20 border-teal-400 dark:border-teal-500/50 text-[#0F172A] dark:text-[#F8FAFC]'
                                          : 'bg-white dark:bg-[#131C31] border-[#E2E8F0] dark:border-white/10 text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB]'
                                      }`}
                                    >
                                      {checked ? (
                                        <CheckSquare className="w-3.5 h-3.5 text-[#0D9488] dark:text-teal-300 shrink-0" />
                                      ) : (
                                        <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      )}
                                      <span>Tập {ch.chapterNumber}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
