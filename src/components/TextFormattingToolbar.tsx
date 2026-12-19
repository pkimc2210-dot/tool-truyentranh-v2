import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Check,
  Copy,
  Italic,
  Minus,
  Pin,
  Plus,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { BUILTIN_COMIC_FONTS, QUICK_COLOR_SWATCHES } from '../constants/fonts';
import type { CustomFontRecord, DefaultFontPreference, TextStyleState } from '../types';

interface TextFormattingToolbarProps {
  hasSelection: boolean;
  style: TextStyleState;
  defaultFontPref: DefaultFontPreference;
  justPinnedLabel: string | null;
  onChangeStyle: (patch: Partial<TextStyleState>) => void;
  onPinAsDefaultFont: () => void;
  customFonts: CustomFontRecord[];
  onUploadFont: (file: File) => Promise<void>;
  onDeleteCustomFont: (id: string) => void;
  onAddNewTextbox: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onDuplicate: () => void;
  onDeleteSelected: () => void;
}

export function TextFormattingToolbar({
  hasSelection,
  style,
  defaultFontPref,
  justPinnedLabel,
  onChangeStyle,
  onPinAsDefaultFont,
  customFonts,
  onUploadFont,
  onDeleteCustomFont,
  onAddNewTextbox,
  onBringToFront,
  onSendToBack,
  onDuplicate,
  onDeleteSelected,
}: TextFormattingToolbarProps) {
  const fontInputRef = useRef<HTMLInputElement>(null);
  const [fontError, setFontError] = useState<string | null>(null);
  const [showCustomFontsMenu, setShowCustomFontsMenu] = useState(false);
  const [mobileStylesExpanded, setMobileStylesExpanded] = useState(false);

  const handleFontFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFontError(null);
    try {
      await onUploadFont(file);
    } catch (err) {
      setFontError(err instanceof Error ? err.message : 'Không thể nạp font.');
    }
  };

  const disabledSelectionOnlyClass = hasSelection
    ? 'opacity-100'
    : 'opacity-40 pointer-events-none select-none';

  // Display current textbox style when selected, or saved default font preference when idle
  const displayedStyle: TextStyleState = hasSelection ? style : defaultFontPref;

  const isCurrentPinned =
    displayedStyle.fontFamily === defaultFontPref.fontFamily &&
    Math.round(displayedStyle.fontSize) === Math.round(defaultFontPref.fontSize) &&
    displayedStyle.fontWeight === defaultFontPref.fontWeight &&
    displayedStyle.fontStyle === defaultFontPref.fontStyle &&
    defaultFontPref.hasUserCustomized;

  return (
    <div className="shrink-0 bg-[#1E2025] border-b border-[#2E323B] select-none relative z-10">
      <input
        ref={fontInputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        className="hidden"
        onChange={handleFontFileChange}
      />

      {/* Row 1: Font Family (Always Active) + Pin Default + Upload Font + Textbox Layer Actions */}
      <div className="px-2.5 py-1.5 border-b border-[#282C34] flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          {/* Font Selector is ALWAYS active so user can set default font before pushing text */}
          <div className="flex items-center gap-1.5 min-w-[125px] max-w-[190px] flex-1">
            <Type className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
            <select
              value={displayedStyle.fontFamily}
              onChange={(e) => onChangeStyle({ fontFamily: e.target.value })}
              aria-label="Chọn phông chữ"
              style={{ fontFamily: displayedStyle.fontFamily }}
              className="w-full h-7 px-2 rounded bg-[#14161A] border border-[#2E323B] hover:border-[#434A58] focus:border-[#3B82F6] focus:outline-none text-xs text-[#F3F4F6] cursor-pointer truncate"
            >
              {customFonts.length > 0 && (
                <optgroup label="Font Việt hóa đã tải lên" className="bg-[#1E2025] text-[#9CA3AF]">
                  {customFonts.map((f) => (
                    <option
                      key={f.id}
                      value={f.family}
                      style={{ fontFamily: f.family }}
                      className="bg-[#1E2025] text-[#F3F4F6]"
                    >
                      {f.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="12 Font Truyện Tranh Việt Hóa" className="bg-[#1E2025] text-[#9CA3AF]">
                {BUILTIN_COMIC_FONTS.map((f) => (
                  <option
                    key={f.family}
                    value={f.family}
                    style={{ fontFamily: f.family }}
                    className="bg-[#1E2025] text-[#F3F4F6]"
                  >
                    {f.name} — {f.styleHint}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Pin as Default Font button */}
          <button
            type="button"
            onClick={onPinAsDefaultFont}
            title="Lưu Font, Cỡ chữ và Kiểu chữ hiện tại làm mặc định cho mọi khung chữ tiếp theo"
            className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              justPinnedLabel
                ? 'bg-[#059669]/20 border-[#10B981]/60 text-[#34D399]'
                : isCurrentPinned
                  ? 'bg-[#F59E0B]/15 hover:bg-[#F59E0B]/25 border-[#F59E0B]/55 text-[#FBBF24]'
                  : 'bg-[#252831] hover:bg-[#313643] border-[#343A47] text-[#E5E7EB]'
            }`}
          >
            {justPinnedLabel ? (
              <Check className="w-3 h-3 shrink-0" />
            ) : (
              <Pin className="w-3 h-3 shrink-0" />
            )}
            <span className="hidden 2xl:inline">Đặt làm Font mặc định</span>
            <span className="2xl:hidden">Mặc định</span>
          </button>

          {/* Upload Custom Font (.ttf/.otf) */}
          <button
            type="button"
            onClick={() => fontInputRef.current?.click()}
            title="Tải font truyện tranh Việt hóa (.ttf, .otf) từ máy tính (lưu vào localStorage)"
            className="h-7 px-2 rounded bg-[#252831] hover:bg-[#313643] border border-[#343A47] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3 h-3 text-[#3B82F6] shrink-0" />
            <span className="hidden xl:inline">+ Tải Font</span>
            <span className="xl:hidden">+ Font</span>
          </button>

          {customFonts.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowCustomFontsMenu((v) => !v)}
                className="h-7 px-1.5 rounded bg-[#14161A] hover:bg-[#252831] border border-[#2E323B] text-[10px] text-[#9CA3AF] hover:text-[#F3F4F6] font-mono-tabular whitespace-nowrap shrink-0 cursor-pointer"
                title="Quản lý font đã tải lên"
              >
                {customFonts.length} font
              </button>
              {showCustomFontsMenu && (
                <div className="absolute left-0 top-8 w-56 rounded-md bg-[#1E2025] border border-[#383E4C] shadow-xl p-2 z-40 space-y-1.5">
                  <div className="flex items-center justify-between pb-1 border-b border-[#2E323B]">
                    <span className="text-[11px] font-semibold text-[#E5E7EB]">
                      Font đã lưu (localStorage)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomFontsMenu(false)}
                      className="text-[#9CA3AF] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {customFonts.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-[#272B34]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onChangeStyle({ fontFamily: f.family });
                            setShowCustomFontsMenu(false);
                          }}
                          style={{ fontFamily: f.family }}
                          className="text-xs text-[#F3F4F6] truncate text-left flex-1 cursor-pointer"
                        >
                          {f.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomFont(f.id)}
                          title="Xóa font này"
                          className="text-[#9CA3AF] hover:text-[#EF4444] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Add Textbox (always active) + Layer Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onAddNewTextbox}
            title="Thêm khung chữ mới trực tiếp lên ảnh màu với Font mặc định đang lưu"
            className="h-7 px-2 rounded bg-[#3B82F6]/15 hover:bg-[#3B82F6] border border-[#3B82F6]/45 text-[#93C5FD] hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Thêm Chữ Mới</span>
            <span className="xl:hidden">Thêm Chữ</span>
          </button>

          <div className={`flex items-center gap-0.5 ${disabledSelectionOnlyClass}`}>
            <button
              type="button"
              onClick={onDuplicate}
              title="Nhân bản khung chữ (Ctrl+D)"
              className="h-7 px-1.5 rounded flex items-center gap-1 text-[11px] text-[#D1D5DB] hover:bg-[#2A2E37] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onBringToFront}
              title="Đưa lên trên cùng"
              className="w-7 h-7 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] hover:text-white transition-colors cursor-pointer"
            >
              <ArrowUpToLine className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onSendToBack}
              title="Đưa xuống dưới cùng"
              className="w-7 h-7 rounded flex items-center justify-center text-[#D1D5DB] hover:bg-[#2A2E37] hover:text-white transition-colors cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              title="Xóa khung chữ đang chọn (Delete)"
              className="h-7 px-1.5 rounded bg-[#EF4444]/15 hover:bg-[#EF4444] border border-[#EF4444]/40 text-[#FCA5A5] hover:text-white inline-flex items-center gap-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setMobileStylesExpanded((v) => !v)}
            className={`lg:hidden h-7 px-2 rounded border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              mobileStylesExpanded
                ? 'bg-[#2563EB]/20 border-[#3B82F6]/60 text-[#93C5FD]'
                : 'bg-[#252831] border-[#343A47] text-[#D1D5DB]'
            }`}
          >
            {mobileStylesExpanded ? 'Ẩn kiểu' : 'Cỡ/Màu'}
          </button>
        </div>
      </div>

      {/* Row 2: Size & Style Group + Color & Effects Group (always visible on lg desktop, toggleable or auto-shown on mobile) */}
      <div
        className={`${
          mobileStylesExpanded || hasSelection ? 'flex' : 'hidden lg:flex'
        } px-2.5 py-1.5 items-center gap-2 flex-wrap`}
      >
        {/* Size, Line Height, Letter Spacing */}
        <div className="flex items-center gap-1.5">
          <div
            className="flex items-center h-7 rounded bg-[#14161A] border border-[#2E323B] overflow-hidden"
            title="Cỡ chữ (px)"
          >
            <button
              type="button"
              onClick={() => onChangeStyle({ fontSize: Math.max(8, displayedStyle.fontSize - 2) })}
              className="w-5 h-full flex items-center justify-center text-[#9CA3AF] hover:bg-[#252831] hover:text-white cursor-pointer"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
            <input
              type="number"
              min={8}
              max={240}
              value={Math.round(displayedStyle.fontSize)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 6 && v <= 300) {
                  onChangeStyle({ fontSize: v });
                }
              }}
              aria-label="Cỡ chữ px"
              className="w-8 h-full bg-transparent text-center text-[11px] font-mono-tabular text-[#F3F4F6] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onChangeStyle({ fontSize: Math.min(240, displayedStyle.fontSize + 2) })}
              className="w-5 h-full flex items-center justify-center text-[#9CA3AF] hover:bg-[#252831] hover:text-white cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
          </div>

          <label
            className="flex items-center gap-1 h-7 px-1.5 rounded bg-[#14161A] border border-[#2E323B]"
            title="Giãn dòng (Line height)"
          >
            <span className="text-[10px] text-[#9CA3AF]">Dòng</span>
            <input
              type="number"
              step={0.05}
              min={0.7}
              max={2.5}
              value={Number(displayedStyle.lineHeight.toFixed(2))}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0.6 && v <= 3) {
                  onChangeStyle({ lineHeight: v });
                }
              }}
              className="w-8 bg-transparent text-[11px] font-mono-tabular text-[#F3F4F6] focus:outline-none text-right"
            />
          </label>

          <label
            className="flex items-center gap-1 h-7 px-1.5 rounded bg-[#14161A] border border-[#2E323B]"
            title="Giãn chữ (Letter spacing)"
          >
            <span className="text-[10px] text-[#9CA3AF]">Chữ</span>
            <input
              type="number"
              step={10}
              min={-100}
              max={500}
              value={Math.round(displayedStyle.charSpacing)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= -200 && v <= 800) {
                  onChangeStyle({ charSpacing: v });
                }
              }}
              className="w-8 bg-transparent text-[11px] font-mono-tabular text-[#F3F4F6] focus:outline-none text-right"
            />
          </label>
        </div>

        <div className="w-px h-5 bg-[#2E323B]" />

        {/* B / I / TT + Alignment */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() =>
              onChangeStyle({
                fontWeight: displayedStyle.fontWeight === 'bold' ? 'normal' : 'bold',
              })
            }
            title="In đậm (B)"
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer ${
              displayedStyle.fontWeight === 'bold'
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#D1D5DB] hover:bg-[#2A2E37]'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeStyle({
                fontStyle: displayedStyle.fontStyle === 'italic' ? 'normal' : 'italic',
              })
            }
            title="In nghiêng (I)"
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer ${
              displayedStyle.fontStyle === 'italic'
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#D1D5DB] hover:bg-[#2A2E37]'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeStyle({ uppercase: !displayedStyle.uppercase })}
            title="Viết hoa toàn bộ (TT)"
            className={`w-7 h-7 rounded flex items-center justify-center text-[11px] font-bold tracking-tight transition-colors cursor-pointer ${
              displayedStyle.uppercase
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#D1D5DB] hover:bg-[#2A2E37]'
            }`}
          >
            TT
          </button>

          <div className="w-px h-4 bg-[#2E323B] mx-0.5" />

          <button
            type="button"
            onClick={() => onChangeStyle({ textAlign: 'left' })}
            title="Căn trái"
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer ${
              displayedStyle.textAlign === 'left'
                ? 'bg-[#2E3440] text-white'
                : 'text-[#9CA3AF] hover:bg-[#2A2E37] hover:text-[#F3F4F6]'
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeStyle({ textAlign: 'center' })}
            title="Căn giữa"
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer ${
              displayedStyle.textAlign === 'center'
                ? 'bg-[#2E3440] text-white'
                : 'text-[#9CA3AF] hover:bg-[#2A2E37] hover:text-[#F3F4F6]'
            }`}
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeStyle({ textAlign: 'right' })}
            title="Căn phải"
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors cursor-pointer ${
              displayedStyle.textAlign === 'right'
                ? 'bg-[#2E3440] text-white'
                : 'text-[#9CA3AF] hover:bg-[#2A2E37] hover:text-[#F3F4F6]'
            }`}
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-px h-5 bg-[#2E323B]" />

        {/* Color Picker, Quick Swatches, Stroke & Shadow */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <label
            className="w-7 h-7 rounded bg-[#14161A] border border-[#2E323B] flex items-center justify-center cursor-pointer overflow-hidden p-1"
            title="Chọn màu chữ"
          >
            <input
              type="color"
              value={displayedStyle.fill}
              onChange={(e) => onChangeStyle({ fill: e.target.value })}
              className="w-full h-full bg-transparent border-0 cursor-pointer p-0"
            />
          </label>

          <div className="flex items-center gap-1">
            {QUICK_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                onClick={() => onChangeStyle({ fill: swatch.value })}
                title={`Màu ${swatch.label}`}
                style={{ backgroundColor: swatch.value }}
                className={`w-4 h-4 rounded-sm border transition-transform cursor-pointer ${
                  displayedStyle.fill.toLowerCase() === swatch.value.toLowerCase()
                    ? 'border-[#F59E0B] scale-110 ring-1 ring-[#F59E0B]'
                    : 'border-[#4B5563] hover:scale-110'
                }`}
              />
            ))}
          </div>

          <div className="w-px h-4 bg-[#2E323B] mx-0.5" />

          <button
            type="button"
            onClick={() => onChangeStyle({ strokeEnabled: !displayedStyle.strokeEnabled })}
            title="Bật/tắt viền chữ (Text Stroke / Outline)"
            className={`h-7 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              displayedStyle.strokeEnabled
                ? 'bg-[#F59E0B]/20 text-[#FBBF24] border border-[#F59E0B]/60'
                : 'bg-[#14161A] text-[#9CA3AF] border border-[#2E323B] hover:text-[#F3F4F6]'
            }`}
          >
            Viền
          </button>

          {displayedStyle.strokeEnabled && (
            <div className="flex items-center gap-1.5 px-1.5 h-7 rounded bg-[#14161A] border border-[#2E323B]">
              <input
                type="color"
                value={displayedStyle.strokeColor}
                onChange={(e) => onChangeStyle({ strokeColor: e.target.value })}
                title="Màu viền chữ"
                className="w-4 h-4 bg-transparent border-0 cursor-pointer p-0"
              />
              <input
                type="range"
                min={1}
                max={14}
                step={0.5}
                value={displayedStyle.strokeWidth}
                onChange={(e) => onChangeStyle({ strokeWidth: Number(e.target.value) })}
                title={`Độ dày viền: ${displayedStyle.strokeWidth}px`}
                className="w-12 accent-[#F59E0B] cursor-pointer"
              />
              <span className="text-[10px] font-mono-tabular text-[#9CA3AF] w-5 text-right">
                {displayedStyle.strokeWidth}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => onChangeStyle({ shadowEnabled: !displayedStyle.shadowEnabled })}
            title="Bật/tắt đổ bóng chữ (Shadow)"
            className={`h-7 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              displayedStyle.shadowEnabled
                ? 'bg-[#3B82F6]/20 text-[#93C5FD] border border-[#3B82F6]/60'
                : 'bg-[#14161A] text-[#9CA3AF] border border-[#2E323B] hover:text-[#F3F4F6]'
            }`}
          >
            Đổ bóng
          </button>
        </div>
      </div>

      {/* Quiet Default Font Confirmation Strip */}
      <div className="px-2.5 py-1 bg-[#17191E] border-t border-[#262A33] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0 truncate">
          <span className="text-[#9CA3AF] shrink-0">Font mặc định:</span>
          <span
            style={{ fontFamily: defaultFontPref.fontFamily }}
            className="text-[#FBBF24] font-semibold truncate"
          >
            {defaultFontPref.fontDisplayName}
          </span>
          <span className="text-[#6B7280] font-mono-tabular shrink-0">
            · {Math.round(defaultFontPref.fontSize)}px
            {defaultFontPref.fontWeight === 'bold' ? ' · Đậm' : ''}
            {defaultFontPref.fontStyle === 'italic' ? ' · Nghiêng' : ''}
          </span>
        </div>

        {justPinnedLabel ? (
          <span className="text-[#34D399] font-medium whitespace-nowrap shrink-0">
            ✓ {justPinnedLabel}
          </span>
        ) : (
          <span className="text-[#6B7280] whitespace-nowrap shrink-0 hidden sm:inline">
            {hasSelection ? 'Đang chỉnh khung chữ chọn' : 'Tự động áp dụng cho khung mới'}
          </span>
        )}
      </div>

      {fontError && (
        <div className="px-3 py-1.5 bg-[#7F1D1D]/30 border-t border-[#EF4444]/50 flex items-center justify-between text-[11px] text-[#FCA5A5]">
          <span>{fontError}</span>
          <button
            type="button"
            onClick={() => setFontError(null)}
            className="text-[#FCA5A5] hover:text-white cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}
