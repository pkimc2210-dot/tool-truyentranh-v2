import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseConfig(): { url: string; anonKey: string } {
  const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, anonKey };
}

export function getMissingSupabaseEnvVars(): string[] {
  const { url, anonKey } = getSupabaseConfig();
  const missing: string[] = [];
  if (!url || !/^https?:\/\//i.test(url)) missing.push('VITE_SUPABASE_URL');
  if (!anonKey) missing.push('VITE_SUPABASE_ANON_KEY');
  return missing;
}

export function isSupabaseConfigured(): boolean {
  return getMissingSupabaseEnvVars().length === 0;
}

export function getSupabaseClient(): SupabaseClient {
  const { url, anonKey } = getSupabaseConfig();
  const missing = getMissingSupabaseEnvVars();
  if (missing.length > 0) {
    const message = `Chưa cấu hình đầy đủ biến môi trường Supabase (${missing.join(', ')}). Hãy kiểm tra lại biến môi trường trên Cloudflare Pages / Vercel hoặc file .env.`;
    console.error('[Supabase Config Error]', { missing, hasUrl: Boolean(url), hasAnonKey: Boolean(anonKey) });
    throw new Error(message);
  }
  if (!cachedClient) {
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return cachedClient;
}

