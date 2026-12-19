import type { DialogueCategory, TextStyleState } from '../types';

export interface FontOption {
  name: string;
  family: string;
  styleHint: string;
  isCustom?: boolean;
}

export const BUILTIN_COMIC_FONTS: FontOption[] = [
  { name: 'Comic Neue', family: 'Comic Neue', styleHint: 'Thoại chuẩn' },
  { name: 'Patrick Hand', family: 'Patrick Hand', styleHint: 'Viết tay tự nhiên' },
  { name: 'Pangolin', family: 'Pangolin', styleHint: 'Truyện tranh mềm' },
  { name: 'Nunito', family: 'Nunito', styleHint: 'Tròn rõ nét' },
  { name: 'Roboto Condensed', family: 'Roboto Condensed', styleHint: 'Gọn bong bóng hẹp' },
  { name: 'Saira Extra Condensed', family: 'Saira Extra Condensed', styleHint: 'Siêu gọn dọc' },
  { name: 'Montserrat', family: 'Montserrat', styleHint: 'Lời dẫn hiện đại' },
  { name: 'Oswald', family: 'Oswald', styleHint: 'Nhấn mạnh / Hét' },
  { name: 'Bangers', family: 'Bangers', styleHint: 'Hiệu ứng / Hét to' },
  { name: 'Anton', family: 'Anton', styleHint: 'SFX cực đậm' },
  { name: 'Dancing Script', family: 'Dancing Script', styleHint: 'Thư tay / Lãng mạn' },
  { name: 'Playfair Display', family: 'Playfair Display', styleHint: 'Cổ điển / Tiểu thuyết' },
];

export const CATEGORY_LABELS: Record<DialogueCategory, string> = {
  normal: 'Thoại thường',
  shout: 'Hét to',
  thought: 'Suy nghĩ',
  narration: 'Lời dẫn',
  sfx: 'Hiệu ứng',
};

export const CATEGORY_OPTIONS: DialogueCategory[] = [
  'normal',
  'shout',
  'thought',
  'narration',
  'sfx',
];

export const QUICK_COLOR_SWATCHES = [
  { label: 'Đen', value: '#000000' },
  { label: 'Trắng', value: '#FFFFFF' },
  { label: 'Đỏ', value: '#EF4444' },
  { label: 'Vàng', value: '#FACC15' },
];

export const DEFAULT_TEXT_STYLE: TextStyleState = {
  fontFamily: 'Comic Neue',
  fontSize: 24,
  lineHeight: 1.18,
  charSpacing: 0,
  fontWeight: 'bold',
  fontStyle: 'normal',
  uppercase: false,
  textAlign: 'center',
  fill: '#000000',
  strokeEnabled: false,
  strokeColor: '#FFFFFF',
  strokeWidth: 4,
  shadowEnabled: false,
};

export function getDefaultStyleForCategory(
  category: DialogueCategory,
  baseFontSize: number
): TextStyleState {
  const clamped = Math.max(14, Math.min(72, Math.round(baseFontSize)));
  switch (category) {
    case 'shout':
      return {
        fontFamily: 'Oswald',
        fontSize: Math.round(clamped * 1.2),
        lineHeight: 1.1,
        charSpacing: 20,
        fontWeight: 'bold',
        fontStyle: 'normal',
        uppercase: true,
        textAlign: 'center',
        fill: '#000000',
        strokeEnabled: true,
        strokeColor: '#FFFFFF',
        strokeWidth: 3,
        shadowEnabled: false,
      };
    case 'thought':
      return {
        fontFamily: 'Patrick Hand',
        fontSize: Math.round(clamped * 0.96),
        lineHeight: 1.22,
        charSpacing: 0,
        fontWeight: 'normal',
        fontStyle: 'italic',
        uppercase: false,
        textAlign: 'center',
        fill: '#1F2937',
        strokeEnabled: false,
        strokeColor: '#FFFFFF',
        strokeWidth: 2,
        shadowEnabled: false,
      };
    case 'narration':
      return {
        fontFamily: 'Montserrat',
        fontSize: Math.round(clamped * 0.92),
        lineHeight: 1.26,
        charSpacing: 10,
        fontWeight: 'normal',
        fontStyle: 'normal',
        uppercase: false,
        textAlign: 'left',
        fill: '#111827',
        strokeEnabled: false,
        strokeColor: '#FFFFFF',
        strokeWidth: 2,
        shadowEnabled: false,
      };
    case 'sfx':
      return {
        fontFamily: 'Bangers',
        fontSize: Math.round(clamped * 1.55),
        lineHeight: 1.05,
        charSpacing: 40,
        fontWeight: 'bold',
        fontStyle: 'normal',
        uppercase: true,
        textAlign: 'center',
        fill: '#EF4444',
        strokeEnabled: true,
        strokeColor: '#FFFFFF',
        strokeWidth: 6,
        shadowEnabled: true,
      };
    case 'normal':
    default:
      return {
        fontFamily: 'Comic Neue',
        fontSize: clamped,
        lineHeight: 1.18,
        charSpacing: 0,
        fontWeight: 'bold',
        fontStyle: 'normal',
        uppercase: false,
        textAlign: 'center',
        fill: '#000000',
        strokeEnabled: false,
        strokeColor: '#FFFFFF',
        strokeWidth: 3,
        shadowEnabled: false,
      };
  }
}
