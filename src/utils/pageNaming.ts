import type { ComicPage, PageNamingConfig } from '../types';

export const DEFAULT_PAGE_NAMING: PageNamingConfig = {
  prefix: 'Trang ',
  startNumber: '001',
};

/**
 * Formats a single page name using prefix + zero-padded number.
 * Example: formatPageName('Trang ', '001', 0) => 'Trang 001'
 */
export function formatPageName(
  prefix: string,
  startNumberStr: string,
  offset: number
): string {
  const digitsOnly = startNumberStr.replace(/[^0-9]/g, '');
  const safeDigits = digitsOnly.length > 0 ? digitsOnly : '1';
  const startInt = parseInt(safeDigits, 10);
  const padLen = safeDigits.length;
  const nextInt = Math.max(0, startInt + offset);
  return `${prefix}${String(nextInt).padStart(padLen, '0')}`;
}

/**
 * Formats a double-spread page name (e.g. 'Trang 002-003').
 */
export function formatDoubleSpreadName(
  prefix: string,
  startInt: number,
  padLen: number
): string {
  const first = String(Math.max(0, startInt)).padStart(padLen, '0');
  const second = String(Math.max(0, startInt + 1)).padStart(padLen, '0');
  return `${prefix}${first}-${second}`;
}

/**
 * Parses either a double-spread range ("Trang 002-003") or a single trailing number ("Trang 002").
 */
export function parsePageNumberRange(name: string): {
  prefix: string;
  startNum: number;
  endNum: number;
  padLen: number;
  isRange: boolean;
} | null {
  const rangeMatch = name.match(/^(.*?)(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    const prefix = rangeMatch[1];
    const startStr = rangeMatch[2];
    const endStr = rangeMatch[3];
    const startNum = parseInt(startStr, 10);
    const endNum = parseInt(endStr, 10);
    return {
      prefix,
      startNum,
      endNum: Math.max(startNum, endNum),
      padLen: Math.max(startStr.length, endStr.length),
      isRange: true,
    };
  }

  const singleMatch = name.match(/^(.*?)(\d+)$/);
  if (singleMatch) {
    const prefix = singleMatch[1];
    const numStr = singleMatch[2];
    const num = parseInt(numStr, 10);
    return {
      prefix,
      startNum: num,
      endNum: num,
      padLen: numStr.length,
      isRange: false,
    };
  }

  return null;
}

/**
 * Backward-compatible alias used in Sidebar inline rename detection.
 */
export function parseTrailingNumber(name: string): {
  prefix: string;
  numStr: string;
  num: number;
  padLen: number;
} | null {
  const parsed = parsePageNumberRange(name);
  if (!parsed) return null;
  return {
    prefix: parsed.prefix,
    numStr: String(parsed.endNum).padStart(parsed.padLen, '0'),
    num: parsed.endNum,
    padLen: parsed.padLen,
  };
}

/**
 * Renumbers all pages cleanly using the global PageNamingConfig (prefix + startNumber),
 * automatically advancing by +2 for any double-spread page ("Trang 002-003" -> "Trang 004").
 */
export function applyNamingConfigToPages(
  pages: ComicPage[],
  config: PageNamingConfig
): ComicPage[] {
  const digitsOnly = config.startNumber.replace(/[^0-9]/g, '');
  const safeDigits = digitsOnly.length > 0 ? digitsOnly : '1';
  let cursor = parseInt(safeDigits, 10);
  const padLen = safeDigits.length;

  return pages.map((page) => {
    if (page.isDoubleSpread) {
      const name = formatDoubleSpreadName(config.prefix, cursor, padLen);
      cursor += 2;
      return { ...page, name };
    }
    const name = `${config.prefix}${String(cursor).padStart(padLen, '0')}`;
    cursor += 1;
    return { ...page, name };
  });
}

/**
 * Converts a target page into a Double-Spread page (e.g. "Trang 002" => "Trang 002-003")
 * and cascades subsequent pages ("Trang 004", "Trang 005", ...).
 */
export function convertPageToDoubleSpreadAndCascade(
  pages: ComicPage[],
  targetIndex: number,
  config: PageNamingConfig
): ComicPage[] {
  if (targetIndex < 0 || targetIndex >= pages.length) return pages;

  const target = pages[targetIndex];
  const parsed = parsePageNumberRange(target.name || '');

  // If already a range (e.g., user stitched Khung 1 then also stitched Khung 2 on same page), keep existing range!
  if (parsed && parsed.isRange) {
    return pages.map((p, idx) =>
      idx === targetIndex ? { ...p, isDoubleSpread: true } : p
    );
  }

  const fallbackDigits = config.startNumber.replace(/[^0-9]/g, '') || '001';
  const prefix = parsed ? parsed.prefix : config.prefix;
  const startNum = parsed ? parsed.startNum : parseInt(fallbackDigits, 10) + targetIndex;
  const padLen = parsed ? parsed.padLen : fallbackDigits.length;

  const spreadName = formatDoubleSpreadName(prefix, startNum, padLen);
  let cursor = startNum + 2;

  return pages.map((page, idx) => {
    if (idx < targetIndex) return page;
    if (idx === targetIndex) {
      return {
        ...page,
        name: spreadName,
        isDoubleSpread: true,
      };
    }
    if (page.isDoubleSpread) {
      const nextName = formatDoubleSpreadName(prefix, cursor, padLen);
      cursor += 2;
      return { ...page, name: nextName };
    }
    const nextName = `${prefix}${String(cursor).padStart(padLen, '0')}`;
    cursor += 1;
    return { ...page, name: nextName };
  });
}

/**
 * Renumbers pages starting from `targetIndex` using a manual name's trailing number or range.
 * Example: editing page to "Trang 002-003" marks it as double-spread and cascades next page to "Trang 004".
 */
export function renamePageWithCascade(
  pages: ComicPage[],
  targetIndex: number,
  newName: string,
  cascadeFollowing: boolean
): ComicPage[] {
  const trimmed = newName.trim();
  if (!trimmed) return pages;

  const parsed = parsePageNumberRange(trimmed);
  let cursor = parsed ? parsed.endNum + 1 : 0;

  return pages.map((page, idx) => {
    if (idx === targetIndex) {
      return {
        ...page,
        name: trimmed,
        isDoubleSpread: parsed ? parsed.isRange : page.isDoubleSpread,
      };
    }
    if (cascadeFollowing && parsed && idx > targetIndex) {
      if (page.isDoubleSpread) {
        const nextName = formatDoubleSpreadName(parsed.prefix, cursor, parsed.padLen);
        cursor += 2;
        return { ...page, name: nextName };
      }
      const nextName = `${parsed.prefix}${String(cursor).padStart(parsed.padLen, '0')}`;
      cursor += 1;
      return { ...page, name: nextName };
    }
    return page;
  });
}

/**
 * Computes the next page name when appending a new page to the end of `pages`.
 * Properly advances past double-spreads ("Trang 002-003" => "Trang 004").
 */
export function computeNextPageName(
  pages: ComicPage[],
  config: PageNamingConfig
): string {
  if (pages.length === 0) {
    return formatPageName(config.prefix, config.startNumber, 0);
  }
  const lastPage = pages[pages.length - 1];
  const parsed = parsePageNumberRange(lastPage.name || '');
  if (parsed) {
    return `${parsed.prefix}${String(parsed.endNum + 1).padStart(parsed.padLen, '0')}`;
  }
  return formatPageName(config.prefix, config.startNumber, pages.length);
}

/**
 * Smart Number Jump:
 * When the user edits a page's number (e.g. changing "Trang 010" -> "Trang 003" or simply typing "3" / "003"),
 * automatically moves that complete ComicPage object (with all its images, dialogues, and canvas textboxes)
 * to the matching position in the list and cascades/renumbers the entire sequence cleanly with zero duplicates.
 */
export function smartJumpAndRenumberPage(
  pages: ComicPage[],
  currentIndex: number,
  rawInput: string,
  config: PageNamingConfig
): {
  pages: ComicPage[];
  movedPageId: string;
  fromIndex: number;
  toIndex: number;
  finalName: string;
  jumped: boolean;
} {
  const target = pages[currentIndex];
  if (!target) {
    return {
      pages,
      movedPageId: '',
      fromIndex: currentIndex,
      toIndex: currentIndex,
      finalName: '',
      jumped: false,
    };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      pages,
      movedPageId: target.id,
      fromIndex: currentIndex,
      toIndex: currentIndex,
      finalName: target.name,
      jumped: false,
    };
  }

  const existingParsed = parsePageNumberRange(target.name || '');
  const configDigits = config.startNumber.replace(/[^0-9]/g, '') || '001';
  const sequenceStartNum = parseInt(configDigits, 10);
  const defaultPrefix = existingParsed ? existingParsed.prefix : config.prefix;
  const defaultPadLen = existingParsed ? existingParsed.padLen : configDigits.length;

  // Support typing bare digits ("3", "003") or bare ranges ("3-4", "003-004") seamlessly
  const bareDigitsOrRange = /^\d+(?:\s*-\s*\d+)?$/.test(trimmed);
  const normalizedInput = bareDigitsOrRange ? `${defaultPrefix}${trimmed}` : trimmed;
  const parsed = parsePageNumberRange(normalizedInput);

  // If the user typed a purely non-numeric custom label (e.g. "Bìa Trước"), rename in place without jumping
  if (!parsed) {
    const nextPages = pages.map((p, idx) =>
      idx === currentIndex ? { ...p, name: trimmed, isDoubleSpread: false } : p
    );
    return {
      pages: nextPages,
      movedPageId: target.id,
      fromIndex: currentIndex,
      toIndex: currentIndex,
      finalName: trimmed,
      jumped: false,
    };
  }

  const updatedTarget: ComicPage = {
    ...target,
    isDoubleSpread: parsed.isRange,
  };

  const others = pages.filter((_, idx) => idx !== currentIndex);
  let insertIndex = others.length;
  let cursor = sequenceStartNum;

  for (let i = 0; i < others.length; i++) {
    if (parsed.startNum <= cursor) {
      insertIndex = i;
      break;
    }
    cursor += others[i].isDoubleSpread ? 2 : 1;
  }

  const reordered = [...others];
  reordered.splice(insertIndex, 0, updatedTarget);

  const effectivePrefix = bareDigitsOrRange ? defaultPrefix : parsed.prefix;
  const effectivePadLen = Math.max(defaultPadLen, parsed.padLen);

  let seqCursor = sequenceStartNum;
  const finalPages = reordered.map((page) => {
    if (page.isDoubleSpread) {
      const name = formatDoubleSpreadName(effectivePrefix, seqCursor, effectivePadLen);
      seqCursor += 2;
      return { ...page, name };
    }
    const name = `${effectivePrefix}${String(seqCursor).padStart(effectivePadLen, '0')}`;
    seqCursor += 1;
    return { ...page, name };
  });

  const movedPage = finalPages[insertIndex];

  return {
    pages: finalPages,
    movedPageId: target.id,
    fromIndex: currentIndex,
    toIndex: insertIndex,
    finalName: movedPage?.name || normalizedInput,
    jumped: insertIndex !== currentIndex,
  };
}

/**
 * Inserts a brand-new blank page right after `afterIndex` and renumbers the sequence cleanly
 * so subsequent pages push down +1 without duplicate numbers.
 */
export function insertPageAfterAndRenumber(
  pages: ComicPage[],
  afterIndex: number,
  newPage: ComicPage,
  config: PageNamingConfig
): ComicPage[] {
  const safeIndex = Math.max(-1, Math.min(pages.length - 1, afterIndex));
  const next = [...pages];
  next.splice(safeIndex + 1, 0, newPage);
  return applyNamingConfigToPages(next, config);
}

/**
 * Preserves Vietnamese characters, spaces, and hyphens for exported filenames like "Trang 002-003.png",
 * stripping only filesystem-forbidden characters.
 */
export function sanitizeExportPageName(name: string, fallback: string): string {
  const cleaned = (name || '')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}
