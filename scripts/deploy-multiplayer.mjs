/**
 * 阶段 2 一键部署脚本（需要用户 Supabase Management Access Token）
 * 用法：
 *   SUPABASE_ACCESS_TOKEN=sbp_xxx SUPABASE_PROJECT_REF=abcdefgh \
 *     node scripts/deploy-multiplayer.mjs
 * 动作：
 *   1) 通过 Management API /database/query 执行 multiplayer SQL 迁移（幂等）
 *   2) 先本地 esbuild 打包 mp-room Edge Function，再通过 Management API 部署
 *   3) 冒烟检查函数地址可访问（不带 token 预期 401，说明函数已在线并启用鉴权）
 */
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF;

if (!token || !ref) {
  console.error('缺少 SUPABASE_ACCESS_TOKEN 或 SUPABASE_PROJECT_REF 环境变量');
  process.exit(1);
}

const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

async function api(url, options = {}) {
  const r = await fetch(`https://api.supabase.com${url}`, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`Management API ${url} 失败 HTTP ${r.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

// 1. 确认项目 ref
const proj = await api(`/v1/projects/${ref}`);
console.log('目标项目:', proj.name, ref);

// 2. 执行 SQL（先读迁移文件）
const migDir = join(root, 'supabase/migrations');
const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  const sql = readFileSync(join(migDir, f), 'utf8');
  await api(`/v1/projects/${ref}/database/query`, { method: 'POST', body: JSON.stringify({ query: sql }) });
  console.log('SQL 迁移执行成功:', f);
}
console.log('全部 SQL 迁移完成（联机房 + 匹配队列 + 轻联机排行榜）');

// 3. 本地打包 Edge Function
execFileSync(process.execPath, [join(root, 'scripts/build-edge.mjs')], { stdio: 'inherit' });
const bundle = readFileSync(join(root, 'supabase/.build/mp-room/index.js'));

const fd = new FormData();
fd.append('file', new Blob([bundle], { type: 'application/javascript' }), 'index.js');
const deployRes = await fetch(`https://api.supabase.com/v1/projects/${ref}/functions/deploy?slug=mp-room`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: fd,
});
const deployText = await deployRes.text();
if (!deployRes.ok) throw new Error(`Edge Function 部署失败 HTTP ${deployRes.status}: ${deployText.slice(0, 500)}`);
console.log('Edge Function mp-room 部署成功:', deployText.slice(0, 200));

// 4. 冒烟检查
const fnUrl = `https://${ref}.supabase.co/functions/v1/mp-room`;
const smoke = await fetch(fnUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ op: 'create', venue: 'mass' }),
});
console.log('未带 JWT 冒烟状态码（401 表示函数已在线并正确拦截未登录）：', smoke.status);
console.log('下一步：将 VITE_SUPABASE_URL=https://' + ref + '.supabase.co 与 VITE_SUPABASE_ANON_KEY 配入 .env.local 或 Vercel 环境变量。');
