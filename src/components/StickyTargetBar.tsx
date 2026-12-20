import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Edit3,
  Layers,
  Loader2,
  Pin,
  Plus,
  Rocket,
  X,
} from 'lucide-react';
import { isCloudinaryConfigured, slugifySegment } from '../services/cloudinaryMedia';
import {
  loadStickyTargetWorkspace,
  saveStickyTargetWorkspace,
  type StickyTargetWorkspace,
} from '../services/stickyTargetStore';
import {
  createChapterInSupabase,
  createStoryInSupabase,
  getMaxPageOrderFromSupabase,
  isValidUuid,
} from '../services/supabaseArchive';
import { getMissingSupabaseEnvVars, isSupabaseConfigured } from '../services/supabaseClient';
import type { ComicChapter, ComicSeries } from '../types/archive';

interface StickyTargetBarProps {
  comics: ComicSeries[];
  canPushCurrentPage: boolean;
  isPushing: boolean;
  pushStatusText: string | null;
  lastPushedError: string | null;
  nextPageHint: number | null;
  stickyTarget: StickyTargetWorkspace | null;
  onChangeStickyTarget: (target: StickyTargetWorkspace) => void;
  onSyncNextPageHint: (nextOrder: number | null) => void;
  onPushCurrentPageAppend: (target: StickyTargetWorkspace) => Promise<void>;
  onStoryCreated: (comic: ComicSeries) => void;
  onChapterCreated: (storyId: string, chapter: ComicChapter) => void;
  onNotify: (message: string) => void;
}

export const StickyTargetBar: React.FC<StickyTargetBarProps> = ({
  comics,
  canPushCurrentPage,
  isPushing,
  pushStatusText,
  lastPushedError,
  nextPageHint,
  stickyTarget,
  onChangeStickyTarget,
  onSyncNextPageHint,
  onPushCurrentPageAppend,
  onStoryCreated,
  onChapterCreated,
  onNotify,
}) => {
  const [isEditingTarget, setIsEditingTarget] = useState<boolean>(() => !loadStickyTargetWorkspace());
  const [draftStoryId, setDraftStoryId] = useState<string>(
    stickyTarget?.activeStoryId || comics[0]?.id || ''
  );
  const [draftChapterMode, setDraftChapterMode] = useState<'existing' | 'new'>('existing');
  const [draftChapterId, setDraftChapterId] = useState<string>(
    stickyTarget?.activeChapterId || ''
  );
  const [newChapterNum, setNewChapterNum] = useState<number>(1);
  const [newChapterTitle, setNewChapterTitle] = useState<string>('Tập 1');

  const [creatingStoryMode, setCreatingStoryMode] = useState(false);
  const [newStoryTitle, setNewStoryTitle] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedDraftStory = useMemo(
    () => comics.find((c) => c.id === draftStoryId) || comics[0] || null,
    [comics, draftStoryId]
  );

  const sortedDraftChapters = useMemo(
    () =>
      selectedDraftStory
        ? [...selectedDraftStory.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
        : [],
    [selectedDraftStory]
  );

  // Sync draft selectors whenever opening target editor or comics list hydrates
  useEffect(() => {
    if (!draftStoryId && comics[0]?.id) {
      setDraftStoryId(stickyTarget?.activeStoryId || comics[0].id);
    }
  }, [comics, draftStoryId, stickyTarget?.activeStoryId]);

  useEffect(() => {
    if (!selectedDraftStory) return;
    if (sortedDraftChapters.length === 0) {
      setDraftChapterMode('new');
      setNewChapterNum(1);
      setNewChapterTitle('Tập 1');
      setDraftChapterId('');
      return;
    }

    const matchById = sortedDraftChapters.find((ch) => ch.id === draftChapterId);
    if (!matchById && draftChapterMode === 'existing') {
      const latest = sortedDraftChapters[sortedDraftChapters.length - 1];
      setDraftChapterId(latest.id);
    }
    const maxNum = sortedDraftChapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0);
    setNewChapterNum(maxNum + 1);
    setNewChapterTitle(`Tập ${maxNum + 1}`);
  }, [selectedDraftStory?.id, sortedDraftChapters.length]);

  // Keep live next page hint synced from Supabase (or local fallback) whenever stickyTarget changes
  useEffect(() => {
    if (!stickyTarget) {
      onSyncNextPageHint(null);
      return;
    }
    let cancelled = false;

    const loadHint = async () => {
      if (!isSupabaseConfigured()) {
        if (!cancelled) onSyncNextPageHint(null);
        return;
      }
      if (!isValidUuid(stickyTarget.activeChapterId)) {
        if (!cancelled) {
          onSyncNextPageHint(null);
          setLocalError(
            'Vị trí đích cũ chưa đồng bộ trên Supabase. Hãy bấm "Đổi vị trí đích" để chọn lại Bộ truyện và Tập trên Supabase.'
          );
        }
        return;
      }
      try {
        const maxOrder = await getMaxPageOrderFromSupabase(stickyTarget.activeChapterId);
        if (!cancelled) {
          setLocalError(null);
          onSyncNextPageHint(maxOrder + 1);
        }
      } catch (err) {
        console.error('[StickyTargetBar] Không kiểm tra được số trang hiện có trên Supabase:', err);
        if (!cancelled) {
          onSyncNextPageHint(null);
          setLocalError(
            err instanceof Error
              ? err.message
              : 'Không thể kết nối Supabase để kiểm tra trang hiện có.'
          );
        }
      }
    };

    void loadHint();
    return () => {
      cancelled = true;
    };
  }, [stickyTarget?.activeChapterId, stickyTarget?.activeStoryId]);

  const handleOpenChangeTarget = () => {
    setLocalError(null);
    setCreatingStoryMode(false);
    if (stickyTarget) {
      setDraftStoryId(stickyTarget.activeStoryId);
      setDraftChapterId(stickyTarget.activeChapterId);
      setDraftChapterMode('existing');
    }
    setIsEditingTarget(true);
  };

  const handleCreateQuickStory = async () => {
    const cleanTitle = newStoryTitle.trim();
    if (!cleanTitle) {
      setLocalError('Vui lòng nhập tên bộ truyện mới.');
      return;
    }
    setSavingTarget(true);
    setLocalError(null);
    try {
      if (!isSupabaseConfigured()) {
        const missing = getMissingSupabaseEnvVars();
        throw new Error(
          `Chưa cấu hình biến môi trường Supabase (${missing.join(', ')}). Không thể tạo bộ truyện mới để đồng bộ giữa các thiết bị.`
        );
      }
      const created = await createStoryInSupabase({
        title: cleanTitle,
        author: 'Ngàn Năm Sông Nile',
        coverUrl: '',
        description: 'Tác phẩm được dàn chữ và xuất bản từ Xưởng Dàn Chữ.',
        genres: ['Cổ đại'],
        status: 'ongoing',
        isPrivateVip: true,
        isHot: false,
        isHidden: false,
      });
      onStoryCreated(created);
      setDraftStoryId(created.id);
      setDraftChapterMode('new');
      setNewChapterNum(1);
      setNewChapterTitle('Tập 1');
      setCreatingStoryMode(false);
      setNewStoryTitle('');
      onNotify(
        `Đã tạo bộ truyện "${created.title}" trên Supabase. Hãy chọn Tập đích rồi bấm Cố định.`
      );
    } catch (err) {
      console.error('[StickyTargetBar] Lỗi tạo bộ truyện trên Supabase:', err);
      setLocalError(
        err instanceof Error ? err.message : 'Không thể tạo bộ truyện mới trên Supabase.'
      );
    } finally {
      setSavingTarget(false);
    }
  };

  const handleLockTarget = async () => {
    if (!selectedDraftStory) {
      setLocalError('Vui lòng chọn hoặc tạo một bộ truyện trước.');
      return;
    }
    setSavingTarget(true);
    setLocalError(null);
    try {
      if (!isSupabaseConfigured()) {
        const missing = getMissingSupabaseEnvVars();
        throw new Error(
          `Chưa cấu hình biến môi trường Supabase (${missing.join(', ')}). Không thể cố định đích xuất ảnh.`
        );
      }
      let targetChapter: ComicChapter | null = null;

      if (draftChapterMode === 'new') {
        const safeNum = Math.max(1, Math.floor(Number(newChapterNum) || 1));
        const safeTitle = newChapterTitle.trim() || `Tập ${safeNum}`;
        targetChapter = await createChapterInSupabase({
          storyId: selectedDraftStory.id,
          chapterNumber: safeNum,
          title: safeTitle,
        });
        onChapterCreated(selectedDraftStory.id, targetChapter);
      } else {
        targetChapter =
          sortedDraftChapters.find((ch) => ch.id === draftChapterId) ||
          sortedDraftChapters[sortedDraftChapters.length - 1] ||
          null;
      }

      if (!targetChapter) {
        setLocalError('Vui lòng chọn một tập truyện hoặc chuyển sang Tạo Tập Mới.');
        return;
      }

      const nextTarget: StickyTargetWorkspace = {
        activeStoryId: selectedDraftStory.id,
        activeStoryTitle: selectedDraftStory.title,
        activeStorySlug: slugifySegment(selectedDraftStory.title, 'bo-truyen'),
        activeChapterId: targetChapter.id,
        activeChapterTitle: targetChapter.title || `Tập ${targetChapter.chapterNumber}`,
        activeChapterNumber: targetChapter.chapterNumber,
        activeChapterSlug: `tap-${targetChapter.chapterNumber}`,
      };

      saveStickyTargetWorkspace(nextTarget);
      onChangeStickyTarget(nextTarget);
      setIsEditingTarget(false);
      onNotify(
        `Đã cố định đích xuất ảnh trên Supabase: ${nextTarget.activeStoryTitle} — ${nextTarget.activeChapterTitle}`
      );
    } catch (err) {
      console.error('[StickyTargetBar] Lỗi cố định đích trên Supabase:', err);
      setLocalError(
        err instanceof Error ? err.message : 'Không thể lưu vị trí đích lên Supabase.'
      );
    } finally {
      setSavingTarget(false);
    }
  };

  const cloudReady = isSupabaseConfigured() && isCloudinaryConfigured();

  return (
    <div className="shrink-0 bg-[#151821] border-b border-[#2A2F3D] px-3 py-1.5 text-xs text-[#E2E8F0]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Locked Sticky Target Badge OR Target Picker */}
        {!isEditingTarget && stickyTarget ? (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold max-w-full">
              <Pin className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span className="truncate">
                Đang xuất tới:{' '}
                <strong className="text-white">{stickyTarget.activeStoryTitle}</strong> —{' '}
                <strong className="text-emerald-200">{stickyTarget.activeChapterTitle}</strong>
              </span>
            </div>

            {nextPageHint !== null && (
              <span className="px-2 py-1 rounded-md bg-[#1F2430] border border-[#333B4D] text-[11px] font-mono font-semibold text-sky-300 tabular-nums">
                Trang kế tiếp: #{nextPageHint}
              </span>
            )}

            <button
              type="button"
              disabled={isPushing}
              onClick={handleOpenChangeTarget}
              className="h-7 px-2.5 rounded-md bg-[#232836] hover:bg-[#2D3345] disabled:opacity-50 border border-[#384056] text-[#CBD5E1] hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Edit3 className="w-3 h-3" />
              <span>Đổi vị trí đích</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 shrink-0">
              <Pin className="w-3.5 h-3.5" />
              <span>Chọn vị trí đích cố định:</span>
            </span>

            {!creatingStoryMode ? (
              <div className="inline-flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <select
                  value={selectedDraftStory?.id || ''}
                  onChange={(e) => {
                    if (e.target.value === '__create_story__') {
                      setCreatingStoryMode(true);
                    } else {
                      setDraftStoryId(e.target.value);
                      setDraftChapterId('');
                    }
                  }}
                  className="h-7 px-2 rounded-md bg-[#0E1118] border border-[#384056] text-[#F8FAFC] text-[11px] font-medium max-w-[200px]"
                >
                  {comics.length === 0 && <option value="">Chưa có bộ truyện</option>}
                  {comics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                  <option value="__create_story__">+ Tạo Bộ Truyện Mới...</option>
                </select>
                <button
                  type="button"
                  onClick={() => setCreatingStoryMode(true)}
                  title="Tạo bộ truyện mới"
                  className="h-7 px-2 rounded-md bg-[#232836] hover:bg-[#2D3345] border border-[#384056] text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span className="hidden sm:inline">Truyện mới</span>
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={newStoryTitle}
                  onChange={(e) => setNewStoryTitle(e.target.value)}
                  placeholder="Nhập tên bộ truyện mới..."
                  className="h-7 px-2 rounded-md bg-[#0E1118] border border-sky-500/60 text-white text-[11px] w-44"
                />
                <button
                  type="button"
                  disabled={savingTarget}
                  onClick={() => void handleCreateQuickStory()}
                  className="h-7 px-2.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {savingTarget ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                  <span>Tạo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingStoryMode(false)}
                  className="h-7 px-1.5 rounded-md bg-[#232836] text-slate-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Chapter Selector / Create New Chapter */}
            {selectedDraftStory && !creatingStoryMode && (
              <div className="inline-flex flex-wrap items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <select
                  value={draftChapterMode === 'new' ? '__new__' : draftChapterId}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setDraftChapterMode('new');
                    } else {
                      setDraftChapterMode('existing');
                      setDraftChapterId(e.target.value);
                    }
                  }}
                  className="h-7 px-2 rounded-md bg-[#0E1118] border border-[#384056] text-[#F8FAFC] text-[11px] font-medium max-w-[220px]"
                >
                  <option value="__new__">+ Tạo Tập Mới</option>
                  {sortedDraftChapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      Tập {ch.chapterNumber} — {ch.title} ({ch.pages.length || ch.pageCount || 0} trang)
                    </option>
                  ))}
                </select>

                {draftChapterMode === 'new' && (
                  <>
                    <input
                      type="number"
                      min={1}
                      value={newChapterNum}
                      onChange={(e) => {
                        const n = Math.max(1, Number(e.target.value) || 1);
                        setNewChapterNum(n);
                        setNewChapterTitle(`Tập ${n}`);
                      }}
                      title="Số tập"
                      className="h-7 w-14 px-2 rounded-md bg-[#0E1118] border border-[#384056] text-white text-[11px] font-bold tabular-nums"
                    />
                    <input
                      type="text"
                      value={newChapterTitle}
                      onChange={(e) => setNewChapterTitle(e.target.value)}
                      placeholder="Tên tập (VD: Tập 1)"
                      className="h-7 w-32 px-2 rounded-md bg-[#0E1118] border border-[#384056] text-white text-[11px]"
                    />
                  </>
                )}

                <button
                  type="button"
                  disabled={savingTarget}
                  onClick={() => void handleLockTarget()}
                  className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {savingTarget ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Pin className="w-3 h-3" />
                  )}
                  <span>Cố định vị trí đích</span>
                </button>

                {stickyTarget && (
                  <button
                    type="button"
                    onClick={() => setIsEditingTarget(false)}
                    className="h-7 px-2 rounded-md bg-[#232836] hover:bg-[#2D3345] text-slate-300 text-[11px] cursor-pointer"
                  >
                    Hủy
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Right: Strict 1-Click Append Button ("Lưu & Đẩy sang Tủ Sách") */}
        <div className="flex items-center gap-2 shrink-0">
          {!cloudReady && (
            <span
              title="Điền 4 biến môi trường VITE_CLOUDINARY_* và VITE_SUPABASE_* trên Vercel / Cloudflare Pages để bật đồng bộ đám mây."
              className="hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-medium"
            >
              Chưa cấu hình khóa Cloudinary/Supabase (.env)
            </span>
          )}

          <button
            type="button"
            disabled={isPushing || !canPushCurrentPage || !stickyTarget}
            onClick={() => stickyTarget && void onPushCurrentPageAppend(stickyTarget)}
            title={
              !stickyTarget
                ? 'Hãy chọn và cố định Bộ truyện + Tập đích trước khi đẩy trang'
                : 'Tự động lấy MAX(page_order) từ Supabase, xuất ảnh PNG nguyên gốc không nén mất dữ liệu lên Cloudinary và nối tiếp vào cuối tập — tuyệt đối không ghi đè trang cũ'
            }
            className={`h-8 px-3 rounded-md text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              isPushing
                ? 'bg-sky-700 text-white cursor-wait'
                : canPushCurrentPage && stickyTarget
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm cursor-pointer'
                  : 'bg-[#1F2430] text-[#64748B] border border-[#2E3444] cursor-not-allowed'
            }`}
          >
            {isPushing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Rocket className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isPushing ? pushStatusText || 'Đang kiểm tra trang hiện có...' : 'Lưu & Đẩy sang Tủ Sách'}</span>
          </button>
        </div>
      </div>

      {(localError || lastPushedError) && (
        <div className="mt-1.5 px-2.5 py-1.5 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-200 text-[11px] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
          <span>{localError || lastPushedError}</span>
        </div>
      )}
    </div>
  );
};
