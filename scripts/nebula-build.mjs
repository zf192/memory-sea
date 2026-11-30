// 概念星云构建器：把一份「提纲式 spec」展开成 data/scene.json 同构的 JSON。
//
// 为什么要这一层：手写完整 scene.json 时最容易错的是 id、边指向、stats 三者对不上；
// 而这三样恰好全是机械活。这里只让模型写「讲什么」（cluster / chain / step / fact / link），
// 剩下的 id、逻辑序 t、推导边、权重、统计一律自动生成。
//
// 用法：
//   node scripts/nebula-build.mjs datastore/_src/xxx.spec.json
//   node scripts/nebula-build.mjs datastore/_src/xxx.spec.json --out datastore/xxx.json
//
// spec 形状（除 clusters 外全部可选）：
// {
//   "slug": "first-principles",
//   "name": "第一性原理 · 概念星云",
//   "baseT": "2026-01-01T00:00:00+08:00",     // 逻辑序的起点，只影响详情里的时间显示
//   "clusters": [{
//     "key": "存在论地基",                      // → cluster（星云团）
//     "topic": "ontology",                     // → topic，默认同 key
//     "chains": [{
//       "conv": "ousia",                       // → conv（恒星系），同一链一个
//       "star": { "text": "实体是……", "full": "长解释", "kw": ["实体","本质"] },
//       "steps": [{ "text": "……", "full": "…", "kw": [],
//                   "facts": [{ "text": "……" }] }]
//     }]
//   }],
//   "links": [["ousia", "hyle#p1", 0.6, "topic"]]   // 额外边：句柄 = conv 或 conv#p2 / conv#f2
// }

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const argv = process.argv.slice(2);
const specPath = argv.find((a) => !a.startsWith('--'));
if (!specPath) {
  console.error('用法: node scripts/nebula-build.mjs <spec.json> [--out datastore/<slug>.json]');
  process.exit(2);
}
const outIdx = argv.indexOf('--out');
const outArg = outIdx >= 0 ? argv[outIdx + 1] : '';

const spec = JSON.parse(fs.readFileSync(path.resolve(specPath), 'utf8'));
if (!Array.isArray(spec.clusters) || !spec.clusters.length) {
  console.error('spec 里没有 clusters —— 至少给一个星云团');
  process.exit(2);
}

const slug = spec.slug || path.basename(specPath).replace(/\.spec\.json$/i, '').replace(/\.json$/i, '');
const outFile = path.resolve(root, outArg || `datastore/${slug}.json`);

// 逻辑序：地基在前、上层在后，按书写顺序递增；顺序/倒序遨游就等于「由根到叶」
const BASE_T = Date.parse(spec.baseT || '2026-01-01T00:00:00+08:00');
const STEP_MS = 37 * 60 * 1000;

const points = [];
const edges = [];
const handles = new Map();
let clock = 0;

const clampScore = (n) => Math.max(0.15, Math.min(1.05, Math.round(n * 1000) / 1000));

// 同一对点只留一条边：链内边、同团串边、手写 link 很容易撞车，撞了视觉上是双重叠线
const pairs = new Set();
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function addPoint({ node, kind, kindLabel, weight, cluster, conv, sourceType, hostId, depth, handle }) {
  const id = `${slug}:${conv}:${points.length + 1}`;
  const point = {
    id,
    t: BASE_T + clock * STEP_MS,
    kind,
    kindLabel,
    topic: node.topic || cluster,
    text: String(node.text || '').trim(),
    weight,
    keywords: Array.isArray(node.kw) ? node.kw.slice(0, 6) : [],
    source: { type: sourceType, id: conv },
    conv,
    folder: '',
    cluster,
    timeLabel: `第 ${depth} 层 · ${cluster}`,
  };
  if (node.full) point.full = String(node.full);
  if (hostId) point.hostId = hostId;
  clock += 1;
  points.push(point);
  if (handle) handles.set(handle, id);
  return point;
}

function link(a, b, score, kind) {
  if (!a || !b || a === b) return;
  const key = pairKey(a, b);
  if (pairs.has(key)) return;           // 重复的边直接吞掉，分数不累加
  pairs.add(key);
  edges.push({ a, b, score: clampScore(score), kind });
}

let clusterOrder = 0;
for (const cluster of spec.clusters) {
  const clusterKey = cluster.key || `星云 ${clusterOrder + 1}`;
  clusterOrder += 1;
  const starsOfCloud = [];
  for (const chain of cluster.chains || []) {
    const conv = chain.conv || `${slug}-c${clusterOrder}-${(chain.star && chain.star.text || '').length}`;
    const star = addPoint({
      node: chain.star || {}, kind: 'conclusion', kindLabel: spec.labels?.axiom || '公理',
      weight: 3, cluster: clusterKey, conv, sourceType: 'axiom', depth: 1, handle: conv,
    });
    starsOfCloud.push(star.id);
    let prev = star.id;
    (chain.steps || []).forEach((step, si) => {
      const planet = addPoint({
        node: step, kind: 'event', kindLabel: spec.labels?.mechanism || '机制',
        weight: 2, cluster: clusterKey, conv, sourceType: 'principle', hostId: star.id,
        depth: 2, handle: `${conv}#p${si + 1}`,
      });
      link(prev, planet.id, 1.0 - si * 0.06, 'derive');   // 往下推：越远越弱一点
      if (si > 0) link(star.id, planet.id, 0.86, 'derive'); // 每级机制都挂着这条公理，而不是只有第一级
      prev = planet.id;
      (step.facts || []).forEach((fact, fi) => {
        const sat = addPoint({
          node: fact, kind: 'fact', kindLabel: spec.labels?.instance || '实例',
          weight: 1, cluster: clusterKey, conv, sourceType: 'instance',
          hostId: planet.id, depth: 3, handle: `${conv}#f${si + 1}.${fi + 1}`,
        });
        link(planet.id, sat.id, 0.72, 'evidence');          // 证据撑住机制
      });
    });
  }
  // 同一个星云团里的恒星串一串：不然每团都是几颗互不相干的孤星
  for (let i = 1; i < starsOfCloud.length; i += 1) link(starsOfCloud[i - 1], starsOfCloud[i], 0.5, 'topic');
}

// 额外边：跨星云/跨链的骨架，句柄写成 "conv" 或 "conv#p2" / "conv#f2.1"
for (const [from, to, score, kind] of spec.links || []) {
  const a = handles.get(from) || from;
  const b = handles.get(to) || to;
  if (!handles.has(from)) console.warn(`  警告：link 起点没找到句柄 ${from}`);
  if (!handles.has(to)) console.warn(`  警告：link 终点没找到句柄 ${to}`);
  link(a, b, Number(score) || 0.5, kind || 'topic');
}

// 统计：页面 HUD 直接读这一层
const tally = (key) => points.reduce((acc, p) => { acc[p[key]] = (acc[p[key]] || 0) + 1; return acc; }, {});
const ts = points.map((p) => p.t);
const scene = {
  ok: true,
  name: spec.name || `${slug} · 概念星云`,
  subtitle: spec.subtitle || '',
  builtAt: Date.now(),
  points,
  edges,
  stats: {
    total: points.length,
    edges: edges.length,
    byKind: tally('kind'),
    byTopic: tally('topic'),
    byCluster: tally('cluster'),
    focusCount: 0,
    span: { from: Math.min(...ts), to: Math.max(...ts) },
    generatedAt: Date.now(),
  },
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(scene));

const deg = new Map();
for (const e of edges) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
const maxDeg = Math.max(...deg.values());
const kb = (Buffer.byteLength(JSON.stringify(scene)) / 1024).toFixed(0);

console.log(`星云团 ${spec.clusters.length} · 恒星系 ${new Set(points.map((p) => p.conv)).size} · 点 ${points.length} · 边 ${edges.length}`);
console.log(`点边比 ${(edges.length / points.length).toFixed(2)} · 最大度 ${maxDeg} · ${kb} KB`);
console.log(`写入 ${path.relative(root, outFile)}`);
if (maxDeg > 7) console.warn(`⚠ 有点度数 ${maxDeg}，那个点周围的线会糊成一圈`);
