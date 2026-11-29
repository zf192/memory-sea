#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 WorkBuddy 本地对话记录 + 产物索引 + 会话标题，装配成 3d-memory-sea 的输入数据。

输入：
  ~/.workbuddy/projects/*/*.jsonl   对话流水（message / function_call / ...）
  ~/.workbuddy/artifact-index/*.json 产物索引
  ~/.workbuddy/workbuddy.db          sessions 表（标题、时间、工作目录）
输出：
  memory-sea/data/memory.json       { longTerm, messages, diaries, name }
"""
import json, glob, os, re, sqlite3, collections, datetime, hashlib, sys

HOME = os.path.expanduser('~')
WB = os.path.join(HOME, '.workbuddy')
OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'memory.json'))

# ---------- 主题词典：命中词最多者胜，越具体的越靠前 ----------
TOPICS = [
    ('设计生图', ['海报', '配色', 'logo', '标志', '封面', '插画', '生图', '出图', '渲染图', '效果图',
                '户型图', '装修', '视觉', '排版设计', '设计风格', 'UI', 'ui设计', '品牌视觉']),
    ('幻灯片', ['ppt', 'PPT', 'Ppt', '幻灯片', '演示文稿', '课件', '路演', '汇报页', '排版美化', '版面']),
    ('视频音频', ['视频', '剪辑', 'mp4', '配音', '字幕', '音乐', '音频', 'tts', 'TTS', '语音', '配乐',
                'mv', 'MV', '运镜', 'BGM']),
    ('网页交互', ['网页', 'html', 'HTML', '动画', '特效', '大屏', '可视化', 'css', 'CSS', '组件',
                '复刻', '落地页', '官网', '响应式', 'canvas']),
    ('智能体', ['智能体', 'agent', 'Agent', '大模型', 'prompt', 'Prompt', '提示词', 'MCP', 'mcp',
              'skill', 'Skill', '扣子', '工作流', 'rag', 'RAG', 'token', '微调', '模型能力', 'codebuddy',
              'CodeBuddy', 'cursor', 'Cursor']),
    ('代码开发', ['代码', '报错', 'bug', 'Bug', '函数', '接口', '部署', 'npm', 'npx', 'node', 'Node',
                'python', 'Python', 'react', 'React', '前端', '后端', '数据库', '脚本', '重构',
                '性能', '架构', 'api', 'API', 'git', '编译', '依赖', '服务端']),
    ('数据表格', ['数据', '统计', '报表', '表格', 'excel', 'Excel', 'csv', 'CSV', '指标', '图表',
                '走势', '透视', '对账', '台账', '爬取', '清洗']),
    ('商业运营', ['运营', '营销', '电商', '抖音', '直播', '品牌', '转化', '增长', '竞品', '商业',
                '推广', '私域', '获客', '内容策略', '投放']),
    ('产品原型', ['原型', 'saas', 'SaaS', 'erp', 'ERP', 'crm', 'CRM', 'oa', 'OA', '需求', '产品',
                '功能设计', '租户', '架构图', '时序图', '流程图', '界面对比']),
    ('调研科普', ['调研', '背调', '了解', '对比', '介绍', '是什么', '为什么', '区别', '有哪些',
                '怎么选', '科普', '现状', '背景', '选型', '产业链', '赛道', '行业', '影响',
                '原理', '历史', '冷知识', '讲讲', '趋势', '格局', '上下游', '位置']),
    ('金融投资', ['股票', '基金', '金价', '投资', '行情', '财报', '估值', '加密货币', '比特币',
                '美股', 'A股', '量化', '期货', '组合']),
    ('3D互动', ['3d', '3D', '模拟器', 'three', 'Three', '建模', '场景搭建', '游戏', '拼豆',
              '交互装置', '数字孪生']),
    ('学习成长', ['学习', '论文', '课程', '读书', '知识点', '笔记', '考', '理解', '教程', '入门',
                '方法论', '复盘']),
    ('环境工具', ['安装', '配置', '服务器', '环境', '插件', '网盘', '终端', '权限', '报错修复',
                '迁移', '备份', '版本']),
    ('生活健康', ['健康', '医院', '药', '饮食', '睡眠', '运动', '天气', '过敏', '体检', '症状',
                '荨麻疹', '作息']),
    ('职业规划', ['简历', '面试', '招聘', '求职', '跳槽', '实习', '职业', '岗位', '背调公司']),
]

ART_TOPIC_BY_EXT = {
    '.md': '文档', '.docx': '文档', '.doc': '文档', '.pdf': '文档', '.txt': '文档',
    '.ppt': '幻灯片', '.pptx': '幻灯片',
    '.xlsx': '数据表格', '.xls': '数据表格', '.csv': '数据表格',
    '.html': '网页交互', '.htm': '网页交互', '.css': '网页交互',
    '.png': '图片', '.jpg': '图片', '.jpeg': '图片', '.webp': '图片', '.svg': '图片', '.gif': '图片',
    '.mp4': '视频音频', '.mov': '视频音频', '.webm': '视频音频',
    '.mp3': '视频音频', '.wav': '视频音频', '.m4a': '视频音频',
    '.glb': '3D互动', '.gltf': '3D互动', '.obj': '3D互动',
    '.js': '代码开发', '.mjs': '代码开发', '.ts': '代码开发', '.tsx': '代码开发',
    '.jsx': '代码开发', '.py': '代码开发', '.json': '代码开发', '.sh': '代码开发',
    '.go': '代码开发', '.rs': '代码开发', '.java': '代码开发', '.yml': '代码开发',
}

sys_topic_hits = collections.Counter()

# 永久排除：不想进海的会话与内容（重建时也不会回来）
EXCLUDE_SESSION_IDS = {
    'a66ddbf5-01a2-480b-8b10-f02333395cab',
    '2119474978046615552',
}
EXCLUDE_RE = re.compile(r'龟头|渗液|荨麻疹|pornhub|porn|PornHub')


def scrub_diary(text):
    """日记是我生成的摘要：把命中排除词的那一小段剔掉，其余照留。"""
    chunks = re.split(r'(；| / |。)', text or '')
    kept = [c for c in chunks if c in ('；', ' / ', '。') or not EXCLUDE_RE.search(c)]
    out = ''.join(kept)
    out = out.replace('；；', '；').replace('；。', '。').replace('； /', ' /')
    return out.strip('； ')

# 兜底：话题词命中不了时，看「这句话在干什么」。工作流里的旁白比闲聊多得多。
DOING_RULES = [
    ('排查修复', re.compile(r'报错|失败|异常|修复|排查|不生效|崩溃|超时|错位|缺失|bug|Bug|debug|无法|不通|溢出|修复了|核实|核对|不一致|不对|偏差|复核')),
    ('交付完成', re.compile(r'已(完成|生成|保存|修复|更新|导出|写入)|搞定|跑通|通过了|交付|成功了|渲染成功|构建成功')),
    ('方案讨论', re.compile(r'[?？]|请确认|要不要|建议|方案|思路|计划|评估|判断|核心|取舍|权衡|选型')),
    ('构建实现', re.compile(r'生成|构建|实现|搭建|渲染|创建|写入|安装|部署|运行|读取|整理|改造|重构|补充|调整|重做|补齐|拆分|批量|开始|接着|再修')),
]


def classify(text, default='日常'):
    t = text or ''
    best, best_hit = '', 0
    for topic, words in TOPICS:
        hit = sum(1 for w in words if w in t)
        if hit > best_hit:
            best, best_hit = topic, hit
    if best:
        sys_topic_hits[best] += 1
        return best
    for topic, pat in DOING_RULES:
        if pat.search(t):
            sys_topic_hits[topic] += 1
            return topic
    return default


# ---------- 会话元数据 ----------
def load_sessions():
    db = os.path.join(WB, 'workbuddy.db')
    out = {}
    if not os.path.exists(db):
        return out
    con = sqlite3.connect('file:%s?mode=ro' % db.replace('\\', '/'), uri=True)
    cols = 'id, title, custom_title, created_at, updated_at, cwd, expert_id, model'
    for r in con.execute('select %s from sessions' % cols):
        out[r[0]] = {
            'id': r[0], 'title': (r[2] or r[1] or '').strip(), 'title_raw': (r[1] or '').strip(),
            'createdAt': r[3], 'updatedAt': r[4], 'cwd': r[5] or '', 'expert': r[6] or '', 'model': r[7] or '',
        }
    con.close()
    return out


# ---------- 对话流水 ----------
SYSTEM_TAG_RE = re.compile(r'<system-reminder[\s\S]*?</system-reminder>', re.I)
USER_QUERY_RE = re.compile(r'<user_query>([\s\S]*?)</user_query>', re.I)
FENCE_RE = re.compile(r'```[a-zA-Z0-9+#\-]*\n?')
NOISE_RE = re.compile(
    r'^(继续|请继续|请继续执行任务|继续执行|继续吧|interrupted by user|\[interrupted|'
    r'caveat:|this topic is currently outside|ok|好的|收到|嗯+)[。！!.\s]*$', re.I)


def clean_text(s):
    s = SYSTEM_TAG_RE.sub(' ', s or '')
    s = FENCE_RE.sub(' ', s)
    s = re.sub(r'!\[[^\]]*\]\([^)]*\)', ' ', s)          # 图片
    s = re.sub(r'\[([^\]]{1,40})\]\([^)]*\)', r'\1', s)   # 链接留文字
    s = re.sub(r'https?://\S+', ' ', s)
    s = re.sub(r'<[^>]{1,60}>', ' ', s)
    s = re.sub(r'[#*>`|]{1,}', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s


def clean_title(t):
    t = re.sub(r'https?://\S+', '', t or '')
    t = re.sub(r'\s+', ' ', t).strip(' -—·|,，、')
    return t[:80]


def blocks_text(content, want):
    if isinstance(content, str):
        return content
    out = []
    if isinstance(content, list):
        for b in content:
            if isinstance(b, dict) and b.get('type') in want:
                out.append(b.get('text') or '')
    return '\n'.join(out)


def read_conversations():
    msgs = []
    titles = {}
    files = glob.glob(os.path.join(WB, 'projects', '*', '*.jsonl'))
    for path in files:
        session = os.path.splitext(os.path.basename(path))[0]
        try:
            fh = open(path, encoding='utf-8', errors='replace')
        except OSError:
            continue
        seen = set()
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                d = json.loads(line)
            except Exception:
                continue
            typ = d.get('type')
            sid = d.get('sessionId') or session
            if sid in EXCLUDE_SESSION_IDS:
                continue
            if typ == 'ai-title':
                t = (d.get('title') or (d.get('meta') or {}).get('title') or '').strip()
                if t:
                    titles.setdefault(sid, t)
                continue
            if typ != 'message':
                continue
            role = d.get('role')
            raw = blocks_text(d.get('content'), ('input_text', 'text') if role == 'user' else ('output_text', 'text'))
            if not raw:
                continue
            if role == 'user':
                m = USER_QUERY_RE.search(raw)
                text = clean_text(m.group(1) if m else raw)
                if not text or len(text) < 4:
                    continue
                if NOISE_RE.match(text) or 'tool_use_id' in text[:80]:
                    continue
                msgs.append({
                    'sender': 'owner', 'isOwner': True, 'text': text,
                    'at': int(d.get('timestamp') or 0), 'session': sid,
                })
            elif role == 'assistant':
                text = clean_text(raw)
                if len(text) < 16:
                    continue
                if NOISE_RE.match(text) or text.lower().startswith('this topic is currently outside'):
                    continue
                key = text[:60]
                if key in seen:
                    continue
                seen.add(key)
                msgs.append({
                    'sender': 'assistant', 'isSelf': True, 'text': text,
                    'at': int(d.get('timestamp') or 0), 'session': sid,
                })
        fh.close()
    msgs.sort(key=lambda m: m['at'] or 0)
    # 逐字重复的话（网络错误、模板化回复）在海里只需要一颗星
    dedup, seen_text = [], set()
    for m in msgs:
        key = m['text'][:48]
        if key in seen_text:
            continue
        seen_text.add(key)
        dedup.append(m)
    return dedup, titles


# ---------- 产物 ----------
NOISE_ARTIFACT = re.compile(r'^(thumbs|dir-\d+|sk\d*|screenshot|image|frame|shot|tmp)[\w\-\.]*$', re.I)


def load_artifacts():
    items = {}
    for f in glob.glob(os.path.join(WB, 'artifact-index', '*.json')):
        try:
            d = json.load(open(f, encoding='utf-8'))
        except Exception:
            continue
        for a in d.get('artifacts', []):
            name = (a.get('name') or '').strip()
            if not name:
                continue
            meta = a.get('_meta') or {}
            src = meta.get('sourceTool') or ''
            ctype = a.get('contentType') or 'file'
            ext = os.path.splitext(name)[1].lower()
            stem = os.path.splitext(name)[0]
            # 过滤掉大量过程性截图（WorkspaceWatcher 抓的临时渲染图）
            if src == 'WorkspaceWatcher' and ctype == 'image':
                continue
            if NOISE_ARTIFACT.match(stem):
                continue
            key = (stem, ext)
            prev = items.get(key)
            ts = int(a.get('createdAt') or a.get('updatedAt') or 0)
            if prev and prev['ts'] >= ts:
                continue
            items[key] = {
                'name': name, 'ext': ext, 'type': ctype, 'src': src,
                'size': int(a.get('size') or 0), 'ts': ts,
                'conv': (meta.get('ownerConversationId') or ''),
            }
    return sorted(items.values(), key=lambda x: x['ts'])


def human_size(n):
    if n <= 0:
        return ''
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return ('%d %s' % (n, unit)) if unit == 'B' else ('%.1f %s' % (n, unit))
        n /= 1024.0


# ---------- 装配 ----------
def main():
    sessions = load_sessions()
    msgs, ai_titles = read_conversations()
    arts = load_artifacts()
    print('会话 %d / 消息 %d / 产物 %d' % (len(sessions), len(msgs), len(arts)))

    long_term = []

    # 1) 会话标题 → 结论点（每场对话的「主线」）
    for sid, s in sessions.items():
        title = clean_title(s['title'] or ai_titles.get(sid, ''))
        if not title or title in ('空内容', '新对话', 'New chat'):
            continue
        ts = s['createdAt'] or 0
        long_term.append({
            'id': 'lt-session-%s' % sid[:8],
            'text': '对话 · %s' % title[:150],
            'topic': classify(title),
            'kind': 'conclusion',
            'confirmed': True,
            'createdAt': ts,
            'lastMentionAt': s['updatedAt'] or ts,
        })

    # 2) 产物 → 事实点
    for i, a in enumerate(arts):
        label = ART_TOPIC_BY_EXT.get(a['ext'], '文件')
        size = human_size(a['size'])
        text = '产出 · %s' % a['name']
        if size:
            text += '（%s）' % size
        long_term.append({
            'id': 'lt-art-%03d' % i,
            'text': text[:150],
            'topic': label if label != '文件' else classify(a['name']),
            'kind': 'fact',
            'confirmed': True,
            'createdAt': a['ts'] or 0,
            'lastMentionAt': a['ts'] or 0,
        })

    # 3) 日记：每天一段回顾（对话数 / 产物数 / 主线）
    by_day = collections.defaultdict(lambda: {'msgs': [], 'arts': 0, 'titles': []})
    for m in msgs:
        if not m['at']:
            continue
        day = datetime.date.fromtimestamp(m['at'] / 1000).isoformat()
        by_day[day]['msgs'].append(m)
    for a in arts:
        if not a['ts']:
            continue
        day = datetime.date.fromtimestamp(a['ts'] / 1000).isoformat()
        by_day[day]['arts'] += 1
    for sid, s in sessions.items():
        if not s['createdAt']:
            continue
        day = datetime.date.fromtimestamp(s['createdAt'] / 1000).isoformat()
        t = clean_title(s['title'] or ai_titles.get(sid, ''))
        if t and t not in ('空内容', '新对话'):
            by_day[day]['titles'].append(t)

    diaries = []
    for day in sorted(by_day):
        info = by_day[day]
        asks = [m for m in info['msgs'] if m.get('isOwner')]
        if not asks:
            continue
        topics = collections.Counter(classify(m['text']) for m in asks)
        main = [t for t, _ in topics.most_common(4)]
        lines = ['这一天我在 %d 场对话里接了 %d 次提问，留下 %d 个产物。' % (
            len(set(info['titles'])) or 1, len(asks), info['arts'])]
        if main:
            lines.append('主要在做：%s。' % '、'.join(main))
        if info['titles']:
            lines.append('主线：' + '；'.join(info['titles'][:8]) + '。')
        sample = [m['text'][:70] for m in asks][:6]
        if sample:
            lines.append('原话还记得几句：' + ' / '.join(sample) + '。')
        diaries.append({'date': day, 'text': ' '.join(lines)[:1200], 'createdAt': int(
            datetime.datetime.fromisoformat(day + 'T23:30:00').timestamp() * 1000)})

    # 消息补 topic（前端簇名直接用中文主题）
    for m in msgs:
        m['topic'] = classify(m['text'])
        m.pop('session', None)

    # 出口统一过滤：排除名单命中的内容一律不落盘
    long_term = [x for x in long_term if not EXCLUDE_RE.search(x['text'])]
    msgs = [m for m in msgs if not EXCLUDE_RE.search(m['text'])]
    for d in diaries:
        d['text'] = scrub_diary(d['text'])

    data = {
        'name': 'WorkBuddy 记忆海',
        'longTerm': long_term,
        'messages': msgs,
        'diaries': diaries,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False)

    print('longTerm %d（标题 %d + 产物 %d）/ messages %d / diaries %d' % (
        len(long_term), sum(1 for x in long_term if x['kind'] == 'conclusion'),
        sum(1 for x in long_term if x['kind'] == 'fact'), len(msgs), len(diaries)))
    print('主题分布：', collections.Counter(x['topic'] for x in long_term).most_common(8))
    print('消息主题：', collections.Counter(m['topic'] for m in msgs).most_common(8))
    print('写入', OUT, '%.1f MB' % (os.path.getsize(OUT) / 1e6))


if __name__ == '__main__':
    main()
