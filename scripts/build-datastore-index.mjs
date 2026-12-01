#!/usr/bin/env node
/**
 * 扫 datastore/*.json，生成数据源清单 datastore/_src/index.json。
 *
 * 页面上的「数据」面板只读这份清单：有多少个 json，就有多少个数据源。
 * 新做一份星云丢进 datastore/ 之后跑一次 `npm run build:datastore` 就进清单了。
 *
 * 清单自身放在 _src/ 里，不进 datastore 根目录 —— 否则它会被自己数成一个数据源。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'datastore');
const OUT = path.join(DATA_DIR, '_src', 'index.json');

if (!fs.existsSync(DATA_DIR)) {
  console.error('找不到 datastore 目录：' + DATA_DIR);
  process.exit(1);
}

// 旧清单里手写的说明文字（subject / summary）要留着，别每次重建都丢掉
let old = { items: [] };
if (fs.existsSync(OUT)) {
  try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* 坏了就当没有 */ }
}
const oldBySlug = new Map((old.items || []).map((it) => [it.slug, it]));

const files = fs.readdirSync(DATA_DIR)
  .filter((f) => f.toLowerCase().endsWith('.json'))
  .sort();

const items = [];
const problems = [];

for (const file of files) {
  const full = path.join(DATA_DIR, file);
  const bytes = fs.statSync(full).size;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (error) {
    problems.push(`${file}：JSON 解析失败 — ${String(error.message).slice(0, 80)}`);
    continue;
  }
  const pts = Array.isArray(data) ? data : data.points;
  if (!Array.isArray(pts) || !pts.length) {
    problems.push(`${file}：没有 points 数组，页面画不了，已跳过`);
    continue;
  }
  const edges = Array.isArray(data.edges) ? data.edges : [];
  const clusters = new Set(pts.map((p) => p.cluster || p.topic || '未分组'));
  const slug = file.replace(/\.json$/i, '');
  const prev = oldBySlug.get(slug) || {};
  const name = (data.name && String(data.name).trim()) || prev.name || slug;
  const builtAt = Number(data.builtAt) || 0;

  items.push({
    slug,
    file,
    name,
    subject: prev.subject || name.replace(/\s*·.*$/, ''),
    clusters: clusters.size,
    points: pts.length,
    edges: edges.length,
    sizeKB: Math.round(bytes / 1024),
    heavy: pts.length > 4000 || bytes > 2 * 1024 * 1024,
    builtAt: builtAt ? new Date(builtAt).toISOString().slice(0, 10) : (prev.builtAt || ''),
    subtitle: data.subtitle || '',
    summary: prev.summary || data.subtitle || '',
    spec: prev.spec || (fs.existsSync(path.join(DATA_DIR, '_src', `${slug}.spec.json`)) ? `_src/${slug}.spec.json` : ''),
  });
}

// 由小到大：小星云一开就懂，超大那份自然排在最后
items.sort((a, b) => a.points - b.points || a.slug.localeCompare(b.slug));

const out = {
  version: 2,
  generatedAt: new Date().toISOString(),
  note: '概念星云目录，由 scripts/build-datastore-index.mjs 扫描 datastore/*.json 生成。页面「数据」按钮读的就是这份。',
  items,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');

console.log(`✓ 数据源 ${items.length} 个 → ${path.relative(ROOT, OUT)}`);
for (const it of items) {
  console.log(`  ${String(it.points).padStart(6)} 点 ${String(it.edges).padStart(6)} 线  ${String(it.sizeKB).padStart(6)} KB  ${it.file}${it.heavy ? '  (重)' : ''}`);
}
if (problems.length) {
  console.log('\n⚠ 有文件没进清单：');
  problems.forEach((p) => console.log('  ' + p));
}
