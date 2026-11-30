// 概念星云校验器：检查一份 JSON 能不能被 workbuddy-sea 页面正确画出来。
//
//   node scripts/validate-nebula.mjs datastore/first-principles.json
//
// 退出码 0 = 可用；1 = 有硬错误（页面会画歪或画不出来）；警告不影响退出码。

import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('用法: node scripts/validate-nebula.mjs <scene.json>');
  process.exit(2);
}
const abs = path.resolve(file);
const raw = fs.readFileSync(abs, 'utf8');
let scene;
try { scene = JSON.parse(raw); } catch (error) {
  console.error(`✗ 不是合法 JSON：${error.message}`);
  process.exit(1);
}

const errors = [];
const warns = [];
const fail = (m) => errors.push(m);
const warn = (m) => warns.push(m);

const points = scene.points;
if (!Array.isArray(points) || !points.length) fail('缺 points 数组，或数组是空的');
if (!Array.isArray(scene.edges)) fail('缺 edges 数组');
if (!scene.stats) warn('缺 stats —— 页面会按真实点数/线数兜底，但 HUD 会少几项');

const list = Array.isArray(points) ? points : [];
const edges = Array.isArray(scene.edges) ? scene.edges : [];

// ---- 点 ----
const ids = new Set();
const dup = [];
for (const p of list) {
  if (!p || typeof p !== 'object') { fail('points 里有非对象项'); continue; }
  if (!p.id) fail(`有点没有 id：${String(p.text || '').slice(0, 20)}`);
  else if (ids.has(p.id)) dup.push(p.id);
  else ids.add(p.id);

  if (!p.cluster) fail(`${p.id} 缺 cluster —— 会掉进「杂项」或按 topic 成团`);
  if (p.kind === 'conclusion' && !p.conv) fail(`${p.id} 是恒星但缺 conv —— 每个恒星系需要一条主线`);
  if (p.kind === 'event' && !p.conv) warn(`${p.id} 是行星但缺 conv，会被当成散点撒在星云里`);
  if (!p.text) fail(`${p.id} 没有 text`);
  else if (String(p.text).length > 40) warn(`${p.id} 的 text ${String(p.text).length} 字，卡片上会截断（长解释放 full）`);
  if (p.weight == null) warn(`${p.id} 缺 weight，按 1 处理`);
  else if (p.weight < 1 || p.weight > 3) fail(`${p.id} 的 weight ${p.weight} 超出 1~3`);
  if (!Array.isArray(p.keywords)) warn(`${p.id} 缺 keywords —— 详情面板的标签行会是空的`);
}
if (dup.length) fail(`id 重复 ${dup.length} 个，例如 ${dup[0]}`);

// ---- 边 ----
const deg = new Map();
const kinds = {};
let dangling = 0;
for (const e of edges) {
  if (!e || !ids.has(e.a) || !ids.has(e.b)) { dangling += 1; continue; }
  if (e.a === e.b) fail(`自环边 ${e.a}`);
  deg.set(e.a, (deg.get(e.a) || 0) + 1);
  deg.set(e.b, (deg.get(e.b) || 0) + 1);
  kinds[e.kind || '未标'] = (kinds[e.kind || '未标'] || 0) + 1;
  if (typeof e.score !== 'number') warn(`边 ${e.a}→${e.b} 没有 score`);
  else if (e.score < 0.15 || e.score > 1.05) warn(`边 ${e.a}→${e.b} 的 score ${e.score} 超出 0.15~1.05`);
}
if (dangling) fail(`${dangling} 条边指向不存在的 id —— 页面会直接丢掉它们`);

// ---- 形状 ----
const byKind = {};
const byCluster = {};
const byConv = {};
for (const p of list) {
  byKind[p.kind || '未标'] = (byKind[p.kind || '未标'] || 0) + 1;
  byCluster[p.cluster || '未标'] = (byCluster[p.cluster || '未标'] || 0) + 1;
  if (p.conv) byConv[p.conv] = (byConv[p.conv] || 0) + 1;
}
for (const k of Object.keys(byKind)) {
  if (!['conclusion', 'event', 'fact', 'feeling', 'plan'].includes(k)) {
    warn(`kind ${k} 不是页面内置类型，会按 ${k} 原样显示，半径按 1.1 处理`);
  }
}
const lone = list.filter((p) => !deg.get(p.id));
if (lone.length) warn(`${lone.length} 个孤立点（没有任何连线）`);
const maxDeg = deg.size ? Math.max(...deg.values()) : 0;
if (maxDeg > 7) warn(`最大度 ${maxDeg}，这个点周围会糊成一圈线（页面照样画，只是看不清）`);
const ratio = list.length ? edges.length / list.length : 0;
if (ratio < 1.4) warn(`点边比 ${ratio.toFixed(2)}，线太稀，星云会显得散`);
if (ratio > 2.6) warn(`点边比 ${ratio.toFixed(2)}，线太密，会糊成一团`);
const clusters = Object.keys(byCluster).length;
if (clusters < 2) warn('只有一个星云团 —— 视觉上就一大坨，至少 3 个才像星图');
if (clusters > 10) warn(`${clusters} 个星云团，太多会互相挤，建议合并到 3~8 个`);
if (list.length < 40) warn(`只有 ${list.length} 个点，偏空；建议 80~400`);
if (list.length > 800) warn(`${list.length} 个点，滚动和遨游都会明显变慢`);

// ---- 报告 ----
const kb = (Buffer.byteLength(raw) / 1024).toFixed(0);
console.log(`\n${path.basename(abs)} · ${kb} KB`);
console.log(`点 ${list.length} · 边 ${edges.length} · 点边比 ${ratio.toFixed(2)} · 最大度 ${maxDeg} · 平均度 ${(edges.length * 2 / Math.max(1, list.length)).toFixed(1)}`);
console.log(`分布 ${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(' / ')}`);
console.log(`恒星系 ${Object.keys(byConv).length} 个`);
console.log(`星云团 ${clusters} 个`);
Object.entries(byCluster).sort((a, b) => b[1] - a[1])
  .forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));
if (Object.keys(kinds).length) console.log(`边类型 ${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(' / ')}`);

if (warns.length) { console.log('\n警告：'); warns.slice(0, 12).forEach((w) => console.log('  · ' + w)); }
if (errors.length) {
  console.log('\n错误：');
  errors.slice(0, 12).forEach((e) => console.log('  ✗ ' + e));
  console.log(`\n✗ 不可用（${errors.length} 个错误）`);
  process.exit(1);
}
console.log(`\n✓ 可用${warns.length ? `（${warns.length} 条警告）` : ''} —— 可直接拖进 workbuddy-sea-AutoView-withoutJson.html`);
