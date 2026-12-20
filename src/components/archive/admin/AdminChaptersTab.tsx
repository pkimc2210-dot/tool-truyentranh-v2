import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  ClipboardPaste,
  Copy,
  GripVertical,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Square,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  detectOrientation,
  measureImageDimensions,
  processUploadedImageFile,
} from '../../../services/mediaStore';
import { fetchChapterPagesFromSupabase } from '../../../services/supabaseArchive';
import type {
  ComicChapter,
  ComicPage as ArchiveComicPage,
  ComicSeries,
  PageOrientation,
} from '../../../types/archive';
import { ConfirmDialog } from '../../ConfirmDialog';
import { RoyalImage } from '../RoyalImage';

interface AdminChaptersTabProps {
  comics: ComicSeries[];
  initialComicId?: string;
  initialChapterNumber?: number;
  onSaveChapter: (
    comicId: string,
    chapter: ComicChapter,
    isNew: boolean,
    onProgress?: (statusText: string) => void
  ) => Promise<ComicChapter>;
  onDeleteChapter: (comicId: string, chapterNumber: number) => Promise<void>;
  onShareChapter?: (comicId: string, chapterNumber: number) => void;
  onNotify: (message: string) => void;
}

export const AdminChaptersTab: React.FC<AdminChaptersTabProps> = ({
  comics,
  initialComicId,
  initialChapterNumber,
  onSaveChapter,
  onDeleteChapter,
  onShareChapter,
  onNotify,
}) => {
  const [selectedComicId, setSelectedComicId] = useState<string>(
    initialComicId && comics.some((c) => c.id === initialComicId)
      ? initialComicId
      : comics[0]?.id || ''
  );

  const selectedComic = useMemo(
    () => comics.find((c) => c.id === selectedComicId) || comics[0],
    [comics, selectedComicId]
  );

  const sortedChapters = useMemo(
    () =>
      selectedComic
        ? [...selectedComic.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
        : [],
    [selectedComic]
  );

  const [mode, setMode] = useState<'new' | 'edit'>(
    initialChapterNumber ? 'edit' : sortedChapters.length > 0 ? 'edit' : 'new'
  );
  const [editingChapterNumber, setEditingChapterNumber] = useState<number>(
    initialChapterNumber || sortedChapters[0]?.chapterNumber || 1
  );

  const [chapterNumInput, setChapterNumInput] = useState<number>(1);
  const [chapterTitleInput, setChapterTitleInput] = useState<string>('');
  const [thumbnailUrl, setThumbnailUrl] = useState<string>('');
  const [pages, setPages] = useState<ArchiveComicPage[]>([]);
  const [isLoadingCloudPages, setIsLoadingCloudPages] = useState(false);
  const [cloudPagesLoadError, setCloudPagesLoadError] = useState<string | null>(null);
  const [isSavingChapter, setIsSavingChapter] = useState(false);
  const [saveProgressText, setSaveProgressText] = useState<string | null>(null);
  const [saveChapterError, setSaveChapterError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [confirmDeleteChapter, setConfirmDeleteChapter] = useState(false);

  // Batch Page Management State
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [editingNumberIdx, setEditingNumberIdx] = useState<number | null>(null);
  const [jumpNumberDraft, setJumpNumberDraft] = useState('');
  const [insertSlotIdx, setInsertSlotIdx] = useState<number | null>(null);
  const [confirmDeleteState, setConfirmDeleteState] = useState<{
    ids: string[];
    title: string;
    description: string;
  } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    pages: ArchiveComicPage[];
    message: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetPageId = useRef<string | null>(null);
  const insertFilesInputRef = useRef<HTMLInputElement>(null);
  const pendingInsertIndexRef = useRef<number>(0);

  useEffect(() => {
    if (!selectedComic) return;
    let cancelled = false;
    setCloudPagesLoadError(null);
    if (mode === 'edit') {
      const target =
        sortedChapters.find((c) => c.chapterNumber === editingChapterNumber) ||
        sortedChapters[sortedChapters.length - 1];
      if (target) {
        setEditingChapterNumber(target.chapterNumber);
        setChapterNumInput(target.chapterNumber);
        setChapterTitleInput(target.title);
        setThumbnailUrl(target.thumbnailUrl || '');
        setSaveChapterError(null);
        // Always fetch the latest pages directly from Supabase BEFORE allowing edits/saves
        setPages([]);
        setIsLoadingCloudPages(true);
        void (async () => {
          try {
            const cloudPages = await fetchChapterPagesFromSupabase(target.id);
            if (!cancelled) {
              setPages(cloudPages);
              setIsLoadingCloudPages(false);
            }
          } catch (err) {
            console.error('[AdminChaptersTab] Failed to load Supabase pages:', err);
            if (!cancelled) {
              const detail = err instanceof Error ? err.message : String(err);
              setCloudPagesLoadError(
                `Không tải được danh sách trang của Tập ${target.chapterNumber} từ Supabase (${detail}). Đã tạm khóa nút Lưu để tránh ghi đè mất ảnh cũ.`
              );
              setIsLoadingCloudPages(false);
            }
          }
        })();
      } else {
        setMode('new');
        setChapterNumInput(1);
        setChapterTitleInput('Tập 1');
        setThumbnailUrl('');
        setPages([]);
        setIsLoadingCloudPages(false);
      }
    } else {
      const maxNum = sortedChapters.reduce((max, c) => Math.max(max, c.chapterNumber), 0);
      setChapterNumInput(maxNum + 1);
      setChapterTitleInput(`Tập ${maxNum + 1}`);
      setThumbnailUrl('');
      setPages([]);
      setIsLoadingCloudPages(false);
    }
    setConfirmDeleteChapter(false);
    setSelectedPageIds(new Set());
    setLastSelectedIdx(null);
    setInsertSlotIdx(null);
    return () => {
      cancelled = true;
    };
  }, [selectedComic?.id, mode, editingChapterNumber]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const triggerUndoToast = (prevPages: ArchiveComicPage[], message: string) => {
    setUndoSnapshot({ pages: prevPages, message });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoSnapshot(null);
    }, 6000);
  };

  const handleUndoDelete = () => {
    if (!undoSnapshot) return;
    setPages(undoSnapshot.pages);
    setUndoSnapshot(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    onNotify('Đã khôi phục lại các trang vừa xóa.');
  };

  const handleComicDropdownChange = (nextComicId: string) => {
    setSelectedComicId(nextComicId);
    const nextComic = comics.find((c) => c.id === nextComicId);
    if (nextComic && nextComic.chapters.length > 0) {
      const latest = [...nextComic.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
      setMode('edit');
      setEditingChapterNumber(latest[latest.length - 1].chapterNumber);
    } else {
      setMode('new');
    }
  };

  const handleStartNewChapter = () => {
    setMode('new');
    const maxNum = sortedChapters.reduce((max, c) => Math.max(max, c.chapterNumber), 0);
    setChapterNumInput(maxNum + 1);
    setChapterTitleInput(`Tập ${maxNum + 1}`);
    setThumbnailUrl('');
    setPages([]);
    setSelectedPageIds(new Set());
    setConfirmDeleteChapter(false);
  };

  const handleThumbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingThumb(true);
    try {
      const result = await processUploadedImageFile(file);
      setThumbnailUrl(result.src);
      onNotify('Đã tải ảnh đại diện riêng cho tập này.');
    } catch {
      onNotify('Không thể đọc tệp ảnh đại diện.');
    } finally {
      setUploadingThumb(false);
      e.target.value = '';
    }
  };

  const handleUseFirstPageAsThumb = () => {
    if (pages.length === 0) {
      onNotify('Hãy tải ít nhất 1 ảnh trang truyện lên trước để chọn làm ảnh đại diện.');
      return;
    }
    setThumbnailUrl(pages[0].src);
    onNotify('Đã chọn ảnh đầu tiên trong tập làm ảnh đại diện.');
  };

  const processFilesToArchivePages = async (fileList: File[]): Promise<ArchiveComicPage[]> => {
    const sorted = [...fileList]
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );

    const newPages: ArchiveComicPage[] = [];
    for (const file of sorted) {
      const result = await processUploadedImageFile(file);
      newPages.push({
        id: `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        src: result.src,
        orientation: result.orientation,
        width: result.width,
        height: result.height,
        caption: file.name.replace(/\.[^/.]+$/, ''),
      });
    }
    return newPages;
  };

  const handleFilesSelected = async (fileList: FileList | null, insertAtIndex?: number) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      onNotify('Vui lòng chọn tệp hình ảnh (JPG, PNG, WebP...).');
      return;
    }

    setIsProcessing(true);
    try {
      const newPages = await processFilesToArchivePages(files);
      setPages((prev) => {
        const copy = [...prev];
        if (typeof insertAtIndex === 'number' && insertAtIndex >= 0 && insertAtIndex <= copy.length) {
          copy.splice(insertAtIndex, 0, ...newPages);
        } else {
          copy.push(...newPages);
        }
        if (!thumbnailUrl && copy.length > 0) {
          setThumbnailUrl(copy[0].src);
        }
        return copy;
      });
      setInsertSlotIdx(null);
      const wideCount = newPages.filter((p) => p.orientation === 'horizontal').length;
      const tallCount = newPages.length - wideCount;
      onNotify(
        typeof insertAtIndex === 'number'
          ? `Đã chèn ${newPages.length} ảnh vào vị trí Trang ${insertAtIndex + 1} (${tallCount} Dọc, ${wideCount} Ngang).`
          : `Đã tải ${newPages.length} ảnh (${tallCount} Ảnh Dọc, ${wideCount} Ảnh Ngang trang đôi).`
      );
    } catch {
      onNotify('Có lỗi khi xử lý ảnh tải lên.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePasteAtSlot = async (insertAtIndex: number) => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        onNotify('Trình duyệt không hỗ trợ nút dán Clipboard — hãy dùng nút chọn ảnh từ máy.');
        return;
      }
      const items = await navigator.clipboard.read();
      const imageFiles: File[] = [];
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1] || 'png';
          imageFiles.push(new File([blob], `clipboard_${Date.now()}.${ext}`, { type: imgType }));
        }
      }
      if (imageFiles.length === 0) {
        onNotify('Clipboard hiện không có hình ảnh nào.');
        return;
      }
      setIsProcessing(true);
      const newPages = await processFilesToArchivePages(imageFiles);
      setPages((prev) => {
        const copy = [...prev];
        copy.splice(insertAtIndex, 0, ...newPages);
        if (!thumbnailUrl && copy.length > 0) {
          setThumbnailUrl(copy[0].src);
        }
        return copy;
      });
      setInsertSlotIdx(null);
      onNotify(`Đã dán ảnh từ Clipboard vào vị trí Trang ${insertAtIndex + 1}.`);
    } catch {
      onNotify('Không thể đọc ảnh từ Clipboard — hãy kiểm tra quyền trình duyệt hoặc chọn ảnh từ máy.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleAddImageByUrl = async () => {
    const url = imageUrlInput.trim();
    if (!url) return;
    setIsProcessing(true);
    try {
      const dims = await measureImageDimensions(url);
      const orientation = detectOrientation(dims.width, dims.height);
      const newPage: ArchiveComicPage = {
        id: `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        src: url,
        orientation,
        width: dims.width,
        height: dims.height,
      };
      setPages((prev) => {
        const merged = [...prev, newPage];
        if (!thumbnailUrl && merged.length > 0) {
          setThumbnailUrl(merged[0].src);
        }
        return merged;
      });
      setImageUrlInput('');
      onNotify(`Đã thêm ảnh (${orientation === 'horizontal' ? 'Ảnh Ngang' : 'Ảnh Dọc'}).`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReplaceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replaceTargetPageId.current;
    if (!file || !targetId) return;

    setIsProcessing(true);
    try {
      const result = await processUploadedImageFile(file);
      setPages((prev) =>
        prev.map((p) =>
          p.id === targetId
            ? {
                ...p,
                src: result.src,
                orientation: result.orientation,
                width: result.width,
                height: result.height,
              }
            : p
        )
      );
      onNotify('Đã thay thế ảnh trang truyện thành công.');
    } finally {
      setIsProcessing(false);
      replaceTargetPageId.current = null;
      e.target.value = '';
    }
  };

  // Multi-select with Shift+Click range selection
  const handleToggleSelectPage = (index: number, pageId: string, shiftKey: boolean) => {
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx !== null) {
        const start = Math.min(lastSelectedIdx, index);
        const end = Math.max(lastSelectedIdx, index);
        for (let i = start; i <= end; i++) {
          if (pages[i]) next.add(pages[i].id);
        }
      } else {
        if (next.has(pageId)) next.delete(pageId);
        else next.add(pageId);
      }
      return next;
    });
    setLastSelectedIdx(index);
  };

  const handleSelectAllToggle = () => {
    if (selectedPageIds.size === pages.length && pages.length > 0) {
      setSelectedPageIds(new Set());
    } else {
      setSelectedPageIds(new Set(pages.map((p) => p.id)));
    }
  };

  const handleBatchMove = (direction: -1 | 1) => {
    if (selectedPageIds.size === 0) return;
    setPages((prev) => {
      const copy = [...prev];
      if (direction === -1) {
        for (let i = 1; i < copy.length; i++) {
          if (selectedPageIds.has(copy[i].id) && !selectedPageIds.has(copy[i - 1].id)) {
            [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
          }
        }
      } else {
        for (let i = copy.length - 2; i >= 0; i--) {
          if (selectedPageIds.has(copy[i].id) && !selectedPageIds.has(copy[i + 1].id)) {
            [copy[i], copy[i + 1]] = [copy[i + 1], copy[i]];
          }
        }
      }
      return copy;
    });
  };

  const requestDeletePages = (ids: string[], label: string) => {
    if (ids.length === 0) return;
    setConfirmDeleteState({
      ids,
      title: ids.length === 1 ? `Xóa ${label}?` : `Xóa ${ids.length} trang đã chọn?`,
      description:
        ids.length === 1
          ? `Bạn có chắc muốn xóa ${label} khỏi tập này không? Số thứ tự các trang còn lại sẽ tự động cập nhật (có thể Hoàn tác trong 6 giây).`
          : `Bạn có chắc muốn xóa ${ids.length} trang đã chọn? Các trang còn lại sẽ tự động nối số thứ tự lại từ Trang 1 (có thể Hoàn tác trong 6 giây).`,
    });
  };

  const executeConfirmedDelete = () => {
    if (!confirmDeleteState) return;
    const idSet = new Set(confirmDeleteState.ids);
    const prevSnapshot = [...pages];
    setPages((prev) => prev.filter((p) => !idSet.has(p.id)));
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      idSet.forEach((id) => next.delete(id));
      return next;
    });
    triggerUndoToast(
      prevSnapshot,
      idSet.size === 1 ? 'Đã xóa 1 trang khỏi tập.' : `Đã xóa ${idSet.size} trang khỏi tập.`
    );
    setConfirmDeleteState(null);
  };

  const duplicatePage = (index: number) => {
    const source = pages[index];
    if (!source) return;
    const clone: ArchiveComicPage = {
      ...source,
      id: `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    setPages((prev) => {
      const copy = [...prev];
      copy.splice(index + 1, 0, clone);
      return copy;
    });
    onNotify(`Đã nhân đôi Trang ${index + 1}.`);
  };

  const commitPageNumberJump = (fromIdx: number) => {
    const parsed = parseInt(jumpNumberDraft.replace(/[^0-9]/g, ''), 10);
    setEditingNumberIdx(null);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const toIdx = Math.max(0, Math.min(pages.length - 1, parsed - 1));
    if (toIdx === fromIdx) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    onNotify(`Đã di chuyển trang sang vị trí Trang ${toIdx + 1}.`);
  };

  const movePage = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  const togglePageOrientation = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId
          ? {
              ...p,
              orientation: (p.orientation === 'horizontal'
                ? 'vertical'
                : 'horizontal') as PageOrientation,
            }
          : p
      )
    );
  };

  const handlePageDrop = (targetIdx: number) => {
    if (draggedIdx === null || draggedIdx === targetIdx) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(draggedIdx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
    setDraggedIdx(null);
  };

  const handleSavePublish = async () => {
    if (!selectedComic || isSavingChapter) return;
    setSaveChapterError(null);
    if (isLoadingCloudPages) {
      setSaveChapterError('Đang tải các trang cũ từ Supabase, vui lòng đợi vài giây rồi bấm Lưu.');
      return;
    }
    if (cloudPagesLoadError) {
      setSaveChapterError(cloudPagesLoadError);
      return;
    }
    const num = Math.max(1, Math.floor(Number(chapterNumInput) || 1));

    const existingConflict = selectedComic.chapters.find((c) => c.chapterNumber === num);
    const isActuallyNew = mode === 'new' && !existingConflict;

    const resolvedThumb = thumbnailUrl.trim() || pages[0]?.src || '';

    const chapterPayload: ComicChapter = {
      id: existingConflict?.id || '',
      comicId: selectedComic.id,
      chapterNumber: num,
      title: chapterTitleInput.trim() || `Tập ${num}`,
      thumbnailUrl: resolvedThumb || undefined,
      updatedAt: new Date().toISOString(),
      pages,
    };

    setIsSavingChapter(true);
    setSaveProgressText('Đang tải ảnh PNG nguyên gốc lên Cloudinary & ghi vào Supabase...');
    try {
      const saved = await onSaveChapter(
        selectedComic.id,
        chapterPayload,
        isActuallyNew,
        (statusText) => setSaveProgressText(statusText)
      );
      setPages(saved.pages);
      setThumbnailUrl(saved.thumbnailUrl || '');
      setMode('edit');
      setEditingChapterNumber(saved.chapterNumber);
      onNotify(
        `Đã lưu & đồng bộ Tập ${saved.chapterNumber} của "${selectedComic.title}" (${saved.pages.length} trang) lên Supabase!`
      );
    } catch (err) {
      console.error('[AdminChaptersTab] Lỗi lưu tập truyện lên Supabase:', err);
      setSaveChapterError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu tập truyện lên Supabase / Cloudinary. Vui lòng kiểm tra Console.'
      );
    } finally {
      setIsSavingChapter(false);
      setSaveProgressText(null);
    }
  };

  if (!selectedComic) {
    return (
      <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-8 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
        Chưa có bộ truyện nào. Vui lòng tạo bộ truyện mới ở Tab 1 trước khi đăng tập.
      </div>
    );
  }

  const widePagesCount = pages.filter((p) => p.orientation === 'horizontal').length;
  const verticalPagesCount = pages.length - widePagesCount;
  const effectiveThumbPreview = thumbnailUrl || pages[0]?.src || selectedComic.coverUrl;
  const allSelected = pages.length > 0 && selectedPageIds.size === pages.length;

  const inputClass =
    'w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]';

  const renderInsertGap = (slotIndex: number) => {
    const isOpen = insertSlotIdx === slotIndex;
    return (
      <div className="relative py-1 flex flex-col items-center">
        <div className="group/gap w-full h-4 flex items-center justify-center relative">
          <div
            className={`w-full h-px transition-colors ${
              isOpen
                ? 'bg-[#2563EB] dark:bg-[#3B82F6]'
                : 'bg-transparent group-hover/gap:bg-[#2563EB]/50'
            }`}
          />
          <button
            type="button"
            onClick={() => setInsertSlotIdx(isOpen ? null : slotIndex)}
            className={`absolute px-2.5 h-6 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border transition-all cursor-pointer ${
              isOpen
                ? 'bg-[#2563EB] dark:bg-[#3B82F6] border-[#2563EB] text-white shadow-sm opacity-100'
                : 'bg-white dark:bg-[#131C31] border-[#E2E8F0] dark:border-white/15 text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] opacity-0 group-hover/gap:opacity-100 focus:opacity-100'
            }`}
          >
            <Plus className="w-3 h-3" />
            <span>Chèn trang tại đây</span>
          </button>
        </div>

        {isOpen && (
          <div className="mt-1.5 mb-1 p-2.5 rounded-xl bg-blue-50/90 dark:bg-[#0B1120] border border-[#2563EB]/40 dark:border-[#3B82F6]/40 flex flex-wrap items-center justify-center gap-2 shadow-sm">
            <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Chèn vào vị trí Trang {slotIndex + 1}:
            </span>
            <button
              type="button"
              onClick={() => {
                pendingInsertIndexRef.current = slotIndex;
                insertFilesInputRef.current?.click();
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Tải 1 hoặc nhiều ảnh</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePasteAtSlot(slotIndex)}
              className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
              <span>Dán ảnh Clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => setInsertSlotIdx(null)}
              className="min-h-[34px] px-2 rounded-lg text-xs text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        onChange={handleReplaceFileChange}
        className="hidden"
      />
      <input
        ref={insertFilesInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={(e) => {
          void handleFilesSelected(e.target.files, pendingInsertIndexRef.current);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Top Selector Bar */}
      <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                Chọn bộ truyện muốn đăng / sửa tập
              </label>
              <select
                value={selectedComic.id}
                onChange={(e) => handleComicDropdownChange(e.target.value)}
                className={inputClass}
              >
                {comics.map((c) => (
                  <option
                    key={c.id}
                    value={c.id}
                    className="bg-white dark:bg-[#131C31] text-[#0F172A] dark:text-[#F8FAFC]"
                  >
                    {c.title} ({c.chapters.length} tập){c.isHidden ? ' [Đang ẩn]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                Chọn tập cần chỉnh sửa ({sortedChapters.length} tập hiện có)
              </label>
              <select
                value={mode === 'new' ? '__new__' : String(editingChapterNumber)}
                onChange={(e) => {
                  if (e.target.value === '__new__') {
                    handleStartNewChapter();
                  } else {
                    setMode('edit');
                    setEditingChapterNumber(Number(e.target.value));
                  }
                }}
                className={`${inputClass} tabular-nums`}
              >
                <option
                  value="__new__"
                  className="bg-white dark:bg-[#131C31] text-[#2563EB] dark:text-[#3B82F6] font-semibold"
                >
                  + Đang tạo Tập Mới...
                </option>
                {sortedChapters.map((ch) => (
                  <option
                    key={ch.id}
                    value={ch.chapterNumber}
                    className="bg-white dark:bg-[#131C31] text-[#0F172A] dark:text-[#F8FAFC]"
                  >
                    Tập {ch.chapterNumber} — {ch.title} ({ch.pages.length || ch.pageCount || 0} ảnh)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartNewChapter}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-sm shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm Tập Mới</span>
          </button>
        </div>

        {/* Chapter Number & Title */}
        <div className="pt-4 border-t border-[#E2E8F0] dark:border-white/10 grid grid-cols-1 sm:grid-cols-[140px_1fr_auto] gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
              Số tập
            </label>
            <input
              type="number"
              min={1}
              value={chapterNumInput}
              onChange={(e) => setChapterNumInput(Math.max(1, Number(e.target.value) || 1))}
              className={`${inputClass} font-bold tabular-nums`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
              Tiêu đề tập truyện
            </label>
            <input
              type="text"
              value={chapterTitleInput}
              onChange={(e) => setChapterTitleInput(e.target.value)}
              placeholder="Ví dụ: Khởi đầu bên dòng sông Nile"
              className={inputClass}
            />
          </div>

          {mode === 'edit' && sortedChapters.some((c) => c.chapterNumber === editingChapterNumber) && (
            <div className="flex flex-wrap items-center gap-2">
              {onShareChapter && (
                <button
                  type="button"
                  onClick={() => onShareChapter(selectedComic.id, editingChapterNumber)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Chia sẻ link tập</span>
                </button>
              )}
              {confirmDeleteChapter ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        try {
                          await onDeleteChapter(selectedComic.id, editingChapterNumber);
                          setConfirmDeleteChapter(false);
                          onNotify(
                            `Đã xóa Tập ${editingChapterNumber} của "${selectedComic.title}" trên Supabase.`
                          );
                        } catch (err) {
                          console.error('[AdminChaptersTab] Lỗi xóa tập trên Supabase:', err);
                          setSaveChapterError(
                            err instanceof Error
                              ? err.message
                              : 'Không thể xóa tập truyện trên Supabase.'
                          );
                        }
                      })();
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteChapter(false)}
                    className="min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteChapter(true)}
                  className="w-full sm:w-auto min-h-[44px] px-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/25 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Xóa tập này</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Dedicated Per-Episode Thumbnail Picker */}
        <div className="pt-4 border-t border-[#E2E8F0] dark:border-white/10">
          <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] mb-2.5 flex items-center gap-1.5">
            <ImageIcon className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
            <span>Ảnh đại diện riêng của Tập {chapterNumInput} (Hiển thị ở danh sách tập)</span>
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/10">
            <div className="w-[74px] aspect-[2/3] rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#131C31] shrink-0 shadow-xs">
              <RoyalImage
                src={effectiveThumbPreview}
                alt={`Ảnh đại diện Tập ${chapterNumInput}`}
                fallbackTitle={`Tập ${chapterNumInput}`}
                className="w-full h-full object-cover object-top"
              />
            </div>

            <div className="flex-1 space-y-2.5">
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                {thumbnailUrl
                  ? 'Đang dùng ảnh đại diện đã chọn cho tập này.'
                  : 'Chưa chọn ảnh riêng — hệ thống sẽ tự lấy ảnh trang đầu tiên (hoặc ảnh bìa truyện).'}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 hover:border-[#2563EB] dark:hover:border-[#3B82F6] text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
                  <span>{uploadingThumb ? 'Đang tải...' : 'Tải ảnh đại diện riêng'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleThumbUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleUseFirstPageAsThumb}
                  disabled={pages.length === 0}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs font-semibold text-[#2563EB] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25 disabled:opacity-45 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Chọn ảnh đầu tiên trong tập làm ảnh đại diện</span>
                </button>

                {thumbnailUrl && (
                  <button
                    type="button"
                    onClick={() => setThumbnailUrl('')}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:text-rose-600 dark:hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Đặt lại</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Image Batch Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFiles(true);
        }}
        onDragLeave={() => setIsDraggingFiles(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFiles(false);
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
          isDraggingFiles
            ? 'border-[#2563EB] bg-blue-50/80 dark:border-[#3B82F6] dark:bg-blue-500/10'
            : 'border-slate-300 dark:border-white/20 bg-white dark:bg-[#131C31]'
        }`}
      >
        <UploadCloud className="w-10 h-10 text-[#2563EB] dark:text-[#3B82F6] mx-auto mb-3" />
        <h3 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
          Tải Hàng Loạt Ảnh Trang Truyện (Hỗ trợ Ảnh Dọc &amp; Ảnh Ngang)
        </h3>
        <p className="text-xs sm:text-sm text-[#475569] dark:text-[#CBD5E1] mt-1 max-w-xl mx-auto">
          Kéo thả nhiều tệp ảnh cùng lúc hoặc bấm chọn từ máy tính. Hệ thống tự động nhận diện{' '}
          <strong className="text-[#0F172A] dark:text-[#F8FAFC]">Ảnh Dọc</strong> và{' '}
          <strong className="text-[#0D9488] dark:text-teal-300">Ảnh Ngang (Trang đôi)</strong>.
        </p>

        <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
          <label className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm">
            <ImagePlus className="w-4 h-4" />
            <span>{isProcessing ? 'Đang nhận diện ảnh...' : 'Chọn nhiều ảnh từ máy tính'}</span>
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>

        <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-white/10 max-w-lg mx-auto flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-[#475569] dark:text-[#CBD5E1] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              value={imageUrlInput}
              onChange={(e) => setImageUrlInput(e.target.value)}
              placeholder="Hoặc dán đường dẫn ảnh trực tiếp..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleAddImageByUrl()}
            className="min-h-[40px] px-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#2563EB] dark:text-[#3B82F6] hover:border-[#2563EB] shrink-0 cursor-pointer"
          >
            Thêm URL
          </button>
        </div>
      </div>

      {/* Uploaded Pages Organizer with Full Batch Management */}
      <div className="bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 shadow-sm rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-white/10">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
              Quản Lý &amp; Sắp Xếp Trang — Tập {chapterNumInput} ({pages.length} trang)
            </h3>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5 tabular-nums">
              {verticalPagesCount} Ảnh Dọc · {widePagesCount} Ảnh Ngang · Giữ Shift+Click để chọn liên tiếp, nhấp số trang để nhảy nhanh, rà giữa 2 trang để chèn thêm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pages.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllToggle}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {allSelected ? (
                  <CheckSquare className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                ) : (
                  <Square className="w-4 h-4 text-[#64748B]" />
                )}
                <span>{allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isLoadingCloudPages || isSavingChapter || Boolean(cloudPagesLoadError)}
              onClick={() => void handleSavePublish()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            >
              {isLoadingCloudPages || isSavingChapter ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {isLoadingCloudPages
                  ? 'Đang tải trang từ Supabase...'
                  : isSavingChapter
                    ? saveProgressText || 'Đang lưu lên Supabase...'
                    : 'Lưu & Xuất Bản Tập Truyện'}
              </span>
            </button>
          </div>
        </div>

        {isLoadingCloudPages && (
          <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>Đang tải toàn bộ trang hiện có của Tập {chapterNumInput} từ Supabase...</span>
          </div>
        )}

        {cloudPagesLoadError && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{cloudPagesLoadError}</span>
          </div>
        )}

        {saveChapterError && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/40 text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{saveChapterError}</span>
          </div>
        )}

        {/* Sticky Batch Action Bar when >= 1 page selected */}
        {selectedPageIds.size > 0 && (
          <div className="sticky top-16 z-20 p-3 rounded-xl bg-blue-50 dark:bg-[#172542] border border-[#2563EB]/45 dark:border-[#3B82F6]/50 shadow-md flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-[#2563EB] dark:bg-[#3B82F6] text-white text-xs font-bold tabular-nums">
                Đang chọn {selectedPageIds.size} trang
              </span>
              <button
                type="button"
                onClick={() => setSelectedPageIds(new Set())}
                className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                Bỏ chọn
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleBatchMove(-1)}
                className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
                <span>Đẩy nhóm lên</span>
              </button>
              <button
                type="button"
                onClick={() => handleBatchMove(1)}
                className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
                <span>Đẩy nhóm xuống</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  requestDeletePages(Array.from(selectedPageIds), `${selectedPageIds.size} trang`)
                }
                className="min-h-[36px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa các trang đã chọn</span>
              </button>
            </div>
          </div>
        )}

        {pages.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#475569] dark:text-[#CBD5E1]">
            Chưa có ảnh nào trong tập này. Hãy tải ảnh lên ở khung phía trên.
          </div>
        ) : (
          <div>
            {renderInsertGap(0)}
            {pages.map((page, idx) => {
              const isHorizontal = page.orientation === 'horizontal';
              const isSelected = selectedPageIds.has(page.id);
              const isEditingNum = editingNumberIdx === idx;

              return (
                <React.Fragment key={page.id}>
                  <div
                    draggable={!isEditingNum}
                    onDragStart={() => setDraggedIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handlePageDrop(idx)}
                    onDragEnd={() => setDraggedIdx(null)}
                    className={`group rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center gap-3 transition-all ${
                      isSelected
                        ? 'bg-blue-50/75 dark:bg-blue-500/12 border-[#2563EB] dark:border-[#3B82F6]'
                        : draggedIdx === idx
                          ? 'bg-[#F8FAFC] dark:bg-[#0B1120] border-[#2563EB] opacity-60'
                          : 'bg-[#F8FAFC] dark:bg-[#0B1120] border-[#E2E8F0] dark:border-white/10 hover:border-[#2563EB]/60 dark:hover:border-[#3B82F6]/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {/* Multi-Select Checkbox */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSelectPage(idx, page.id, e.shiftKey);
                        }}
                        title="Chọn trang (Giữ Shift+Click để chọn nhiều trang liên tiếp)"
                        className={`w-6 h-6 rounded-md flex items-center justify-center transition-all shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-[#2563EB] dark:bg-[#3B82F6] text-white opacity-100'
                            : 'bg-white dark:bg-[#131C31] border border-[#CBD5E1] dark:border-white/25 text-transparent opacity-55 group-hover:opacity-100 hover:border-[#2563EB]'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>

                      <div
                        className="hidden sm:flex items-center justify-center text-[#475569] dark:text-[#CBD5E1] cursor-grab active:cursor-grabbing p-0.5"
                        title="Kéo thả để đổi thứ tự"
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>

                      <div
                        className={`shrink-0 rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-white/15 bg-white dark:bg-[#131C31] ${
                          isHorizontal ? 'w-28 h-16' : 'w-14 h-20'
                        }`}
                      >
                        <RoyalImage
                          src={page.src}
                          alt={`Trang ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isEditingNum ? (
                            <input
                              type="number"
                              min={1}
                              max={pages.length}
                              autoFocus
                              value={jumpNumberDraft}
                              onChange={(e) => setJumpNumberDraft(e.target.value)}
                              onBlur={() => commitPageNumberJump(idx)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitPageNumberJump(idx);
                                if (e.key === 'Escape') setEditingNumberIdx(null);
                              }}
                              className="w-20 h-7 px-2 rounded-lg bg-white dark:bg-[#131C31] border border-[#2563EB] text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums focus:outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNumberIdx(idx);
                                setJumpNumberDraft(String(idx + 1));
                              }}
                              title="Nhấp để gõ số thứ tự mới rồi nhấn Enter để nhảy nhanh vị trí"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 -ml-1.5 rounded-md hover:bg-blue-100/70 dark:hover:bg-blue-500/20 text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums cursor-text"
                            >
                              <span>Trang {idx + 1}</span>
                              <Pencil className="w-3 h-3 text-[#2563EB] dark:text-[#3B82F6] opacity-60" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => togglePageOrientation(page.id)}
                            title="Nhấn để chuyển đổi thủ công giữa Ảnh Dọc và Ảnh Ngang"
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                              isHorizontal
                                ? 'bg-[#CCFBF1] text-[#0D9488] dark:bg-teal-500/20 dark:text-teal-300'
                                : 'bg-blue-50 text-[#2563EB] dark:bg-blue-500/20 dark:text-blue-300'
                            }`}
                          >
                            {isHorizontal ? 'Ảnh Ngang (Trang đôi)' : 'Ảnh Dọc'}
                          </button>
                        </div>
                        <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate mt-1 tabular-nums">
                          {page.width && page.height
                            ? `${page.width} × ${page.height}px`
                            : 'Tự động căn chỉnh'}
                          {page.caption ? ` · ${page.caption}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePage(idx, -1)}
                        className="min-w-[38px] min-h-[38px] px-2 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] disabled:opacity-30 inline-flex items-center justify-center gap-1 cursor-pointer"
                        title="Đẩy lên"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => movePage(idx, 1)}
                        className="min-w-[38px] min-h-[38px] px-2 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] disabled:opacity-30 inline-flex items-center justify-center gap-1 cursor-pointer"
                        title="Xuống dưới"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => duplicatePage(idx)}
                        className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] inline-flex items-center gap-1 cursor-pointer"
                        title="Nhân đôi trang này"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span className="hidden lg:inline">Nhân đôi</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          replaceTargetPageId.current = page.id;
                          replaceInputRef.current?.click();
                        }}
                        className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold text-[#2563EB] dark:text-[#3B82F6] hover:border-[#2563EB] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Thay ảnh</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => requestDeletePages([page.id], `Trang ${idx + 1}`)}
                        className="min-h-[38px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-100 inline-flex items-center gap-1 cursor-pointer"
                        aria-label={`Xóa trang ${idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {renderInsertGap(idx + 1)}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {pages.length > 3 && (
          <div className="pt-3 border-t border-[#E2E8F0] dark:border-white/10 flex justify-end">
            <button
              type="button"
              onClick={handleSavePublish}
              className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Lưu &amp; Xuất Bản Tập {chapterNumInput}</span>
            </button>
          </div>
        )}
      </div>

      {/* 6-Second Undo Toast */}
      {undoSnapshot && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[75] px-4 py-2.5 rounded-2xl bg-[#0F172A] dark:bg-[#1E293B] text-white border border-white/15 shadow-2xl flex items-center gap-3">
          <span className="text-xs sm:text-sm font-medium">{undoSnapshot.message}</span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Hoàn tác</span>
          </button>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(confirmDeleteState)}
        title={confirmDeleteState?.title || ''}
        description={confirmDeleteState?.description || ''}
        onConfirm={executeConfirmedDelete}
        onCancel={() => setConfirmDeleteState(null)}
      />
    </div>
  );
};
