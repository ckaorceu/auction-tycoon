import { build } from 'esbuild';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'supabase/.build/mp-room/index.js');
mkdirSync(dirname(outfile), { recursive: true });

await build({
  entryPoints: [join(root, 'supabase/functions/mp-room/index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  outfile,
  minify: false,
  sourcemap: false,
  logLevel: 'info',
});

const size = statSync(outfile).size;
console.log(`Edge Function bundle ready: ${outfile} (${size} bytes)`);
