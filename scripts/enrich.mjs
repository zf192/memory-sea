// 给每个点补上「归属哪场对话」和「产物在哪个文件夹」，供前端分组、遨游和高亮用。
// 只读 artifact-index（产物索引）与已有的 data/memory.json，不碰对话流水。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataFile = path.join(root, 'data', 'memory.json');
const indexPath = path.join(os.homedir(), '.workbuddy', 'artifact-index');

const short = (id) => String(id || '').slice(0, 8);

function folderOf(uri) {
  if (!uri) return '';
  try {
    const p = decodeURIComponent(String(uri).replace(/^file:\/\/\//i, ''));
    // 桌面的东西单独算一类
    if (/^[A-Za-z]:[\\/]Users[\\/][^\\/]+[\\/]Desktop[\\/]/i.test(p)) return '桌面';
    // WorkBuddy/<项目>/… 或 WorkBuddy/spaces/<空间>/… 取那一层当文件夹
    const m = p.match(/WorkBuddy[\\/](?:spaces[\\/])?([^\\/]+)[\\/]/i);
    let name = m ? m[1] : path.basename(path.dirname(p));
    // 形如 2026_11_28_00-23-17 的工作区目录，换成好读的「工作区 11-28」
    const d = name.match(/^(\d{4})[-_](\d{2})[-_](\d{2})/);
    if (d) name = `工作区 ${d[2]}-${d[3]}`;
    return name;
  } catch {
    return '';
  }
}

// 1) 产物索引：名字 → 会话 + 文件夹
const artMeta = new Map();
for (const f of fs.readdirSync(indexPath).filter((n) => n.endsWith('.json'))) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(path.join(indexPath, f), 'utf8'));
  } catch {
    continue;
  }
  for (const a of doc.artifacts || []) {
    const name = String(a.name || '').trim();
    if (!name) continue;
    const meta = a._meta || {};
    artMeta.set(name.toLowerCase(), {
      conv: short(meta.ownerConversationId),
      folder: folderOf(a.uri),
    });
  }
}

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));

// 2) 长期记忆：主线取会话 id，产物按文件名查索引
let ltConv = 0;
let ltFolder = 0;
for (const entry of data.longTerm || []) {
  const id = String(entry.id || '');
  if (id.startsWith('lt-session-')) {
    entry.conv = short(id.slice('lt-session-'.length));
    ltConv += 1;
  } else if (id.startsWith('lt-art-')) {
    const m = String(entry.text || '').match(/^产出 · (.+?)(?:（|$)/);
    const meta = m ? artMeta.get(m[1].toLowerCase()) : null;
    entry.conv = meta?.conv || '';
    entry.folder = meta?.folder || '未归档';
    if (entry.conv) ltConv += 1;
    ltFolder += 1;
  }
}

// 3) 消息：落在哪场对话的时间窗里，就归哪场
const windows = (data.longTerm || [])
  .filter((e) => String(e.id).startsWith('lt-session-') && e.conv)
  .map((e) => ({ conv: e.conv, from: Number(e.createdAt) || 0, to: Number(e.lastMentionAt) || Number(e.createdAt) || 0 }))
  .sort((a, b) => a.from - b.from);

function convAt(t) {
  let best = '';
  for (const w of windows) {
    if (w.from <= t) best = w.conv;
    else break;
  }
  return best;
}

let msgConv = 0;
for (const msg of data.messages || []) {
  const t = Number(msg.at) || 0;
  msg.conv = convAt(t);
  if (msg.conv) msgConv += 1;
}

fs.writeFileSync(dataFile, JSON.stringify(data));
const folders = new Set((data.longTerm || []).filter((e) => e.folder).map((e) => e.folder));
console.log(`产物 ${ltFolder} 条（${folders.size} 个文件夹）/ 主线 ${ltConv} 条 / 消息 ${msgConv} 条已归属`);
console.log('文件夹 Top:', [...folders].slice(0, 8).join(' · '));
