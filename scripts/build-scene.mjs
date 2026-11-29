// 只重烘 data/scene.json —— 给「外置数据版」页面（workbuddy-sea-AutoView-withoutJson.html）用。
// 不碰任何单文件 HTML：HTML 只管渲染，数据换了页面刷新就是新的。
//
// 前置：先跑 build_memory.py（重新采集）和 enrich.mjs（补 conv / folder），
// 否则这里读到的还是上一次的 memory.json。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSceneService } from '../src/scene-service.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataFile = path.join(root, 'data', 'memory.json');
const outFile = path.join(root, 'data', 'scene.json');

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const started = Date.now();
const scene = createSceneService({ data }).scene();
const payload = JSON.stringify(scene);
fs.writeFileSync(outFile, payload);

const s = scene.stats || {};
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`点数 ${s.total} · 边 ${s.edges} · 用时 ${Date.now() - started}ms`);
console.log(`分布 ${Object.entries(s.byKind || {}).map(([k, v]) => `${k} ${v}`).join(' / ')}`);
console.log(`写入 ${outFile} ${kb(Buffer.byteLength(payload))}`);
