import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = import.meta.env as Record<string, string | undefined>;
export const MP_SUPABASE_URL = (env.VITE_SUPABASE_URL ?? '').trim();
// 同时兼容旧版 anon JWT 与新版 sb_publishable_ 公钥（均只放前端，受 RLS 保护）
export const MP_SUPABASE_ANON_KEY = (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();

export function isMpServerConfigured(): boolean {
  return MP_SUPABASE_URL.length > 0 && MP_SUPABASE_ANON_KEY.length > 0;
}

let client: SupabaseClient | null = null;

export function getMpSupabaseClient(): SupabaseClient | null {
  if (!isMpServerConfigured()) return null;
  if (!client) {
    client = createClient(MP_SUPABASE_URL, MP_SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storageKey: 'auction-mp-auth-session-v1', // 与单机游戏存档键完全隔离
      },
    });
  }
  return client;
}
