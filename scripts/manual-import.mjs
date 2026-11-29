/**
 * 把 data/manual-translations.txt 里的人工译文合并进 data/zh.json。
 *
 * 文件格式（每条一个块，块间任意空行）：
 *   @@<内容指纹>
 *   T <中文标题，单行>
 *   C <正文行>          ← 正文逐行以 "C " 前缀誊写；空行写裸 "C"
 *   S <一句话中文摘要>   ← 不超过 40 字，不以「这条提示词」开头，结尾无句号
 *
 * 每条都过 verify 结构闸门（围栏/标题/结构化行/占位符），不合格的条目不写入，
 * 退出码非 0，方便流水线拦截。--dry-run 只校验不落盘。
 */
import './lib/env.mjs';
import { readFile, writeFile, rename, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { verify } from './lib/verify.mjs';

const UPSTREAM = 'data/upstream.json';
const CACHE = 'data/zh.json';
const DATA = 'data';

const dryRun = process.argv.includes('--dry-run');
const snapshot = JSON.parse(await readFile(UPSTREAM, 'utf8'));
const byHash = new Map(snapshot.prompts.map((p) => [p.hash, p]));

// 译文分片：data/manual-translations*.txt（每批一个文件，避免 shell 转义问题）
const names = (await readdir(DATA)).filter((n) => /^manual-translations.*\.txt$/.test(n)).sort();
const parsed = new Map();
for (const name of names) {
  const text = await readFile(join(DATA, name), 'utf8');
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith('@@')) {
      const hash = raw.slice(2).trim();
      cur = { hash, title: '', content: [], summary: [] };
      parsed.set(hash, cur);
      continue;
    }
    if (!cur) continue;
    if (raw.startsWith('T ') || raw === 'T') cur.title = raw.slice(1).trim();
    else if (raw.startsWith('C')) cur.content.push(raw.slice(1).replace(/^ /, ''));
    else if (raw.startsWith('S ') || raw === 'S') cur.summary.push(raw.slice(1).trim());
  }
}

const cache = JSON.parse(await readFile(CACHE, 'utf8'));
let ok = 0;
const bad = [];
const unknown = [];
for (const [hash, t] of parsed) {
  const p = byHash.get(hash);
  if (!p) { unknown.push(hash); continue; }
  const content = t.content.join('\n');
  const summary = t.summary.join(' ');
  const issues = [];
  if (!t.title.trim()) issues.push('缺标题');
  if (!summary.trim()) issues.push('缺摘要');
  const check = verify(p.content, content);
  if (!check.ok) issues.push(...check.issues);
  if (issues.length) { bad.push(`${p.slug} (${hash}): ${issues.join('；')}`); continue; }
  if (!dryRun) {
    cache.entries[hash] = { title: t.title.trim(), content, summary, at: new Date().toISOString() };
  }
  ok += 1;
}

if (!dryRun) {
  cache.model = 'manual-claude';
  const tmp = `${CACHE}.tmp`;
  await writeFile(tmp, `${JSON.stringify({ ...cache, entries: Object.fromEntries(Object.keys(cache.entries).sort().map((k) => [k, cache.entries[k]])) }, null, 1)}\n`, 'utf8');
  await rename(tmp, CACHE);
}

for (const b of bad) process.stdout.write(`  ✗ ${b}\n`);
if (unknown.length) process.stdout.write(`  ? 未识别指纹：${unknown.join('、')}\n`);
const left = snapshot.prompts.filter((p) => !cache.entries[p.hash]).length;
process.stdout.write(`合格 ${ok} 条，不合格 ${bad.length} 条；剩余待翻 ${left} 条${dryRun ? '（dry-run 未落盘）' : '，已写入缓存'}\n`);
if (bad.length) process.exitCode = 1;
