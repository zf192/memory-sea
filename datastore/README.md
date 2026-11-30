# datastore · 概念星云

这个目录放**非记忆海**的星云数据：把概念、领域、事物按第一性原理拆开，做成同一套渲染契约的 JSON。

页面不区分「记忆」和「概念」—— 它只认 `points / edges / stats`，所以同一份文件既能当记忆海看，也能当知识星图看。

## 打开一份

```bash
cd memory-sea && python -m http.server 8123
```

- 本机：`http://127.0.0.1:8123/workbuddy-sea-AutoView-withoutJson.html?scene=datastore/first-principles.json`
- 线上：把 json 拖进页面，或 `…/workbuddy-sea-AutoView-withoutJson.html?scene=<可跨域的 json 地址>`

## 加一份

```bash
# 1) 写提纲（model 负责内容，见技能 concept-nebula）
vim datastore/_src/<slug>.spec.json
# 2) 展开成渲染契约（id / 逻辑序 / 各级边 / stats 自动生成）
node scripts/nebula-build.mjs datastore/_src/<slug>.spec.json
# 3) 校验
node scripts/validate-nebula.mjs datastore/<slug>.json
```

然后把条目写进 `index.json`。

## 约定

| 概念里的角色 | 字段 | 画成 |
|---|---|---|
| 一个维度 | `cluster` | 星云团 |
| 一条推导链 | `conv` | 恒星系 |
| 地基命题 | `kind: conclusion` + `weight: 3` | 恒星 |
| 推出的机制 | `kind: event` + `weight: 2` | 行星 |
| 实例 / 参数 | `kind: fact` + `hostId` | 卫星 |
| 推导 / 参照 / 证据 | `edges.kind` = `derive` / `topic` / `evidence` | 主题色 / 主题色 / 灰 |

`t` 是**逻辑序**不是真实时间：按书写顺序递增，页面里的「顺序 / 倒序」遨游等于「从地基往上 / 从上往下」。

扩展字段（页面可选读，不影响旧数据）：`kindLabel`（详情左上角）、`timeLabel`（时间位显示）、`full`（详情正文，`text` 只用于卡片）、`source.type` = `axiom / principle / mechanism / instance / evidence / reference`。

## 目录

- `_src/*.spec.json` —— 提纲源文件，改这个再重跑构建器
- `*.json` —— 生成结果，别手改（改了下次构建会被覆盖）
- `index.json` —— 目录
