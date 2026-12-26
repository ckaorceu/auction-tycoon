import { handleMpRequest } from '../../../src/online/apiHandler';
import { RoomService } from '../../../src/online/roomService';
import { SupabaseRestRepo } from './supabaseRestRepo';
import type { MpApiRequest } from '../../../src/online/mpTypes';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Promise<Response> | Response): void;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

/** 用 Supabase Auth 官方 /auth/v1/user 校验正式账号 JWT（拒绝匿名用户） */
async function verifyFormalUser(req: Request, supabaseUrl: string, anonKey: string): Promise<{ uid: string } | { error: Response }> {
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { error: jsonResponse(401, { ok: false, error: '请先登录正式账号后再进入联机' }) };

  const r = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
  });
  if (!r.ok) return { error: jsonResponse(401, { ok: false, error: '登录状态无效或已过期，请重新登录' }) };
  const user = (await r.json()) as { id?: string; is_anonymous?: boolean };
  if (!user.id) return { error: jsonResponse(401, { ok: false, error: '用户身份无效' }) };
  if (user.is_anonymous === true) {
    return { error: jsonResponse(403, { ok: false, error: '联机房需要正式账号（匿名游客不可加入）' }) };
  }
  return { uid: user.id };
}

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

const repo = new SupabaseRestRepo(SUPABASE_URL, SERVICE_ROLE);
const service = new RoomService(repo);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse(405, { ok: false, error: '仅支持 POST' });

  const verified = await verifyFormalUser(req, SUPABASE_URL, ANON_KEY);
  if ('error' in verified) return verified.error;

  try {
    const body = (await req.json()) as MpApiRequest;
    const result = await handleMpRequest(service, verified.uid, body);
    return jsonResponse(200, result);
  } catch {
    return jsonResponse(400, { ok: false, error: '请求体不是合法 JSON' });
  }
});
