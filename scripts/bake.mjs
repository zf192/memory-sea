// 把 data/memory.json 烘进 index.html，产出可离线双击打开的单文件版本
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSceneService } from '../src/scene-service.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataFile = path.join(root, 'data', 'memory.json');
const outFile = path.join(root, 'workbuddy-sea.html');

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const scene = createSceneService({ data }).scene();
const payload = JSON.stringify(scene);

let html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const marker = '<script>\n(() => {';
if (!html.includes(marker)) throw new Error('找不到主脚本入口，index.html 结构变了');
// 页面会周期性重新拉 /api/scene；离线版直接把请求接到烘好的数据上
const shim = `<script>
window.__SCENE__ = ${payload};
(() => {
  const orig = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.includes('/api/scene') || url.includes('/api/rebuild')) {
      const body = url.includes('/api/rebuild') ? { ok: true } : window.__SCENE__;
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));
    }
    return orig ? orig(input, init) : Promise.reject(new Error('offline'));
  };
})();
</script>
${marker}`;
html = html.replace(marker, shim);
html = html.replace(
  "const res = await fetch('/api/scene');",
  "const res = window.__SCENE__ ? { json: async () => window.__SCENE__ } : await fetch('/api/scene');",
);
fs.writeFileSync(outFile, html);

console.log(`点数 ${scene.stats.total} / 边 ${scene.stats.edges} / 簇 ${Object.keys(scene.stats.byCluster).length}`);
console.log('写出', outFile, (fs.statSync(outFile).size / 1e6).toFixed(2) + ' MB');
