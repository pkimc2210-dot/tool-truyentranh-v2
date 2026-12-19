-- ============================================================================
-- Tool Truyện Tranh (Ngàn Năm Sông Nile Vẫn Chảy) — Supabase PostgreSQL Schema
-- Copy toàn bộ file này dán vào Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

-- 1. Bảng stories (Bộ truyện)
CREATE TABLE IF NOT EXISTS public.stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  cover_url TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT 'Ngàn Năm Sông Nile',
  description TEXT NOT NULL DEFAULT '',
  genres TEXT[] NOT NULL DEFAULT ARRAY['Cổ đại']::TEXT[],
  status TEXT NOT NULL DEFAULT 'ongoing' CHECK (status IN ('ongoing', 'completed')),
  is_private_vip BOOLEAN NOT NULL DEFAULT TRUE,
  is_hot BOOLEAN NOT NULL DEFAULT FALSE,
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  views INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Bảng chapters (Tập truyện)
CREATE TABLE IF NOT EXISTS public.chapters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  chapter_number INTEGER NOT NULL CHECK (chapter_number >= 1),
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chapters_story_number_unique UNIQUE (story_id, chapter_number)
);

-- 3. Bảng pages (Trang ảnh truyện — lưu link Cloudinary WebP)
CREATE TABLE IF NOT EXISTS public.pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chapter_id UUID NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
  page_order INTEGER NOT NULL CHECK (page_order >= 1),
  image_url TEXT NOT NULL,
  orientation TEXT NOT NULL DEFAULT 'vertical' CHECK (orientation IN ('vertical', 'horizontal')),
  width INTEGER,
  height INTEGER,
  caption TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pages_chapter_order_unique UNIQUE (chapter_id, page_order)
);

-- Chỉ mục tối ưu truy vấn nhanh theo bộ truyện, số tập và thứ tự trang
CREATE INDEX IF NOT EXISTS idx_chapters_story_id ON public.chapters(story_id, chapter_number);
CREATE INDEX IF NOT EXISTS idx_pages_chapter_order ON public.pages(chapter_id, page_order);

-- Trigger tự động cập nhật updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_stories_updated_at ON public.stories;
CREATE TRIGGER trg_stories_updated_at
  BEFORE UPDATE ON public.stories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_chapters_updated_at ON public.chapters;
CREATE TRIGGER trg_chapters_updated_at
  BEFORE UPDATE ON public.chapters
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Bật Row Level Security (RLS)
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;

-- Policy cho ứng dụng SPA triển khai trên Cloudflare Pages / Vercel (dùng Anon Key)
-- Lưu ý: Nếu bạn dùng Supabase Auth phân quyền nâng cao sau này, hãy thu hẹp policy INSERT/UPDATE/DELETE cho auth.role() = 'authenticated'
DROP POLICY IF EXISTS "Allow read stories" ON public.stories;
CREATE POLICY "Allow read stories" ON public.stories FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Allow write stories" ON public.stories;
CREATE POLICY "Allow write stories" ON public.stories FOR ALL USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Allow read chapters" ON public.chapters;
CREATE POLICY "Allow read chapters" ON public.chapters FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Allow write chapters" ON public.chapters;
CREATE POLICY "Allow write chapters" ON public.chapters FOR ALL USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Allow read pages" ON public.pages;
CREATE POLICY "Allow read pages" ON public.pages FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Allow write pages" ON public.pages;
CREATE POLICY "Allow write pages" ON public.pages FOR ALL USING (TRUE) WITH CHECK (TRUE);
