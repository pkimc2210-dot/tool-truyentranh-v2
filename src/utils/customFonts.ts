import type { CustomFontRecord } from '../types';

const STORAGE_KEY = 'comic_typesetter_custom_fonts_v1';

export function loadStoredCustomFonts(): CustomFontRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomFontRecord =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.family === 'string' &&
        typeof item.dataUrl === 'string'
    );
  } catch {
    return [];
  }
}

export function saveStoredCustomFonts(fonts: CustomFontRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fonts));
  } catch {
    throw new Error(
      'Bộ nhớ trình duyệt (localStorage) đã đầy. Hãy xóa bớt font cũ hoặc dùng tệp font dung lượng nhỏ hơn.'
    );
  }
}

export async function registerFontFace(record: CustomFontRecord): Promise<void> {
  const face = new FontFace(record.family, `url("${record.dataUrl}")`);
  const loaded = await face.load();
  document.fonts.add(loaded);
}

export async function readFontFileAsRecord(file: File): Promise<CustomFontRecord> {
  const validExt = /\.(ttf|otf|woff|woff2)$/i;
  if (!validExt.test(file.name)) {
    throw new Error('Chỉ hỗ trợ định dạng font .ttf, .otf, .woff hoặc .woff2.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Tệp font vượt quá 4MB. Vui lòng chọn tệp gọn hơn để lưu vào trình duyệt.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc tệp font.'));
    reader.readAsDataURL(file);
  });

  const baseName = file.name.replace(validExt, '').replace(/[_-]+/g, ' ').trim() || 'Custom Font';
  const safeFamily = `UserFont_${baseName.replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_')}_${Date.now().toString(36)}`;

  const record: CustomFontRecord = {
    id: `font-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: baseName,
    family: safeFamily,
    dataUrl,
    fileName: file.name,
  };

  await registerFontFace(record);
  return record;
}
