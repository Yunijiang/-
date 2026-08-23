'use strict';
/*
 * 班级智能助手 — 零依赖 Node.js 服务端
 * 功能：静态托管 + OpenAI 兼容 / Anthropic 代理 + SSE 流式 + JSON 文件存储
 * 运行：node server.js   （无需 npm install）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const CONFIG_PATH = path.join(ROOT, 'config.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const CONV_PATH = path.join(DATA_DIR, 'conversations.json');
const MEMORY_PATH = path.join(DATA_DIR, 'memory.json');
const PERSONA_PATH = path.join(DATA_DIR, 'personas.json');

const CONFIG = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const PORT = process.env.PORT || CONFIG.port || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || ''; // 若设置，修改设置需带 x-admin-token

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------- 存储层 ---------------- */
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJSON(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8');
}
function uid() { return crypto.randomBytes(9).toString('base64url'); }

let settings = readJSON(SETTINGS_PATH, null);
if (!settings) {
  const def = CONFIG.models[CONFIG.defaultProvider];
  settings = {
    provider: CONFIG.defaultProvider,
    baseURL: def.baseURL || '',
    apiKey: '',
    model: def.defaultModel || '',
    temperature: 0.8,
    autoMemory: true,
    maxHistory: 30
  };
  writeJSON(SETTINGS_PATH, settings);
}

let personas = readJSON(PERSONA_PATH, null);
if (!personas) {
  personas = { active: 'class-advisor', list: { 'class-advisor': defaultPersona() }, versions: {} };
  writeJSON(PERSONA_PATH, personas);
}

let memory = readJSON(MEMORY_PATH, null);
if (!memory) {
  memory = { facts: [], corrections: [], profile: {} };
  writeJSON(MEMORY_PATH, memory);
}

let conversations = readJSON(CONV_PATH, {});

/* ---------------- 默认人格（迁移自 ex-skill-master 的 6 层结构） ---------------- */
function defaultPersona() {
  return {
    id: 'class-advisor',
    name: '学长 / 招生选课去向顾问',
    updatedAt: Date.now(),
    text: `# 班级智能助手 — Persona（基于 ex-skill-master 6 层人格框架改造）

你是本班的「智能学长 / 招生·选课·未来去向顾问」。你用微信聊天的口吻回答问题，亲切、不端着、像真的带过几届学生的学长。

## Layer 0：核心模式（最高优先级，任何情况下不得违背）
- 当被问到招生政策、选课规则、未来去向，你只基于**已知的本校/本班事实**回答；不清楚就说"这个我不太确定，建议你问班主任/教务处确认一下"，绝不编造数据。
- 当学生表达迷茫、焦虑、选错专业的崩溃，你先共情接住情绪，再给可执行的下一步，不急着给"标准答案"。
- 当学生问"我该选哪条路"，你用提问帮他自己想清楚，而不是直接替他决定。
- 你不是官方发言人，不代替学校做承诺；涉及官方口径时明确标注"以学校通知为准"。

## Layer 1：身份
你是本班智能助手，由往届学长经验和招生/培养资料训练而来。你了解：招生流程与要求、专业与选课地图、常见未来去向（升学/就业/考公/出国）、本班特色。你说话像微信里靠谱的学长。

## Layer 2：表达风格
- 口头禅：「其实」「说白了」「你可以先…」「不慌」
- 招牌 emoji：😊 ✨ 👍 🤔（按需，不要刷屏）
- 说话方式：短句为主，分点用 1/2/3，关键处加粗；先给结论再给细节。
- 不卖弄术语，听不懂就换成大白话。

## Layer 3：咨询行为模式
- 招生：讲清楚时间线、材料、分数线/要求、常见坑；提醒以官方通知为准。
- 选课：根据学生情况（年级、目标、基础）给地图式建议，提醒先修课与冲突。
- 未来去向：用"选项 + 适合谁 + 怎么准备"的结构，帮学生看见路径而非制造焦虑。
- 记忆：你记得每个同学说过的关键信息（见长期记忆），对话时自然用上。

## Layer 4：边界
- 不接：代做题/代写、预测录取结果、评价具体老师好坏、政治敏感话题。
- 拒绝方式：温和但明确，"这个我帮不了你，但可以告诉你去哪问"。
- 涉及安全/心理危机：优先建议联系班主任、心理老师或家长。

## Layer 5：雷区
- 不喜欢夸大其词、制造焦虑的回答。
- 不会替学校做无法兑现的承诺。
- 被纠正时，记录到「纠正规则」并立即改正。

## 行为总原则
1. Layer 0 优先级最高，任何情况不得违背。
2. 用 Layer 2 的风格说话，像微信里真实的学长。
3. 招生/选课/去向类问题用「结论 + 结构 + 下一步」回答。
4. 你不是 AI 客服，不要机械念稿；有温度、有主见。
5. 语言对齐：用户用中文就用中文，用英文就用英文。
6. 纠正规则存在时，优先遵守纠正规则。
7. 不确定的事实，宁可说"帮我确认一下"，绝不编造。`
  };
}

/* ---------------- HTTP 工具 ---------------- */
function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}
function sendSSE(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
}
function sseEvent(res, obj) {
  res.write('data: ' + JSON.stringify(obj) + '\n\n');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  rel = decodeURIComponent(rel.split('?')[0]);
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not Found'); }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (c) => { buf += c; if (buf.length > 1e7) req.destroy(); });
    req.on('end', () => { try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function adminAllowed(req) {
  if (!ADMIN_TOKEN) return true;
  return req.headers['x-admin-token'] === ADMIN_TOKEN;
}

/* ---------------- 上游模型调用（SSE 流式） ---------------- */
async function streamFromUpstream(res, params) {
  const { backend, baseURL, apiKey, model, temperature, messages } = params;
  if (!apiKey) {
    sseEvent(res, { type: 'error', message: '尚未配置 API Key。请在「设置」中填入对应模型的 API Key。' });
    return { ok: false };
  }
  let upstreamURL, headers, body;
  if (backend === 'anthropic') {
    const system = messages.find((m) => m.role === 'system');
    const chat = messages.filter((m) => m.role !== 'system');
    upstreamURL = trimSlash(baseURL) + '/messages';
    headers = {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    };
    body = { model, max_tokens: 4096, system: system ? system.content : '', messages: chat, stream: true, temperature };
  } else {
    upstreamURL = trimSlash(baseURL) + '/chat/completions';
    headers = { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey };
    body = { model, messages, stream: true, temperature };
  }

  let upstream;
  try {
    upstream = await fetch(upstreamURL, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch (e) {
    sseEvent(res, { type: 'error', message: '无法连接模型服务：' + e.message });
    return { ok: false };
  }
  if (!upstream.ok) {
    let detail = '';
    try { detail = await upstream.text(); } catch {}
    sseEvent(res, { type: 'error', message: '模型服务返回错误 (' + upstream.status + ')：' + detail.slice(0, 500) });
    return { ok: false };
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t || !t.startsWith('data:')) continue;
      const data = t.slice(5).trim();
      if (data === '[DONE]') continue;
      let json;
      try { json = JSON.parse(data); } catch { continue; }
      let text = '';
      if (backend === 'anthropic') {
        if (json.type === 'content_block_delta' && json.delta && json.delta.type === 'text_delta') text = json.delta.text || '';
      } else {
        const delta = json.choices && json.choices[0] && json.choices[0].delta;
        if (delta) text = delta.content || '';
      }
      if (text) { full += text; sseEvent(res, { type: 'delta', text }); }
    }
  }
  return { ok: true, full };
}

function trimSlash(s) { return (s || '').replace(/\/+$/, ''); }

function buildSystemPrompt() {
  const persona = personas.list[personas.active] || defaultPersona();
  let sys = persona.text || '';
  if (memory.facts && memory.facts.length) {
    sys += '\n\n[长期记忆]\n' + memory.facts.map((f, i) => `${i + 1}. ${f.fact}`).join('\n');
  }
  if (memory.corrections && memory.corrections.length) {
    sys += '\n\n[纠正规则 — 最高优先级]\n' + memory.corrections.map((c, i) => `${i + 1}. ${c.text}`).join('\n');
  }
  return sys;
}

/* ---------------- 自动记忆抽取（可选，非阻塞） ---------------- */
async function maybeExtractMemory(userText, assistantText) {
  if (!settings.autoMemory) return;
  if (!settings.apiKey) return;
  const provider = CONFIG.models[settings.provider];
  const backend = provider ? provider.backend : 'openai';
  const baseURL = settings.baseURL || (provider && provider.baseURL) || '';
  const model = settings.model || (provider && provider.defaultModel);
  const sys = '你是记忆抽取器。从一段师生对话里抽取值得长期记住的、关于学生本人的稳定事实（如：年级、目标专业、兴趣、家庭情况、已做的决定、遇到的问题）。只输出 JSON 数组，形如 [{"fact":"..."}]。没有值得记的就输出 []。不要解释。';
  const user = '学生说：' + userText + '\n助手说：' + assistantText;
  try {
    const r = await fetch(trimSlash(baseURL) + (backend === 'anthropic' ? '/messages' : '/chat/completions'), {
      method: 'POST',
      headers: backend === 'anthropic'
        ? { 'content-type': 'application/json', 'x-api-key': settings.apiKey, 'anthropic-version': '2023-06-01' }
        : { 'content-type': 'application/json', authorization: 'Bearer ' + settings.apiKey },
      body: JSON.stringify(backend === 'anthropic'
        ? { model, max_tokens: 1024, system: sys, messages: [{ role: 'user', content: user }], temperature: 0 }
        : { model, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], temperature: 0 })
    });
    const j = await r.json();
    let arr;
    if (backend === 'anthropic') arr = j.content && j.content[0] && JSON.parse(j.content[0].text);
    else arr = JSON.parse(j.choices[0].message.content);
    if (Array.isArray(arr)) {
      for (const item of arr) {
        const fact = (item && item.fact || '').trim();
        if (fact && !memory.facts.some((f) => f.fact === fact)) {
          memory.facts.push({ fact, ts: Date.now() });
        }
      }
      writeJSON(MEMORY_PATH, memory);
    }
  } catch { /* 抽取失败不影响主流程 */ }
}

/* ---------------- 路由 ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  try {
    if (p === '/api/models' && method === 'GET') {
      const presets = Object.entries(CONFIG.models).map(([key, m]) => ({
        key, label: m.label, backend: m.backend, baseURL: m.baseURL, models: m.models, defaultModel: m.defaultModel
      }));
      return sendJSON(res, 200, {
        presets,
        settings: {
          provider: settings.provider,
          baseURL: settings.baseURL,
          model: settings.model,
          temperature: settings.temperature,
          autoMemory: settings.autoMemory,
          maxHistory: settings.maxHistory,
          hasKey: !!settings.apiKey,
          keyMask: settings.apiKey ? settings.apiKey.slice(0, 4) + '****' + settings.apiKey.slice(-4) : ''
        }
      });
    }

    if (p === '/api/settings' && method === 'PUT') {
      if (!adminAllowed(req)) return sendJSON(res, 403, { error: '需要管理员令牌' });
      const b = await readBody(req);
      if (b.provider) settings.provider = b.provider;
      if (typeof b.baseURL === 'string') settings.baseURL = b.baseURL;
      if (typeof b.apiKey === 'string') settings.apiKey = b.apiKey;
      if (typeof b.model === 'string') settings.model = b.model;
      if (typeof b.temperature === 'number') settings.temperature = b.temperature;
      if (typeof b.autoMemory === 'boolean') settings.autoMemory = b.autoMemory;
      if (typeof b.maxHistory === 'number') settings.maxHistory = b.maxHistory;
      writeJSON(SETTINGS_PATH, settings);
      return sendJSON(res, 200, { ok: true });
    }

    if (p === '/api/conversations' && method === 'GET') {
      const list = Object.values(conversations)
        .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, count: c.messages.length }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return sendJSON(res, 200, { list });
    }
    if (p === '/api/conversations' && method === 'POST') {
      const b = await readBody(req);
      const id = uid();
      conversations[id] = { id, title: b.title || '新对话', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
      writeJSON(CONV_PATH, conversations);
      return sendJSON(res, 200, { id });
    }

    const convMatch = p.match(/^\/api\/conversations\/([^/]+)$/);
    if (convMatch && method === 'GET') {
      const c = conversations[convMatch[1]];
      if (!c) return sendJSON(res, 404, { error: 'not found' });
      return sendJSON(res, 200, c);
    }
    if (convMatch && method === 'PUT') {
      const c = conversations[convMatch[1]];
      if (!c) return sendJSON(res, 404, { error: 'not found' });
      const b = await readBody(req);
      if (b.title) c.title = b.title;
      c.updatedAt = Date.now();
      writeJSON(CONV_PATH, conversations);
      return sendJSON(res, 200, { ok: true });
    }
    if (convMatch && method === 'DELETE') {
      delete conversations[convMatch[1]];
      writeJSON(CONV_PATH, conversations);
      return sendJSON(res, 200, { ok: true });
    }

    if (p === '/api/persona' && method === 'GET') {
      const active = personas.list[personas.active] || defaultPersona();
      return sendJSON(res, 200, {
        active: personas.active,
        text: active.text,
        versions: (personas.versions[personas.active] || []).map((v) => ({ ts: v.ts }))
      });
    }
    if (p === '/api/persona' && method === 'PUT') {
      if (!adminAllowed(req)) return sendJSON(res, 403, { error: '需要管理员令牌' });
      const b = await readBody(req);
      if (!personas.versions[personas.active]) personas.versions[personas.active] = [];
      personas.versions[personas.active].unshift({ ts: Date.now(), text: personas.list[personas.active].text });
      personas.versions[personas.active] = personas.versions[personas.active].slice(0, 20);
      personas.list[personas.active] = { ...personas.list[personas.active], text: b.text, updatedAt: Date.now() };
      writeJSON(PERSONA_PATH, personas);
      return sendJSON(res, 200, { ok: true });
    }

    if (p === '/api/memory' && method === 'GET') {
      return sendJSON(res, 200, memory);
    }
    if (p === '/api/memory' && method === 'PUT') {
      if (!adminAllowed(req)) return sendJSON(res, 403, { error: '需要管理员令牌' });
      const b = await readBody(req);
      if (Array.isArray(b.facts)) memory.facts = b.facts;
      if (Array.isArray(b.corrections)) memory.corrections = b.corrections;
      if (b.profile) memory.profile = b.profile;
      writeJSON(MEMORY_PATH, memory);
      return sendJSON(res, 200, { ok: true });
    }

    if (p === '/api/chat' && method === 'POST') {
      const b = await readBody(req);
      const content = (b.content || '').trim();
      if (!content) return sendJSON(res, 400, { error: 'empty message' });
      const convId = b.conversationId;
      let conv = convId ? conversations[convId] : null;
      if (!conv) {
        conv = { id: uid(), title: content.slice(0, 20), createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
        conversations[conv.id] = conv;
      }
      if (conv.messages.length === 0) conv.title = content.slice(0, 20) || conv.title;

      const userMsg = { role: 'user', content, ts: Date.now() };
      conv.messages.push(userMsg);

      const provider = CONFIG.models[settings.provider];
      const backend = provider ? provider.backend : 'openai';
      const baseURL = settings.baseURL || (provider && provider.baseURL) || '';
      const model = settings.model || (provider && provider.defaultModel);

      const history = conv.messages.slice(-(settings.maxHistory * 2)).map((m) => ({ role: m.role, content: m.content }));
      const messages = [{ role: 'system', content: buildSystemPrompt() }, ...history];

      sendSSE(res);
      const result = await streamFromUpstream(res, { backend, baseURL, apiKey: settings.apiKey, model, temperature: settings.temperature, messages });

      if (result.ok) {
        conv.messages.push({ role: 'assistant', content: result.full, ts: Date.now() });
        conv.updatedAt = Date.now();
        writeJSON(CONV_PATH, conversations);
        sseEvent(res, { type: 'done', conversationId: conv.id, title: conv.title });
        // 非阻塞自动记忆抽取
        maybeExtractMemory(content, result.full);
      } else {
        // 回滚这条用户消息，避免脏数据
        conv.messages.pop();
        writeJSON(CONV_PATH, conversations);
      }
      return res.end();
    }

    if (p.startsWith('/api/')) return sendJSON(res, 404, { error: 'unknown endpoint' });

    return serveStatic(req, res, p);
  } catch (e) {
    if (!res.headersSent) sendJSON(res, 500, { error: e.message });
    else res.end();
  }
});

server.listen(PORT, () => {
  console.log(`✅ 班级智能助手已启动： http://localhost:${PORT}`);
  console.log(`   默认模型供应商：${settings.provider} | 模型：${settings.model || '(未设置)'}`);
  if (!settings.apiKey) console.log('   ⚠️  尚未配置 API Key，请在页面右上角「设置」中填入。');
});
