import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CheckSquare,
  FileImage,
  Rocket,
  Square,
  X,
} from 'lucide-react';
import type { ComicPage } from '../types';

interface StudioPagePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  pages: ComicPage[];
  activePageId: string;
  initialSelectedIds?: Set<string>;
  onConfirmSelection: (selectedPages: ComicPage[], modeLabel: string) => void;
}

export const StudioPagePickerModal: React.FC<StudioPagePickerModalProps> = ({
  isOpen,
  onClose,
  pages,
  activePageId,
  initialSelectedIds,
  onConfirmSelection,
}) => {
  const exportablePages = useMemo(
    () => pages.filter((p) => Boolean(p.colorImageUrl)),
    [pages]
  );

  const [pickedIds, setPickedIds] = useState<Set<string>>(new Set());
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const validIds = new Set(exportablePages.map((p) => p.id));
    if (initialSelectedIds && initialSelectedIds.size > 0) {
      const filtered = Array.from(initialSelectedIds).filter((id) => validIds.has(id));
      if (filtered.length > 0) {
        setPickedIds(new Set(filtered));
        setLastClickedIdx(null);
        return;
      }
    }
    if (validIds.has(activePageId)) {
      setPickedIds(new Set([activePageId]));
    } else if (exportablePages.length > 0) {
      setPickedIds(new Set([exportablePages[0].id]));
    } else {
      setPickedIds(new Set());
    }
    setLastClickedIdx(null);
  }, [isOpen, exportablePages, activePageId, initialSelectedIds]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const completedCount = exportablePages.filter((p) => p.isCompleted).length;
  const allSelected =
    exportablePages.length > 0 && pickedIds.size === exportablePages.length;

  const toggleIndex = (idx: number, shiftKey: boolean) => {
    const page = exportablePages[idx];
    if (!page) return;
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIdx !== null && lastClickedIdx !== idx) {
        const start = Math.min(lastClickedIdx, idx);
        const end = Math.max(lastClickedIdx, idx);
        const shouldSelect = !prev.has(page.id);
        for (let i = start; i <= end; i++) {
          const id = exportablePages[i]?.id;
          if (!id) continue;
          if (shouldSelect) next.add(id);
          else next.delete(id);
        }
      } else if (next.has(page.id)) {
        next.delete(page.id);
      } else {
        next.add(page.id);
      }
      return next;
    });
    setLastClickedIdx(idx);
  };

  const handleConfirm = () => {
    const chosen = exportablePages.filter((p) => pickedIds.has(p.id));
    if (chosen.length === 0) return;
    const label =
      chosen.length === 1
        ? `Đẩy 1 trang đã chọn: ${chosen[0].name}`
        : chosen.length === exportablePages.length
        ? `Đẩy toàn bộ ${chosen.length} trang sang Tủ Sách`
        : `Đẩy ${chosen.length} trang đã chọn sang Tủ Sách`;
    onConfirmSelection(chosen, label);
  };

  return (
    <div
      className="fixed inset-0 z-[150] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-[#181A20] border border-[#3B82F6]/45 shadow-2xl overflow-hidden text-[#F3F4F6]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#2E323B] flex items-center justify-between gap-3 bg-[#1E2025]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB]/20 border border-[#3B82F6]/40 text-[#60A5FA] flex items-center justify-center shrink-0">
              <Rocket className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Chọn 1 hoặc Nhiều Trang Đẩy Sang Tủ Sách
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                Nhấp từng trang để chọn · Giữ <strong className="text-[#E5E7EB]">Shift + Click</strong> để chọn nhanh nhiều trang liên tiếp
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-[#2A2F3B] cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Selection Toolbar */}
        <div className="px-5 py-2.5 border-b border-[#2E323B] bg-[#14161B] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setPickedIds(
                  allSelected
                    ? new Set()
                    : new Set(exportablePages.map((p) => p.id))
                )
              }
              className="h-7 px-2.5 rounded-lg bg-[#252934] hover:bg-[#313746] border border-[#3B4252] text-[11px] font-semibold text-[#F3F4F6] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {allSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-[#60A5FA]" />
              ) : (
                <Square className="w-3.5 h-3.5 text-[#9CA3AF]" />
              )}
              <span>
                {allSelected
                  ? 'Bỏ chọn tất cả'
                  : `Chọn tất cả (${exportablePages.length})`}
              </span>
            </button>

            <button
              type="button"
              disabled={completedCount === 0}
              onClick={() =>
                setPickedIds(
                  new Set(
                    exportablePages.filter((p) => p.isCompleted).map((p) => p.id)
                  )
                )
              }
              className="h-7 px-2.5 rounded-lg bg-[#10B981]/15 hover:bg-[#10B981]/25 disabled:opacity-40 border border-[#10B981]/40 text-[11px] font-semibold text-[#6EE7B7] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Chỉ trang Đã xong ({completedCount})</span>
            </button>

            {exportablePages.some((p) => p.id === activePageId) && (
              <button
                type="button"
                onClick={() => setPickedIds(new Set([activePageId]))}
                className="h-7 px-2.5 rounded-lg bg-[#252934] hover:bg-[#313746] border border-[#3B4252] text-[11px] font-medium text-[#CBD5E1] cursor-pointer"
              >
                Chỉ trang hiện tại
              </button>
            )}

            {pickedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setPickedIds(new Set())}
                className="h-7 px-2.5 rounded-lg text-[11px] font-medium text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                Bỏ chọn ({pickedIds.size})
              </button>
            )}
          </div>

          <span className="text-xs font-semibold text-[#93C5FD] font-mono-tabular">
            Đã chọn: {pickedIds.size} / {exportablePages.length} trang
          </span>
        </div>

        {/* Pages Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {exportablePages.length === 0 ? (
            <div className="py-16 text-center space-y-2 text-[#9CA3AF]">
              <FileImage className="w-10 h-10 mx-auto opacity-40" />
              <p className="text-sm font-semibold text-[#E5E7EB]">
                Chưa có trang nào có ảnh màu (Khung 2)
              </p>
              <p className="text-xs">
                Hãy dán hoặc tải ảnh màu vào Khung 2 trước khi đẩy sang Tủ Sách.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {exportablePages.map((page, idx) => {
                const isPicked = pickedIds.has(page.id);
                const isActive = page.id === activePageId;
                const previewSrc = page.renderedThumbDataUrl || page.colorImageUrl || '';
                return (
                  <button
                    key={page.id}
                    type="button"
                    onClick={(e) => toggleIndex(idx, e.shiftKey)}
                    className={`group relative rounded-xl border text-left overflow-hidden transition-all cursor-pointer flex flex-col ${
                      isPicked
                        ? 'border-[#3B82F6] ring-2 ring-[#3B82F6]/45 bg-[#1D283A]'
                        : 'border-[#2E323B] bg-[#1E2025] hover:border-[#4B5563]'
                    }`}
                  >
                    {/* Thumbnail aspect-[2/3] */}
                    <div className="relative w-full aspect-[2/3] bg-[#0F1115] overflow-hidden">
                      {previewSrc && (
                        <img
                          src={previewSrc}
                          alt={page.name}
                          className="w-full h-full object-cover"
                        />
                      )}

                      {/* Top-left checkbox */}
                      <span
                        className={`absolute top-2 left-2 w-6 h-6 rounded-md flex items-center justify-center border shadow-md transition-colors ${
                          isPicked
                            ? 'bg-[#2563EB] border-[#60A5FA] text-white'
                            : 'bg-[#121316]/80 border-white/30 text-transparent group-hover:border-white/60'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>

                      {/* Top-right index */}
                      <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular font-bold text-white">
                        #{idx + 1}
                      </span>

                      {/* Status badge */}
                      {page.isCompleted ? (
                        <span className="absolute bottom-1.5 left-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#10B981]/90 text-[#052E16] text-[10px] font-bold flex items-center justify-center gap-1">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>Đã xong</span>
                        </span>
                      ) : (
                        <span className="absolute bottom-1.5 left-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/80 border border-white/15 text-[#CBD5E1] text-[10px] font-medium text-center">
                          Đang làm
                        </span>
                      )}
                    </div>

                    {/* Caption */}
                    <div className="px-2.5 py-2 flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-[#F3F4F6] truncate font-mono-tabular">
                        {page.name}
                      </span>
                      {isActive && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#F59E0B]/20 text-[#FBBF24] font-semibold shrink-0">
                          Đang mở
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#2E323B] bg-[#1E2025] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-[#262932] hover:bg-[#313643] border border-[#3C4252] text-xs font-semibold text-[#E5E7EB] cursor-pointer"
          >
            Hủy
          </button>

          <button
            type="button"
            disabled={pickedIds.size === 0}
            onClick={handleConfirm}
            className="h-9 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <Rocket className="w-4 h-4" />
            <span>
              Tiếp tục đẩy {pickedIds.size} trang sang Tủ Sách
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
