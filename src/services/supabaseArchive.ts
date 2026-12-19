import type { ComicChapter, ComicPage, ComicSeries, ComicStatus, PageOrientation } from '../types/archive';
import {
  isCloudinaryConfigured,
  slugifySegment,
  uploadAssetToCloudinary,
  uploadComicPageToCloudinary,
} from './cloudinaryMedia';
import { detectOrientation } from './mediaStore';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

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
  if (!chapterId || !chapterId.trim()) {
    throw new Error('Thiếu mã tập truyện (chapterId) để kiểm tra trang hiện có.');
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('pages')
    .select('page_order')
    .eq('chapter_id', chapterId)
    .order('page_order', { ascending: false })
    .limit(1);

  if (error) {
    throw new Error(
      `Không thể kiểm tra số trang hiện có trên Supabase (${error.message}). Đã dừng lưu để bảo vệ các trang cũ.`
    );
  }

  if (!data || data.length === 0) {
    return 0;
  }

  const maxOrder = Number(data[0]?.page_order);
  if (!Number.isFinite(maxOrder) || maxOrder < 0) {
    throw new Error('Dữ liệu thứ tự trang trả về từ Supabase không hợp lệ. Đã dừng lưu để đảm bảo an toàn.');
  }
  return maxOrder;
}

/**
 * Fetches all stories, chapters, and page counts from Supabase in one unified catalog call.
 */
export async function fetchArchiveFromSupabase(includeHidden = true): Promise<ComicSeries[]> {
  if (!isSupabaseConfigured()) return [];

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
    throw new Error(`Không thể tải danh sách truyện từ Supabase: ${storiesError.message}`);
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
    throw new Error(`Không thể tải danh sách tập từ Supabase: ${chaptersError.message}`);
  }

  const chapters = (chaptersData || []) as SupabaseChapterRow[];
  const chapterIds = chapters.map((ch) => ch.id);

  // Fetch page counts & first thumbnail per chapter lightly (ordered by page_order)
  const pageCountByChapter = new Map<string, number>();
  const firstImageByChapter = new Map<string, string>();
  if (chapterIds.length > 0) {
    const { data: pageRefs, error: pagesError } = await supabase
      .from('pages')
      .select('chapter_id, page_order, image_url')
      .in('chapter_id', chapterIds)
      .order('page_order', { ascending: true });

    if (pagesError) {
      throw new Error(`Không thể kiểm tra danh sách trang từ Supabase: ${pagesError.message}`);
    }

    for (const row of (pageRefs || []) as Array<{
      chapter_id: string;
      page_order: number;
      image_url: string;
    }>) {
      pageCountByChapter.set(row.chapter_id, (pageCountByChapter.get(row.chapter_id) || 0) + 1);
      if (!firstImageByChapter.has(row.chapter_id) && row.image_url) {
        firstImageByChapter.set(row.chapter_id, row.image_url);
      }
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
 * Fetches ordered pages of a chapter directly from Supabase.
 */
export async function fetchChapterPagesFromSupabase(chapterId: string): Promise<ComicPage[]> {
  if (!isSupabaseConfigured() || !chapterId) return [];

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('pages')
    .select('*')
    .eq('chapter_id', chapterId)
    .order('page_order', { ascending: true });

  if (error) {
    throw new Error(`Không thể tải các trang của tập từ Supabase: ${error.message}`);
  }

  return ((data || []) as SupabasePageRow[]).map(mapPageRow);
}

/**
 * Creates a new story in Supabase `stories` table, uploading cover as lossless PNG to Cloudinary if needed.
 */
export async function createStoryInSupabase(
  comic: Omit<ComicSeries, 'id' | 'views' | 'updatedAt' | 'chapters'>
): Promise<ComicSeries> {
  const supabase = getSupabaseClient();
  const baseSlug = slugifySegment(comic.title, 'bo-truyen');
  const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-5)}`;

  let coverUrl = comic.coverUrl || '';
  if (coverUrl && !coverUrl.startsWith('http') && !coverUrl.startsWith('/assets/') && isCloudinaryConfigured()) {
    const uploaded = await uploadAssetToCloudinary({
      source: coverUrl,
      storySlug: uniqueSlug,
      assetKind: 'cover',
    });
    coverUrl = uploaded.secureUrl;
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
    throw new Error(`Không thể tạo bộ truyện trên Supabase: ${error?.message || 'Lỗi không xác định'}`);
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
): Promise<void> {
  const supabase = getSupabaseClient();
  let nextCoverUrl = updates.coverUrl;
  if (
    nextCoverUrl &&
    !nextCoverUrl.startsWith('http') &&
    !nextCoverUrl.startsWith('/assets/') &&
    isCloudinaryConfigured()
  ) {
    const uploaded = await uploadAssetToCloudinary({
      source: nextCoverUrl,
      storySlug: slugifySegment(updates.title || storyId, 'bo-truyen'),
      assetKind: 'cover',
    });
    nextCoverUrl = uploaded.secureUrl;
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

  if (Object.keys(payload).length === 0) return;

  const { error } = await supabase.from('stories').update(payload).eq('id', storyId);
  if (error) {
    throw new Error(`Không thể cập nhật bộ truyện trên Supabase: ${error.message}`);
  }
}

export async function deleteStoryInSupabase(storyId: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('stories').delete().eq('id', storyId);
  if (error) {
    throw new Error(`Không thể xóa bộ truyện trên Supabase: ${error.message}`);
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
  const supabase = getSupabaseClient();
  const safeNum = Math.max(1, Math.floor(params.chapterNumber || 1));
  const title = (params.title || '').trim() || `Tập ${safeNum}`;
  const slug = `tap-${safeNum}`;

  const { data: existing } = await supabase
    .from('chapters')
    .select('*')
    .eq('story_id', params.storyId)
    .eq('chapter_number', safeNum)
    .maybeSingle();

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
      thumbnail_url: params.thumbnailUrl || '',
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(`Không thể tạo tập truyện trên Supabase: ${error?.message || 'Lỗi không xác định'}`);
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
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('chapters').delete().eq('id', chapterId);
  if (error) {
    throw new Error(`Không thể xóa tập truyện trên Supabase: ${error.message}`);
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

  // Step 1 & 2: Always query server MAX(page_order) first; abort on error
  params.onProgress?.('Đang kiểm tra trang hiện có...');
  const maxOrder = await getMaxPageOrderFromSupabase(params.chapterId);
  const firstPageOrder = (maxOrder || 0) + 1;

  const storySlug = slugifySegment(params.storySlug || params.storyTitle, 'bo-truyen');
  const chapterSlug = slugifySegment(
    params.chapterSlug || `tap-${params.chapterNumber}`,
    `tap-${params.chapterNumber}`
  );

  const supabase = getSupabaseClient();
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

    const uploaded = await uploadComicPageToCloudinary({
      source: item.source,
      storySlug,
      chapterSlug,
      pageNumber: pageOrder,
    });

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
  params.onProgress?.('Đang lưu vào cơ sở dữ liệu Supabase...');
  const { data, error } = await supabase
    .from('pages')
    .insert(rowsToInsert)
    .select('*')
    .order('page_order', { ascending: true });

  if (error) {
    throw new Error(`Không thể lưu trang mới vào Supabase: ${error.message}`);
  }

  const insertedPages = ((data || []) as SupabasePageRow[]).map(mapPageRow);
  const lastPageOrder = firstPageOrder + insertedPages.length - 1;

  // Set chapter thumbnail automatically if this is the very first page of the chapter
  if (firstPageOrder === 1 && insertedPages[0]?.src) {
    await supabase
      .from('chapters')
      .update({ thumbnail_url: insertedPages[0].src })
      .eq('id', params.chapterId)
      .eq('thumbnail_url', '');
  }

  return {
    insertedPages,
    firstPageOrder,
    lastPageOrder,
    nextPageOrder: lastPageOrder + 1,
  };
}

/**
 * Full chapter save from AdminChaptersTab (after Admin explicitly loaded & arranged all pages).
 * Uploads any newly added local images to Cloudinary WebP, then synchronizes `chapters` and `pages`.
 */
export async function saveFullChapterInSupabase(params: {
  storyId: string;
  storyTitle: string;
  chapter: ComicChapter;
}): Promise<ComicChapter> {
  const supabase = getSupabaseClient();
  const storySlug = slugifySegment(params.storyTitle, 'bo-truyen');
  const chapterNum = Math.max(1, Math.floor(params.chapter.chapterNumber || 1));
  const chapterSlug = `tap-${chapterNum}`;

  // Ensure chapter record exists in Supabase
  let chapterId = params.chapter.id;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chapterId);

  let thumbnailUrl = params.chapter.thumbnailUrl || '';
  if (
    thumbnailUrl &&
    !thumbnailUrl.startsWith('http') &&
    !thumbnailUrl.startsWith('/assets/') &&
    isCloudinaryConfigured()
  ) {
    const uploadedThumb = await uploadAssetToCloudinary({
      source: thumbnailUrl,
      storySlug,
      assetKind: 'thumbnail',
    });
    thumbnailUrl = uploadedThumb.secureUrl;
  }

  if (!isUuid) {
    const ensured = await createChapterInSupabase({
      storyId: params.storyId,
      chapterNumber: chapterNum,
      title: params.chapter.title,
      thumbnailUrl,
    });
    chapterId = ensured.id;
  } else {
    const { error: chUpdateErr } = await supabase
      .from('chapters')
      .update({
        chapter_number: chapterNum,
        title: params.chapter.title.trim() || `Tập ${chapterNum}`,
        slug: chapterSlug,
        thumbnail_url: thumbnailUrl,
      })
      .eq('id', chapterId);
    if (chUpdateErr) {
      throw new Error(`Không thể cập nhật thông tin tập trên Supabase: ${chUpdateErr.message}`);
    }
  }

  // Upload any local (non-https) pages to Cloudinary as lossless PNG at original resolution
  const finalPages: Array<{
    chapter_id: string;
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

    if (imageUrl && !imageUrl.startsWith('http') && !imageUrl.startsWith('/assets/')) {
      const uploaded = await uploadComicPageToCloudinary({
        source: imageUrl,
        storySlug,
        chapterSlug,
        pageNumber: pageOrder,
      });
      imageUrl = uploaded.secureUrl;
      width = uploaded.width || width;
      height = uploaded.height || height;
    }

    finalPages.push({
      chapter_id: chapterId,
      page_order: pageOrder,
      image_url: imageUrl,
      orientation: pg.orientation || (width && height ? detectOrientation(width, height) : 'vertical'),
      width: width || null,
      height: height || null,
      caption: pg.caption || `Trang ${pageOrder}`,
    });
  }

  // Replace ordered page rows for this chapter (used only by explicit Admin Chapter Editor save)
  const { error: delErr } = await supabase.from('pages').delete().eq('chapter_id', chapterId);
  if (delErr) {
    throw new Error(`Không thể cập nhật thứ tự trang trên Supabase: ${delErr.message}`);
  }

  let savedPages: ComicPage[] = [];
  if (finalPages.length > 0) {
    const { data: insertedData, error: insErr } = await supabase
      .from('pages')
      .insert(finalPages)
      .select('*')
      .order('page_order', { ascending: true });
    if (insErr) {
      throw new Error(`Không thể lưu danh sách trang mới lên Supabase: ${insErr.message}`);
    }
    savedPages = ((insertedData || []) as SupabasePageRow[]).map(mapPageRow);
  }

  const resolvedThumb = thumbnailUrl || savedPages[0]?.src || '';
  if (resolvedThumb && resolvedThumb !== thumbnailUrl) {
    await supabase.from('chapters').update({ thumbnail_url: resolvedThumb }).eq('id', chapterId);
  }

  return {
    ...params.chapter,
    id: chapterId,
    comicId: params.storyId,
    chapterNumber: chapterNum,
    thumbnailUrl: resolvedThumb || undefined,
    pages: savedPages,
    pageCount: savedPages.length,
    updatedAt: new Date().toISOString(),
  };
}
