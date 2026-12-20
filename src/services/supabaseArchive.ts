import type { ComicChapter, ComicPage, ComicSeries, ComicStatus, PageOrientation } from '../types/archive';
import {
  getCloudinaryConfig,
  isCloudinaryConfigured,
  slugifySegment,
  uploadAssetToCloudinary,
  uploadComicPageToCloudinary,
} from './cloudinaryMedia';
import { detectOrientation } from './mediaStore';
import { getSupabaseClient } from './supabaseClient';

export interface SupabaseStoryRow {
  id: string;
  title: string;
  slug: string;
  cover_url: string | null;
  author?: string | null;
  description?: string | null;
  genres?: string[] | null;
  status?: string | null;
  is_private_vip?: boolean | null;
  is_hot?: boolean | null;
  is_hidden?: boolean | null;
  views?: number | null;
  created_at: string;
  updated_at?: string | null;
}

export interface SupabaseChapterRow {
  id: string;
  story_id: string;
  chapter_number: number;
  title: string;
  slug: string;
  thumbnail_url?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface SupabasePageRow {
  id: string;
  chapter_id: string;
  page_order: number;
  image_url: string;
  orientation?: string | null;
  width?: number | null;
  height?: number | null;
  caption?: string | null;
  created_at: string;
}

export interface AppendPageInput {
  source: string | Blob | File;
  width?: number;
  height?: number;
  orientation?: PageOrientation;
  caption?: string;
}

export interface AppendPagesResult {
  insertedPages: ComicPage[];
  firstPageOrder: number;
  lastPageOrder: number;
  nextPageOrder: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | undefined | null): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

/**
 * Formats Supabase/PostgREST errors into actionable Vietnamese error messages
 * AND always prints complete diagnostic details to console.error.
 */
export function formatSupabaseError(action: string, error: unknown): Error {
  const errObj = (error && typeof error === 'object' ? error : {}) as PostgrestLikeError;
  const code = String(errObj.code || '');
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof errObj.message === 'string' && errObj.message
        ? errObj.message
        : String(error || 'Lỗi không xác định');
  const details = errObj.details ? ` | Chi tiết: ${errObj.details}` : '';
  const hint = errObj.hint ? ` | Gợi ý: ${errObj.hint}` : '';

  console.error(`[Supabase Error] ${action}:`, {
    code: code || undefined,
    message: rawMessage,
    details: errObj.details || undefined,
    hint: errObj.hint || undefined,
    raw: error,
  });

  const lower = rawMessage.toLowerCase();

  if (
    code === '42501' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('new row violates row-level security')
  ) {
    return new Error(
      `${action} bị chặn bởi quyền RLS trên Supabase (mã ${code || 'RLS'}). Hãy mở Supabase SQL Editor và chạy lại phần CREATE POLICY trong file supabase_schema.sql. (${rawMessage})`
    );
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    lower.includes('could not find the table') ||
    lower.includes('does not exist')
  ) {
    return new Error(
      `${action} thất bại vì thiếu bảng hoặc cột trên Supabase (mã ${code || 'SCHEMA'}). Hãy chạy toàn bộ file supabase_schema.sql trong Supabase SQL Editor. (${rawMessage})`
    );
  }

  if (code === '22P02' || lower.includes('invalid input syntax for type uuid')) {
    return new Error(
      `${action} thất bại do mã định danh (UUID) không hợp lệ trên Supabase (mã 22P02). Hãy tải lại trang để đồng bộ lại danh sách truyện từ máy chủ. (${rawMessage})`
    );
  }

  if (code === '23505' || lower.includes('duplicate key value')) {
    return new Error(
      `${action} thất bại do bị trùng dữ liệu (số tập hoặc thứ tự trang đã tồn tại trên Supabase, mã 23505). (${rawMessage})`
    );
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed')) {
    return new Error(
      `${action} thất bại do không thể kết nối máy chủ Supabase. Hãy kiểm tra kết nối mạng và biến VITE_SUPABASE_URL. (${rawMessage})`
    );
  }

  const codeTag = code ? ` [Mã ${code}]` : '';
  return new Error(`${action} thất bại trên Supabase${codeTag}: ${rawMessage}${details}${hint}`);
}

function requireCloudinaryForLocalUpload(contextLabel: string): void {
  if (isCloudinaryConfigured()) return;
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  const missing: string[] = [];
  if (!cloudName) missing.push('VITE_CLOUDINARY_CLOUD_NAME');
  if (!uploadPreset) missing.push('VITE_CLOUDINARY_UPLOAD_PRESET');
  const message = `Không thể ${contextLabel} vì chưa cấu hình Cloudinary (${missing.join(', ')}). Ảnh phải được tải lên Cloudinary dưới dạng PNG nguyên gốc để đồng bộ giữa máy tính và điện thoại.`;
  console.error('[Cloudinary Config Error]', { contextLabel, missing });
  throw new Error(message);
}

function isLocalMediaSource(src: string | undefined | null): boolean {
  if (!src) return false;
  return !src.startsWith('http://') && !src.startsWith('https://') && !src.startsWith('/assets/');
}

function mapPageRow(row: SupabasePageRow): ComicPage {
  const width = Number(row.width) || undefined;
  const height = Number(row.height) || undefined;
  const orientation: PageOrientation =
    row.orientation === 'horizontal'
      ? 'horizontal'
      : row.orientation === 'vertical'
        ? 'vertical'
        : width && height
          ? detectOrientation(width, height)
          : 'vertical';

  return {
    id: row.id,
    src: row.image_url,
    orientation,
    width,
    height,
    caption: row.caption || `Trang ${row.page_order}`,
  };
}

/**
 * Queries Supabase directly for MAX(page_order) of a chapter.
 * NEVER falls back to local empty state — throws immediately on any API error so old pages cannot be overwritten.
 */
export async function getMaxPageOrderFromSupabase(chapterId: string): Promise<number> {
  if (!isValidUuid(chapterId)) {
    const err = new Error(
      `Mã tập truyện (chapterId="${chapterId}") chưa được đồng bộ trên Supabase. Hãy tạo hoặc chọn lại tập truyện từ Supabase trước khi đẩy trang.`
    );
    console.error('[Supabase Validation Error] getMaxPageOrderFromSupabase:', { chapterId });
    throw err;
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('pages')
    .select('page_order')
    .eq('chapter_id', chapterId)
    .order('page_order', { ascending: false })
    .limit(1);

  if (error) {
    throw formatSupabaseError('Kiểm tra số trang hiện có (đã dừng lưu để bảo vệ các trang cũ)', error);
  }

  if (!data || data.length === 0) {
    return 0;
  }

  const maxOrder = Number(data[0]?.page_order);
  if (!Number.isFinite(maxOrder) || maxOrder < 0) {
    const err = new Error(
      'Dữ liệu thứ tự trang trả về từ Supabase không hợp lệ. Đã dừng lưu để đảm bảo an toàn.'
    );
    console.error('[Supabase Data Error] Invalid maxOrder:', { chapterId, data });
    throw err;
  }
  return maxOrder;
}

/**
 * Fetches all stories, chapters, and page counts directly from Supabase (never uses localStorage cache).
 * Paginates page references so large catalogs (>1,000 total pages) never truncate.
 */
export async function fetchArchiveFromSupabase(includeHidden = true): Promise<ComicSeries[]> {
  const supabase = getSupabaseClient();

  let storiesQuery = supabase
    .from('stories')
    .select('*')
    .order('created_at', { ascending: false });

  if (!includeHidden) {
    storiesQuery = storiesQuery.eq('is_hidden', false);
  }

  const { data: storiesData, error: storiesError } = await storiesQuery;
  if (storiesError) {
    throw formatSupabaseError('Tải danh sách bộ truyện (bảng stories)', storiesError);
  }

  const stories = (storiesData || []) as SupabaseStoryRow[];
  if (stories.length === 0) return [];

  const storyIds = stories.map((s) => s.id);
  const { data: chaptersData, error: chaptersError } = await supabase
    .from('chapters')
    .select('*')
    .in('story_id', storyIds)
    .order('chapter_number', { ascending: true });

  if (chaptersError) {
    throw formatSupabaseError('Tải danh sách tập truyện (bảng chapters)', chaptersError);
  }

  const chapters = (chaptersData || []) as SupabaseChapterRow[];
  const chapterIds = chapters.map((ch) => ch.id);

  // Paginate lightweight page refs in chunks of 1,000 to avoid PostgREST default row limit
  const pageCountByChapter = new Map<string, number>();
  const firstImageByChapter = new Map<string, string>();
  if (chapterIds.length > 0) {
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data: pageRefs, error: pagesError } = await supabase
        .from('pages')
        .select('chapter_id, page_order, image_url')
        .in('chapter_id', chapterIds)
        .order('chapter_id', { ascending: true })
        .order('page_order', { ascending: true })
        .range(from, from + pageSize - 1);

      if (pagesError) {
        throw formatSupabaseError('Tải thông tin số trang (bảng pages)', pagesError);
      }

      const rows = (pageRefs || []) as Array<{
        chapter_id: string;
        page_order: number;
        image_url: string;
      }>;

      for (const row of rows) {
        pageCountByChapter.set(row.chapter_id, (pageCountByChapter.get(row.chapter_id) || 0) + 1);
        if (!firstImageByChapter.has(row.chapter_id) && row.image_url) {
          firstImageByChapter.set(row.chapter_id, row.image_url);
        }
      }

      if (rows.length < pageSize) break;
      from += pageSize;
    }
  }

  const chaptersByStory = new Map<string, ComicChapter[]>();
  for (const ch of chapters) {
    const mapped: ComicChapter = {
      id: ch.id,
      comicId: ch.story_id,
      chapterNumber: Number(ch.chapter_number) || 1,
      title: ch.title || `Tập ${ch.chapter_number}`,
      thumbnailUrl: ch.thumbnail_url || firstImageByChapter.get(ch.id) || undefined,
      updatedAt: ch.updated_at || ch.created_at,
      pages: [],
      pageCount: pageCountByChapter.get(ch.id) || 0,
    };
    const list = chaptersByStory.get(ch.story_id) || [];
    list.push(mapped);
    chaptersByStory.set(ch.story_id, list);
  }

  return stories.map((s) => {
    const status: ComicStatus = s.status === 'completed' ? 'completed' : 'ongoing';
    const storyChapters = chaptersByStory.get(s.id) || [];
    storyChapters.sort((a, b) => a.chapterNumber - b.chapterNumber);
    return {
      id: s.id,
      title: s.title,
      author: s.author || 'Ngàn Năm Sông Nile',
      coverUrl: s.cover_url || '',
      description: s.description || '',
      genres: Array.isArray(s.genres) && s.genres.length > 0 ? s.genres : ['Cổ đại'],
      status,
      isPrivateVip: s.is_private_vip ?? true,
      isHot: s.is_hot ?? false,
      isHidden: s.is_hidden ?? false,
      views: Number(s.views) || 0,
      updatedAt: s.updated_at || s.created_at,
      chapters: storyChapters,
    };
  });
}

/**
 * Fetches ordered pages of a chapter directly from Supabase (always fresh, paginated for very long chapters).
 */
export async function fetchChapterPagesFromSupabase(chapterId: string): Promise<ComicPage[]> {
  if (!isValidUuid(chapterId)) {
    const err = new Error(`Mã tập truyện không hợp lệ (chapterId="${chapterId}").`);
    console.error('[Supabase Validation Error] fetchChapterPagesFromSupabase:', { chapterId });
    throw err;
  }

  const supabase = getSupabaseClient();
  const pageSize = 1000;
  const allRows: SupabasePageRow[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('pages')
      .select('*')
      .eq('chapter_id', chapterId)
      .order('page_order', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      throw formatSupabaseError('Tải danh sách trang của tập truyện (bảng pages)', error);
    }

    const batch = (data || []) as SupabasePageRow[];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return allRows.map(mapPageRow);
}

/**
 * Creates a new story in Supabase `stories` table, uploading cover as lossless PNG to Cloudinary if local.
 */
export async function createStoryInSupabase(
  comic: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
): Promise<ComicSeries> {
  const supabase = getSupabaseClient();
  const baseSlug = slugifySegment(comic.title, 'bo-truyen');
  const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-5)}`;

  let coverUrl = comic.coverUrl || '';
  if (isLocalMediaSource(coverUrl)) {
    requireCloudinaryForLocalUpload('tải ảnh bìa truyện lên Cloudinary');
    try {
      const uploaded = await uploadAssetToCloudinary({
        source: coverUrl,
        storySlug: uniqueSlug,
        assetKind: 'cover',
      });
      coverUrl = uploaded.secureUrl;
    } catch (uploadErr) {
      console.error('[Cloudinary Upload Error] Cover upload failed:', uploadErr);
      throw uploadErr instanceof Error ? uploadErr : new Error(String(uploadErr));
    }
  }

  const { data, error } = await supabase
    .from('stories')
    .insert({
      title: comic.title.trim(),
      slug: uniqueSlug,
      cover_url: coverUrl,
      author: comic.author.trim() || 'Ngàn Năm Sông Nile',
      description: comic.description.trim(),
      genres: comic.genres.length > 0 ? comic.genres : ['Cổ đại'],
      status: comic.status,
      is_private_vip: comic.isPrivateVip,
      is_hot: comic.isHot,
      is_hidden: Boolean(comic.isHidden),
      views: 0,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw formatSupabaseError('Tạo bộ truyện mới (bảng stories)', error || 'Không nhận được dữ liệu trả về');
  }

  const row = data as SupabaseStoryRow;
  return {
    id: row.id,
    title: row.title,
    author: row.author || 'Ngàn Năm Sông Nile',
    coverUrl: row.cover_url || '',
    description: row.description || '',
    genres: Array.isArray(row.genres) && row.genres.length > 0 ? row.genres : ['Cổ đại'],
    status: row.status === 'completed' ? 'completed' : 'ongoing',
    isPrivateVip: row.is_private_vip ?? true,
    isHot: row.is_hot ?? false,
    isHidden: row.is_hidden ?? false,
    views: Number(row.views) || 0,
    updatedAt: row.updated_at || row.created_at,
    chapters: [],
  };
}

export async function updateStoryInSupabase(
  storyId: string,
  updates: Partial<ComicSeries>
): Promise<Partial<ComicSeries>> {
  if (!isValidUuid(storyId)) {
    const err = new Error(`Mã bộ truyện không hợp lệ (storyId="${storyId}"). Hãy tải lại trang để đồng bộ từ Supabase.`);
    console.error('[Supabase Validation Error] updateStoryInSupabase:', { storyId });
    throw err;
  }

  const supabase = getSupabaseClient();
  let nextCoverUrl = updates.coverUrl;
  if (isLocalMediaSource(nextCoverUrl)) {
    requireCloudinaryForLocalUpload('cập nhật ảnh bìa truyện lên Cloudinary');
    try {
      const uploaded = await uploadAssetToCloudinary({
        source: nextCoverUrl!,
        storySlug: slugifySegment(updates.title || storyId, 'bo-truyen'),
        assetKind: 'cover',
      });
      nextCoverUrl = uploaded.secureUrl;
    } catch (uploadErr) {
      console.error('[Cloudinary Upload Error] Cover update failed:', uploadErr);
      throw uploadErr instanceof Error ? uploadErr : new Error(String(uploadErr));
    }
  }

  const payload: Record<string, unknown> = {};
  if (typeof updates.title === 'string') payload.title = updates.title.trim();
  if (typeof updates.author === 'string') payload.author = updates.author.trim();
  if (typeof nextCoverUrl === 'string') payload.cover_url = nextCoverUrl;
  if (typeof updates.description === 'string') payload.description = updates.description;
  if (Array.isArray(updates.genres)) payload.genres = updates.genres;
  if (updates.status) payload.status = updates.status;
  if (typeof updates.isPrivateVip === 'boolean') payload.is_private_vip = updates.isPrivateVip;
  if (typeof updates.isHot === 'boolean') payload.is_hot = updates.isHot;
  if (typeof updates.isHidden === 'boolean') payload.is_hidden = updates.isHidden;
  if (typeof updates.views === 'number') payload.views = Math.max(0, Math.floor(updates.views));

  if (Object.keys(payload).length === 0) return updates;

  const { error } = await supabase.from('stories').update(payload).eq('id', storyId);
  if (error) {
    throw formatSupabaseError('Cập nhật bộ truyện (bảng stories)', error);
  }

  return {
    ...updates,
    ...(typeof nextCoverUrl === 'string' ? { coverUrl: nextCoverUrl } : {}),
  };
}

export async function deleteStoryInSupabase(storyId: string): Promise<void> {
  if (!isValidUuid(storyId)) {
    const err = new Error(`Mã bộ truyện không hợp lệ (storyId="${storyId}").`);
    console.error('[Supabase Validation Error] deleteStoryInSupabase:', { storyId });
    throw err;
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase.from('stories').delete().eq('id', storyId);
  if (error) {
    throw formatSupabaseError('Xóa bộ truyện (bảng stories)', error);
  }
}

export async function incrementStoryViewsInSupabase(storyId: string, nextViews: number): Promise<void> {
  if (!isValidUuid(storyId)) return;
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase
      .from('stories')
      .update({ views: Math.max(0, Math.floor(nextViews)) })
      .eq('id', storyId);
    if (error) {
      console.error('[Supabase Warning] Không thể cập nhật lượt xem:', error);
    }
  } catch (err) {
    console.error('[Supabase Warning] Lỗi cập nhật lượt xem:', err);
  }
}

/**
 * Creates a new chapter in Supabase `chapters` table (or returns existing chapter if chapter_number already exists).
 */
export async function createChapterInSupabase(params: {
  storyId: string;
  chapterNumber: number;
  title?: string;
  thumbnailUrl?: string;
}): Promise<ComicChapter> {
  if (!isValidUuid(params.storyId)) {
    const err = new Error(
      `Mã bộ truyện (storyId="${params.storyId}") chưa tồn tại trên Supabase. Hãy tạo hoặc chọn lại bộ truyện trước.`
    );
    console.error('[Supabase Validation Error] createChapterInSupabase:', params);
    throw err;
  }

  const supabase = getSupabaseClient();
  const safeNum = Math.max(1, Math.floor(params.chapterNumber || 1));
  const title = (params.title || '').trim() || `Tập ${safeNum}`;
  const slug = `tap-${safeNum}`;

  let thumbnailUrl = params.thumbnailUrl || '';
  if (isLocalMediaSource(thumbnailUrl)) {
    requireCloudinaryForLocalUpload('tải ảnh đại diện tập lên Cloudinary');
    const uploaded = await uploadAssetToCloudinary({
      source: thumbnailUrl,
      storySlug: slugifySegment(params.storyId, 'bo-truyen'),
      assetKind: 'thumbnail',
    });
    thumbnailUrl = uploaded.secureUrl;
  }

  const { data: existing, error: existingErr } = await supabase
    .from('chapters')
    .select('*')
    .eq('story_id', params.storyId)
    .eq('chapter_number', safeNum)
    .maybeSingle();

  if (existingErr) {
    throw formatSupabaseError('Kiểm tra tập truyện hiện có (bảng chapters)', existingErr);
  }

  if (existing) {
    const row = existing as SupabaseChapterRow;
    const maxOrder = await getMaxPageOrderFromSupabase(row.id);
    return {
      id: row.id,
      comicId: row.story_id,
      chapterNumber: row.chapter_number,
      title: row.title,
      thumbnailUrl: row.thumbnail_url || undefined,
      updatedAt: row.updated_at || row.created_at,
      pages: [],
      pageCount: maxOrder,
    };
  }

  const { data, error } = await supabase
    .from('chapters')
    .insert({
      story_id: params.storyId,
      chapter_number: safeNum,
      title,
      slug,
      thumbnail_url: thumbnailUrl,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw formatSupabaseError('Tạo tập truyện mới (bảng chapters)', error || 'Không nhận được dữ liệu trả về');
  }

  const row = data as SupabaseChapterRow;
  return {
    id: row.id,
    comicId: row.story_id,
    chapterNumber: row.chapter_number,
    title: row.title,
    thumbnailUrl: row.thumbnail_url || undefined,
    updatedAt: row.updated_at || row.created_at,
    pages: [],
    pageCount: 0,
  };
}

export async function deleteChapterInSupabase(chapterId: string): Promise<void> {
  if (!isValidUuid(chapterId)) {
    const err = new Error(`Mã tập truyện không hợp lệ (chapterId="${chapterId}").`);
    console.error('[Supabase Validation Error] deleteChapterInSupabase:', { chapterId });
    throw err;
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase.from('chapters').delete().eq('id', chapterId);
  if (error) {
    throw formatSupabaseError('Xóa tập truyện (bảng chapters)', error);
  }
}

/**
 * STRICT APPEND-ONLY PUBLISH PIPELINE (NEVER OVERWRITES EXISTING PAGES):
 * 1. Fetch MAX(page_order) directly from Supabase server (halts on any API error).
 * 2. Compute nextPageOrder = (maxOrder || 0) + 1.
 * 3. Export each page as lossless PNG (`image/png`) at 100% original resolution & upload to Cloudinary
 *    under `truyentranh/{story_slug}/{chapter_slug}/trang_{page_number}_{timestamp}`.
 * 4. INSERT new rows into Supabase `pages` table keeping ALL previous rows intact.
 */
export async function appendPagesToChapterInSupabase(params: {
  storyTitle: string;
  storySlug?: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle?: string;
  chapterSlug?: string;
  pages: AppendPageInput[];
  onProgress?: (statusText: string) => void;
}): Promise<AppendPagesResult> {
  if (params.pages.length === 0) {
    throw new Error('Không có trang ảnh nào để đẩy sang Tủ Sách.');
  }

  // Validate Supabase & Cloudinary config BEFORE touching anything
  const supabase = getSupabaseClient();
  requireCloudinaryForLocalUpload('tải ảnh trang truyện lên Cloudinary');

  // Step 1 & 2: Always query server MAX(page_order) first; abort on error
  params.onProgress?.('Đang kiểm tra trang hiện có trên Supabase...');
  const maxOrder = await getMaxPageOrderFromSupabase(params.chapterId);
  const firstPageOrder = (maxOrder || 0) + 1;

  const storySlug = slugifySegment(params.storySlug || params.storyTitle, 'bo-truyen');
  const chapterSlug = slugifySegment(
    params.chapterSlug || `tap-${params.chapterNumber}`,
    `tap-${params.chapterNumber}`
  );

  const rowsToInsert: Array<{
    chapter_id: string;
    page_order: number;
    image_url: string;
    orientation: PageOrientation;
    width: number | null;
    height: number | null;
    caption: string;
  }> = [];

  // Step 3 & 4: Export lossless PNG at original resolution and upload each page to Cloudinary
  for (let i = 0; i < params.pages.length; i++) {
    const pageOrder = firstPageOrder + i;
    const item = params.pages[i];
    params.onProgress?.(
      params.pages.length === 1
        ? `Đang xuất PNG nguyên gốc & tải Trang ${pageOrder} lên Cloudinary...`
        : `Đang xuất PNG nguyên gốc & tải Trang ${pageOrder} (${i + 1}/${params.pages.length})...`
    );

    let uploaded;
    try {
      uploaded = await uploadComicPageToCloudinary({
        source: item.source,
        storySlug,
        chapterSlug,
        pageNumber: pageOrder,
      });
    } catch (uploadErr) {
      console.error(`[Cloudinary Upload Error] Trang ${pageOrder} thất bại:`, uploadErr);
      throw new Error(
        `Tải Trang ${pageOrder} lên Cloudinary thất bại: ${uploadErr instanceof Error ? uploadErr.message : String(uploadErr)}`
      );
    }

    const width = uploaded.width || item.width || 0;
    const height = uploaded.height || item.height || 0;
    const orientation: PageOrientation =
      item.orientation || (width && height ? detectOrientation(width, height) : 'vertical');

    rowsToInsert.push({
      chapter_id: params.chapterId,
      page_order: pageOrder,
      image_url: uploaded.secureUrl,
      orientation,
      width: width || null,
      height: height || null,
      caption: item.caption || `Trang ${pageOrder}`,
    });
  }

  // Step 5: INSERT new rows ONLY — never DELETE or overwrite existing pages
  params.onProgress?.('Đang ghi danh sách trang vào bảng pages trên Supabase...');
  const { data, error } = await supabase
    .from('pages')
    .insert(rowsToInsert)
    .select('*')
    .order('page_order', { ascending: true });

  if (error) {
    throw formatSupabaseError('Lưu trang mới vào bảng pages', error);
  }

  const insertedPages = ((data || []) as SupabasePageRow[]).map(mapPageRow);
  const lastPageOrder = firstPageOrder + insertedPages.length - 1;

  // Set chapter thumbnail automatically if this is the very first page of the chapter
  if (firstPageOrder === 1 && insertedPages[0]?.src) {
    const { error: thumbErr } = await supabase
      .from('chapters')
      .update({ thumbnail_url: insertedPages[0].src })
      .eq('id', params.chapterId)
      .or('thumbnail_url.is.null,thumbnail_url.eq.');
    if (thumbErr) {
      console.error('[Supabase Warning] Không thể cập nhật ảnh đại diện tập:', thumbErr);
    }
  }

  return {
    insertedPages,
    firstPageOrder,
    lastPageOrder,
    nextPageOrder: lastPageOrder + 1,
  };
}

/**
 * Full chapter save (used by PublishToArchiveModal & AdminChaptersTab).
 * Uploads any local images to Cloudinary as lossless PNG at 100% original resolution FIRST,
 * then writes `chapters` and `pages` directly to Supabase and returns the persisted chapter.
 */
export async function saveFullChapterInSupabase(params: {
  storyId: string;
  storyTitle: string;
  chapter: ComicChapter;
  onProgress?: (statusText: string) => void;
}): Promise<ComicChapter> {
  if (!isValidUuid(params.storyId)) {
    const err = new Error(
      `Mã bộ truyện (storyId="${params.storyId}") chưa được lưu trên Supabase. Hãy tải lại trang hoặc tạo bộ truyện mới trực tiếp trên Supabase.`
    );
    console.error('[Supabase Validation Error] saveFullChapterInSupabase:', {
      storyId: params.storyId,
      chapterNumber: params.chapter.chapterNumber,
    });
    throw err;
  }

  const supabase = getSupabaseClient();
  const storySlug = slugifySegment(params.storyTitle, 'bo-truyen');
  const chapterNum = Math.max(1, Math.floor(params.chapter.chapterNumber || 1));
  const chapterSlug = `tap-${chapterNum}`;

  const needsLocalUpload =
    isLocalMediaSource(params.chapter.thumbnailUrl) ||
    params.chapter.pages.some((pg) => isLocalMediaSource(pg.src));

  if (needsLocalUpload) {
    requireCloudinaryForLocalUpload('tải ảnh trang truyện lên Cloudinary');
  }

  // Step 1: Upload thumbnail if local
  let thumbnailUrl = params.chapter.thumbnailUrl || '';
  if (isLocalMediaSource(thumbnailUrl)) {
    params.onProgress?.('Đang tải ảnh đại diện tập (PNG nguyên gốc) lên Cloudinary...');
    try {
      const uploadedThumb = await uploadAssetToCloudinary({
        source: thumbnailUrl,
        storySlug,
        assetKind: 'thumbnail',
      });
      thumbnailUrl = uploadedThumb.secureUrl;
    } catch (uploadErr) {
      console.error('[Cloudinary Upload Error] Thumbnail upload failed:', uploadErr);
      throw new Error(
        `Tải ảnh đại diện tập lên Cloudinary thất bại: ${uploadErr instanceof Error ? uploadErr.message : String(uploadErr)}`
      );
    }
  }

  // Step 2: Upload ALL local (non-https) pages to Cloudinary FIRST (before touching Supabase pages rows!)
  const uploadedPagesMeta: Array<{
    page_order: number;
    image_url: string;
    orientation: PageOrientation;
    width: number | null;
    height: number | null;
    caption: string;
  }> = [];

  for (let i = 0; i < params.chapter.pages.length; i++) {
    const pg = params.chapter.pages[i];
    const pageOrder = i + 1;
    let imageUrl = pg.src;
    let width = pg.width || 0;
    let height = pg.height || 0;

    if (isLocalMediaSource(imageUrl)) {
      params.onProgress?.(
        `Đang tải PNG nguyên gốc Trang ${pageOrder}/${params.chapter.pages.length} lên Cloudinary...`
      );
      try {
        const uploaded = await uploadComicPageToCloudinary({
          source: imageUrl,
          storySlug,
          chapterSlug,
          pageNumber: pageOrder,
        });
        imageUrl = uploaded.secureUrl;
        width = uploaded.width || width;
        height = uploaded.height || height;
      } catch (uploadErr) {
        console.error(`[Cloudinary Upload Error] Trang ${pageOrder} thất bại:`, uploadErr);
        throw new Error(
          `Tải Trang ${pageOrder}/${params.chapter.pages.length} lên Cloudinary thất bại: ${uploadErr instanceof Error ? uploadErr.message : String(uploadErr)}`
        );
      }
    }

    uploadedPagesMeta.push({
      page_order: pageOrder,
      image_url: imageUrl,
      orientation: pg.orientation || (width && height ? detectOrientation(width, height) : 'vertical'),
      width: width || null,
      height: height || null,
      caption: pg.caption || `Trang ${pageOrder}`,
    });
  }

  // Step 3: Ensure chapter record exists in Supabase `chapters` table
  params.onProgress?.('Đang lưu thông tin tập vào bảng chapters trên Supabase...');
  let chapterId = params.chapter.id;

  if (!isValidUuid(chapterId)) {
    const ensured = await createChapterInSupabase({
      storyId: params.storyId,
      chapterNumber: chapterNum,
      title: params.chapter.title,
      thumbnailUrl: thumbnailUrl || uploadedPagesMeta[0]?.image_url || '',
    });
    chapterId = ensured.id;
  }

  const resolvedThumb = thumbnailUrl || uploadedPagesMeta[0]?.image_url || '';
  const { error: chUpdateErr } = await supabase
    .from('chapters')
    .update({
      chapter_number: chapterNum,
      title: params.chapter.title.trim() || `Tập ${chapterNum}`,
      slug: chapterSlug,
      thumbnail_url: resolvedThumb,
    })
    .eq('id', chapterId);

  if (chUpdateErr) {
    throw formatSupabaseError('Cập nhật thông tin tập (bảng chapters)', chUpdateErr);
  }

  // Step 4: Replace ordered page rows for this chapter cleanly in Supabase `pages` table
  params.onProgress?.(`Đang ghi ${uploadedPagesMeta.length} trang vào bảng pages trên Supabase...`);
  const { error: delErr } = await supabase.from('pages').delete().eq('chapter_id', chapterId);
  if (delErr) {
    throw formatSupabaseError('Cập nhật danh sách trang cũ (bảng pages)', delErr);
  }

  let savedPages: ComicPage[] = [];
  if (uploadedPagesMeta.length > 0) {
    const finalPages = uploadedPagesMeta.map((item) => ({
      chapter_id: chapterId,
      ...item,
    }));

    // Insert in batches of 100 to stay well within payload limits for very long chapters
    const batchSize = 100;
    for (let start = 0; start < finalPages.length; start += batchSize) {
      const slice = finalPages.slice(start, start + batchSize);
      const { data: insertedData, error: insErr } = await supabase
        .from('pages')
        .insert(slice)
        .select('*')
        .order('page_order', { ascending: true });

      if (insErr) {
        throw formatSupabaseError('Ghi danh sách trang mới vào bảng pages', insErr);
      }

      savedPages.push(...((insertedData || []) as SupabasePageRow[]).map(mapPageRow));
    }
  }

  return {
    ...params.chapter,
    id: chapterId,
    comicId: params.storyId,
    chapterNumber: chapterNum,
    title: params.chapter.title.trim() || `Tập ${chapterNum}`,
    thumbnailUrl: resolvedThumb || undefined,
    pages: savedPages,
    pageCount: savedPages.length,
    updatedAt: new Date().toISOString(),
  };
}
