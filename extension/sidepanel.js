import { parseBvid, loadVideo, getAudio, decodeToPcm, chunkPcm, setPageJsonFetcher } from './bili.js';
import { transcribeChunks } from './asr.js';
import { generateNote, answerQuestion, DEFAULT_LLM_BASE, DEFAULT_LLM_MODEL } from './llm.js';
import { downloadBlob, downloadText, safeName, noteDocx, plainNoteDocx, markdownToPlain, transcriptMarkdown, transcriptDocx } from './export.js';
import { marked } from './vendor/marked.mjs';
import DOMPurify from './vendor/purify.mjs';

const $ = (id) => document.getElementById(id);
const DEFAULT_SETTINGS = {
  llmKey: '',
  llmBase: DEFAULT_LLM_BASE,
  llmModel: DEFAULT_LLM_MODEL,
  asrKey: '',
  asrBase: 'https://api.siliconflow.cn/v1',
  asrModel: 'FunAudioLLM/SenseVoiceSmall',
};

const state = {
  settings: { ...DEFAULT_SETTINGS },
  tabUrl: '',
  tabId: 0,
  video: null,
  transcript: null,
  note: null,
  busy: false,
  mode: 'concise',
  format: 'markdown',
  qa: [],
};

function setStatus(text, kind = 'muted') {
  const el = $('status');
  el.textContent = text || '';
  el.className = 'status small ' + (kind === 'bad' ? 'pill bad' : (kind === 'ok' ? 'pill ok' : 'muted'));
}

function setBusy(v) {
  state.busy = v;
  for (const id of ['btnGenerate', 'btnOriginal', 'btnRefresh', 'btnExportMd', 'btnExportDocx', 'btnOriginalMd', 'btnOriginalDocx', 'btnOriginalTxt', 'btnAsk', 'btnClearQa']) {
    const b = $(id);
    if (b) b.disabled = v;
  }
}

async function loadSettings() {
  const got = await chrome.storage.local.get(['settings', 'custom', 'format']);
  if (got.settings) state.settings = { ...DEFAULT_SETTINGS, ...got.settings };
  state.format = got.format === 'text' ? 'text' : 'markdown';
  if ($('formatSelect')) $('formatSelect').value = state.format;
  if (got.custom) {
    $('requirement').value = String(got.custom.requirement || '');
  }
}

function custom() {
  return { requirement: $('requirement').value.trim() };
}

async function saveCustom() {
  await chrome.storage.local.set({ custom: custom() });
}

function renderVideo(video) {
  const title = video ? (video.videoTitle || video.title || 'B站视频') : '打开一个 B站视频';
  $('videoTitle').textContent = title;
  if (!video) {
    $('videoMeta').textContent = '侧边栏只读取当前标签页，不轮询、不自动生成。';
    $('pageRow').classList.add('hidden');
    $('subtitleInfo').classList.add('hidden');
    $('loginPill').textContent = '未读取视频';
    $('loginPill').className = 'pill';
    return;
  }
  const bits = [];
  bits.push('B站 ' + video.bvid);
  if (video.owner) bits.push('UP：' + video.owner);
  if (video.duration) bits.push(Math.floor(video.duration / 60) + ' 分钟');
  bits.push('第 ' + video.page + ' P');
  $('videoMeta').textContent = bits.join(' · ');
  const login = video.login || {};
  $('loginPill').textContent = login.isLogin ? ('已登录 B站' + (login.uname ? '：' + login.uname : '')) : '未登录 B站';
  $('loginPill').className = 'pill ' + (login.isLogin ? 'ok' : 'warn');
  const pages = Array.isArray(video.pages) ? video.pages : [];
  const pageRow = $('pageRow');
  const sel = $('pageSelect');
  if (pages.length > 1) {
    pageRow.classList.remove('hidden');
    sel.innerHTML = pages.map((p) => '<option value="' + p.page + '"' + (p.page === video.page ? ' selected' : '') + '>第 ' + p.page + ' P' + (p.part ? '：' + escapeHtml(p.part) : '') + '</option>').join('');
  } else {
    pageRow.classList.add('hidden');
    sel.innerHTML = '';
  }
  const sub = video.subtitles || {};
  const info = $('subtitleInfo');
  info.classList.remove('hidden');
  if (sub.text) {
    info.textContent = '字幕：' + (sub.source || 'B站字幕') + (sub.lang ? '（' + sub.lang + '）' : '') + ' · ' + sub.text.length + ' 字';
  } else {
    info.textContent = '无可用字幕：生成笔记/导出原文时会下载音频并调用云端 ASR（需 SiliconFlow Key）。';
  }
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function pageFetchJson(url) {
  const results = await chrome.scripting.executeScript({
    target: { tabId: state.tabId },
    world: 'MAIN',
    func: async (u) => {
      try {
        const r = await fetch(u, { credentials: 'include' });
        return { status: r.status, text: await r.text() };
      } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
    },
    args: [url],
  });
  const result = results && results[0] && results[0].result;
  return result || { status: 0, text: 'empty' };
}

async function refresh() {
  if (state.busy) return;
  try {
    setStatus('读取当前标签页…');
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    let tab = tabs && tabs[0];
    if (!tab || !tab.url) throw new Error('没有当前标签页');
    let bvid = parseBvid(tab.url);
    if (!bvid) {
      // 侧边栏在部分浏览器里会被当成当前页；此时回退到同窗口的 B站 视频标签页。
      const all = await chrome.tabs.query({ currentWindow: true });
      tab = all.find((t) => t.url && parseBvid(t.url)) || tab;
      bvid = parseBvid(tab.url || '');
    }
    if (!bvid) {
      state.video = null;
      state.tabUrl = '';
      state.transcript = null;
      state.note = null;
      state.qa = [];
      renderQA();
      renderVideo(null);
      setStatus('请打开 B站视频页（/video/BV...）', 'bad');
      return;
    }
    state.tabUrl = tab.url;
    state.tabId = tab.id;
    setPageJsonFetcher(pageFetchJson);
    setStatus('读取视频信息/字幕…');
    const video = await loadVideo(tab.url);
    state.video = video;
    state.transcript = video.subtitles && video.subtitles.text ? { text: video.subtitles.text, cues: video.subtitles.cues || [], source: video.subtitles.source || 'B站字幕' } : null;
    state.note = null;
    state.qa = [];
    renderQA();
    renderVideo(video);
    hideNote();
    hideOriginal();
    setStatus(video.subtitles && video.subtitles.text ? '字幕已就绪，点“生成笔记”' : '无字幕，将会使用云端 ASR', video.subtitles && video.subtitles.text ? 'ok' : 'muted');
  } catch (e) {
    setStatus(e.message || String(e), 'bad');
  }
}

async function reloadPage(page) {
  if (!state.video) return;
  try {
    const u = new URL(state.tabUrl);
    u.searchParams.set('p', String(page));
    setStatus('读取第 ' + page + ' P…');
    const video = await loadVideo(u.toString());
    state.video = video;
    state.tabUrl = u.toString();
    state.transcript = video.subtitles && video.subtitles.text ? { text: video.subtitles.text, cues: video.subtitles.cues || [], source: video.subtitles.source || 'B站字幕' } : null;
    state.note = null;
    state.qa = [];
    renderQA();
    renderVideo(video);
    hideNote();
    hideOriginal();
    setStatus(video.subtitles && video.subtitles.text ? '字幕已就绪，点“生成笔记”' : '无字幕，将会使用云端 ASR');
  } catch (e) { setStatus(e.message || String(e), 'bad'); }
}

function hideNote() { $('noteCard').classList.add('hidden'); }
function hideOriginal() { $('originalCard').classList.add('hidden'); }

function renderNote(note) {
  $('noteCard').classList.remove('hidden');
  $('noteTitle').textContent = note.title;
  $('noteBadge').classList.remove('hidden');
  // 卡片上已经显示标题，正文去掉重复的一级标题
  const bodyMd = String(note.markdown || '').replace(/^\s*#\s+[^\n]*\n+/, '');
  if (state.format === 'text') {
    $('noteBody').className = 'markdown plain-note';
    $('noteBody').textContent = markdownToPlain(bodyMd);
  } else {
    $('noteBody').className = 'markdown';
    const html = marked.parse(bodyMd);
    $('noteBody').innerHTML = DOMPurify.sanitize(html);
  }
  $('btnExportMd').textContent = state.format === 'text' ? '导出 TXT' : '导出 Markdown';
}

async function pageFetchAudio(url) {
  if (!state.tabId) throw new Error('没有当前标签页');
  const results = await chrome.scripting.executeScript({
    target: { tabId: state.tabId },
    world: 'MAIN',
    func: async (u) => {
      try {
        const r = await fetch(u, { credentials: 'include' });
        if (!r.ok) return { error: 'HTTP ' + r.status };
        const bytes = new Uint8Array(await r.arrayBuffer());
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return { data: btoa(binary) };
      } catch (e) { return { error: String(e && e.message || e) }; }
    },
    args: [url],
  });
  const result = results && results[0] && results[0].result;
  if (!result || result.error) throw new Error('页面内音频下载失败：' + ((result && result.error) || 'unknown'));
  return result.data;
}

async function ensureTranscript(onProgress) {
  if (state.transcript && state.transcript.text) return state.transcript;
  if (!state.video) throw new Error('请先读取 B站视频');
  if (state.video.duration && state.video.duration > 45 * 60) throw new Error('当前版本支持 45 分钟以内的视频；长视频请先用「导出原文」分段处理');
  if (!state.settings.asrKey) {
    openSettings();
    throw new Error('没有字幕，需要先在设置里填写 ASR API Key（SiliconFlow）');
  }
  if (onProgress) onProgress('下载 B站 音频…');
  const raw = await getAudio(state.tabUrl, state.video.page, pageFetchAudio);
  if (onProgress) onProgress('解码音频…');
  const decoded = await decodeToPcm(raw);
  if (decoded.duration > 45 * 60) throw new Error('音频超过 45 分钟，当前版本暂不支持；请分段处理');
  if (onProgress) onProgress('音频 ' + Math.round(decoded.duration) + ' 秒，准备云端识别…');
  const chunks = chunkPcm(decoded.pcm, decoded.sampleRate, 480);
  const text = await transcribeChunks(chunks, state.settings, (p) => {
    if (onProgress) onProgress('云端识别 ' + p.index + '/' + p.total + '…');
  });
  state.transcript = { text, cues: [], source: '云端 ASR（SiliconFlow）' };
  return state.transcript;
}

async function generate() {
  if (state.busy) return;
  if (!state.video) { setStatus('请先刷新/打开 B站视频', 'bad'); return; }
  if (!state.settings.llmKey) { openSettings(); setStatus('先在设置里填写大模型 API Key', 'bad'); return; }
  setBusy(true);
  try {
    const t = await ensureTranscript((msg) => setStatus(msg));
    setStatus('AI 总结中…');
    const note = await generateNote(state.video, t.text, state.mode, custom(), state.settings, (p) => {
      if (p.stage === 'map') setStatus('分段整理字幕 ' + p.index + '/' + p.total + '…');
      else if (p.stage === 'note') setStatus('生成笔记…');
    });
    state.note = note;
    renderNote(note);
    await saveCustom();
    setStatus('已生成：' + note.title, 'ok');
  } catch (e) {
    setStatus(e.message || String(e), 'bad');
  } finally {
    setBusy(false);
  }
}

async function prepareOriginal() {
  if (state.busy) return;
  if (!state.video) { setStatus('请先刷新/打开 B站视频', 'bad'); return; }
  setBusy(true);
  try {
    const t = await ensureTranscript((msg) => setStatus(msg));
    $('originalCard').classList.remove('hidden');
    $('originalBadge').classList.remove('hidden');
    $('originalMeta').textContent = '来源：' + (t.source || '字幕') + ' · ' + t.text.length + ' 字' + (t.cues && t.cues.length ? ' · 带时间戳' : ' · 无时间戳');
    setStatus('原文已就绪，可导出', 'ok');
  } catch (e) {
    setStatus(e.message || String(e), 'bad');
  } finally {
    setBusy(false);
  }
}

function exportNoteMd() {
  if (!state.note) return;
  if (state.format === 'text') {
    downloadText(safeName(state.note.title) + '.txt', markdownToPlain(state.note.markdown), 'text/plain;charset=utf-8');
  } else {
    downloadText(safeName(state.note.title) + '.md', state.note.markdown, 'text/markdown;charset=utf-8');
  }
}
async function exportNoteDocx() {
  if (!state.note) return;
  try {
    const blob = state.format === 'text' ? await plainNoteDocx(state.note.title, markdownToPlain(state.note.markdown)) : await noteDocx(state.note.title, state.note.markdown);
    downloadBlob(safeName(state.note.title) + '.docx', blob);
  } catch (e) { setStatus('Word 导出失败：' + (e.message || e), 'bad'); }
}
async function exportOriginal(kind) {
  if (!state.transcript || !state.video) return;
  try {
    const base = safeName('原文-' + (state.video.videoTitle || state.video.title));
    if (kind === 'md') downloadText(base + '.md', transcriptMarkdown(state.video, state.transcript), 'text/markdown;charset=utf-8');
    else if (kind === 'txt') downloadText(base + '.txt', transcriptMarkdown(state.video, state.transcript), 'text/plain;charset=utf-8');
    else if (kind === 'docx') downloadBlob(base + '.docx', await transcriptDocx(state.video, state.transcript));
  } catch (e) { setStatus('原文导出失败：' + (e.message || e), 'bad'); }
}

async function copyNote() {
  if (!state.note) return;
  const text = state.format === 'text' ? markdownToPlain(state.note.markdown) : state.note.markdown;
  await navigator.clipboard.writeText(text);
  setStatus(state.format === 'text' ? '已复制纯文本' : '已复制 Markdown', 'ok');
}

function renderQA() {
  const list = $('qaList');
  if (!list) return;
  list.innerHTML = '';
  if (!state.qa.length) {
    const p = document.createElement('p');
    p.className = 'muted small qa-empty';
    p.textContent = '基于当前视频字幕提问，找不到会明确说。';
    list.appendChild(p);
    return;
  }
  state.qa.forEach((item, idx) => {
    const box = document.createElement('div');
    box.className = 'qa-item';
    const q = document.createElement('div');
    q.className = 'qa-q';
    q.textContent = '问：' + item.q;
    const a = document.createElement('div');
    a.className = 'qa-a markdown';
    a.innerHTML = DOMPurify.sanitize(marked.parse(String(item.a || '')));
    const copy = document.createElement('button');
    copy.className = 'link-btn';
    copy.textContent = '复制回答';
    copy.addEventListener('click', () => copyAnswer(item.a));
    box.appendChild(q);
    box.appendChild(a);
    box.appendChild(copy);
    list.appendChild(box);
  });
}

async function copyAnswer(text) {
  await navigator.clipboard.writeText(String(text || ''));
  setStatus('已复制回答', 'ok');
}

async function askQuestion() {
  if (state.busy) return;
  if (!state.video) { setStatus('请先刷新/打开 B站视频', 'bad'); return; }
  const q = $('questionInput').value.trim();
  if (!q) { setStatus('请输入问题', 'bad'); return; }
  if (!state.settings.llmKey) { openSettings(); setStatus('先在设置里填写大模型 API Key', 'bad'); return; }
  setBusy(true);
  try {
    const t = await ensureTranscript((msg) => setStatus(msg));
    setStatus('回答中…');
    const a = await answerQuestion(state.video, t, q, state.settings, state.qa, (p) => {
      if (p.stage === 'qa-map') setStatus('检索字幕 ' + p.index + '/' + p.total + '…');
      else setStatus('回答中…');
    });
    state.qa.push({ q, a });
    $('questionInput').value = '';
    renderQA();
    setStatus('已回答', 'ok');
  } catch (e) {
    setStatus(e.message || String(e), 'bad');
  } finally {
    setBusy(false);
  }
}

function clearQA() {
  state.qa = [];
  renderQA();
  $('questionInput').value = '';
  setStatus('已清空问答');
}

function openSettings() {
  $('llmKey').value = state.settings.llmKey || '';
  $('llmBase').value = state.settings.llmBase || DEFAULT_LLM_BASE;
  $('llmModel').value = state.settings.llmModel || DEFAULT_LLM_MODEL;
  $('asrKey').value = state.settings.asrKey || '';
  $('asrBase').value = state.settings.asrBase || 'https://api.siliconflow.cn/v1';
  $('asrModel').value = state.settings.asrModel || 'FunAudioLLM/SenseVoiceSmall';
  $('settingsHint').textContent = 'Key 只保存在本机，不会上传到扩展作者的服务器。';
  $('settingsDialog').showModal();
}

async function saveSettings() {
  state.settings = {
    llmKey: $('llmKey').value.trim(),
    llmBase: $('llmBase').value.trim() || DEFAULT_LLM_BASE,
    llmModel: $('llmModel').value.trim() || DEFAULT_LLM_MODEL,
    asrKey: $('asrKey').value.trim(),
    asrBase: $('asrBase').value.trim() || 'https://api.siliconflow.cn/v1',
    asrModel: $('asrModel').value.trim() || 'FunAudioLLM/SenseVoiceSmall',
  };
  await chrome.storage.local.set({ settings: state.settings });
  $('settingsHint').textContent = '已保存';
  setTimeout(() => $('settingsDialog').close(), 350);
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.mode-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('customPanel').classList.toggle('hidden', mode !== 'custom');
  $('modeDesc').textContent = mode === 'concise' ? 'AI 先总结，再压缩成约 500 字 / 5 章，只留结论。' : '直接写一段要求：字数、章节、重点、受众都可以。';
}

function bind() {
  $('btnSettings').addEventListener('click', openSettings);
  $('btnRefresh').addEventListener('click', refresh);
  $('btnGenerate').addEventListener('click', generate);
  $('btnOriginal').addEventListener('click', prepareOriginal);
  $('btnExportMd').addEventListener('click', exportNoteMd);
  $('btnExportDocx').addEventListener('click', exportNoteDocx);
  $('btnCopy').addEventListener('click', copyNote);
  $('btnAsk').addEventListener('click', askQuestion);
  $('btnClearQa').addEventListener('click', clearQA);
  $('questionInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); askQuestion(); } });
  $('btnOriginalMd').addEventListener('click', () => exportOriginal('md'));
  $('btnOriginalDocx').addEventListener('click', () => exportOriginal('docx'));
  $('btnOriginalTxt').addEventListener('click', () => exportOriginal('txt'));
  $('btnSaveSettings').addEventListener('click', (e) => { e.preventDefault(); saveSettings(); });
  document.querySelectorAll('.mode-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('pageSelect').addEventListener('change', (e) => reloadPage(e.target.value));
  $('formatSelect').addEventListener('change', (e) => { state.format = e.target.value === 'text' ? 'text' : 'markdown'; chrome.storage.local.set({ format: state.format }); if (state.note) renderNote(state.note); });
}

async function init() {
  bind();
  await loadSettings();
  setMode('concise');
  await refresh();
}

init().catch((e) => setStatus(e.message || String(e), 'bad'));
