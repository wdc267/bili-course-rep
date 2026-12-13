// B站只读接口：标题/简介/字幕/音频。不读取弹幕、评论、标签。
const API = 'https://api.bilibili.com';
let pageJsonFetcher = null;
function setPageJsonFetcher(fn) { pageJsonFetcher = typeof fn === 'function' ? fn : null; }
const WBI_MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
function buildWbiQuery(params, mixinKey, wts = Math.floor(Date.now() / 1000)) {
  const p = { ...params, wts };
  const query = Object.keys(p).sort().map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(p[k]).replace(/[!'()*]/g, ''))).join('&');
  const md5 = globalThis.SparkMD5 && globalThis.SparkMD5.hash ? globalThis.SparkMD5.hash : null;
  if (!md5) throw new Error('缺少 WBI 签名组件');
  return query + '&w_rid=' + md5(query + mixinKey);
}
function mixinFromNav(data) {
  const img = String(data && data.wbi_img && data.wbi_img.img_url || '');
  const sub = String(data && data.wbi_img && data.wbi_img.sub_url || '');
  const base = (u) => u.slice(u.lastIndexOf('/') + 1).split('.')[0];
  const orig = base(img) + base(sub);
  return orig.length >= 64 ? WBI_MIXIN_TAB.map((i) => orig[i]).join('').slice(0, 32) : '';
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function parseBvid(url) {
  const m = String(url || '').match(/\/video\/(BV[0-9A-Za-z]+)/);
  return m ? m[1] : '';
}

function pageFromUrl(url) {
  try { return Math.max(1, Number(new URL(url).searchParams.get('p') || 1)); } catch { return 1; }
}

async function apiGet(path, timeoutMs = 20000) {
  if (pageJsonFetcher) {
    try {
      const r = await pageJsonFetcher(API + path);
      if (r && r.status >= 200 && r.status < 300) {
        const data = JSON.parse(r.text);
        if (data.code !== 0) throw new Error(data.message || ('B站接口错误 ' + data.code));
        return data.data;
      }
    } catch (e) {
      // 页面内请求失败时再试扩展直连（部分浏览器/接口可能不允许页面跨域）
    }
  }
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error('B站接口 HTTP ' + res.status);
  const data = await res.json();
  if (data.code !== 0) throw new Error(data.message || ('B站接口错误 ' + data.code));
  return data.data;
}

function pickTrack(tracks) {
  const list = Array.isArray(tracks) ? tracks.filter((t) => t && t.subtitle_url) : [];
  if (!list.length) return null;
  const rank = (t) => {
    const lan = String(t.lan || '').toLowerCase();
    const doc = String(t.lan_doc || '').toLowerCase();
    if (/^zh-hans|^zh-cn|^zh$/.test(lan) || doc.includes('中文')) return 0;
    if (lan === 'ai-zh' || doc.includes('自动')) return 1;
    if (lan.startsWith('zh')) return 2;
    if (lan === 'ai-en') return 3;
    if (lan.startsWith('en')) return 4;
    return 9;
  };
  return list.slice().sort((a, b) => rank(a) - rank(b))[0];
}

async function fetchSubtitle(track) {
  let url = String(track.subtitle_url || '');
  if (!url) return { text: '', cues: [] };
  if (url.startsWith('//')) url = 'https:' + url;
  let data = null;
  if (pageJsonFetcher) {
    try {
      const r = await pageJsonFetcher(url);
      if (r && r.status >= 200 && r.status < 300) data = JSON.parse(r.text);
    } catch { /* 尝试扩展直连 */ }
  }
  if (!data) {
    const res = await fetch(url, {
      credentials: 'include',
      referrer: 'https://www.bilibili.com/',
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error('字幕文件 HTTP ' + res.status);
    data = await res.json();
  }
  const body = Array.isArray(data.body) ? data.body : [];
  const cues = body.map((c) => ({
    from: Number(c.from) || 0,
    to: Number(c.to) || 0,
    text: String(c.content || '').replace(/\s+/g, ' ').trim(),
  })).filter((c) => c.text);
  return { text: cues.map((c) => c.text).join('\n'), cues };
}

async function getNav() {
  try {
    const data = await apiGet('/x/web-interface/nav', 12000);
    return { isLogin: Boolean(data && data.isLogin), uname: (data && data.uname) || '', mixinKey: mixinFromNav(data) };
  } catch {
    return { isLogin: false, uname: '', mixinKey: '' };
  }
}

async function loadVideo(url) {
  const bvid = parseBvid(url);
  if (!bvid) throw new Error('当前页面不是 B站视频页（需要 /video/BV...）');
  const view = await apiGet('/x/web-interface/view?bvid=' + encodeURIComponent(bvid));
  const pages = Array.isArray(view.pages) ? view.pages : [];
  const wanted = pageFromUrl(url);
  const page = pages.find((p) => Number(p.page) === wanted) || pages[0] || { cid: view.cid, page: 1, part: '' };
  const aid = view.aid;
  const cid = page.cid || view.cid;
  const nav = await getNav();
  let tracks = [];
  for (let attempt = 0; attempt < 2 && !tracks.length; attempt++) {
    if (nav.mixinKey) {
      try {
        const player = await apiGet('/x/player/wbi/v2?' + buildWbiQuery({ aid, cid }, nav.mixinKey));
        tracks = (player && player.subtitle && Array.isArray(player.subtitle.subtitles)) ? player.subtitle.subtitles : [];
      } catch { /* 尝试非 WBI */ }
    }
    if (!tracks.length) await sleep(800);
  }
  const track = pickTrack(tracks);
  let subtitles = { text: '', cues: [] };
  if (track) {
    for (let attempt = 0; attempt < 2 && !subtitles.text; attempt++) {
      try { subtitles = await fetchSubtitle(track); } catch { if (attempt === 0) await sleep(700); }
    }
  }
  return {
    bvid,
    aid,
    cid,
    title: (pages.length > 1 && page.part && page.part !== view.title) ? (view.title + ' · ' + page.part) : view.title,
    videoTitle: view.title,
    desc: String(view.desc || '').trim(),
    duration: Number(page.duration || view.duration) || 0,
    owner: view.owner && view.owner.name ? view.owner.name : '',
    pages: pages.map((p) => ({ page: Number(p.page) || 1, cid: p.cid, part: String(p.part || ''), duration: Number(p.duration) || 0 })),
    page: Number(page.page) || 1,
    login: nav,
    subtitles: {
      text: subtitles.text,
      cues: subtitles.cues,
      source: track ? (String(track.lan || '').startsWith('ai') ? 'B站 AI 字幕' : 'B站字幕') : '',
      lang: track ? (track.lan_doc || track.lan || '') : '',
    },
  };
}

async function getAudio(url, selectedPage, pageFetcher) {
  const bvid = parseBvid(url);
  if (!bvid) throw new Error('不是 B站视频页');
  const view = await apiGet('/x/web-interface/view?bvid=' + encodeURIComponent(bvid));
  const pages = Array.isArray(view.pages) ? view.pages : [];
  const wanted = Number(selectedPage) || pageFromUrl(url);
  const page = pages.find((p) => Number(p.page) === wanted) || pages[0] || { cid: view.cid };
  const cid = page.cid || view.cid;
  const play = await apiGet('/x/player/playurl?bvid=' + encodeURIComponent(bvid) + '&cid=' + encodeURIComponent(cid) + '&fnval=16&fourk=1', 25000);
  const audios = (play && play.dash && Array.isArray(play.dash.audio)) ? play.dash.audio.slice() : [];
  if (!audios.length) throw new Error('没有拿到音频流（可能需要登录 B站）');
  audios.sort((a, b) => (Number(a.bandwidth) || 0) - (Number(b.bandwidth) || 0));
  const audio = audios[audios.length - 1];
  const candidates = [audio.baseUrl, ...(audio.backupUrl || [])].filter(Boolean);
  let lastErr = null;
  for (const u of candidates) {
    if (pageFetcher) {
      try {
        const b64 = await pageFetcher(u);
        const bin = atob(String(b64 || ''));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes.buffer;
      } catch (e) { lastErr = e; continue; }
    }
    try {
      const res = await fetch(u, {
        credentials: 'include',
        referrer: 'https://www.bilibili.com/',
        headers: { Accept: '*/*' },
        signal: AbortSignal.timeout(120000),
      });
      if (!res.ok) { lastErr = new Error('音频 HTTP ' + res.status); continue; }
      return await res.arrayBuffer();
    } catch (e) { lastErr = e; }
  }
  throw new Error('音频下载失败：' + ((lastErr && lastErr.message) || '未知错误'));
}

async function decodeToPcm(buffer) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx({ sampleRate: 16000 });
  try {
    await ctx.resume().catch(() => {});
    const ab = await ctx.decodeAudioData(buffer.slice(0));
    const pcm = new Float32Array(ab.getChannelData(0));
    return { pcm, sampleRate: ab.sampleRate || 16000, duration: ab.duration || (pcm.length / (ab.sampleRate || 16000)) };
  } finally {
    ctx.close().catch(() => {});
  }
}

function wavBlob(pcm, sampleRate) {
  const len = pcm.length;
  const buf = new ArrayBuffer(44 + len * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF'); view.setUint32(4, 36 + len * 2, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeStr(36, 'data'); view.setUint32(40, len * 2, true);
  let off = 44;
  for (let i = 0; i < len; i++) {
    let s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function chunkPcm(pcm, sampleRate, seconds = 480) {
  const size = Math.max(1, Math.floor(sampleRate * seconds));
  const chunks = [];
  for (let i = 0; i < pcm.length; i += size) chunks.push(wavBlob(pcm.subarray(i, Math.min(pcm.length, i + size)), sampleRate));
  return chunks;
}

export { parseBvid, loadVideo, getAudio, decodeToPcm, chunkPcm, getNav, setPageJsonFetcher };
