import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardPaste,
  Copy,
  FileImage,
  FilePlus2,
  Hash,
  Images,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ComicPage, PageNamingConfig } from '../types';

interface BatchPagesSidebarProps {
  pages: ComicPage[];
  activePageId: string;
  highlightedPageId: string | null;
  pageNaming: PageNamingConfig;
  selectedPageIds: Set<string>;
  onToggleSelectPage: (index: number, pageId: string, shiftKey: boolean) => void;
  onSelectAllPages: () => void;
  onClearSelection: () => void;
  onBatchDeleteSelected: () => void;
  onBatchMoveSelected: (direction: -1 | 1) => void;
  onBatchPublishSelected: () => void;
  onChangePageNaming: (next: PageNamingConfig) => void;
  onSmartJumpRenamePage: (pageIndex: number, rawInput: string) => void;
  onAutoRenumberAllFromStart: () => void;
  onInsertBlankAtSlot: (insertIndex: number) => void;
  onInsertFilesAtSlot: (insertIndex: number, files: File[], target: 'source' | 'color') => void;
  onPasteImageAtSlot: (insertIndex: number, target: 'source' | 'color') => void;
  onDuplicatePage: (pageIndex: number) => void;
  onReplacePageImage: (pageId: string, file: File, target: 'source' | 'color') => void;
  onSelectPage: (pageId: string) => void;
  onRequestDeletePage: (pageId: string) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
  onBatchUploadImages: (files: File[], target: 'source' | 'color') => void;
}

export function BatchPagesSidebar({
  pages,
  activePageId,
  highlightedPageId,
  pageNaming,
  selectedPageIds,
  onToggleSelectPage,
  onSelectAllPages,
  onClearSelection,
  onBatchDeleteSelected,
  onBatchMoveSelected,
  onBatchPublishSelected,
  onChangePageNaming,
  onSmartJumpRenamePage,
  onAutoRenumberAllFromStart,
  onInsertBlankAtSlot,
  onInsertFilesAtSlot,
  onPasteImageAtSlot,
  onDuplicatePage,
  onReplacePageImage,
  onSelectPage,
  onRequestDeletePage,
  onReorderPages,
  onBatchUploadImages,
}: BatchPagesSidebarProps) {
  const sourceBatchInputRef = useRef<HTMLInputElement>(null);
  const colorBatchInputRef = useRef<HTMLInputElement>(null);
  const slotFilesInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const cardElementRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const pendingSlotUploadRef = useRef<{ index: number; target: 'source' | 'color' }>({
    index: 0,
    target: 'color',
  });
  const pendingReplaceRef = useRef<{ pageId: string; target: 'source' | 'color' }>({
    pageId: '',
    target: 'color',
  });

  const [showBatchMenu, setShowBatchMenu] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [openInsertSlot, setOpenInsertSlot] = useState<number | null>(null);
  const [openReplacePageId, setOpenReplacePageId] = useState<string | null>(null);

  // Inline Smart Number Jump edit state
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  useEffect(() => {
    if (editingPageId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editingPageId]);

  useEffect(() => {
    if (!highlightedPageId) return;
    const cardEl = cardElementRefs.current.get(highlightedPageId);
    if (cardEl) {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [highlightedPageId]);

  const handleBatchFiles = (fileList: FileList | null, target: 'source' | 'color') => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList)
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );
    if (files.length > 0) {
      onBatchUploadImages(files, target);
    }
    setShowBatchMenu(false);
  };

  const handleSlotFilesChange = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList)
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );
    if (files.length > 0) {
      onInsertFilesAtSlot(
        pendingSlotUploadRef.current.index,
        files,
        pendingSlotUploadRef.current.target
      );
    }
    setOpenInsertSlot(null);
  };

  const handleReplaceSingleFileChange = (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (file && pendingReplaceRef.current.pageId) {
      onReplacePageImage(
        pendingReplaceRef.current.pageId,
        file,
        pendingReplaceRef.current.target
      );
    }
    setOpenReplacePageId(null);
  };

  const commitInlineSmartJump = (pageIndex: number) => {
    const trimmed = draftName.trim();
    setEditingPageId(null);
    if (trimmed) {
      onSmartJumpRenamePage(pageIndex, trimmed);
    }
  };

  const completedCount = pages.filter((p) => p.isCompleted).length;
  const startLabel = pageNaming.startNumber.replace(/[^0-9]/g, '') || '001';
  const allSelected = pages.length > 0 && selectedPageIds.size === pages.length;
  const hasAnySelected = selectedPageIds.size > 0;

  const renderInsertGap = (slotIndex: number, labelHint: string) => {
    const isOpen = openInsertSlot === slotIndex;
    return (
      <div className="relative">
        <div className="group/ins relative h-4 flex items-center justify-center my-0.5">
          <div
            className={`w-full h-px transition-colors ${
              isOpen ? 'bg-[#3B82F6]' : 'bg-transparent group-hover/ins:bg-[#3B82F6]/65'
            }`}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenInsertSlot(isOpen ? null : slotIndex);
            }}
            title={`Chèn trang mới tại vị trí ${labelHint}`}
            className={`absolute h-4 px-1.5 rounded-full border flex items-center justify-center gap-0.5 text-[9px] font-semibold transition-all cursor-pointer ${
              isOpen
                ? 'bg-[#2563EB] border-[#3B82F6] text-white opacity-100 scale-105'
                : 'bg-[#222630] hover:bg-[#2563EB] border-[#343B4B] hover:border-[#60A5FA] text-[#9CA3AF] hover:text-white opacity-50 group-hover/ins:opacity-100'
            }`}
          >
            <Plus className="w-2.5 h-2.5 stroke-[2.5]" />
            <span className={isOpen ? 'inline' : 'hidden group-hover/ins:inline'}>Chèn</span>
          </button>
        </div>

        {isOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mb-1.5 p-1.5 rounded-md bg-[#1E222B] border border-[#3B82F6]/65 shadow-xl space-y-1 z-30"
          >
            <div className="flex items-center justify-between text-[9px] font-semibold text-[#93C5FD] px-1">
              <span>Chèn vào {labelHint}</span>
              <button
                type="button"
                onClick={() => setOpenInsertSlot(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onInsertBlankAtSlot(slotIndex);
                setOpenInsertSlot(null);
              }}
              className="w-full px-1.5 py-1 rounded bg-[#272B35] hover:bg-[#323846] text-[10px] text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer"
            >
              <FilePlus2 className="w-3 h-3 text-[#60A5FA] shrink-0" />
              <span className="truncate">Trang trắng mới</span>
            </button>
            <button
              type="button"
              onClick={() => {
                pendingSlotUploadRef.current = { index: slotIndex, target: 'color' };
                slotFilesInputRef.current?.click();
              }}
              className="w-full px-1.5 py-1 rounded bg-[#272B35] hover:bg-[#323846] text-[10px] text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer"
            >
              <Images className="w-3 h-3 text-[#F59E0B] shrink-0" />
              <span className="truncate">Tải ảnh Màu (1+)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                pendingSlotUploadRef.current = { index: slotIndex, target: 'source' };
                slotFilesInputRef.current?.click();
              }}
              className="w-full px-1.5 py-1 rounded bg-[#272B35] hover:bg-[#323846] text-[10px] text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer"
            >
              <Images className="w-3 h-3 text-[#3B82F6] shrink-0" />
              <span className="truncate">Tải ảnh Gốc (1+)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onPasteImageAtSlot(slotIndex, 'color');
                setOpenInsertSlot(null);
              }}
              className="w-full px-1.5 py-1 rounded bg-[#272B35] hover:bg-[#323846] text-[10px] text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardPaste className="w-3 h-3 text-[#10B981] shrink-0" />
              <span className="truncate">Dán Clipboard (Màu)</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="w-full h-full bg-[#17191E] lg:border-r border-[#2E323B] flex flex-col select-none relative z-10 min-w-0">
      {/* Hidden file inputs */}
      <input
        ref={sourceBatchInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleBatchFiles(e.target.files, 'source');
          e.target.value = '';
        }}
      />
      <input
        ref={colorBatchInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleBatchFiles(e.target.files, 'color');
          e.target.value = '';
        }}
      />
      <input
        ref={slotFilesInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleSlotFilesChange(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleReplaceSingleFileChange(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Batch Upload Action */}
      <div className="p-2 border-b border-[#2E323B] relative">
        <button
          type="button"
          onClick={() => setShowBatchMenu((v) => !v)}
          title="Nạp hàng loạt nhiều ảnh cùng lúc thành nhiều trang"
          className="w-full py-1.5 px-2 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Thêm Nhiều Ảnh</span>
        </button>

        {showBatchMenu && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setShowBatchMenu(false)} />
            <div className="absolute left-2 top-[calc(100%-2px)] w-56 rounded-md bg-[#1E2025] border border-[#3B4252] shadow-2xl p-1.5 z-30 space-y-1">
              <div className="px-2 py-1 text-[11px] font-semibold text-[#9CA3AF]">
                Chọn đích nạp hàng loạt
              </div>
              <button
                type="button"
                onClick={() => sourceBatchInputRef.current?.click()}
                className="w-full px-2.5 py-2 rounded text-left text-xs text-[#F3F4F6] hover:bg-[#2A2E37] flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Images className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                <div>
                  <div className="font-medium">Nạp vào Ảnh Gốc (Khung 1)</div>
                  <div className="text-[10px] text-[#9CA3AF]">Bản scan / chụp tiếng Việt</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => colorBatchInputRef.current?.click()}
                className="w-full px-2.5 py-2 rounded text-left text-xs text-[#F3F4F6] hover:bg-[#2A2E37] flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Images className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                <div>
                  <div className="font-medium">Nạp vào Ảnh Màu (Khung 2)</div>
                  <div className="text-[10px] text-[#9CA3AF]">Trang truyện màu sạch để dàn chữ</div>
                </div>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Compact Auto-Increment Page Naming Config + 1-Click Renumber All From Start */}
      <div className="p-2 bg-[#14161A] border-b border-[#2E323B] space-y-1.5">
        <div className="flex items-center gap-1 text-[10px] font-semibold text-[#9CA3AF]">
          <Hash className="w-3 h-3 text-[#F59E0B]" />
          <span>Đánh số tự động</span>
        </div>

        <div className="grid grid-cols-[1fr_48px] gap-1">
          <label className="block min-w-0">
            <span className="block text-[9px] text-[#6B7280] mb-0.5 truncate">Tiền tố</span>
            <input
              type="text"
              value={pageNaming.prefix}
              onChange={(e) =>
                onChangePageNaming({ ...pageNaming, prefix: e.target.value })
              }
              placeholder="Trang "
              title="Tiền tố tên trang (VD: Trang , Chap 1 - Trang , Page_)"
              className="w-full h-6 px-1.5 rounded bg-[#1E2025] border border-[#2E323B] focus:border-[#3B82F6] focus:outline-none text-[10px] text-[#F3F4F6]"
            />
          </label>

          <label className="block">
            <span className="block text-[9px] text-[#6B7280] mb-0.5">Bắt đầu</span>
            <input
              type="text"
              inputMode="numeric"
              value={pageNaming.startNumber}
              onChange={(e) => {
                const digitsOnly = e.target.value.replace(/[^0-9]/g, '').slice(0, 5);
                onChangePageNaming({ ...pageNaming, startNumber: digitsOnly });
              }}
              placeholder="001"
              title="Nhập số bắt đầu kèm số 0 đệm nếu muốn (VD: 001, 045, 105)"
              className="w-full h-6 px-1 rounded bg-[#1E2025] border border-[#2E323B] focus:border-[#3B82F6] focus:outline-none text-[10px] font-mono-tabular text-[#FBBF24] text-center"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={onAutoRenumberAllFromStart}
          title={`Tự động đánh lại số thứ tự toàn bộ danh sách từ ${startLabel} đến trang cuối (giữ chuẩn trang đôi)`}
          className="w-full h-6 px-1.5 rounded bg-[#222630] hover:bg-[#2D3341] border border-[#343B4B] text-[10px] font-medium text-[#D1D5DB] hover:text-white inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="w-2.5 h-2.5 text-[#3B82F6] shrink-0" />
          <span className="truncate font-mono-tabular">Đánh lại ({startLabel}→Hết)</span>
        </button>
      </div>

      {/* Summary Row + Select All Toggle */}
      <div className="px-2 py-1.5 border-b border-[#242830] flex items-center justify-between text-[10px] text-[#9CA3AF]">
        <button
          type="button"
          onClick={allSelected ? onClearSelection : onSelectAllPages}
          title="Chọn tất cả hoặc bỏ chọn (Mẹo: Giữ Shift+Click để chọn liên tiếp)"
          className="inline-flex items-center gap-1 text-[#D1D5DB] hover:text-white cursor-pointer"
        >
          {allSelected ? (
            <CheckSquare className="w-3 h-3 text-[#3B82F6]" />
          ) : (
            <Square className="w-3 h-3 text-[#6B7280]" />
          )}
          <span className="font-medium">{allSelected ? 'Bỏ chọn' : 'Chọn hết'}</span>
        </button>
        <span className="font-mono-tabular">
          {pages.length} · <span className="text-[#10B981] font-semibold">{completedCount}✓</span>
        </span>
      </div>

      {/* Batch Action Bar (Visible whenever >= 1 page checked) */}
      {hasAnySelected && (
        <div className="p-2 bg-[#172542] border-b border-[#3B82F6]/60 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-bold text-[#93C5FD] tabular-nums">
              Đang chọn {selectedPageIds.size} trang
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-[#CBD5E1] hover:text-white text-[9px] underline cursor-pointer"
            >
              Hủy
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => onBatchMoveSelected(-1)}
              title="Đẩy nhóm trang đã chọn lên trên"
              className="h-6 rounded bg-[#1E293B] hover:bg-[#3B82F6] border border-[#3B82F6]/40 text-[#E2E8F0] hover:text-white flex items-center justify-center gap-0.5 text-[10px] cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" />
              <span>Lên</span>
            </button>
            <button
              type="button"
              onClick={() => onBatchMoveSelected(1)}
              title="Đẩy nhóm trang đã chọn xuống dưới"
              className="h-6 rounded bg-[#1E293B] hover:bg-[#3B82F6] border border-[#3B82F6]/40 text-[#E2E8F0] hover:text-white flex items-center justify-center gap-0.5 text-[10px] cursor-pointer"
            >
              <ArrowDown className="w-3 h-3" />
              <span>Xuống</span>
            </button>
            <button
              type="button"
              onClick={onBatchDeleteSelected}
              title="Xóa các trang đã chọn"
              className="h-6 rounded bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Xóa</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onBatchPublishSelected}
            title="Đẩy nhóm trang đã chọn sang Tủ Sách Hoàng Gia"
            className="w-full h-6 rounded bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <Rocket className="w-3 h-3" />
            <span>Đẩy nhóm sang Tủ Sách</span>
          </button>
        </div>
      )}

      {/* Vertical Page Thumbnails List */}
      <div className="flex-1 overflow-y-auto px-1.5 py-1">
        {renderInsertGap(0, 'Đầu danh sách')}

        {pages.map((page, index) => {
          const isActive = page.id === activePageId;
          const isSelected = selectedPageIds.has(page.id);
          const isHighlighted = page.id === highlightedPageId;
          const isEditingThis = editingPageId === page.id;
          const isReplaceOpen = openReplacePageId === page.id;
          const previewSrc =
            page.renderedThumbDataUrl || page.colorImageUrl || page.sourceImageUrl;
          const hasSource = Boolean(page.sourceImageUrl);
          const hasColor = Boolean(page.colorImageUrl);

          return (
            <div key={page.id} className="flex flex-col">
              {/* Thumbnail Card */}
              <div
                ref={(el) => {
                  if (el) cardElementRefs.current.set(page.id, el);
                  else cardElementRefs.current.delete(page.id);
                }}
                draggable={!isEditingThis}
                onDragStart={(e) => {
                  if (isEditingThis) return;
                  setDragIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(index));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) {
                    setDragOverIndex(index);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverIndex === index) setDragOverIndex(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) {
                    onReorderPages(dragIndex, index);
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onClick={(e) => {
                  if (e.shiftKey) {
                    e.preventDefault();
                    onToggleSelectPage(index, page.id, true);
                  } else {
                    onSelectPage(page.id);
                  }
                }}
                className={`group relative rounded-md p-1.5 border transition-colors cursor-pointer ${
                  isHighlighted ? 'animate-page-jump-flash ' : ''
                }${
                  isSelected
                    ? 'bg-[#172542] border-[#3B82F6] ring-1 ring-[#3B82F6]/60'
                    : isActive
                      ? 'bg-[#25241E] border-[#F59E0B]'
                      : page.isCompleted
                        ? 'bg-[#18221F] border-[#10B981]/50 hover:border-[#10B981]'
                        : 'bg-[#1E2025] border-[#2E323B] hover:border-[#434A58]'
                } ${dragOverIndex === index ? 'ring-2 ring-[#3B82F6]' : ''}`}
              >
                {/* Top-Left Multi-Select Checkbox (subtle until hover/checked) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSelectPage(index, page.id, e.shiftKey);
                  }}
                  title="Chọn trang (Giữ Shift+Click để chọn liên tiếp)"
                  className={`absolute top-1 left-1 z-20 w-4 h-4 rounded flex items-center justify-center transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#3B82F6] border border-[#60A5FA] text-white opacity-100'
                      : hasAnySelected
                        ? 'bg-[#121316]/90 border border-[#64748B] text-transparent opacity-90 hover:border-[#3B82F6]'
                        : 'bg-[#121316]/85 border border-[#4B5563] text-transparent opacity-0 group-hover:opacity-100 hover:border-[#3B82F6]'
                  }`}
                >
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </button>

                {/* Top-Right Quick Actions: Move Up/Down + Delete */}
                <div className="absolute top-1 right-1 z-20 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  {pages.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (index > 0) onReorderPages(index, index - 1);
                        }}
                        title="Đẩy trang lên trên"
                        className="w-4 h-4 rounded bg-[#121316]/90 hover:bg-[#3B82F6] text-[#D1D5DB] hover:text-white disabled:opacity-20 flex items-center justify-center cursor-pointer"
                      >
                        <ArrowUp className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        disabled={index === pages.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (index < pages.length - 1) onReorderPages(index, index + 1);
                        }}
                        title="Đẩy trang xuống dưới"
                        className="w-4 h-4 rounded bg-[#121316]/90 hover:bg-[#3B82F6] text-[#D1D5DB] hover:text-white disabled:opacity-20 flex items-center justify-center cursor-pointer"
                      >
                        <ArrowDown className="w-2.5 h-2.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequestDeletePage(page.id);
                    }}
                    title={pages.length > 1 ? `Xóa ${page.name}` : `Làm mới ${page.name}`}
                    className="w-4 h-4 rounded bg-[#121316]/90 hover:bg-[#EF4444] text-[#FCA5A5] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>

                {/* Thumbnail Preview + Completed Check Badge */}
                <div className="relative w-full aspect-[3/4] rounded bg-[#0B0C0E] border border-[#282C34] overflow-hidden flex items-center justify-center mb-1.5">
                  {previewSrc ? (
                    <img
                      src={previewSrc}
                      alt={page.name}
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileImage className="w-5 h-5 text-[#3F4552]" />
                  )}

                  {page.isCompleted && (
                    <div className="absolute bottom-1 left-1 right-1 px-1 py-0.5 rounded bg-[#064E3B]/92 border border-[#10B981]/70 flex items-center justify-center gap-1 text-[9px] font-semibold text-[#6EE7B7]">
                      <CheckCircle2 className="w-2.5 h-2.5 text-[#10B981] shrink-0" />
                      <span className="truncate">Đã xong</span>
                    </div>
                  )}
                </div>

                {/* Clickable Page Number with Smart Number Jump */}
                {isEditingThis ? (
                  <div
                    className="space-y-1"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitInlineSmartJump(index);
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingPageId(null);
                        }
                      }}
                      placeholder="VD: Trang 003"
                      className="w-full h-6 px-1.5 rounded bg-[#121316] border border-[#F59E0B] text-[10px] font-mono-tabular text-[#F3F4F6] focus:outline-none"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => commitInlineSmartJump(index)}
                        className="flex-1 h-5 rounded bg-[#F59E0B] hover:bg-[#D97706] text-[9px] font-bold text-[#111317] cursor-pointer"
                      >
                        Nhảy tới
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPageId(null)}
                        className="h-5 px-1.5 rounded bg-[#2A2E37] text-[9px] text-[#D1D5DB] cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingPageId(page.id);
                        setDraftName(page.name);
                      }}
                      title={`Nhấp để sửa số trang "${page.name}" rồi nhấn Enter để tự nhảy vị trí`}
                      className={`w-full group/name flex items-center justify-between gap-1 px-1 py-0.5 -mx-0.5 rounded hover:bg-[#2B303B] text-left transition-colors cursor-text ${
                        isActive
                          ? 'text-[#FBBF24]'
                          : page.isCompleted
                            ? 'text-[#6EE7B7]'
                            : 'text-[#E5E7EB]'
                      }`}
                    >
                      <span className="text-[10px] font-semibold font-mono-tabular truncate">
                        {page.name}
                      </span>
                      <Pencil className="w-2.5 h-2.5 text-[#9CA3AF] opacity-40 group-hover/name:opacity-100 shrink-0" />
                    </button>

                    <div className="flex items-center justify-between text-[9px] font-mono-tabular">
                      <span className="text-[#6B7280]">
                        #{index + 1}
                        {page.isDoubleSpread && (
                          <span className="text-[#F59E0B] font-semibold"> · Đôi</span>
                        )}
                      </span>
                      <div className="flex items-center gap-1">
                        <span className={hasSource ? 'text-[#60A5FA]' : 'text-[#4B5563]'}>
                          Gốc
                        </span>
                        <span className="text-[#374151]">/</span>
                        <span className={hasColor ? 'text-[#FBBF24]' : 'text-[#4B5563]'}>
                          Màu
                        </span>
                      </div>
                    </div>

                    {/* Quick Duplicate & Replace Image Row (visible on hover or active) */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`grid grid-cols-2 gap-1 pt-0.5 transition-opacity ${
                        isActive || isReplaceOpen
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onDuplicatePage(index)}
                        title="Nhân đôi trang này (giữ nguyên khung chữ và ảnh)"
                        className="h-5 rounded bg-[#242832] hover:bg-[#313746] text-[9px] text-[#D1D5DB] hover:text-white inline-flex items-center justify-center gap-0.5 cursor-pointer"
                      >
                        <Copy className="w-2.5 h-2.5" />
                        <span>Nhân đôi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenReplacePageId(isReplaceOpen ? null : page.id)
                        }
                        title="Thay nhanh ảnh gốc hoặc ảnh màu mà không mất vị trí & lời thoại"
                        className="h-5 rounded bg-[#242832] hover:bg-[#313746] text-[9px] text-[#93C5FD] hover:text-white inline-flex items-center justify-center gap-0.5 cursor-pointer"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        <span>Thay ảnh</span>
                      </button>
                    </div>

                    {isReplaceOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 p-1 rounded bg-[#14171D] border border-[#3B82F6]/50 grid grid-cols-2 gap-1"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            pendingReplaceRef.current = { pageId: page.id, target: 'source' };
                            replaceFileInputRef.current?.click();
                          }}
                          className="h-5 rounded bg-[#2563EB]/20 hover:bg-[#2563EB] text-[9px] font-semibold text-[#93C5FD] hover:text-white cursor-pointer"
                        >
                          Đổi Gốc
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            pendingReplaceRef.current = { pageId: page.id, target: 'color' };
                            replaceFileInputRef.current?.click();
                          }}
                          className="h-5 rounded bg-[#F59E0B]/20 hover:bg-[#F59E0B] text-[9px] font-semibold text-[#FCD34D] hover:text-[#111317] cursor-pointer"
                        >
                          Đổi Màu
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Insert New Page Right After This Card */}
              {renderInsertGap(index + 1, `sau ${page.name}`)}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
