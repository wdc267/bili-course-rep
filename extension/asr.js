// 云端 ASR：默认 SiliconFlow（OpenAI 兼容 transcription 接口）。
const DEFAULT_ASR_BASE = 'https://api.siliconflow.cn/v1';
const DEFAULT_ASR_MODEL = 'FunAudioLLM/SenseVoiceSmall';

async function transcribeBlob(blob, settings) {
  const key = String(settings.asrKey || '').trim();
  if (!key) throw new Error('未配置 ASR API Key（设置里填写 SiliconFlow Key）');
  const base = String(settings.asrBase || DEFAULT_ASR_BASE).replace(/\/+$/, '');
  const model = String(settings.asrModel || DEFAULT_ASR_MODEL).trim() || DEFAULT_ASR_MODEL;
  const form = new FormData();
  form.append('file', blob, 'audio.wav');
  form.append('model', model);
  const res = await fetch(base + '/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key },
    body: form,
    signal: AbortSignal.timeout(300000),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* 非 JSON */ }
  if (!res.ok) {
    const msg = (data && (data.message || data.error?.message)) || text.slice(0, 300) || ('HTTP ' + res.status);
    throw new Error('ASR 失败：' + msg);
  }
  const out = String((data && (data.text || data.result)) || '').trim();
  if (!out) throw new Error('ASR 没有返回文字');
  return out;
}

async function transcribeChunks(chunks, settings, onProgress) {
  const parts = [];
  for (let i = 0; i < chunks.length; i++) {
    if (onProgress) onProgress({ stage: 'asr', index: i + 1, total: chunks.length });
    const text = await transcribeBlob(chunks[i], settings);
    parts.push(text);
  }
  return parts.join('\n').trim();
}

export { transcribeChunks, transcribeBlob, DEFAULT_ASR_BASE, DEFAULT_ASR_MODEL };
