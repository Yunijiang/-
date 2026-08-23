# 班级智能助手 · Chat-Bot

> 微信聊天风格的 ChatGPT 式网页聊天机器人，用于回答**招生 / 选课 / 未来去向**等问题。
> 后端零依赖（纯 Node.js，无需 `npm install`），前端微信风格 UI，内置多模型接入。

---

## ✨ 功能

| 能力 | 说明 |
|------|------|
| 💬 微信风格聊天 | 左侧白气泡（学长）+ 右侧绿气泡（你），聊天记录背景，头像、气泡小尾巴 |
| 📚 历史会话 | 左侧会话列表，支持新建 / 重命名 / 删除 / 搜索，自动持久化 |
| 🧬 人格设定 | 基于 `ex-skill-master` 的 **6 层人格框架** 改造为「招生·选课·去向顾问」，可在线编辑、自动存档版本 |
| 🧠 长期记忆 | 自动抽取学生关键信息注入对话（可关），支持手动查看/编辑/纠正 |
| ✏️ 纠正机制 | 答错时记录「纠正规则」，作为最高优先级注入提示词（沿用 ex-skill 的 Correction 层） |
| 🔌 多模型接入 | 内置 OpenAI / DeepSeek / 通义千问 / Kimi / 智谱GLM / OpenRouter / Ollama / Anthropic / 自定义，**只需填 API Key** |
| ⚡ 流式输出 | SSE 流式打字效果，体验与 ChatGPT 网页版一致 |
| 🔒 密钥安全 | API Key 仅存于服务器，终端用户（学生）无需任何配置，直接聊天 |

---

## 🚀 运行

```bash
cd chatbot-app
node server.js          # 或 npm start
# 打开 http://localhost:3000
```

要求 Node.js ≥ 18（全局 `fetch` + 流式）。**无需任何依赖安装。**

首次打开后在右上角「⚙️ 设置」里：
1. 选择模型供应商（如 DeepSeek）
2. 填入对应 **API Key**
3. 保存即可开始聊天

> 生产部署建议：用 `ADMIN_TOKEN=xxx node server.js` 设置管理员令牌保护设置写入；
> 并用 nginx 反代 + HTTPS + 简单登录，避免公开被刷。

---

## 🧩 与 `ex-skill-master` 的对接关系

本项目**接入了** `D:/project/chat-bot/ex-skill-master` 这套 skill 文档的核心方法论：

| ex-skill-master 原概念 | 本项目的实现 |
|------------------------|--------------|
| `prompts/persona_builder.md` 6 层人格结构 | `server.js` 里 `defaultPersona()` 默认人格，直接套用 Layer 0~5 框架，改写为班级顾问 |
| `prompts/persona_builder.md` 版本存档 | 「🧬 人格」弹窗每次保存自动存档版本（最多 20 个） |
| `prompts/correction_handler.md` 纠正层 | 「🧠 记忆」弹窗中的「纠正规则」，作为最高优先级注入 system prompt |
| `SKILL.md` 关系记忆 / 持续进化 | 「🧠 记忆」面板的长期事实 + 自动抽取（maybeExtractMemory） |
| `prompts/*.md` 原始模板 | 完整拷贝于 `references/ex-skill/`，供教师按需重新生成/微调人格 |

你可以直接编辑 `references/ex-skill/prompts/persona_builder.md` 的模板，照着改默认人格，或把招生/选课/去向的**真实资料**写进人格文本，bot 就会据此回答。

---

## 🔧 接入你们班的真实资料

打开「🧬 人格」弹窗，在默认人格的 **Layer 1 身份 / Layer 3 咨询行为** 里补充：
- 本班所在学校、年级、专业方向
- 真实的招生时间线、选课规则、培养方案要点
- 常见未来去向清单（升学 / 就业 / 考公 / 出国）与对应准备路径

bot 只会依据你写进去的事实回答，拿不准的会提示「以学校通知为准」。

---

## 🌐 嵌入班级网站

两种方式：

1. **独立部署 + 链接**：把本项目部署到一台服务器（或 `node server.js` 跑在班级网站同域的子路径），在班级网站加一个「智能问答」按钮跳转到该页面。
2. **iframe 嵌入**：班级网站任意页面插入
   ```html
   <iframe src="https://你的域名/chatbot/" style="width:100%;height:680px;border:0;border-radius:12px"></iframe>
   ```
   本项目同源 CORS 友好，支持 iframe 内直接使用。

---

## 📁 目录结构

```
chatbot-app/
├── server.js              # 零依赖服务端：静态托管 + 模型代理 + SSE + 存储
├── config.json            # 模型供应商预设（内置多家）
├── package.json
├── public/
│   ├── index.html         # 微信风格聊天界面
│   ├── styles.css
│   └── app.js             # 前端逻辑 + SSE 流式
├── data/                  # 运行时数据（会话/人格/记忆/设置，自动生成，已 gitignore）
└── references/ex-skill/   # 接入的 ex-skill-master 原始模板
    ├── SKILL.md
    ├── README_ZH.md
    └── prompts/
```

---

## ⚠️ 说明

- 本项目不内置任何大模型，需要你自备任意一家兼容 OpenAI / Anthropic 协议的 API Key。
- 聊天记录、记忆、人格均保存在部署机的 `data/` 目录（JSON 文件），适合班级级低并发场景；如需更高并发可替换为数据库。
- 默认人格来自 `ex-skill-master` 框架的改造版，内容与「前任」无关，已适配班级咨询场景。
