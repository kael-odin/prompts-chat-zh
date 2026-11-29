/**
 * 导出未翻译条目，供人工（或本地代理）离线翻译。
 *
 * 用法：node scripts/manual-export.mjs [--min N] [--max N] [--limit N]
 *   按原文长度升序导出 data/manual-worklist.json；
 *   --min/--max 按原文字符数过滤，方便分批。
 * 翻完后把译文按 scripts/manual-import.mjs 的格式写入
 * data/manual-translations.txt，再跑 import 合并进缓存。
 */
import './lib/env.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const UPSTREAM = 'data/upstream.json';
const CACHE = 'data/zh.json';
const OUT = 'data/manual-worklist.json';

function parseArgs(argv) {
  const out = { min: 0, max: Infinity, limit: 0 };
  for (const a of argv) {
    const m = /^--(\w+)(?:=(.*))?$/.exec(a);
    if (!m) continue;
    const v = m[2] !== undefined ? Number(m[2]) : true;
    if (out[m[1]] !== undefined) out[m[1]] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const snapshot = JSON.parse(await readFile(UPSTREAM, 'utf8'));
const cache = JSON.parse(await readFile(CACHE, 'utf8'));

let work = snapshot.prompts.filter((p) => !cache.entries[p.hash]);
const total = work.length;
if (Number.isFinite(args.min) && args.min > 0) work = work.filter((p) => p.content.length >= args.min);
if (Number.isFinite(args.max)) work = work.filter((p) => p.content.length <= args.max);
work.sort((a, b) => a.content.length - b.content.length);
if (args.limit) work = work.slice(0, args.limit);

await writeFile(OUT, JSON.stringify(work.map((p) => ({
  hash: p.hash, slug: p.slug, type: p.type, title: p.title, content: p.content,
})), null, 1), 'utf8');

const chars = work.reduce((n, p) => n + p.content.length, 0);
process.stdout.write(`待翻总数 ${total}，本次导出 ${work.length} 条 / ${chars} 字符 → ${OUT}\n`);
