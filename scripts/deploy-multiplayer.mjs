/**
 * 阶段 2 一键部署脚本（需要用户 Supabase Management Access Token，即 sbp_...）
 * 用法：
 *   SUPABASE_ACCESS_TOKEN=sbp_xxx SUPABASE_PROJECT_REF=abcdefghijklmnopqr \
 *     node scripts/deploy-multiplayer.mjs
 *   （也可用 SUPABASE_URL=https://xxx.supabase.co 代替 SUPABASE_PROJECT_REF）
 * 动作：
 *   1) 通过 Management API /database/query 按文件名顺序执行全部 SQL 迁移（幂等）
 *   2) 自动从 Management API 读取项目公钥（sb_publishable_ 或 legacy anon），不打印任何密钥明文
 *   3) 本地 esbuild 打包 mp-room，通过 Management API 部署并关闭网关 verify_jwt
 *      （函数内部自行调 /auth/v1/user 校验正式账号 JWT，并拒绝匿名用户）
 *   4) 冒烟检查：无 token 401、伪造 token 也返回函数自身的 JSON 401
 *   5) 把公开变量 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 写入本地 .env.local（已被 gitignore）
 *
 * 注意：后端 secret/service_role 密钥由 Edge Function 运行时通过 SUPABASE_SECRET_KEYS 自动注入，
 *       本脚本不会把 secret key 写入前端、.env.local 或任何仓库文件。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const token = (process.env.SUPABASE_ACCESS_TOKEN ?? '').trim();
let ref = (process.env.SUPABASE_PROJECT_REF ?? '').trim();
const urlInput = (process.env.SUPABASE_URL ?? '').trim();
if (!ref && urlInput) {
  ref = urlInput.replace(/^https?:\/\//, '').split('.')[0].trim();
}

if (!token || !ref) {
  console.error('缺少 SUPABASE_ACCESS_TOKEN（sbp_...）或 SUPABASE_PROJECT_REF / SUPABASE_URL');
  process.exit(1);
}

const mask = (k) => (k && k.length > 10 ? `${k.slice(0, 14)}…${k.slice(-4)}` : '(过短)');

const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

async function api(url, options = {}) {
  const r = await fetch(`https://api.supabase.com${url}`, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
  const text = await r.text();
  if (!r.ok) {
    const err = new Error(`Management API ${url} 失败 HTTP ${r.status}: ${text.slice(0, 400)}`);
    err.status = r.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

// 1. 确认项目
const proj = await api(`/v1/projects/${ref}`);
console.log('目标项目:', proj.name, ref);

// 2. 执行全部 SQL 迁移
const migDir = join(root, 'supabase/migrations');
const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  const sql = readFileSync(join(migDir, f), 'utf8');
  await api(`/v1/projects/${ref}/database/query`, { method: 'POST', body: JSON.stringify({ query: sql }) });
  console.log('SQL 迁移执行成功:', f);
}
console.log('全部 SQL 迁移完成（联机房 + 匹配队列 + 轻联机排行榜）');

// 3. 读取公开前端 key（publishable 优先，回退 legacy anon）
let publishableKey = (process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
if (!publishableKey) {
  try {
    const keys = await api(`/v1/projects/${ref}/api-keys?reveal=true`);
    const pub = keys.find((k) => k.type === 'publishable' && k.api_key) ?? keys.find((k) => k.name === 'anon' && k.api_key);
    publishableKey = pub?.api_key ?? '';
  } catch (e) {
    console.warn('自动读取 API Keys 失败（可手动用 VITE_SUPABASE_ANON_KEY 传入公钥）:', e.message);
  }
}
if (!publishableKey) throw new Error('未取得项目 publishable/anon 公钥，请用 VITE_SUPABASE_ANON_KEY 环境变量传入');
console.log('前端公钥已就绪（脱敏）:', mask(publishableKey));

// 4. 本地打包 Edge Function
execFileSync(process.execPath, [join(root, 'scripts/build-edge.mjs')], { stdio: 'inherit' });
const bundle = readFileSync(join(root, 'supabase/.build/mp-room/index.js'));

const metadata = {
  name: 'mp-room',
  entrypoint_path: 'index.ts',
  verify_jwt: false,
};
const fd = new FormData();
fd.append('file', new Blob([bundle], { type: 'application/javascript' }), 'index.ts');
fd.append('metadata', JSON.stringify(metadata));
const deployRes = await fetch(`https://api.supabase.com/v1/projects/${ref}/functions/deploy?slug=mp-room`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: fd,
});
const deployText = await deployRes.text();
if (!deployRes.ok) throw new Error(`Edge Function 部署失败 HTTP ${deployRes.status}: ${deployText.slice(0, 500)}`);
console.log('Edge Function mp-room 部署成功');

// 双保险：确保 verify_jwt = false 已生效
await api(`/v1/projects/${ref}/functions/mp-room`, {
  method: 'PATCH',
  body: JSON.stringify({ verify_jwt: false }),
});
const fnInfo = await api(`/v1/projects/${ref}/functions/mp-room`);
console.log('函数状态:', fnInfo.status, 'verify_jwt =', fnInfo.verify_jwt);

// 5. 冒烟检查（给函数一点生效时间）
await new Promise((r) => setTimeout(r, 2500));
const fnUrl = `https://${ref}.supabase.co/functions/v1/mp-room`;
const smoke1 = await fetch(fnUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', apikey: publishableKey },
  body: JSON.stringify({ op: 'listRooms' }),
});
const smoke1Text = await smoke1.text();
console.log('无 JWT 冒烟:', smoke1.status, smoke1Text.slice(0, 120));
if (smoke1.status !== 401) throw new Error(`预期无 JWT 返回 401，实际 ${smoke1.status}`);

const smoke2 = await fetch(fnUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', apikey: publishableKey, Authorization: 'Bearer invalid.jwt.token' },
  body: JSON.stringify({ op: 'listRooms' }),
});
const smoke2Text = await smoke2.text();
console.log('伪造 JWT 冒烟:', smoke2.status, smoke2Text.slice(0, 120));
if (smoke2.status !== 401 || !smoke2Text.includes('登录状态无效')) {
  throw new Error('伪造 JWT 未被函数自身逻辑拦截，请检查 verify_jwt 配置');
}

// 6. 写入本地 .env.local（只写公开变量）
const envPath = join(root, '.env.local');
const lines = existsSync(envPath) ? readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
const setLine = (key, value) => {
  const i = lines.findIndex((l) => l.startsWith(`${key}=`));
  if (i >= 0) lines[i] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
};
setLine('VITE_SUPABASE_URL', `https://${ref}.supabase.co`);
setLine('VITE_SUPABASE_ANON_KEY', publishableKey);
writeFileSync(envPath, `${lines.filter((l, i, arr) => l !== '' || i < arr.length - 1).join('\n')}\n`, { mode: 0o600 });

console.log('\n✅ 后端部署与鉴权冒烟全部通过！.env.local 已写入（仅公开变量）。');
console.log('下一步：前端构建/发布时配置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY（或 VITE_SUPABASE_PUBLISHABLE_KEY）。');
