import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronsRight,
  CopyPlus,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import { CATEGORY_LABELS, CATEGORY_OPTIONS } from '../constants/fonts';
import type { DialogueCategory, DialogueItem, ReadingDirection } from '../types';

interface DialogueEditorPanelProps {
  dialogues: DialogueItem[];
  readingDirection: ReadingDirection;
  onReadingDirectionChange: (dir: ReadingDirection) => void;
  selectedDialogueId: string | null;
  onSelectDialogue: (id: string) => void;
  onUpdateDialogueText: (id: string, text: string) => void;
  onUpdateDialogueCategory: (id: string, category: DialogueCategory) => void;
  onDeleteDialogue: (id: string) => void;
  onClearAllDialogues: () => void;
  onReorderDialogues: (fromIndex: number, toIndex: number) => void;
  onAddManualDialogue: () => void;
  onPushSingleToCanvas: (item: DialogueItem, forceNew?: boolean) => void;
  onPushAllToCanvas: () => void;
  isExtracting: boolean;
}

function AutoResizeTextarea({
  value,
  onChange,
  onFocus,
  placeholder,
}: {
  value: string;
  onChange: (val: string) => void;
  onFocus: () => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(50, el.scrollHeight)}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onFocus={onFocus}
      rows={2}
      placeholder={placeholder}
      spellCheck={false}
      className="w-full resize-none rounded bg-[#14161A] border border-[#2E323B] focus:border-[#F59E0B] focus:outline-none px-2.5 py-1.5 text-[13px] leading-relaxed text-[#F3F4F6] placeholder:text-[#6B7280] transition-colors overflow-hidden"
    />
  );
}

export function DialogueEditorPanel({
  dialogues,
  readingDirection,
  onReadingDirectionChange,
  selectedDialogueId,
  onSelectDialogue,
  onUpdateDialogueText,
  onUpdateDialogueCategory,
  onDeleteDialogue,
  onClearAllDialogues,
  onReorderDialogues,
  onAddManualDialogue,
  onPushSingleToCanvas,
  onPushAllToCanvas,
  isExtracting,
}: DialogueEditorPanelProps) {
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggableCardId, setDraggableCardId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedDialogueId && cardRefs.current[selectedDialogueId]) {
      cardRefs.current[selectedDialogueId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectedDialogueId]);

  return (
    <section className="w-full h-full flex flex-col bg-[#1A1C21] lg:border-r border-[#2E323B] overflow-hidden min-w-0">
      {/* Header + Reading Order Switch */}
      <div className="h-[42px] shrink-0 px-2.5 bg-[#1E2025] border-b border-[#2E323B] flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-[#F3F4F6] whitespace-nowrap">
            Hội thoại
          </span>
          <span className="text-[11px] text-[#9CA3AF] font-mono-tabular whitespace-nowrap">
            · {dialogues.length} thẻ
          </span>
        </div>

        <div
          className="flex items-center p-0.5 rounded bg-[#131519] border border-[#2E323B] shrink-0"
          title="Thứ tự đọc truyện để sắp xếp danh sách khung thoại"
        >
          <button
            type="button"
            onClick={() => onReadingDirectionChange('rtl')}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              readingDirection === 'rtl'
                ? 'bg-[#2B303B] text-[#F3F4F6]'
                : 'text-[#9CA3AF] hover:text-[#D1D5DB]'
            }`}
          >
            Phải → Trái
          </button>
          <button
            type="button"
            onClick={() => onReadingDirectionChange('ltr')}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              readingDirection === 'ltr'
                ? 'bg-[#2B303B] text-[#F3F4F6]'
                : 'text-[#9CA3AF] hover:text-[#D1D5DB]'
            }`}
          >
            Trái → Phải
          </button>
        </div>
      </div>

      {/* Top Toolbar: Add / Push All / Clear All */}
      <div className="shrink-0 p-2 bg-[#191B20] border-b border-[#2E323B] flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={onAddManualDialogue}
          title="Thêm khung chữ thủ công nếu AI bỏ sót"
          className="h-7 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-[#3B82F6]" />
          <span>Thêm Khung</span>
        </button>

        <button
          type="button"
          disabled={dialogues.length === 0}
          onClick={onPushAllToCanvas}
          title="Đẩy toàn bộ các khung thoại sang Khung 2 theo vị trí ước lượng"
          className={`flex-1 h-7 px-2 rounded text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            dialogues.length > 0
              ? 'bg-[#3B82F6]/15 hover:bg-[#3B82F6]/25 text-[#93C5FD] border border-[#3B82F6]/45 cursor-pointer'
              : 'bg-[#23262E] text-[#6B7280] border border-[#2E323B] cursor-not-allowed'
          }`}
        >
          <ChevronsRight className="w-3.5 h-3.5 shrink-0" />
          <span>Đẩy Tất Cả</span>
        </button>

        <button
          type="button"
          disabled={dialogues.length === 0}
          onClick={onClearAllDialogues}
          title="Xóa hết tất cả thẻ hội thoại trong trang này"
          className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 ${
            dialogues.length > 0
              ? 'bg-[#EF4444]/15 hover:bg-[#EF4444] border-[#EF4444]/40 text-[#FCA5A5] hover:text-white cursor-pointer'
              : 'bg-[#23262E] border-[#2E323B] text-[#6B7280] cursor-not-allowed'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>Xóa Hết</span>
        </button>
      </div>

      {/* Dialogue Cards List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {isExtracting ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="p-2.5 rounded-md bg-[#1E2025] border border-[#2E323B] space-y-2 animate-pulse"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-[#2E323B]" />
                    <div className="w-24 h-3.5 rounded bg-[#2E323B]" />
                  </div>
                  <div className="w-10 h-3.5 rounded bg-[#2E323B]" />
                </div>
                <div className="h-12 rounded bg-[#14161A] border border-[#2E323B]" />
                <div className="h-7 rounded bg-[#252831]" />
              </div>
            ))}
          </div>
        ) : dialogues.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#23262E] border border-[#2E323B] flex items-center justify-center text-[#9CA3AF]">
              <Plus className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#E5E7EB]">
                Chưa có khung hội thoại nào
              </p>
              <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                Quét ảnh ở Khung 1 bằng Gemini AI hoặc nhấn Thêm Khung để nhập lời thoại thủ công.
              </p>
            </div>
            <button
              type="button"
              onClick={onAddManualDialogue}
              className="mt-1 px-3 py-1.5 rounded-md bg-[#262A34] hover:bg-[#313644] border border-[#343A47] text-xs font-medium text-[#F3F4F6] transition-colors cursor-pointer"
            >
              + Thêm Khung Chữ
            </button>
          </div>
        ) : (
          dialogues.map((item, index) => {
            const isSelected = item.id === selectedDialogueId;
            return (
              <div
                key={item.id}
                ref={(el) => {
                  cardRefs.current[item.id] = el;
                }}
                draggable={draggableCardId === item.id}
                onDragStart={(e) => {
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
                    onReorderDialogues(dragIndex, index);
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                  setDraggableCardId(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                  setDraggableCardId(null);
                }}
                onClick={() => onSelectDialogue(item.id)}
                className={`p-2 rounded-md border transition-colors space-y-2 ${
                  isSelected
                    ? 'bg-[#24231F] border-[#F59E0B]'
                    : 'bg-[#1E2025] border-[#2E323B] hover:border-[#3E4451]'
                } ${dragOverIndex === index ? 'ring-2 ring-[#3B82F6]' : ''}`}
              >
                {/* Card Header: Drag Grip + Number Badge + Category + Delete */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      onMouseEnter={() => setDraggableCardId(item.id)}
                      onMouseLeave={() => {
                        if (dragIndex === null) setDraggableCardId(null);
                      }}
                      title="Kéo thả để đổi thứ tự thẻ"
                      className="text-[#6B7280] hover:text-[#D1D5DB] cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>

                    <span
                      className={`w-5 h-5 rounded-full text-[10px] font-bold font-mono-tabular flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#F59E0B] text-[#111317]'
                          : 'bg-[#2E323B] text-[#F3F4F6]'
                      }`}
                    >
                      {index + 1}
                    </span>

                    <select
                      value={item.category}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateDialogueCategory(item.id, e.target.value as DialogueCategory)
                      }
                      aria-label="Phân loại khung thoại"
                      className="bg-transparent text-[11px] font-medium text-[#D1D5DB] hover:text-[#F3F4F6] focus:outline-none cursor-pointer truncate"
                    >
                      {CATEGORY_OPTIONS.map((cat) => (
                        <option key={cat} value={cat} className="bg-[#1E2025] text-[#F3F4F6]">
                          {CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>

                    {item.pushedToCanvas && (
                      <span className="text-[10px] text-[#34D399] whitespace-nowrap shrink-0">
                        · Đã đẩy
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteDialogue(item.id);
                    }}
                    title="Xóa thẻ hội thoại này"
                    className="w-6 h-6 rounded flex items-center justify-center text-[#FCA5A5] hover:text-white hover:bg-[#EF4444] transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                {/* Auto-expanding Vietnamese Dialogue Input */}
                <AutoResizeTextarea
                  value={item.text}
                  onChange={(val) => onUpdateDialogueText(item.id, val)}
                  onFocus={() => onSelectDialogue(item.id)}
                  placeholder="Nhập hoặc chỉnh sửa lời thoại tiếng Việt..."
                />

                {/* Push to Canvas Footer */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPushSingleToCanvas(item, false);
                    }}
                    className={`flex-1 h-7 px-2 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                      item.pushedToCanvas
                        ? 'bg-[#262B35] hover:bg-[#313846] text-[#E5E7EB] border border-[#353B48]'
                        : 'bg-[#252A36] hover:bg-[#3B82F6] text-[#93C5FD] hover:text-white border border-[#3B82F6]/35 hover:border-[#3B82F6]'
                    }`}
                  >
                    <ArrowRight className="w-3 h-3" />
                    <span>
                      {item.pushedToCanvas ? 'Chọn / Cập nhật Khung 2' : 'Đẩy sang Khung 2'}
                    </span>
                  </button>

                  {item.pushedToCanvas && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPushSingleToCanvas(item, true);
                      }}
                      title="Đẩy thêm một khung chữ mới từ thẻ này"
                      className="h-7 px-2 rounded bg-[#23262E] hover:bg-[#2F3440] border border-[#353B48] text-[#9CA3AF] hover:text-[#F3F4F6] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <CopyPlus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
