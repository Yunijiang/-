'use strict';
const $ = (s) => document.querySelector(s);
const api = async (url, opts) => {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r.json();
};

let state = { convId: null, models: null, streaming: false, settings: null };

/* ---------- 初始化 ---------- */
async function init() {
  const data = await api('/api/models');
  state.models = data.presets;
  state.settings = data.settings;
  $('#appName').textContent = (await fetch('/config.json').then(r => r.json()).catch(() => ({}))).appName || '班级智能助手';
  $('#chatModel').textContent = data.settings.model ? '模型：' + data.settings.model : '未配置模型';
  buildProviderSelect();
  await loadConversations();
  bindEvents();
}

/* ---------- 模型/设置 ---------- */
function buildProviderSelect() {
  const sel = $('#setProvider');
  sel.innerHTML = '';
  state.models.forEach((m) => {
    const o = document.createElement('option');
    o.value = m.key; o.textContent = m.label;
    sel.appendChild(o);
  });
  sel.value = state.settings.provider;
  fillProviderFields(state.settings.provider, false);
}
function fillProviderFields(key, overwriteKey) {
  const m = state.models.find((x) => x.key === key);
  if (!m) return;
  $('#setBaseURL').value = state.settings.baseURL || m.baseURL || '';
  const dl = $('#modelList'); dl.innerHTML = '';
  (m.models || []).forEach((model) => { const o = document.createElement('option'); o.value = model; dl.appendChild(o); });
  if (overwriteKey || !state.settings.model) $('#setModel').value = state.settings.model || m.defaultModel || '';
  $('#setApiKey').value = '';
  $('#setTemp').value = state.settings.temperature;
  $('#setAutoMemory').checked = !!state.settings.autoMemory;
}

/* ---------- 会话列表 ---------- */
async function loadConversations() {
  const { list } = await api('/api/conversations');
  const box = $('#convList'); box.innerHTML = '';
  list.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'conv-item' + (c.id === state.convId ? ' active' : '');
    div.innerHTML = `<div class="conv-avatar">🎓</div>
      <div class="conv-meta"><div class="conv-name">${esc(c.title)}</div>
      <div class="conv-sub">${c.count} 条消息</div></div>`;
    div.onclick = () => selectConversation(c.id);
    box.appendChild(div);
  });
}

/* ---------- 选择/新建会话 ---------- */
async function selectConversation(id) {
  state.convId = id;
  const c = await api('/api/conversations/' + id);
  $('#chatTitle').textContent = c.title;
  $('#messages').innerHTML = '';
  c.messages.forEach((m) => renderMessage(m.role, m.content));
  scrollBottom();
  await loadConversations();
}
async function newChat() {
  state.convId = null;
  $('#chatTitle').textContent = '新对话';
  $('#messages').innerHTML = '';
  const es = $('#emptyState').cloneNode(true);
  es.id = 'emptyState'; es.style.display = '';
  $('#messages').appendChild(es);
  bindSuggestChips(es);
  await loadConversations();
}

/* ---------- 渲染消息 ---------- */
function renderMessage(role, text) {
  $('#emptyState')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + (role === 'user' ? 'me' : 'bot');
  const av = document.createElement('div');
  av.className = 'avatar ' + (role === 'user' ? 'me' : 'bot');
  av.textContent = role === 'user' ? '🙂' : '🎓';
  const bub = document.createElement('div');
  bub.className = 'bubble';
  bub.textContent = text;
  wrap.appendChild(av); wrap.appendChild(bub);
  $('#messages').appendChild(wrap);
  scrollBottom();
  return bub;
}
function scrollBottom() { const m = $('#messages'); m.scrollTop = m.scrollHeight; }
function esc(s) { return (s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ---------- 发送（SSE 流式） ---------- */
async function sendMessage(text) {
  if (state.streaming || !text.trim()) return;
  const content = text.trim();
  renderMessage('user', content);
  $('#input').value = '';
  const botBubble = renderMessage('assistant', '');
  botBubble.classList.add('typing');
  state.streaming = true; $('#sendBtn').disabled = true;

  let full = '';
  try {
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: state.convId, content })
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || ('HTTP ' + resp.status));
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        let ev; try { ev = JSON.parse(t.slice(5).trim()); } catch { continue; }
        if (ev.type === 'delta') { full += ev.text; botBubble.textContent = full; scrollBottom(); }
        else if (ev.type === 'error') { botBubble.textContent = '⚠️ ' + ev.message; }
        else if (ev.type === 'done') {
          if (ev.conversationId && !state.convId) state.convId = ev.conversationId;
          if (ev.title) $('#chatTitle').textContent = ev.title;
          await loadConversations();
        }
      }
    }
  } catch (e) {
    botBubble.textContent = '⚠️ ' + e.message;
  } finally {
    botBubble.classList.remove('typing');
    state.streaming = false; $('#sendBtn').disabled = false;
    $('#input').focus();
  }
}

/* ---------- 事件绑定 ---------- */
function bindEvents() {
  $('#newChatBtn').onclick = newChat;
  $('#sendBtn').onclick = () => sendMessage($('#input').value);
  $('#input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage($('#input').value); }
  });
  $('#input').addEventListener('input', (e) => { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'; });
  $('#searchInput').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('.conv-item').forEach((el) => {
      el.style.display = el.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
  });
  $('#renameBtn').onclick = async () => {
    if (!state.convId) return;
    const title = prompt('重命名对话：', $('#chatTitle').textContent);
    if (title) { await api('/api/conversations/' + state.convId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) }); $('#chatTitle').textContent = title; await loadConversations(); }
  };
  $('#deleteBtn').onclick = async () => {
    if (!state.convId) return;
    if (confirm('确定删除当前对话？')) { await api('/api/conversations/' + state.convId, { method: 'DELETE' }); await newChat(); }
  };

  // 弹窗通用
  document.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => b.closest('.modal').classList.remove('open'));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('open'); }));

  $('#openSettings').onclick = openSettings;
  $('#saveSettings').onclick = saveSettings;
  $('#setProvider').onchange = (e) => fillProviderFields(e.target.value, true);

  $('#openPersona').onclick = openPersona;
  $('#savePersona').onclick = savePersona;

  $('#openMemory').onclick = openMemory;
  $('#saveMemory').onclick = saveMemory;

  bindSuggestChips($('#emptyState'));
}

function bindSuggestChips(root) {
  if (!root) return;
  root.querySelectorAll('.chip').forEach((c) => c.onclick = () => sendMessage(c.textContent));
}

/* ---------- 设置 ---------- */
async function openSettings() {
  const data = await api('/api/models');
  state.settings = data.settings;
  $('#setProvider').value = state.settings.provider;
  fillProviderFields(state.settings.provider, false);
  $('#adminHint').textContent = state.settings.hasKey ? ('当前已配置 Key：' + state.settings.keyMask) : '尚未配置 Key，填入后即可使用。';
  $('#settingsModal').classList.add('open');
}
async function saveSettings() {
  const body = {
    provider: $('#setProvider').value,
    baseURL: $('#setBaseURL').value,
    apiKey: $('#setApiKey').value || undefined,
    model: $('#setModel').value,
    temperature: parseFloat($('#setTemp').value),
    autoMemory: $('#setAutoMemory').checked
  };
  try { await api('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await api('/api/models'); state.settings = d.settings;
    $('#chatModel').textContent = state.settings.model ? '模型：' + state.settings.model : '未配置模型';
    $('#settingsModal').classList.remove('open');
    alert('已保存。' + (state.settings.hasKey ? '' : '（仍未填写 API Key）'));
  } catch (e) { alert('保存失败：' + e.message); }
}

/* ---------- 人格 ---------- */
async function openPersona() {
  const d = await api('/api/persona');
  $('#personaText').value = d.text;
  $('#personaVersions').textContent = d.versions.length ? ('历史版本：' + d.versions.length + ' 个，已自动存档') : '';
  $('#personaModal').classList.add('open');
}
async function savePersona() {
  try { await api('/api/persona', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: $('#personaText').value }) });
    $('#personaModal').classList.remove('open'); alert('人格已保存（自动存档版本）'); }
  catch (e) { alert('保存失败：' + e.message); }
}

/* ---------- 记忆 ---------- */
async function openMemory() {
  const d = await api('/api/memory');
  renderMemRows('#memFacts', d.facts.map((f) => f.fact), '事实');
  renderMemRows('#memCorrections', d.corrections.map((c) => c.text), '纠正');
  $('#memoryModal').classList.add('open');
}
function renderMemRows(sel, items, kind) {
  const box = $(sel); box.innerHTML = '';
  items.forEach((text) => {
    const row = document.createElement('div'); row.className = 'mem-row';
    const inp = document.createElement('input'); inp.value = text;
    const del = document.createElement('button'); del.textContent = '✕';
    del.onclick = () => row.remove();
    row.appendChild(inp); row.appendChild(del); box.appendChild(row);
  });
  const add = document.createElement('button'); add.className = 'primary'; add.textContent = '+ 添加' + kind;
  add.style.marginTop = '6px';
  add.onclick = () => { const row = document.createElement('div'); row.className = 'mem-row'; const i = document.createElement('input'); i.placeholder = '输入' + kind; const d = document.createElement('button'); d.textContent = '✕'; d.onclick = () => row.remove(); row.appendChild(i); row.appendChild(d); box.appendChild(row); };
  box.appendChild(add);
}
async function saveMemory() {
  const facts = [...document.querySelectorAll('#memFacts .mem-row input')].map((i) => i.value.trim()).filter(Boolean).map((f) => ({ fact: f }));
  const corrections = [...document.querySelectorAll('#memCorrections .mem-row input')].map((i) => i.value.trim()).filter(Boolean).map((t) => ({ text: t }));
  try { await api('/api/memory', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ facts, corrections }) });
    $('#memoryModal').classList.remove('open'); alert('记忆已保存'); }
  catch (e) { alert('保存失败：' + e.message); }
}

init();
