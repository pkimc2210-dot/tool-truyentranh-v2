import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardPaste,
  Copy,
  ExternalLink,
  GripVertical,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  detectOrientation,
  measureImageDimensions,
  processUploadedImageFile,
} from '../services/mediaStore';
import { fetchChapterPagesFromSupabase } from '../services/supabaseArchive';
import type { ComicPage as StudioComicPage, WatermarkConfig } from '../types';
import type {
  ComicChapter,
  ComicPage as ArchiveComicPage,
  ComicSeries,
  ComicStatus,
} from '../types/archive';
import { renderComicPageToDataUrl } from '../utils/exporter';
import { ConfirmDialog } from './ConfirmDialog';
import { RoyalImage } from './archive/RoyalImage';

interface PublishPageItem extends ArchiveComicPage {
  origin: 'studio' | 'existing' | 'uploaded';
  studioPageName?: string;
}

interface PublishToArchiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourcePages: StudioComicPage[];
  modeLabel: string;
  watermarkConfig: WatermarkConfig;
  comics: ComicSeries[];
  onAddComic: (
    comic: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
  ) => Promise<ComicSeries>;
  onSaveChapter: (
    comicId: string,
    chapter: ComicChapter,
    isNew: boolean,
    onProgress?: (statusText: string) => void
  ) => Promise<ComicChapter>;
  onOpenPublishedInArchive: (comicId: string, chapterNumber: number) => void;
}

export const PublishToArchiveModal: React.FC<PublishToArchiveModalProps> = ({
  isOpen,
  onClose,
  sourcePages,
  modeLabel,
  watermarkConfig,
  comics,
  onAddComic,
  onSaveChapter,
  onOpenPublishedInArchive,
}) => {
  // Step 1: Comic Selection or Inline Create
  const [selectedComicId, setSelectedComicId] = useState<string>(comics[0]?.id || '');
  const [showCreateComic, setShowCreateComic] = useState<boolean>(comics.length === 0);
  const [newComicTitle, setNewComicTitle] = useState('');
  const [newComicAuthor, setNewComicAuthor] = useState('');
  const [newComicGenres, setNewComicGenres] = useState('Cổ đại, Hoàng gia, Tình cảm');
  const [newComicSummary, setNewComicSummary] = useState('');
  const [newComicStatus, setNewComicStatus] = useState<ComicStatus>('ongoing');
  const [newComicCover, setNewComicCover] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);

  // Step 2: Chapter Selection & Thumbnail
  const [chapterTargetMode, setChapterTargetMode] = useState<'new' | 'existing'>('new');
  const [selectedExistingChapterNum, setSelectedExistingChapterNum] = useState<number>(1);
  const [existingMergeMode, setExistingMergeMode] = useState<'append' | 'replace'>('append');
  const [chapterNumberInput, setChapterNumberInput] = useState<number>(1);
  const [chapterTitleInput, setChapterTitleInput] = useState<string>('Tập 1');
  const [thumbnailUrl, setThumbnailUrl] = useState<string>('');
  const [uploadingThumb, setUploadingThumb] = useState(false);
  // Default false so stored pages stay clean for Admin, while non-admin readers automatically see the center watermark overlay
  const [includeWatermark, setIncludeWatermark] = useState<boolean>(false);

  // Step 3: Rendered Studio pages + Existing Cloud pages + Combined Publish List + Batch Management
  const [isRenderingStudio, setIsRenderingStudio] = useState(false);
  const [renderProgress, setRenderProgress] = useState({ current: 0, total: 0 });
  const [studioRenderedItems, setStudioRenderedItems] = useState<PublishPageItem[]>([]);
  const [loadedExistingPages, setLoadedExistingPages] = useState<ArchiveComicPage[]>([]);
  const [isLoadingExistingPages, setIsLoadingExistingPages] = useState(false);
  const [existingLoadError, setExistingLoadError] = useState<string | null>(null);
  const [autoAppendNotice, setAutoAppendNotice] = useState<string | null>(null);
  const [combinedPages, setCombinedPages] = useState<PublishPageItem[]>([]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [editingNumberIdx, setEditingNumberIdx] = useState<number | null>(null);
  const [jumpNumberDraft, setJumpNumberDraft] = useState('');
  const [insertSlotIdx, setInsertSlotIdx] = useState<number | null>(null);
  const [confirmDeleteState, setConfirmDeleteState] = useState<{
    ids: string[];
    title: string;
    description: string;
  } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    pages: PublishPageItem[];
    message: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Step 4: Publishing & Success State
  const [isCreatingComic, setIsCreatingComic] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProgressText, setPublishProgressText] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedResult, setPublishedResult] = useState<{
    comicId: string;
    comicTitle: string;
    chapterNumber: number;
    pageCount: number;
  } | null>(null);

  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const insertFilesInputRef = useRef<HTMLInputElement>(null);
  const insertSlotIndexRef = useRef<number>(0);

  const selectedComic = useMemo(
    () => comics.find((c) => c.id === selectedComicId) || comics[0] || null,
    [comics, selectedComicId]
  );

  const sortedChapters = useMemo(
    () =>
      selectedComic
        ? [...selectedComic.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber)
        : [],
    [selectedComic]
  );

  // Initialize modal state when opened
  useEffect(() => {
    if (!isOpen) return;
    setPublishedResult(null);
    setPublishError(null);
    setExistingLoadError(null);
    setAutoAppendNotice(null);
    setExistingMergeMode('append');
    setSelectedIds(new Set());
    setLastSelectedIdx(null);
    setInsertSlotIdx(null);
    setIncludeWatermark(false);
    if (comics.length === 0) {
      setShowCreateComic(true);
      setSelectedComicId('');
    } else {
      setShowCreateComic(false);
      setSelectedComicId((prev) =>
        prev && comics.some((c) => c.id === prev) ? prev : comics[0].id
      );
    }
  }, [isOpen, comics.length]);

  // Sync default next chapter number when comic changes
  useEffect(() => {
    if (!isOpen) return;
    if (!selectedComic) {
      setChapterTargetMode('new');
      setChapterNumberInput(1);
      setChapterTitleInput('Tập 1');
      return;
    }
    const maxNum = selectedComic.chapters.reduce((m, c) => Math.max(m, c.chapterNumber), 0);
    if (chapterTargetMode === 'new') {
      setChapterNumberInput(maxNum + 1);
      setChapterTitleInput(`Tập ${maxNum + 1}`);
      setThumbnailUrl('');
    } else if (sortedChapters.length > 0) {
      const match =
        sortedChapters.find((c) => c.chapterNumber === selectedExistingChapterNum) ||
        sortedChapters[sortedChapters.length - 1];
      setSelectedExistingChapterNum(match.chapterNumber);
      setChapterNumberInput(match.chapterNumber);
      setChapterTitleInput(match.title);
      setThumbnailUrl(match.thumbnailUrl || '');
    } else {
      setChapterTargetMode('new');
      setChapterNumberInput(1);
      setChapterTitleInput('Tập 1');
      setThumbnailUrl('');
    }
  }, [isOpen, selectedComic?.id, chapterTargetMode, selectedExistingChapterNum]);

  // Render pushed Studio pages (with or without watermark) whenever modal opens or watermark toggle flips
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    void (async () => {
      const validPages = sourcePages.filter((p) => Boolean(p.colorImageUrl));
      setIsRenderingStudio(true);
      setRenderProgress({ current: 0, total: validPages.length });
      const rendered: PublishPageItem[] = [];

      for (let i = 0; i < validPages.length; i++) {
        if (cancelled) return;
        const page = validPages[i];
        setRenderProgress({ current: i + 1, total: validPages.length });
        try {
          const dataUrl = await renderComicPageToDataUrl(page, {
            format: 'png',
            quality: 1,
            includeWatermark: includeWatermark && Boolean(watermarkConfig.rawDataUrl),
            watermarkConfig,
          });
          if (dataUrl) {
            const dims = await measureImageDimensions(dataUrl);
            rendered.push({
              id: `studio_${page.id}_${Date.now()}_${i}`,
              src: dataUrl,
              orientation: detectOrientation(dims.width, dims.height),
              width: dims.width,
              height: dims.height,
              caption: page.name,
              origin: 'studio',
              studioPageName: page.name,
            });
          }
        } catch (err) {
          console.warn('Render page for archive bridge failed:', err);
        }
      }

      if (!cancelled) {
        setStudioRenderedItems(rendered);
        setIsRenderingStudio(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, sourcePages, includeWatermark, watermarkConfig]);

  // Fetch lazy-loaded existing chapter pages from Firestore whenever pushing into an existing chapter
  const targetExistingChapter = useMemo(() => {
    if (!selectedComic || chapterTargetMode !== 'existing') return null;
    return (
      selectedComic.chapters.find((c) => c.chapterNumber === selectedExistingChapterNum) || null
    );
  }, [selectedComic, chapterTargetMode, selectedExistingChapterNum]);

  // Always fetch latest existing chapter pages directly from Supabase whenever pushing into an existing chapter
  useEffect(() => {
    if (!isOpen) return;
    if (!selectedComic || !targetExistingChapter || existingMergeMode !== 'append') {
      setLoadedExistingPages([]);
      setIsLoadingExistingPages(false);
      setExistingLoadError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingExistingPages(true);
    setExistingLoadError(null);
    setLoadedExistingPages([]);

    void (async () => {
      try {
        const cloudPages = await fetchChapterPagesFromSupabase(targetExistingChapter.id);
        if (!cancelled) {
          setLoadedExistingPages(cloudPages);
          setIsLoadingExistingPages(false);
        }
      } catch (err) {
        console.error('[PublishToArchiveModal] Failed to load existing chapter pages from Supabase:', err);
        if (!cancelled) {
          const detail = err instanceof Error ? err.message : String(err);
          setExistingLoadError(
            `Không tải được danh sách trang cũ của Tập ${targetExistingChapter.chapterNumber} từ Supabase (${detail}). Hệ thống đã tạm khóa nút Đăng để tránh ghi đè mất ảnh cũ.`
          );
          setIsLoadingExistingPages(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    selectedComic?.id,
    targetExistingChapter?.id,
    existingMergeMode,
  ]);

  // Combine existing chapter pages (fresh from Supabase if appending) + freshly rendered Studio pages
  useEffect(() => {
    if (!isOpen) return;
    if (chapterTargetMode === 'existing' && existingMergeMode === 'append' && targetExistingChapter) {
      const existingItems: PublishPageItem[] = loadedExistingPages.map((p) => ({
        ...p,
        origin: 'existing',
      }));
      setCombinedPages([...existingItems, ...studioRenderedItems]);
    } else {
      setCombinedPages([...studioRenderedItems]);
    }
    setSelectedIds(new Set());
  }, [
    isOpen,
    studioRenderedItems,
    loadedExistingPages,
    chapterTargetMode,
    existingMergeMode,
    selectedComic?.id,
    targetExistingChapter?.id,
  ]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const triggerUndoToast = (prev: PublishPageItem[], message: string) => {
    setUndoSnapshot({ pages: prev, message });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoSnapshot(null), 6000);
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    setCombinedPages(undoSnapshot.pages);
    setUndoSnapshot(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
  };

  const handleUploadNewComicCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await processUploadedImageFile(file);
      setNewComicCover(res.src);
    } finally {
      setUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleCreateInlineComic = async () => {
    if (!newComicTitle.trim()) {
      setPublishError('Vui lòng nhập tên bộ truyện mới.');
      return;
    }
    const genres = newComicGenres
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);

    setIsCreatingComic(true);
    setPublishError(null);
    try {
      const created = await onAddComic({
        title: newComicTitle.trim(),
        author: newComicAuthor.trim() || 'Ngàn Năm Sông Nile',
        coverUrl: newComicCover,
        description:
          newComicSummary.trim() ||
          'Tác phẩm được dàn chữ và xuất bản trực tiếp từ Xưởng Dàn Chữ.',
        genres: genres.length > 0 ? genres : ['Cổ đại'],
        status: newComicStatus,
        isPrivateVip: true,
        isHot: false,
        isHidden: false,
      });

      setSelectedComicId(created.id);
      setShowCreateComic(false);
      setNewComicTitle('');
      setNewComicAuthor('');
      setNewComicSummary('');
      setNewComicCover('');
    } catch (err) {
      console.error('[PublishToArchiveModal] Không thể tạo bộ truyện trên Supabase:', err);
      setPublishError(
        err instanceof Error ? err.message : 'Không thể tạo bộ truyện mới trên Supabase.'
      );
    } finally {
      setIsCreatingComic(false);
    }
  };

  const handleUploadThumb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingThumb(true);
    try {
      const res = await processUploadedImageFile(file);
      setThumbnailUrl(res.src);
    } finally {
      setUploadingThumb(false);
      e.target.value = '';
    }
  };

  const handleToggleSelect = (index: number, pageId: string, shiftKey: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx !== null) {
        const s = Math.min(lastSelectedIdx, index);
        const e = Math.max(lastSelectedIdx, index);
        for (let i = s; i <= e; i++) {
          if (combinedPages[i]) next.add(combinedPages[i].id);
        }
      } else {
        if (next.has(pageId)) next.delete(pageId);
        else next.add(pageId);
      }
      return next;
    });
    setLastSelectedIdx(index);
  };

  const handleBatchMove = (direction: -1 | 1) => {
    if (selectedIds.size === 0) return;
    setCombinedPages((prev) => {
      const copy = [...prev];
      if (direction === -1) {
        for (let i = 1; i < copy.length; i++) {
          if (selectedIds.has(copy[i].id) && !selectedIds.has(copy[i - 1].id)) {
            [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
          }
        }
      } else {
        for (let i = copy.length - 2; i >= 0; i--) {
          if (selectedIds.has(copy[i].id) && !selectedIds.has(copy[i + 1].id)) {
            [copy[i], copy[i + 1]] = [copy[i + 1], copy[i]];
          }
        }
      }
      return copy;
    });
  };

  const requestDelete = (ids: string[], label: string) => {
    setConfirmDeleteState({
      ids,
      title: ids.length === 1 ? `Bỏ ${label} khỏi đợt đăng?` : `Bỏ ${ids.length} trang đã chọn?`,
      description:
        'Các trang bị bỏ khỏi danh sách xuất bản sẽ không xóa bản nháp gốc trong Xưởng Dàn Chữ (có thể Hoàn tác trong 6 giây).',
    });
  };

  const executeDelete = () => {
    if (!confirmDeleteState) return;
    const idSet = new Set(confirmDeleteState.ids);
    const snapshot = [...combinedPages];
    setCombinedPages((prev) => prev.filter((p) => !idSet.has(p.id)));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      idSet.forEach((id) => next.delete(id));
      return next;
    });
    triggerUndoToast(
      snapshot,
      idSet.size === 1 ? 'Đã bỏ 1 ảnh khỏi đợt xuất bản.' : `Đã bỏ ${idSet.size} ảnh khỏi đợt xuất bản.`
    );
    setConfirmDeleteState(null);
  };

  const handleMoveSingle = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= combinedPages.length) return;
    setCombinedPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleDuplicate = (idx: number) => {
    const item = combinedPages[idx];
    if (!item) return;
    const clone: PublishPageItem = {
      ...item,
      id: `dup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
    setCombinedPages((prev) => {
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      return copy;
    });
  };

  const handleJumpNumber = (fromIdx: number) => {
    const parsed = parseInt(jumpNumberDraft.replace(/[^0-9]/g, ''), 10);
    setEditingNumberIdx(null);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const toIdx = Math.max(0, Math.min(combinedPages.length - 1, parsed - 1));
    if (toIdx === fromIdx) return;
    setCombinedPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const handleInsertFilesAtSlot = async (files: FileList | null, slotIndex: number) => {
    if (!files || files.length === 0) return;
    const valid = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );
    const inserted: PublishPageItem[] = [];
    for (const file of valid) {
      const res = await processUploadedImageFile(file);
      inserted.push({
        id: `ins_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        src: res.src,
        orientation: res.orientation,
        width: res.width,
        height: res.height,
        caption: file.name.replace(/\.[^/.]+$/, ''),
        origin: 'uploaded',
      });
    }
    setCombinedPages((prev) => {
      const copy = [...prev];
      copy.splice(slotIndex, 0, ...inserted);
      return copy;
    });
    setInsertSlotIdx(null);
  };

  const handlePasteAtSlot = async (slotIndex: number) => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        setPublishError('Trình duyệt không hỗ trợ nút dán Clipboard — hãy dùng nút Tải ảnh.');
        return;
      }
      const items = await navigator.clipboard.read();
      const inserted: PublishPageItem[] = [];
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], `clipboard_${Date.now()}.png`, { type: imgType });
          const res = await processUploadedImageFile(file);
          inserted.push({
            id: `paste_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            src: res.src,
            orientation: res.orientation,
            width: res.width,
            height: res.height,
            caption: 'Ảnh dán Clipboard',
            origin: 'uploaded',
          });
        }
      }
      if (inserted.length > 0) {
        setCombinedPages((prev) => {
          const copy = [...prev];
          copy.splice(slotIndex, 0, ...inserted);
          return copy;
        });
        setInsertSlotIdx(null);
        setPublishError(null);
      } else {
        setPublishError('Clipboard hiện không có hình ảnh nào.');
      }
    } catch {
      setPublishError('Không thể đọc Clipboard — hãy dùng nút Tải ảnh từ máy.');
    }
  };

  const handleReplaceImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replaceTargetIdRef.current;
    if (!file || !targetId) return;
    const res = await processUploadedImageFile(file);
    setCombinedPages((prev) =>
      prev.map((p) =>
        p.id === targetId
          ? {
              ...p,
              src: res.src,
              orientation: res.orientation,
              width: res.width,
              height: res.height,
              origin: 'uploaded',
            }
          : p
      )
    );
    replaceTargetIdRef.current = null;
    e.target.value = '';
  };

  const handleConfirmPublish = async () => {
    setPublishError(null);

    if (isLoadingExistingPages) {
      setPublishError('Đang tải các trang cũ của tập truyện từ Supabase, vui lòng đợi vài giây...');
      return;
    }

    if (existingLoadError) {
      setPublishError(existingLoadError);
      return;
    }

    if (combinedPages.length === 0) {
      setPublishError('Danh sách trang xuất bản đang trống. Hãy giữ lại ít nhất 1 trang ảnh.');
      return;
    }

    setIsPublishing(true);
    setPublishProgressText('Đang chuẩn bị dữ liệu đồng bộ lên Supabase...');
    try {
      let targetComic = selectedComic;
      if (!targetComic) {
        if (!newComicTitle.trim()) {
          setPublishError('Vui lòng chọn một bộ truyện hoặc tạo bộ truyện mới ở Bước 1.');
          return;
        }
        const genres = newComicGenres
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);
        setPublishProgressText('Đang tạo bộ truyện mới trên Supabase...');
        targetComic = await onAddComic({
          title: newComicTitle.trim(),
          author: newComicAuthor.trim() || 'Ngàn Năm Sông Nile',
          coverUrl: newComicCover,
          description:
            newComicSummary.trim() ||
            'Tác phẩm được dàn chữ và xuất bản trực tiếp từ Xưởng Dàn Chữ.',
          genres: genres.length > 0 ? genres : ['Cổ đại'],
          status: newComicStatus,
          isPrivateVip: true,
          isHot: false,
          isHidden: false,
        });
        setSelectedComicId(targetComic.id);
        setShowCreateComic(false);
      }

      const finalChapterNum = Math.max(1, Math.floor(Number(chapterNumberInput) || 1));
      const existingChapter = targetComic.chapters.find(
        (c) => c.chapterNumber === finalChapterNum
      );

      // Final anti-overwrite safety net: if saving into an existing chapter without explicitly choosing 'replace',
      // fetch live existing pages from Supabase so old pages are NEVER lost.
      let pagesToPersistSource = [...combinedPages];
      const wantsReplace = chapterTargetMode === 'existing' && existingMergeMode === 'replace';
      if (
        existingChapter &&
        !wantsReplace &&
        !pagesToPersistSource.some((p) => p.origin === 'existing')
      ) {
        setPublishProgressText('Đang kiểm tra các trang cũ trên Supabase để tránh ghi đè...');
        const recoveredExisting = await fetchChapterPagesFromSupabase(existingChapter.id);
        if (recoveredExisting.length > 0) {
          pagesToPersistSource = [
            ...recoveredExisting.map((p) => ({ ...p, origin: 'existing' as const })),
            ...pagesToPersistSource,
          ];
        }
      }

      const persistedPages: ArchiveComicPage[] = pagesToPersistSource.map((item, i) => ({
        id:
          item.origin === 'existing' && item.id
            ? item.id
            : `pg_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
        src: item.src,
        orientation: item.orientation,
        width: item.width,
        height: item.height,
        caption: item.caption || `Trang ${i + 1}`,
      }));

      let finalThumb = thumbnailUrl.trim();
      if (!finalThumb && persistedPages.length > 0) {
        finalThumb = persistedPages[0].src;
      }

      const chapterPayload: ComicChapter = {
        id: existingChapter?.id || '',
        comicId: targetComic.id,
        chapterNumber: finalChapterNum,
        title: chapterTitleInput.trim() || `Tập ${finalChapterNum}`,
        thumbnailUrl: finalThumb || undefined,
        updatedAt: new Date().toISOString(),
        pages: persistedPages,
      };

      // Strictly AWAIT Cloudinary PNG uploads + Supabase `chapters`/`pages` writes before showing success!
      const savedChapter = await onSaveChapter(
        targetComic.id,
        chapterPayload,
        !existingChapter,
        (statusText) => setPublishProgressText(statusText)
      );

      setPublishedResult({
        comicId: targetComic.id,
        comicTitle: targetComic.title,
        chapterNumber: savedChapter.chapterNumber,
        pageCount: savedChapter.pages.length || persistedPages.length,
      });
    } catch (err) {
      console.error('[PublishToArchiveModal] Xuất bản lên Supabase thất bại:', err);
      setPublishError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu tập truyện lên Supabase / Cloudinary. Kiểm tra console.error để xem chi tiết.'
      );
    } finally {
      setIsPublishing(false);
      setPublishProgressText(null);
    }
  };

  const inputClass =
    'w-full h-10 px-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] dark:focus:border-[#3B82F6]';

  const allSelected = combinedPages.length > 0 && selectedIds.size === combinedPages.length;
  const effectiveThumb = thumbnailUrl || combinedPages[0]?.src || selectedComic?.coverUrl || '';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleReplaceImage(e)}
        className="hidden"
      />
      <input
        ref={insertFilesInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={(e) => {
          void handleInsertFilesAtSlot(e.target.files, insertSlotIndexRef.current);
          e.target.value = '';
        }}
        className="hidden"
      />

      <div
        className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 shadow-2xl flex flex-col overflow-hidden text-[#0F172A] dark:text-[#F8FAFC]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-white/10 flex items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-blue-50/80 via-white to-emerald-50/60 dark:from-[#131C31] dark:via-[#131C31] dark:to-[#10252B]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB] dark:bg-[#3B82F6] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Rocket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                Đẩy Thành Phẩm Sang Tủ Sách Hoàng Gia
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] truncate">
                {modeLabel} · Bản nháp gốc trong Xưởng Dàn Chữ luôn được giữ nguyên an toàn
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#475569] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
            aria-label="Đóng cửa sổ xuất bản"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Success View */}
        {publishedResult ? (
          <div className="p-8 sm:p-10 text-center space-y-5 overflow-y-auto">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-500/20 border border-emerald-300 dark:border-emerald-500/40 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-2xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                Đã Đăng Lên Tủ Sách Thành Công!
              </h3>
              <p className="text-sm text-[#475569] dark:text-[#CBD5E1] max-w-md mx-auto">
                Bộ truyện <strong className="text-[#0F172A] dark:text-white">{publishedResult.comicTitle}</strong> —{' '}
                <strong className="text-[#2563EB] dark:text-[#3B82F6]">
                  Tập {publishedResult.chapterNumber}
                </strong>{' '}
                ({publishedResult.pageCount} trang) đã xuất bản lên Tủ Sách Hoàng Gia.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC] hover:border-[#2563EB] cursor-pointer"
              >
                Ở lại Dàn Chữ
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPublishedInArchive(
                    publishedResult.comicId,
                    publishedResult.chapterNumber
                  );
                }}
                className="w-full sm:w-auto min-h-[44px] px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Mở xem trên Tủ Sách</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Scrollable 3-Step Configuration Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {publishError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs font-medium text-rose-700 dark:text-rose-200">
                  {publishError}
                </div>
              )}

              {/* STEP 1: CHỌN HOẶC TẠO BỘ TRUYỆN */}
              <section className="rounded-2xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-[#0B1120]/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#2563EB] dark:bg-[#3B82F6] text-white text-xs font-bold flex items-center justify-center">
                      1
                    </span>
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                      <span>Chọn Bộ Truyện</span>
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowCreateComic((v) => !v)}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs font-semibold text-[#2563EB] dark:text-blue-300 hover:bg-blue-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showCreateComic ? 'Chọn bộ truyện có sẵn' : 'Tạo Bộ Truyện Mới'}</span>
                  </button>
                </div>

                {!showCreateComic && comics.length > 0 ? (
                  <select
                    value={selectedComic?.id || ''}
                    onChange={(e) => setSelectedComicId(e.target.value)}
                    className={inputClass}
                  >
                    {comics.map((c) => (
                      <option
                        key={c.id}
                        value={c.id}
                        className="bg-white dark:bg-[#131C31] text-[#0F172A] dark:text-[#F8FAFC]"
                      >
                        {c.title} ({c.chapters.length} tập)
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="p-4 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10 grid grid-cols-1 md:grid-cols-[132px_1fr] gap-4">
                    <div className="space-y-2">
                      <div className="w-32 mx-auto aspect-[2/3] rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-white/15 bg-[#F8FAFC] dark:bg-[#0B1120]">
                        <RoyalImage
                          src={newComicCover}
                          alt="Ảnh bìa mới"
                          fallbackTitle="Ảnh bìa dọc"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <label className="w-full py-1.5 px-2 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-[11px] font-semibold text-[#2563EB] dark:text-blue-300 flex items-center justify-center gap-1 cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>{uploadingCover ? 'Đang tải...' : 'Tải ảnh bìa dọc'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleUploadNewComicCover(e)}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={newComicTitle}
                          onChange={(e) => setNewComicTitle(e.target.value)}
                          placeholder="Tên bộ truyện *"
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={newComicAuthor}
                          onChange={(e) => setNewComicAuthor(e.target.value)}
                          placeholder="Tác giả / Nhóm dịch"
                          className={inputClass}
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={newComicGenres}
                          onChange={(e) => setNewComicGenres(e.target.value)}
                          placeholder="Thể loại (phẩy ngăn cách)"
                          className={inputClass}
                        />
                        <select
                          value={newComicStatus}
                          onChange={(e) => setNewComicStatus(e.target.value as ComicStatus)}
                          className={inputClass}
                        >
                          <option value="ongoing" className="bg-white dark:bg-[#131C31]">
                            Đang ra
                          </option>
                          <option value="completed" className="bg-white dark:bg-[#131C31]">
                            Đã hoàn thành (Full)
                          </option>
                        </select>
                      </div>
                      <textarea
                        rows={2}
                        value={newComicSummary}
                        onChange={(e) => setNewComicSummary(e.target.value)}
                        placeholder="Tóm tắt nội dung ngắn gọn..."
                        className="w-full p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                      />
                      <button
                        type="button"
                        disabled={isCreatingComic}
                        onClick={() => void handleCreateInlineComic()}
                        className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isCreatingComic ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isCreatingComic
                            ? 'Đang tạo trên Supabase...'
                            : 'Lưu & Chọn Bộ Truyện Này'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* STEP 2: CHỌN SỐ TẬP & ẢNH ĐẠI DIỆN TẬP */}
              <section className="rounded-2xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-[#0B1120]/60 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#2563EB] dark:bg-[#3B82F6] text-white text-xs font-bold flex items-center justify-center">
                      2
                    </span>
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                      <span>Chọn Số Tập &amp; Ảnh Đại Diện Tập</span>
                    </h3>
                  </div>

                  {/* Watermark Logo Toggle */}
                  <label
                    title="Mặc định đẩy ảnh sạch: Admin xem không bị dính logo, còn mọi độc giả khác sẽ tự động thấy logo đóng dấu giữa trang."
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={!watermarkConfig.rawDataUrl}
                      checked={includeWatermark && Boolean(watermarkConfig.rawDataUrl)}
                      onChange={(e) => setIncludeWatermark(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#2563EB]"
                    />
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-[#0F172A] dark:text-[#F8FAFC]">
                      {watermarkConfig.rawDataUrl
                        ? 'Ép cứng Logo vào ảnh gốc (Admin cũng thấy)'
                        : 'Chưa cài Logo Watermark'}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1">
                      Đích xuất bản
                    </label>
                    <select
                      value={
                        chapterTargetMode === 'new'
                          ? '__new__'
                          : String(selectedExistingChapterNum)
                      }
                      onChange={(e) => {
                        if (e.target.value === '__new__') {
                          setChapterTargetMode('new');
                        } else {
                          setChapterTargetMode('existing');
                          setSelectedExistingChapterNum(Number(e.target.value));
                        }
                      }}
                      className={inputClass}
                    >
                      <option value="__new__" className="bg-white dark:bg-[#131C31] font-semibold">
                        ➕ Tạo Tập Mới
                      </option>
                      {sortedChapters.map((ch) => (
                        <option
                          key={ch.id}
                          value={ch.chapterNumber}
                          className="bg-white dark:bg-[#131C31]"
                        >
                          Tập {ch.chapterNumber} — {ch.title} ({ch.pages.length || ch.pageCount || 0} trang)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1">
                      Số tập
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={chapterNumberInput}
                      onChange={(e) => {
                        const nextNum = Math.max(1, Number(e.target.value) || 1);
                        setChapterNumberInput(nextNum);
                        const matchedExisting = sortedChapters.find(
                          (c) => c.chapterNumber === nextNum
                        );
                        if (matchedExisting && chapterTargetMode === 'new') {
                          setChapterTargetMode('existing');
                          setSelectedExistingChapterNum(matchedExisting.chapterNumber);
                          setExistingMergeMode('append');
                          setAutoAppendNotice(
                            `Tập ${matchedExisting.chapterNumber} đã có sẵn ${matchedExisting.pages.length || matchedExisting.pageCount || 0} trang — hệ thống tự động chọn "Chèn nối tiếp vào cuối tập" để giữ nguyên toàn bộ ảnh cũ.`
                          );
                        } else {
                          setAutoAppendNotice(null);
                        }
                      }}
                      className={`${inputClass} font-bold tabular-nums`}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1] mb-1">
                      Tên tập truyện
                    </label>
                    <input
                      type="text"
                      value={chapterTitleInput}
                      onChange={(e) => setChapterTitleInput(e.target.value)}
                      placeholder="VD: Tập 1 - Mở đầu"
                      className={inputClass}
                    />
                  </div>
                </div>

                {autoAppendNotice && (
                  <div className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                    {autoAppendNotice}
                  </div>
                )}

                {chapterTargetMode === 'existing' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs bg-white dark:bg-[#131C31] p-2.5 rounded-xl border border-[#E2E8F0] dark:border-white/10">
                      <span className="font-semibold text-[#475569] dark:text-[#CBD5E1]">
                        Khi đẩy vào tập đã tồn tại:
                      </span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-emerald-700 dark:text-emerald-300">
                        <input
                          type="radio"
                          name="mergeMode"
                          checked={existingMergeMode === 'append'}
                          onChange={() => setExistingMergeMode('append')}
                          className="accent-[#10B981]"
                        />
                        <span>Chèn nối tiếp vào cuối tập (Giữ ảnh cũ)</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-rose-700 dark:text-rose-300">
                        <input
                          type="radio"
                          name="mergeMode"
                          checked={existingMergeMode === 'replace'}
                          onChange={() => setExistingMergeMode('replace')}
                          className="accent-[#E11D48]"
                        />
                        <span>Thay thế toàn bộ ảnh tập này</span>
                      </label>
                    </div>

                    {isLoadingExistingPages && (
                      <div className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>
                          Đang tải {targetExistingChapter?.pageCount || 0} trang cũ của Tập{' '}
                          {selectedExistingChapterNum} từ đám mây để nối tiếp...
                        </span>
                      </div>
                    )}

                    {existingLoadError && (
                      <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
                        {existingLoadError}
                      </div>
                    )}

                    {existingMergeMode === 'replace' && targetExistingChapter && (
                      <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/40 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                        Lưu ý: Chế độ này sẽ thay thế toàn bộ{' '}
                        <strong>
                          {targetExistingChapter.pages.length || targetExistingChapter.pageCount || 0}{' '}
                          trang hiện có
                        </strong>{' '}
                        của Tập {selectedExistingChapterNum} bằng chỉ các trang mới đang chọn.
                      </div>
                    )}
                  </div>
                )}

                {/* Thumbnail picker */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/10">
                  <div className="w-[68px] aspect-[2/3] rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-white/15 bg-[#F8FAFC] dark:bg-[#0B1120] shrink-0 shadow-xs">
                    <RoyalImage
                      src={effectiveThumb}
                      alt="Ảnh đại diện tập"
                      fallbackTitle={`Tập ${chapterNumberInput}`}
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    <label className="min-h-[36px] px-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 hover:border-[#2563EB] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <ImageIcon className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6]" />
                      <span>{uploadingThumb ? 'Đang tải...' : 'Tải ảnh đại diện riêng'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleUploadThumb(e)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={combinedPages.length === 0}
                      onClick={() =>
                        combinedPages[0] && setThumbnailUrl(combinedPages[0].src)
                      }
                      className="min-h-[36px] px-3 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-xs font-semibold text-[#2563EB] dark:text-blue-300 disabled:opacity-45 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Lấy ảnh đầu tiên làm ảnh đại diện</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* STEP 3: KIỂM TRA & SẮP XẾP THỨ TỰ TRANG */}
              <section className="rounded-2xl border border-[#E2E8F0] dark:border-white/10 bg-[#F8FAFC] dark:bg-[#0B1120]/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#2563EB] dark:bg-[#3B82F6] text-white text-xs font-bold flex items-center justify-center">
                      3
                    </span>
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                      Kiểm Tra &amp; Sắp Xếp Thứ Tự Trang ({combinedPages.length} trang)
                    </h3>
                  </div>

                  {combinedPages.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          allSelected ? new Set() : new Set(combinedPages.map((p) => p.id))
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {allSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#2563EB]" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>{allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</span>
                    </button>
                  )}
                </div>

                {/* Batch Action Bar */}
                {selectedIds.size > 0 && (
                  <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-[#172542] border border-[#2563EB]/45 flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-bold tabular-nums">
                      Đang chọn {selectedIds.size} trang
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleBatchMove(-1)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5 text-[#2563EB]" />
                        <span>Đẩy nhóm lên</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBatchMove(1)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5 text-[#2563EB]" />
                        <span>Đẩy nhóm xuống</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          requestDelete(Array.from(selectedIds), `${selectedIds.size} trang`)
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Bỏ {selectedIds.size} trang</span>
                      </button>
                    </div>
                  </div>
                )}

                {isRenderingStudio ? (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
                    <Loader2 className="w-7 h-7 animate-spin text-[#2563EB]" />
                    <span>
                      Đang kết xuất ảnh sắc nét từ Xưởng Dàn Chữ ({renderProgress.current}/
                      {renderProgress.total})...
                    </span>
                  </div>
                ) : combinedPages.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#475569] dark:text-[#CBD5E1]">
                    Không có trang nào để xuất bản.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {combinedPages.map((item, idx) => {
                      const isSel = selectedIds.has(item.id);
                      const isEditingNum = editingNumberIdx === idx;
                      return (
                        <React.Fragment key={item.id}>
                          <div
                            draggable={!isEditingNum}
                            onDragStart={() => setDraggedIdx(idx)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => {
                              if (draggedIdx !== null && draggedIdx !== idx) {
                                setCombinedPages((prev) => {
                                  const copy = [...prev];
                                  const [moved] = copy.splice(draggedIdx, 1);
                                  copy.splice(idx, 0, moved);
                                  return copy;
                                });
                              }
                              setDraggedIdx(null);
                            }}
                            onDragEnd={() => setDraggedIdx(null)}
                            className={`group rounded-xl border p-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5 transition-all ${
                              isSel
                                ? 'bg-blue-50/80 dark:bg-blue-500/15 border-[#2563EB]'
                                : 'bg-white dark:bg-[#131C31] border-[#E2E8F0] dark:border-white/10'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => handleToggleSelect(idx, item.id, e.shiftKey)}
                              title="Chọn trang (Shift+Click để chọn liên tiếp)"
                              className={`w-5 h-5 rounded flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                                isSel
                                  ? 'bg-[#2563EB] text-white opacity-100'
                                  : 'bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#CBD5E1] dark:border-white/25 text-transparent opacity-55 group-hover:opacity-100'
                              }`}
                            >
                              <Check className="w-3 h-3 stroke-[3]" />
                            </button>

                            <GripVertical className="w-4 h-4 text-slate-400 cursor-grab shrink-0 hidden sm:block" />

                            <div
                              className={`shrink-0 rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-white/15 bg-slate-100 dark:bg-[#0B1120] ${
                                item.orientation === 'horizontal' ? 'w-20 h-12' : 'w-11 h-16'
                              }`}
                            >
                              <RoyalImage
                                src={item.src}
                                alt={`Trang ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isEditingNum ? (
                                  <input
                                    type="number"
                                    min={1}
                                    max={combinedPages.length}
                                    autoFocus
                                    value={jumpNumberDraft}
                                    onChange={(e) => setJumpNumberDraft(e.target.value)}
                                    onBlur={() => handleJumpNumber(idx)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleJumpNumber(idx);
                                      if (e.key === 'Escape') setEditingNumberIdx(null);
                                    }}
                                    className="w-16 h-6 px-1.5 rounded bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#2563EB] text-xs font-bold tabular-nums focus:outline-none"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingNumberIdx(idx);
                                      setJumpNumberDraft(String(idx + 1));
                                    }}
                                    title="Nhấp để nhập số trang mới rồi Enter để nhảy vị trí"
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] hover:text-[#2563EB] tabular-nums cursor-text"
                                  >
                                    <span>Trang {idx + 1}</span>
                                    <Pencil className="w-2.5 h-2.5 text-[#2563EB] opacity-60" />
                                  </button>
                                )}

                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    item.origin === 'studio'
                                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                      : item.origin === 'existing'
                                        ? 'bg-slate-100 dark:bg-white/10 text-[#475569] dark:text-[#CBD5E1]'
                                        : 'bg-blue-100 dark:bg-blue-500/20 text-[#2563EB] dark:text-blue-300'
                                  }`}
                                >
                                  {item.origin === 'studio'
                                    ? 'Mới từ Xưởng'
                                    : item.origin === 'existing'
                                      ? 'Đã có trong tập'
                                      : 'Ảnh chèn thêm'}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#475569] dark:text-[#CBD5E1] truncate mt-0.5 tabular-nums">
                                {item.caption || `Trang ${idx + 1}`}
                                {item.width && item.height
                                  ? ` · ${item.width}×${item.height}px`
                                  : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveSingle(idx, -1)}
                                title="Đẩy lên"
                                className="w-8 h-8 rounded-lg bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === combinedPages.length - 1}
                                onClick={() => handleMoveSingle(idx, 1)}
                                title="Xuống dưới"
                                className="w-8 h-8 rounded-lg bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicate(idx)}
                                title="Nhân đôi trang"
                                className="w-8 h-8 rounded-lg bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center hover:border-[#2563EB] cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  replaceTargetIdRef.current = item.id;
                                  replaceInputRef.current?.click();
                                }}
                                title="Thay ảnh này"
                                className="w-8 h-8 rounded-lg bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 flex items-center justify-center text-[#2563EB] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDelete([item.id], `Trang ${idx + 1}`)}
                                title="Bỏ ảnh này"
                                className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Hover Insert-Between Trigger */}
                          <div className="group/ins relative py-0.5 flex flex-col items-center">
                            <div className="w-full h-3 flex items-center justify-center relative">
                              <div className="w-full h-px bg-transparent group-hover/ins:bg-[#2563EB]/50 transition-colors" />
                              <button
                                type="button"
                                onClick={() =>
                                  setInsertSlotIdx(insertSlotIdx === idx + 1 ? null : idx + 1)
                                }
                                className={`absolute px-2 h-5 rounded-full text-[10px] font-semibold inline-flex items-center gap-1 border transition-all cursor-pointer ${
                                  insertSlotIdx === idx + 1
                                    ? 'bg-[#2563EB] text-white border-[#2563EB] opacity-100'
                                    : 'bg-white dark:bg-[#131C31] border-[#E2E8F0] dark:border-white/15 text-[#475569] dark:text-[#CBD5E1] opacity-0 group-hover/ins:opacity-100'
                                }`}
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>Chèn trang tại đây</span>
                              </button>
                            </div>

                            {insertSlotIdx === idx + 1 && (
                              <div className="mt-1 mb-1 p-2 rounded-xl bg-blue-50 dark:bg-[#0B1120] border border-[#2563EB]/40 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    insertSlotIndexRef.current = idx + 1;
                                    insertFilesInputRef.current?.click();
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ImagePlus className="w-3 h-3" />
                                  <span>Tải ảnh từ máy</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handlePasteAtSlot(idx + 1)}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#131C31] border border-[#E2E8F0] dark:border-white/15 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ClipboardPaste className="w-3 h-3 text-[#2563EB]" />
                                  <span>Dán Clipboard</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3.5 border-t border-[#E2E8F0] dark:border-white/10 bg-white dark:bg-[#131C31] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">
                Sẵn sàng xuất bản{' '}
                <strong className="text-[#0F172A] dark:text-white">
                  {combinedPages.length} trang
                </strong>{' '}
                lên{' '}
                <strong className="text-[#2563EB] dark:text-[#3B82F6]">
                  {selectedComic?.title || newComicTitle || 'Bộ truyện mới'} · Tập{' '}
                  {chapterNumberInput}
                </strong>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-white/15 text-xs sm:text-sm font-semibold text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={
                    isRenderingStudio ||
                    isLoadingExistingPages ||
                    Boolean(existingLoadError) ||
                    isPublishing ||
                    combinedPages.length === 0
                  }
                  onClick={() => void handleConfirmPublish()}
                  className="min-h-[42px] px-5 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
                >
                  {isPublishing || isLoadingExistingPages ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {isLoadingExistingPages
                      ? 'Đang tải trang cũ từ Supabase...'
                      : isPublishing
                        ? publishProgressText || 'Đang tải lên Cloudinary & Supabase...'
                        : 'Xác Nhận Đăng Lên Tủ Sách'}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 6-Second Undo Toast */}
      {undoSnapshot && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[85] px-4 py-2.5 rounded-2xl bg-[#0F172A] text-white border border-white/15 shadow-2xl flex items-center gap-3"
        >
          <span className="text-xs font-medium">{undoSnapshot.message}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="px-3 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Hoàn tác</span>
          </button>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmDeleteState)}
        title={confirmDeleteState?.title || ''}
        description={confirmDeleteState?.description || ''}
        onConfirm={executeDelete}
        onCancel={() => setConfirmDeleteState(null)}
      />
    </div>
  );
};
