# XMark AI

**AI-powered Chrome extension to sync, auto-categorize, and organize X (Twitter) bookmarks — inspired by Dewey and Tweetsmash.**

使用大模型对 X（Twitter）书签进行**极速、准确、批量**自动分类与新建文件夹归档的 Chrome Manifest V3 扩展。无需 X Premium 即可拥有无限本地分类文件夹与永久存档；拥有 X Premium 时还可将分好的类目**同步回 X 原生书签文件夹**。

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4F46E5)
![TypeScript](https://img.shields.io/badge/TypeScript-React%2019-0EA5E9)
![License](https://img.shields.io/badge/License-MIT-10B981)

---

## ✨ 核心特性

### 1. 一次性抓取全部 X 书签
- **事件驱动直跳触底翻页**：被动监听 `bookmark_timeline_v2` / `BookmarkFoldersSlice` 分页响应，完整保留长推文（`note_tweet`）、文章标题、引用推文、展开外链与媒体预览，并附 DOM 兜底抽取。
- **不限条数抓取**：无默认条数上限，自动追踪分页 `bottomCursor` 与空尾页，即使经过已同步过的旧书签页也会继续向后抓取。
- **HTTP 429 限流自愈**：检测到限流时不会提前假报完成，自动倒计时等待后继续续抓。
- **双入口控制**：`x.com/i/bookmarks` 右下角自愈浮窗 + Chrome 工具栏弹窗实时同步进度与暂停/停止。

### 2. 三阶段高速高准 LLM 分类引擎
- **Stage 0 · 0 Token 规则快分（`<1ms`）**：像 Tweetsmash Recipes 一样，先按域名（支持 `|` 或条件，如 `github.com|arxiv.org`）、作者句柄、话题标签或正文关键词瞬时归档。
- **Stage 1 · 抽样全局聚类（Taxonomy Bootstrap）**：冷启动无分类时自动抽样构建 5–14 个互斥清晰的初始分类体系，避免并发分类产生“AI / AI工具 / AI Tools / 人工智能”等碎片化目录。
- **Stage 2 · 微批次并发 Worker 池**：精简高信噪比摘要，默认 **15 条/批、3 路并发**（可调 5–30 条/批、1–6 路），每批完成立即写入本地 IndexedDB，支持暂停 / 继续 / 停止，并实时展示吞吐速度、ETA、Token 估算与新建分类。
- **同义去重 + 一键 AI 优化合并**：内置归一化与中英同义类目匹配，侧边栏提供 ✨ **AI 优化合并** 功能。

### 3. Dewey 风格审核流 & X 原生文件夹回写
- **审核确认模式（推荐）**：预览 AI 新建的分类（支持直接重命名）与每条置信度、分类依据，可「采纳高置信」或「全部采纳」。
- **极速直写模式**：自动创建带图标和配色的本地分类文件夹并实时放入。
- **同步分类到 X 原生文件夹（需 X Premium）**：通过你当前登录的 X 网页真实 UI 自动创建缺失文件夹（自动适配 X 的 25 字符上限）并通过 `Share → Add to Folder` 勾选归档——**绝不点击取消书签按钮**，支持断点续传，兼顾中英文 X 界面。
- **批量操作 & 锁定保护**：支持多选批量移动、导出、标记已读，以及锁定单条书签防止 AI 重跑覆盖。

### 4. Tweetsmash 风格检索、摘要与多格式导出
- **`⌘K` / `Ctrl+K` 瞬时搜索 & AI 问答检索**：全文毫秒搜索 + 基于本地书签库的自然语言 AI 问答（附可点击引用原帖卡片）。
- **智能阅读摘要（Digest）**：按近 7 天 / 30 天 / 全部汇总待读队列、高热度 Top 5、高频作者与主题占比，一键导出 Markdown 简报。
- **侧边栏伴侣 & 永久存档**：防删帖本地 IndexedDB 存储，支持 **JSON** 完整备份、**CSV（UTF-8 BOM，兼容 Excel / Notion）** 与 **Markdown（兼容 Obsidian）** 导出导入。
- **内置 24 条示例书签**：未打开 X 也可一键体验完整工作台与分类流程。

---

## 🧭 工作流程

```mermaid
flowchart LR
  X["X 书签页 (x.com/i/bookmarks)"] -->|"被动捕获 + 自动触底翻页"| DB["本地 IndexedDB 永久存档"]
  DB --> R["Stage 0: 0 Token 规则快分"]
  R --> T["Stage 1: 抽样聚类初始类目"]
  T --> B["Stage 2: 微批次并发 LLM 分类"]
  B --> Q["审核确认 / 极速直写"]
  Q --> L["本地分类库 · ⌘K AI 问答 · Digest"]
  Q -.->|"可选 (需 X Premium)"| XF["同步回 X 原生文件夹"]
```

---

## 📦 安装方式

### 方式一：直接下载 Release ZIP（推荐，免构建）

1. 前往 [Releases 页面](https://github.com/Juilemo/xmark-ai/releases/latest) 下载最新的 `xmark-ai-v*-chrome.zip`
2. 将压缩包解压到一个固定目录（目录下直接包含 `manifest.json`）
3. 打开浏览器扩展管理页：`chrome://extensions/`（Chrome / Edge / Arc / Brave 通用）
4. 开启右上角 **开发者模式** → 点击 **加载已解压的扩展程序** → 选择解压后的目录
5. 点击工具栏中的 **XMark AI** 图标打开工作台即可使用

### 方式二：从源码构建

环境要求：Node.js 20+（推荐 22 LTS）

```bash
git clone https://github.com/Juilemo/xmark-ai.git
cd xmark-ai
npm ci
npm run build
```

然后：
1. 打开浏览器扩展管理页：`chrome://extensions/`
2. 开启右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**，选择本项目生成的 `dist/` 目录
4. 点击工具栏中的 **XMark AI** 图标打开工作台：
   - 可点击 **「加载 24 条示例书签体验」** 立即预览；
   - 或打开 `https://x.com/i/bookmarks`，点击右下角浮窗（或工具栏弹窗）的 **「同步全部」** 抓取全部书签。

---

## 🤖 推荐高速模型配置

打开工作台 → **大模型设置**，直连你选择的模型服务商（BYOK，API Key 仅保存在本机 `chrome.storage.local`）：

| 服务商 | 推荐高速模型 | 特点 |
| --- | --- | --- |
| **DeepSeek** | `deepseek-chat` | 中文理解极准、性价比极高 |
| **Google Gemini** | `gemini-2.5-flash` / `gemini-2.5-flash-lite` | 吞吐超快、原生 JSON 输出 |
| **OpenAI** | `gpt-4.1-mini` / `gpt-4.1-nano` | 结构化输出稳定 |
| **硅基流动 SiliconFlow** | `Qwen/Qwen2.5-7B-Instruct` | 国内直连高速 |
| **Groq** | `llama-3.3-70b-versatile` | 极速推理 |
| **OpenRouter** | `google/gemini-2.5-flash` | 一键切换主流模型 |
| **智谱 GLM** | `glm-4-flash` | 免费高速 |
| **Anthropic Claude** | `claude-haiku-4-5-20251001` | 语义细腻准确 |
| **Ollama 本地模型** | `qwen2.5:7b` | 完全离线、零 API 成本 |
| **自定义 OpenAI 兼容** | 任意 | 兼容 OneAPI / NewAPI / vLLM / LM Studio |

---

## 🛠️ 开发与验证

```bash
npm run typecheck   # TypeScript 类型检查
npm test            # 核心解析、规则引擎、去重与批处理分类单元测试
npm run build       # 构建 Chrome MV3 扩展至 dist/
```

---

## 🔒 隐私与安全说明

- **纯本地存储**：所有书签、分类、笔记、规则与 API Key 均仅保存在你的浏览器本地（`IndexedDB` / `chrome.storage.local`），无任何第三方服务器中转。
- **不伪造凭据**：抓取书签仅在你访问 X 书签页时被动读取页面已加载的数据；同步回 X 原生文件夹则通过你当前登录页面的真实 UI 操作完成（绝不取消原有书签，也不会绕过 X Premium 限制）。
- **开源可审计**：仓库仅包含源码与构建脚本，不内置任何密钥。

---

## ⚠️ 已知说明

- X 网页端 DOM 与 GraphQL 结构可能随官方改版而调整；若「同步分类到 X」时未识别到菜单项，浮窗会自动暂停并提示检测到的菜单文本，欢迎提 Issue 反馈适配。
- 大量同步时若触发 X 限流（HTTP 429），浮窗会自动进入倒计时并在冷却后继续抓取。

## 📄 License

[MIT](./LICENSE)
